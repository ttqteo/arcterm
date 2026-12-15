// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/wavetermdev/waveterm/pkg/agentctl"
	"github.com/wavetermdev/waveterm/pkg/blockcontroller"
	"github.com/wavetermdev/waveterm/pkg/claudeaccount"
	"github.com/wavetermdev/waveterm/pkg/consult"
	"github.com/wavetermdev/waveterm/pkg/sidechat"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// the two vars a Claude account puts in a launch's env (pkg/claudeaccount keeps the names to itself)
const (
	sideChatTokenVar   = "CLAUDE_CODE_OAUTH_TOKEN"
	sideChatAccountVar = "ARC_CLAUDE_ACCOUNT"
)

// useSideChatStore swaps the package's store for one opened on path, so a test reads and writes a file of its own.
func useSideChatStore(t *testing.T, path string) *sidechat.Store {
	t.Helper()
	store, err := sidechat.OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	old := sideChatStore
	sideChatStore = func() *sidechat.Store { return store }
	t.Cleanup(func() { sideChatStore = old })
	return store
}

// insertSideChatBlock puts an agent block (in a tab that names project) in the test store and answers its id.
func insertSideChatBlock(t *testing.T, project string, meta waveobj.MetaMapType) string {
	t.Helper()
	tabID, blockID := uuid.NewString(), uuid.NewString()
	tabMeta := waveobj.MetaMapType{}
	if project != "" {
		tabMeta[waveobj.MetaKey_SessionProject] = project
	}
	for _, obj := range []waveobj.WaveObj{
		&waveobj.Tab{OID: tabID, BlockIds: []string{blockID}, Meta: tabMeta},
		&waveobj.Block{OID: blockID, ParentORef: "tab:" + tabID, Meta: meta},
	} {
		if err := wstore.DBInsert(context.Background(), obj); err != nil {
			t.Fatalf("DBInsert: %v", err)
		}
	}
	return blockID
}

func sideChatMsg(id, question string) wshrpc.SideChatMessage {
	return wshrpc.SideChatMessage{Id: id, Question: question, State: wshrpc.SideChatState_Done, Answer: "an answer", Ts: 100}
}

// envKeys is the sorted KEY of each KEY=value entry.
func envKeys(env []string) string {
	keys := make([]string, 0, len(env))
	for _, e := range env {
		k, _, _ := strings.Cut(e, "=")
		keys = append(keys, k)
	}
	return strings.Join(keys, ",")
}

// the choice of account is the order makeSwapToken uses: the block's pick, else its project's, else nothing (the call
// then runs on the active account wavesrv inherited)
func TestSideChatEnvFrom(t *testing.T) {
	projects := map[string]wconfig.ProjectKeywords{"work": {Path: "/code/work", ClaudeAccount: "a-work"}}
	oldPicked, oldProject := sideChatPickedEnv, sideChatProjectEnv
	t.Cleanup(func() { sideChatPickedEnv, sideChatProjectEnv = oldPicked, oldProject })
	sideChatPickedEnv = func(pick string) map[string]string {
		if pick == "a-picked" {
			return map[string]string{sideChatTokenVar: "tok-picked", sideChatAccountVar: "a-picked"}
		}
		return nil // no pick, or a pick whose token is gone
	}
	var projectCalls [][3]string
	var projectsSeen map[string]wconfig.ProjectKeywords
	sideChatProjectEnv = func(project, dir string, got map[string]wconfig.ProjectKeywords, home string) map[string]string {
		projectCalls = append(projectCalls, [3]string{project, dir, home})
		projectsSeen = got
		if project == "work" {
			return map[string]string{sideChatTokenVar: "tok-work", sideChatAccountVar: "a-work"}
		}
		return nil
	}

	t.Run("the block's pick wins over its project", func(t *testing.T) {
		projectCalls = nil
		meta := waveobj.MetaMapType{blockcontroller.MetaKey_ClaudeAccount: "a-picked"}
		got := sideChatEnvFrom(meta, "work", "/code/work", projects, "/home/u")
		want := []string{sideChatAccountVar + "=a-picked", sideChatTokenVar + "=tok-picked"}
		if strings.Join(got, ";") != strings.Join(want, ";") {
			t.Fatalf("env = %v, want %v", got, want)
		}
		if len(projectCalls) != 0 {
			t.Fatalf("the project was looked up although the block named an account: %v", projectCalls)
		}
	})
	t.Run("no pick: the project's account, looked up by the tab's project and the block's folder", func(t *testing.T) {
		projectCalls = nil
		meta := waveobj.MetaMapType{waveobj.MetaKey_CmdCwd: "/code/work/sub"}
		got := sideChatEnvFrom(meta, "work", "/code/work/sub", projects, "/home/u")
		want := []string{sideChatAccountVar + "=a-work", sideChatTokenVar + "=tok-work"}
		if strings.Join(got, ";") != strings.Join(want, ";") {
			t.Fatalf("env = %v, want %v", got, want)
		}
		if len(projectCalls) != 1 || projectCalls[0] != [3]string{"work", "/code/work/sub", "/home/u"} {
			t.Fatalf("project lookup args = %v", projectCalls)
		}
		if projectsSeen["work"].ClaudeAccount != "a-work" {
			t.Fatalf("the project lookup got the projects %v, want the ones passed in", projectsSeen)
		}
	})
	t.Run("a pick whose token is gone falls back to the project's", func(t *testing.T) {
		meta := waveobj.MetaMapType{blockcontroller.MetaKey_ClaudeAccount: "a-gone"}
		got := sideChatEnvFrom(meta, "work", "", projects, "/home/u")
		if want := sideChatAccountVar + "=a-work"; len(got) != 2 || got[0] != want {
			t.Fatalf("env = %v, want the project's account", got)
		}
	})
	t.Run("neither names an account: no entries, so the call inherits the active one", func(t *testing.T) {
		if got := sideChatEnvFrom(nil, "other", "/elsewhere", projects, "/home/u"); got != nil {
			t.Fatalf("env = %v, want nil", got)
		}
		if got := sideChatEnvFrom(waveobj.MetaMapType{}, "", "", nil, ""); got != nil {
			t.Fatalf("env = %v, want nil", got)
		}
	})
}

// the same choice with claudeaccount's own lookups, which need no stored token for the Default pick: the Default pick
// puts back what wavesrv inherited, so it still names both vars
func TestSideChatEnvFromWithTheRealDefaultPick(t *testing.T) {
	meta := waveobj.MetaMapType{blockcontroller.MetaKey_ClaudeAccount: claudeaccount.DefaultPick}
	got := sideChatEnvFrom(meta, "", "", nil, "")
	if keys := envKeys(got); keys != sideChatAccountVar+","+sideChatTokenVar {
		t.Fatalf("env keys = %q (%v), want both account vars", keys, got)
	}
}

// the DB reads around the helper: the block's own meta, its tab's session project and its folder
func TestSideChatEnvReadsTheBlockAndItsTab(t *testing.T) {
	oldProject := sideChatProjectEnv
	t.Cleanup(func() { sideChatProjectEnv = oldProject })
	var seen [2]string
	sideChatProjectEnv = func(project, dir string, _ map[string]wconfig.ProjectKeywords, _ string) map[string]string {
		seen = [2]string{project, dir}
		return map[string]string{sideChatAccountVar: "a-proj"}
	}
	ctx := context.Background()

	picked := insertSideChatBlock(t, "proj", waveobj.MetaMapType{blockcontroller.MetaKey_ClaudeAccount: claudeaccount.DefaultPick})
	if keys := envKeys(sideChatEnv(ctx, picked)); keys != sideChatAccountVar+","+sideChatTokenVar {
		t.Fatalf("a block that names the Default account: env keys %q", keys)
	}

	plain := insertSideChatBlock(t, "proj", waveobj.MetaMapType{waveobj.MetaKey_CmdCwd: "/code/proj"})
	got := sideChatEnv(ctx, plain)
	if len(got) != 1 || got[0] != sideChatAccountVar+"=a-proj" {
		t.Fatalf("a block with no pick: env = %v, want its project's account", got)
	}
	if seen != [2]string{"proj", "/code/proj"} {
		t.Fatalf("the project lookup got project and folder %v, want the tab's project and the block's cwd", seen)
	}

	if got := sideChatEnv(ctx, uuid.NewString()); got != nil {
		t.Fatalf("a block that is not in the store: env = %v, want nil (the active account)", got)
	}
}

func TestSideChatAskRefusesWhatIsMissing(t *testing.T) {
	store := useSideChatStore(t, filepath.Join(t.TempDir(), "sidechat.json"))
	ws := &WshServer{}
	ctx := context.Background()

	if th, err := ws.SideChatAskCommand(ctx, wshrpc.CommandSideChatAskData{Question: "why?"}); err == nil || !strings.Contains(err.Error(), "block id") || th != nil {
		t.Fatalf("no block id: thread %v, error %v, want an error that names the block id", th, err)
	}
	for _, q := range []string{"", "  \n\t "} {
		th, err := ws.SideChatAskCommand(ctx, wshrpc.CommandSideChatAskData{BlockId: "b1", Question: q})
		if err == nil || !strings.Contains(err.Error(), "question") || th != nil {
			t.Fatalf("question %q: thread %v, error %v, want an error that names the question", q, th, err)
		}
	}
	if got := store.List("b1"); len(got) != 0 {
		t.Fatalf("a refused ask left chats behind: %+v", got)
	}
	if got, err := ws.SideChatListCommand(ctx, wshrpc.CommandSideChatListData{}); err == nil || !strings.Contains(err.Error(), "block id") || got != nil {
		t.Fatalf("a list with no block id: chats %v, error %v, want an error that names the block id", got, err)
	}
	if err := ws.SideChatEndCommand(ctx, wshrpc.CommandSideChatEndData{Key: "m1", Text: "x"}); err == nil || !strings.Contains(err.Error(), "block id") {
		t.Fatalf("an end with no block id: error %v, want one that names the block id", err)
	}
	if err := ws.SideChatEndCommand(ctx, wshrpc.CommandSideChatEndData{BlockId: "b1", Text: "x"}); err == nil || !strings.Contains(err.Error(), "key") {
		t.Fatalf("an end with no key: error %v, want one that names the key", err)
	}
}

// the persistence half of the feature, which the scenario cannot show: a store opened from a file an earlier wavesrv wrote
// answers its chats through the command, newest first, as it was told they started
func TestSideChatListAnswersTheChatsAStoreOpenedFromAFileHolds(t *testing.T) {
	path := filepath.Join(t.TempDir(), "sidechat.json")
	block := insertSideChatBlock(t, "", waveobj.MetaMapType{})
	earlier, err := sidechat.OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	older, err := earlier.Start(block, false, "", sideChatMsg("m1", "why did it choose that?"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := earlier.Append(block, older.Id, sideChatMsg("m2", "and the second one?")); err != nil {
		t.Fatal(err)
	}
	newer := sideChatMsg("m3", "a /btw")
	newer.Ts = 500
	if _, err := earlier.Start(block, true, "uuid-7", newer); err != nil {
		t.Fatal(err)
	}

	useSideChatStore(t, path) // a fresh store over the existing file, as after a restart
	chats, err := (&WshServer{}).SideChatListCommand(context.Background(), wshrpc.CommandSideChatListData{BlockId: block})
	if err != nil {
		t.Fatal(err)
	}
	if len(chats) != 2 {
		t.Fatalf("chats = %+v, want the two chats the file holds", chats)
	}
	if first := chats[0]; first.Messages[0].Id != "m3" || !first.Btw || first.Anchor != "uuid-7" || first.Id == "" {
		t.Fatalf("first chat = %+v, want the /btw chat, which started later", first)
	}
	th := chats[1]
	if th.BlockId != block || th.Id != older.Id || len(th.Messages) != 2 {
		t.Fatalf("second chat = %+v, want id %s, block %s and the two messages the file holds", th, older.Id, block)
	}
	if m := th.Messages[0]; m.Id != "m1" || m.Question != "why did it choose that?" || m.Answer != "an answer" || m.State != wshrpc.SideChatState_Done {
		t.Fatalf("first message = %+v", m)
	}
	if th.Messages[1].Id != "m2" || th.Ts != 100 {
		t.Fatalf("second message / ts = %+v / %d", th.Messages[1], th.Ts)
	}
}

// a file an earlier wavesrv wrote (one thread per block, no id) is the one chat whose id is its block's
func TestSideChatListOpensAnOldOneThreadFileAsOneChat(t *testing.T) {
	path := filepath.Join(t.TempDir(), "sidechat.json")
	block := insertSideChatBlock(t, "", waveobj.MetaMapType{})
	old := `[{"blockid":"` + block + `","messages":[{"id":"m1","question":"why?","answer":"because","model":"sonnet","state":"done","ts":100}],"ts":100}]`
	if err := os.WriteFile(path, []byte(old), 0o600); err != nil {
		t.Fatal(err)
	}
	useSideChatStore(t, path)
	chats, err := (&WshServer{}).SideChatListCommand(context.Background(), wshrpc.CommandSideChatListData{BlockId: block})
	if err != nil {
		t.Fatal(err)
	}
	if len(chats) != 1 || chats[0].Id != block || chats[0].BlockId != block || len(chats[0].Messages) != 1 || chats[0].Messages[0].Answer != "because" {
		t.Fatalf("chats = %+v, want the old thread as one chat whose id is its block id", chats)
	}
}

// a block with no questions has an empty list, never an error and never a null list
func TestSideChatListAnswersAnEmptyListForABlockWithNone(t *testing.T) {
	useSideChatStore(t, filepath.Join(t.TempDir(), "sidechat.json"))
	block := insertSideChatBlock(t, "", waveobj.MetaMapType{})
	chats, err := (&WshServer{}).SideChatListCommand(context.Background(), wshrpc.CommandSideChatListData{BlockId: block})
	if err != nil {
		t.Fatalf("a block with no chats is an error: %v", err)
	}
	if chats == nil || len(chats) != 0 {
		t.Fatalf("chats = %#v, want an empty non-nil list", chats)
	}
}

// a chat whose block is gone is dropped, from the store and from its file; a live block's stay, all of them
func TestSideChatPrunesTheChatsOfClosedBlocks(t *testing.T) {
	path := filepath.Join(t.TempDir(), "sidechat.json")
	store := useSideChatStore(t, path)
	live, gone := insertSideChatBlock(t, "", waveobj.MetaMapType{}), uuid.NewString()
	var liveChats, goneChats []string
	for i, id := range []string{live, gone, live, gone} {
		th, err := store.Start(id, false, "", sideChatMsg(fmt.Sprintf("m%d", i), "q"))
		if err != nil {
			t.Fatal(err)
		}
		if id == live {
			liveChats = append(liveChats, th.Id)
		} else {
			goneChats = append(goneChats, th.Id)
		}
	}

	chats, err := (&WshServer{}).SideChatListCommand(context.Background(), wshrpc.CommandSideChatListData{BlockId: gone})
	if err != nil || len(chats) != 0 {
		t.Fatalf("the closed block's chats = %+v, %v, want them dropped", chats, err)
	}
	reopened, err := sidechat.OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range []*sidechat.Store{store, reopened} {
		for _, id := range goneChats {
			if _, ok := s.Chat(id); ok {
				t.Fatalf("the closed block's chat %s is still kept", id)
			}
		}
		for _, id := range liveChats {
			if _, ok := s.Chat(id); !ok {
				t.Fatalf("the live block's chat %s was dropped", id)
			}
		}
	}
}

// a DB that cannot say whether a block is there prunes nothing: a live agent's chat is worth more than the clean-up
func TestSideChatPruneKeepsEveryChatWhenTheDBFails(t *testing.T) {
	store := useSideChatStore(t, filepath.Join(t.TempDir(), "sidechat.json"))
	id := uuid.NewString()
	if _, err := store.Start(id, false, "", sideChatMsg("m1", "q")); err != nil {
		t.Fatal(err)
	}
	old := sideChatBlockExists
	sideChatBlockExists = func(context.Context, string) (bool, error) { return false, errors.New("db down") }
	t.Cleanup(func() { sideChatBlockExists = old })

	chats, err := (&WshServer{}).SideChatListCommand(context.Background(), wshrpc.CommandSideChatListData{BlockId: id})
	if err != nil {
		t.Fatal(err)
	}
	if len(chats) != 1 || len(chats[0].Messages) != 1 {
		t.Fatalf("chats = %+v, want its one chat and message kept while the DB is down", chats)
	}
}

// an ask answers the thread with the question queued, runs the call on the block's account, and ends in the store and
// in the event
func TestSideChatAskRunsOnTheAgentsAccount(t *testing.T) {
	path := filepath.Join(t.TempDir(), "sidechat.json")
	store := useSideChatStore(t, path)
	block := insertSideChatBlock(t, "", waveobj.MetaMapType{blockcontroller.MetaKey_ClaudeAccount: claudeaccount.DefaultPick})

	envs := make(chan []string, 4) // one per call: the test reads the first and the follow-ups' stay buffered
	ended := make(chan wshrpc.SideChatUpdateData, 8)
	run := func(_ context.Context, _ string, env []string, onText func(string)) (string, int, error) {
		envs <- env
		onText("an ans")
		return "an answer about it", 7, nil
	}
	publish := func(u wshrpc.SideChatUpdateData) {
		if u.State == wshrpc.SideChatState_Done || u.State == wshrpc.SideChatState_Failed {
			ended <- u
		}
	}
	useSideChats(t, sidechat.NewChats(store, run, time.Minute, publish, nil, nil))

	ws := &WshServer{}
	th, err := ws.SideChatAskCommand(context.Background(), wshrpc.CommandSideChatAskData{
		BlockId: block, Quote: "the passage", Question: "  why that one?  ", Turns: []string{"user: hi", "agent: hello"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if th == nil || th.BlockId != block || th.Id == "" || th.Id == block || len(th.Messages) != 1 {
		t.Fatalf("chat = %+v, want a new chat of its own with one message for block %s", th, block)
	}
	if m := th.Messages[0]; m.Question != "why that one?" || m.Quote != "the passage" || m.State != wshrpc.SideChatState_Queued || m.Model != wshrpc.SideChatEngine_Sonnet || m.Fallback != wshrpc.SideChatFallback_NoMod {
		t.Fatalf("message = %+v, want the trimmed question, the passage, queued, answered by sonnet for want of a mod", m)
	}

	select {
	case env := <-envs:
		if keys := envKeys(env); keys != sideChatAccountVar+","+sideChatTokenVar {
			t.Fatalf("the call's env keys = %q (%v), want the block's account vars", keys, env)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("the call never started")
	}
	var end wshrpc.SideChatUpdateData
	select {
	case end = <-ended:
	case <-time.After(10 * time.Second):
		t.Fatal("the turn never ended")
	}
	if end.State != wshrpc.SideChatState_Done || end.BlockId != block || end.Answer != "an answer about it" {
		t.Fatalf("end event = %+v", end)
	}

	listed, err := ws.SideChatListCommand(context.Background(), wshrpc.CommandSideChatListData{BlockId: block})
	if err != nil {
		t.Fatal(err)
	}
	if len(listed) != 1 {
		t.Fatalf("chats after the answer = %+v, want one", listed)
	}
	got := listed[0]
	if got.Id != th.Id || len(got.Messages) != 1 || got.Messages[0].State != wshrpc.SideChatState_Done || got.Messages[0].Answer != "an answer about it" || got.Messages[0].Tokens != 7 {
		t.Fatalf("chat after the answer = %+v", got)
	}
	if end.ChatId != th.Id || end.Model != wshrpc.SideChatEngine_Sonnet {
		t.Fatalf("end event = %+v, want it to name the chat and the engine", end)
	}

	// a follow-up goes into the same chat; a second ask with no chat id is a chat of its own
	follow, err := ws.SideChatAskCommand(context.Background(), wshrpc.CommandSideChatAskData{BlockId: block, ChatId: th.Id, Question: "and the other?"})
	if err != nil {
		t.Fatal(err)
	}
	if follow.Id != th.Id || len(follow.Messages) != 2 {
		t.Fatalf("the follow-up answered %+v, want the first chat with two messages", follow)
	}
	waitSideChatDone(t, ended)
	other, err := ws.SideChatAskCommand(context.Background(), wshrpc.CommandSideChatAskData{BlockId: block, Question: "a new thing"})
	if err != nil {
		t.Fatal(err)
	}
	waitSideChatDone(t, ended)
	if other.Id == th.Id || len(other.Messages) != 1 {
		t.Fatalf("a second ask with no chat id answered %+v, want a chat of its own", other)
	}
	listed, _ = ws.SideChatListCommand(context.Background(), wshrpc.CommandSideChatListData{BlockId: block})
	if len(listed) != 2 || listed[0].Id != other.Id || len(listed[1].Messages) != 2 {
		t.Fatalf("chats = %+v, want the newer chat first and the follow-up in the older", listed)
	}
}

// useSideChats swaps the package's answerers for chats a test built.
func useSideChats(t *testing.T, chats *sidechat.Chats) {
	t.Helper()
	old := sideChats
	sideChats = func() *sidechat.Chats { return chats }
	t.Cleanup(func() { sideChats = old })
}

func waitSideChatDone(t *testing.T, ended <-chan wshrpc.SideChatUpdateData) wshrpc.SideChatUpdateData {
	t.Helper()
	select {
	case u := <-ended:
		return u
	case <-time.After(10 * time.Second):
		t.Fatal("the turn never ended")
		return wshrpc.SideChatUpdateData{}
	}
}

// the round trip of a fork: the block's mod stream gets the side question as sidekey + sideprompt (and no prompt), the
// mod's end with that key makes the message done as the session's, and List shows it
func TestSideChatForkRoundTripThroughTheModStream(t *testing.T) {
	store := useSideChatStore(t, filepath.Join(t.TempDir(), "sidechat.json"))
	block := insertSideChatBlock(t, "", waveobj.MetaMapType{})
	stream, closeStream := agentctl.Register(block)
	t.Cleanup(closeStream)
	ended := make(chan wshrpc.SideChatUpdateData, 8)
	publish := func(u wshrpc.SideChatUpdateData) {
		if u.State == wshrpc.SideChatState_Done || u.State == wshrpc.SideChatState_Failed {
			ended <- u
		}
	}
	sonnetRan := make(chan struct{}, 1)
	run := func(context.Context, string, []string, func(string)) (string, int, error) {
		sonnetRan <- struct{}{}
		return "sonnet must not answer", 1, nil
	}
	useSideChats(t, sidechat.NewChats(store, run, time.Minute, publish, agentctlForker{}, nil))
	ws := &WshServer{}
	ctx := context.Background()

	th, err := ws.SideChatAskCommand(ctx, wshrpc.CommandSideChatAskData{
		BlockId: block, Quote: "a selected passage", Question: "why that?", Btw: true, Anchor: "entry-9", Turns: []string{"person: hi"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if m := th.Messages[0]; m.Model != wshrpc.SideChatEngine_Session || m.State != wshrpc.SideChatState_Answering || !th.Btw || th.Anchor != "entry-9" {
		t.Fatalf("chat = %+v, want a /btw chat whose question the session's fork is answering", th)
	}
	var msg agentctl.Msg
	select {
	case msg = <-stream:
	case <-time.After(5 * time.Second):
		t.Fatal("the mod's stream was sent nothing")
	}
	if msg.SideKey != th.Messages[0].Id || msg.Text != "" || msg.Btw != "" {
		t.Fatalf("stream message = %+v, want the message id as sidekey and no prompt text", msg)
	}
	for _, want := range []string{"<system-reminder>", "a selected passage", "why that?"} {
		if !strings.Contains(msg.SidePrompt, want) {
			t.Fatalf("sideprompt lacks %q:\n%s", want, msg.SidePrompt)
		}
	}
	if strings.Contains(msg.SidePrompt, "person: hi") {
		t.Fatalf("sideprompt carries Chat's turns, which the fork already reads:\n%s", msg.SidePrompt)
	}
	if !agentctl.LastSubmit(block).IsZero() {
		t.Fatal("a side question counted as a prompt the session took: the sleep loop would think the agent was used")
	}

	if err := ws.SideChatEndCommand(ctx, wshrpc.CommandSideChatEndData{BlockId: block, Key: msg.SideKey, Text: "the fork's answer", Tokens: 77}); err != nil {
		t.Fatalf("SideChatEndCommand: %v", err)
	}
	end := waitSideChatDone(t, ended)
	if end.State != wshrpc.SideChatState_Done || end.Answer != "the fork's answer" || end.Model != wshrpc.SideChatEngine_Session || end.ChatId != th.Id || end.Tokens != 77 {
		t.Fatalf("end event = %+v", end)
	}
	listed, err := ws.SideChatListCommand(ctx, wshrpc.CommandSideChatListData{BlockId: block})
	if err != nil {
		t.Fatal(err)
	}
	if len(listed) != 1 || listed[0].Id != th.Id || len(listed[0].Messages) != 1 {
		t.Fatalf("chats = %+v, want the one chat", listed)
	}
	m := listed[0].Messages[0]
	if m.State != wshrpc.SideChatState_Done || m.Model != wshrpc.SideChatEngine_Session || m.Answer != "the fork's answer" || m.Tokens != 77 || m.Fallback != "" {
		t.Fatalf("message = %+v, want it done, the session's, with the answer and the tokens", m)
	}
	select {
	case <-sonnetRan:
		t.Fatal("sonnet ran for a question the fork answered")
	default:
	}

	// the same key again, another block's key and a key never sent: refused, and the answer stands
	for name, data := range map[string]wshrpc.CommandSideChatEndData{
		"a second end":     {BlockId: block, Key: msg.SideKey, Text: "another"},
		"another block":    {BlockId: uuid.NewString(), Key: msg.SideKey, Text: "another"},
		"a key never sent": {BlockId: block, Key: uuid.NewString(), Text: "another"},
	} {
		if err := ws.SideChatEndCommand(ctx, data); err == nil {
			t.Errorf("%s: no error", name)
		}
	}
	if got, _ := store.Chat(th.Id); got.Messages[0].Answer != "the fork's answer" {
		t.Fatalf("a refused end changed the answer to %q", got.Messages[0].Answer)
	}
}

// the fork's own error hands the question to sonnet on the same message, through the command
func TestSideChatForkErrorFallsBackToSonnet(t *testing.T) {
	store := useSideChatStore(t, filepath.Join(t.TempDir(), "sidechat.json"))
	block := insertSideChatBlock(t, "", waveobj.MetaMapType{})
	stream, closeStream := agentctl.Register(block)
	t.Cleanup(closeStream)
	ended := make(chan wshrpc.SideChatUpdateData, 8)
	publish := func(u wshrpc.SideChatUpdateData) {
		if u.State == wshrpc.SideChatState_Done || u.State == wshrpc.SideChatState_Failed {
			ended <- u
		}
	}
	run := func(_ context.Context, prompt string, _ []string, _ func(string)) (string, int, error) {
		if !strings.Contains(prompt, "person: hi") {
			return "", 0, errors.New("sonnet was not given Chat's turns")
		}
		return "sonnet's answer", 5, nil
	}
	useSideChats(t, sidechat.NewChats(store, run, time.Minute, publish, agentctlForker{}, nil))
	ws := &WshServer{}
	ctx := context.Background()

	th, err := ws.SideChatAskCommand(ctx, wshrpc.CommandSideChatAskData{BlockId: block, Question: "why?", Turns: []string{"person: hi"}})
	if err != nil {
		t.Fatal(err)
	}
	msg := <-stream
	if err := ws.SideChatEndCommand(ctx, wshrpc.CommandSideChatEndData{BlockId: block, Key: msg.SideKey, Error: "this session has not finished a turn"}); err != nil {
		t.Fatalf("SideChatEndCommand: %v", err)
	}
	end := waitSideChatDone(t, ended)
	if end.State != wshrpc.SideChatState_Done || end.Model != wshrpc.SideChatEngine_Sonnet || end.Fallback != "fork: this session has not finished a turn" || end.Answer != "sonnet's answer" {
		t.Fatalf("end event = %+v", end)
	}
	if got, _ := store.Chat(th.Id); len(got.Messages) != 1 || got.Messages[0].Fallback != "fork: this session has not finished a turn" {
		t.Fatalf("chat = %+v, want the one message with the fork's reason", got)
	}
}

// with no mod stream, sonnet answers; the reason is "asleep" for a sleeping agent and "nomod" for any other block
func TestSideChatAnswersASleepingAgentWithSonnetAndSaysSo(t *testing.T) {
	store := useSideChatStore(t, filepath.Join(t.TempDir(), "sidechat.json"))
	asleep := waveobj.MetaMapType{waveobj.MetaKey_AgentSleeping: float64(5000)}
	sleeper, awake := insertSideChatBlock(t, "", asleep), insertSideChatBlock(t, "", waveobj.MetaMapType{})
	swap(t, &readBlockMeta, func(_ context.Context, blockID string) (waveobj.MetaMapType, error) {
		if blockID == sleeper {
			return asleep, nil
		}
		return waveobj.MetaMapType{}, nil
	})
	swap(t, &controllerExited, func(string) (bool, int) { return true, -1 })
	ended := make(chan wshrpc.SideChatUpdateData, 8)
	publish := func(u wshrpc.SideChatUpdateData) {
		if u.State == wshrpc.SideChatState_Done || u.State == wshrpc.SideChatState_Failed {
			ended <- u
		}
	}
	run := func(context.Context, string, []string, func(string)) (string, int, error) { return "sonnet", 1, nil }
	useSideChats(t, sidechat.NewChats(store, run, time.Minute, publish, agentctlForker{}, func(id string) bool { return sideChatAsleep(id) }))
	ws := &WshServer{}

	for _, tc := range []struct{ block, want string }{
		{sleeper, wshrpc.SideChatFallback_Asleep},
		{awake, wshrpc.SideChatFallback_NoMod},
	} {
		th, err := ws.SideChatAskCommand(context.Background(), wshrpc.CommandSideChatAskData{BlockId: tc.block, Question: "q"})
		if err != nil {
			t.Fatal(err)
		}
		if m := th.Messages[0]; m.Model != wshrpc.SideChatEngine_Sonnet || m.Fallback != tc.want {
			t.Fatalf("block %s: message = %+v, want sonnet with fallback %q", tc.block, m, tc.want)
		}
		waitSideChatDone(t, ended)
	}
}

// a chats built with no resumed runner (Chats.Resumed nil, as sidechat's own tests build them) refuses "Ask the whole
// session" with a clear error and stores nothing, for a block that could be forked
func TestSideChatResumedAskIsRefusedWhileThereIsNoRunner(t *testing.T) {
	store := useSideChatStore(t, filepath.Join(t.TempDir(), "sidechat.json"))
	useSideChats(t, sidechat.NewChats(store, nil, time.Minute, nil, nil, nil))
	block := insertSideChatBlock(t, "", sleepingClaudeMeta(t.TempDir(), "--resume", "sess-1"))
	th, err := (&WshServer{}).SideChatAskCommand(context.Background(), wshrpc.CommandSideChatAskData{BlockId: block, Question: "q", Engine: wshrpc.SideChatEngine_Resumed})
	if err == nil || th != nil || !strings.Contains(err.Error(), "not available") {
		t.Fatalf("chat %+v, error %v, want a refusal that says it is not available", th, err)
	}
	if got := store.List(block); len(got) != 0 {
		t.Fatalf("the refused ask left %+v behind", got)
	}
}

// sleepingClaudeMeta is the meta of a sleeping Claude agent's block as sleepAgent leaves it: claude, the resume flag and
// session first in cmd:args (blockcontroller.ResumeArgs), then the launch flags, the folder it ran in. The args are []any,
// which is what a block read back from the DB holds (MetaMapType.GetStringList reads no other).
func sleepingClaudeMeta(folder string, args ...any) waveobj.MetaMapType {
	return waveobj.MetaMapType{
		waveobj.MetaKey_Cmd:           "claude",
		waveobj.MetaKey_CmdArgs:       args,
		waveobj.MetaKey_CmdCwd:        folder,
		waveobj.MetaKey_AgentSleeping: float64(5000),
	}
}

// the session, folder and model of a "Ask the whole session" call are what the block's meta says: the --resume value of
// its command line, its cmd:cwd (a ~ expanded the way the launch expands it) and the --model its args name, if any
func TestSideChatResumedTargetReadsTheBlocksMeta(t *testing.T) {
	proj := filepath.Join(t.TempDir(), "proj") // ExpandHomeDir cleans every path, so a folder is written the way the OS writes it
	expanded, err := wavebase.ExpandHomeDir("~/proj")
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name string
		meta waveobj.MetaMapType
		want sideChatResumedTarget
	}{
		{"session and folder, no model", sleepingClaudeMeta(proj, "--resume", "sess-1"), sideChatResumedTarget{Session: "sess-1", Dir: proj}},
		{"a model after the session", sleepingClaudeMeta(proj, "--resume", "sess-1", "--model", "opus", "--effort", "high"), sideChatResumedTarget{Session: "sess-1", Dir: proj, Model: "opus"}},
		{"a model written with =", sleepingClaudeMeta(proj, "--resume", "sess-1", "--model=claude-opus-4-8"), sideChatResumedTarget{Session: "sess-1", Dir: proj, Model: "claude-opus-4-8"}},
		{"the last --model wins, as a wake that pinned one writes it last", sleepingClaudeMeta(proj, "--resume", "sess-1", "--model", "opus", "--model", "claude-opus-4-8"), sideChatResumedTarget{Session: "sess-1", Dir: proj, Model: "claude-opus-4-8"}},
		{"a bare --model names none", sleepingClaudeMeta(proj, "--resume", "sess-1", "--model", "--effort", "high"), sideChatResumedTarget{Session: "sess-1", Dir: proj}},
		{"a transcript path is its session id", sleepingClaudeMeta(proj, "--resume", `C:\Users\u\.claude\projects\p\sess-9.jsonl`), sideChatResumedTarget{Session: "sess-9", Dir: proj}},
		{"a ~ folder is expanded", sleepingClaudeMeta("~/proj", "--resume", "sess-1"), sideChatResumedTarget{Session: "sess-1", Dir: expanded}},
		{"no folder runs where the launch ran", sleepingClaudeMeta("", "--resume", "sess-1"), sideChatResumedTarget{Session: "sess-1"}},
		{"an arg with a space does not hide the session", sleepingClaudeMeta(proj, "--resume", "sess-1", "--append-system-prompt", "be brief please"), sideChatResumedTarget{Session: "sess-1", Dir: proj}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := sideChatResumedTargetOf(tc.meta)
			if err != nil || got != tc.want {
				t.Fatalf("target = %+v, error %v, want %+v", got, err, tc.want)
			}
		})
	}
}

// a block that is no Claude agent, or whose command line names no session, has no session file to fork
func TestSideChatResumedTargetRefusesWhatCannotBeForked(t *testing.T) {
	for _, tc := range []struct {
		name string
		meta waveobj.MetaMapType
		want string
	}{
		{"a codex agent", waveobj.MetaMapType{waveobj.MetaKey_Cmd: "codex", waveobj.MetaKey_CmdArgs: []any{"resume", "sess-1"}}, "Claude agent"},
		{"a pi agent", waveobj.MetaMapType{waveobj.MetaKey_Cmd: "pi", waveobj.MetaKey_CmdArgs: []any{"--session", "sess-1"}}, "Claude agent"},
		{"a block that runs no command", waveobj.MetaMapType{}, "Claude agent"},
		{"claude with no args", waveobj.MetaMapType{waveobj.MetaKey_Cmd: "claude"}, "session"},
		{"claude on launch flags only", sleepingClaudeMeta("/code", "--model", "opus"), "session"},
		{"a bare --resume (claude's own picker)", sleepingClaudeMeta("/code", "--resume", "--model", "opus"), "session"},
		{"--continue names no session", sleepingClaudeMeta("/code", "--continue"), "session"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := sideChatResumedTargetOf(tc.meta)
			if err == nil || !strings.Contains(err.Error(), tc.want) || got != (sideChatResumedTarget{}) {
				t.Fatalf("target = %+v, error %v, want an error that names %q and no target", got, err, tc.want)
			}
		})
	}
}

// stubClaude replaces the headless claude call of the whole-session ask for the test, and answers what each call was given
type stubbedClaudeCall struct {
	cwd, prompt string
	opts        consult.CallOpts
}

func stubClaude(t *testing.T, run func(ctx context.Context, call stubbedClaudeCall) (string, consult.Usage, error)) <-chan stubbedClaudeCall {
	t.Helper()
	calls := make(chan stubbedClaudeCall, 8)
	swap(t, &sideChatRunClaude, func(ctx context.Context, cwd, prompt string, o consult.CallOpts, _ func(string)) (string, consult.Usage, error) {
		call := stubbedClaudeCall{cwd: cwd, prompt: prompt, opts: o}
		calls <- call
		return run(ctx, call)
	})
	return calls
}

// the refusals come before the ask is stored: a block that is no Claude agent, or has no session, or is not there
func TestSideChatResumedAskRefusesABlockThatCannotBeForked(t *testing.T) {
	store := useSideChatStore(t, filepath.Join(t.TempDir(), "sidechat.json"))
	useSideChats(t, newSideChats(store, nil))
	calls := stubClaude(t, func(context.Context, stubbedClaudeCall) (string, consult.Usage, error) {
		return "must not run", consult.Usage{}, nil
	})
	ws := &WshServer{}
	ctx := context.Background()

	for _, tc := range []struct {
		name  string
		block string
		want  string
	}{
		{"no Claude agent", insertSideChatBlock(t, "", waveobj.MetaMapType{waveobj.MetaKey_Cmd: "codex", waveobj.MetaKey_CmdArgs: []any{"resume", "sess-1"}}), "Claude agent"},
		{"no session", insertSideChatBlock(t, "", sleepingClaudeMeta("/code", "--model", "opus")), "session"},
		{"no such block", uuid.NewString(), "block"},
	} {
		th, err := ws.SideChatAskCommand(ctx, wshrpc.CommandSideChatAskData{BlockId: tc.block, Question: "q", Engine: wshrpc.SideChatEngine_Resumed})
		if err == nil || th != nil || !strings.Contains(err.Error(), tc.want) {
			t.Fatalf("%s: chat %+v, error %v, want a refusal that names %q", tc.name, th, err, tc.want)
		}
		if got := store.List(tc.block); len(got) != 0 {
			t.Fatalf("%s: the refused ask left %+v behind", tc.name, got)
		}
	}
	select {
	case call := <-calls:
		t.Fatalf("claude was called for a refused ask: %+v", call)
	default:
	}
}

// the whole-session ask of a sleeping agent: the chat's earlier sonnet answer stays, the new message is the resumed
// session's, appended to the same chat, run in the agent's folder on its account, with the fork-session flags and its model
func TestSideChatResumedAskIsAppendedToItsChatThroughAStubCall(t *testing.T) {
	store := useSideChatStore(t, filepath.Join(t.TempDir(), "sidechat.json"))
	folder := t.TempDir()
	meta := sleepingClaudeMeta(folder, "--resume", "sess-123", "--model", "opus", "--effort", "high")
	meta[blockcontroller.MetaKey_ClaudeAccount] = claudeaccount.DefaultPick
	block := insertSideChatBlock(t, "", meta)

	ended := make(chan wshrpc.SideChatUpdateData, 8)
	var published []wshrpc.SideChatUpdateData
	var pubMu sync.Mutex
	publish := func(u wshrpc.SideChatUpdateData) {
		pubMu.Lock()
		published = append(published, u)
		pubMu.Unlock()
		if u.State == wshrpc.SideChatState_Done || u.State == wshrpc.SideChatState_Failed {
			ended <- u
		}
	}
	useSideChats(t, newSideChats(store, publish))
	calls := stubClaude(t, func(_ context.Context, call stubbedClaudeCall) (string, consult.Usage, error) {
		call.opts.OnText("the whole ") // it streams
		return "  the whole session's answer  ", consult.Usage{TotalTokens: 41}, nil
	})

	// the chat the sleeping agent's first question started: sonnet answered it, asleep
	earlier := sideChatMsg("m1", "what did it change?")
	earlier.Model, earlier.Fallback, earlier.Answer = wshrpc.SideChatEngine_Sonnet, wshrpc.SideChatFallback_Asleep, "sonnet's answer from four thousand characters"
	chat, err := store.Start(block, true, "uuid-3", earlier)
	if err != nil {
		t.Fatal(err)
	}

	ws := &WshServer{}
	th, err := ws.SideChatAskCommand(context.Background(), wshrpc.CommandSideChatAskData{
		BlockId: block, ChatId: chat.Id, Question: "what did it change?", Quote: "the passage", Engine: wshrpc.SideChatEngine_Resumed,
		Turns: []string{"person: hi"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if th == nil || th.Id != chat.Id || len(th.Messages) != 2 {
		t.Fatalf("chat = %+v, want the same chat with the new message appended", th)
	}
	if m := th.Messages[1]; m.Model != wshrpc.SideChatEngine_Resumed || m.State != wshrpc.SideChatState_Queued || m.Fallback != "" || m.Question != "what did it change?" || m.Quote != "the passage" {
		t.Fatalf("new message = %+v, want the resumed session's, queued for a slot, with no fallback", m)
	}

	var call stubbedClaudeCall
	select {
	case call = <-calls:
	case <-time.After(10 * time.Second):
		t.Fatal("claude was never called")
	}
	if call.cwd != folder {
		t.Fatalf("cwd = %q, want the agent's folder %q", call.cwd, folder)
	}
	if want := sidechat.ResumedArgs("sess-123", "opus"); !reflect.DeepEqual(call.opts.ExtraArgs, want) {
		t.Fatalf("extra args = %q, want %q", call.opts.ExtraArgs, want)
	}
	if call.opts.Model != "" || len(call.opts.Tools) != 0 || call.opts.OnText == nil {
		t.Fatalf("opts = %+v, want the model in the args (not doubled), no tools and a reader of the streamed text", call.opts)
	}
	if keys := envKeys(call.opts.Env); keys != sideChatAccountVar+","+sideChatTokenVar {
		t.Fatalf("env keys = %q (%v), want the agent's account", keys, call.opts.Env)
	}
	earlierMsgs := th.Messages[:1]
	if want := sidechat.ForkPrompt(earlierMsgs, "the passage", "what did it change?"); call.prompt != want {
		t.Fatalf("prompt:\n%s\nwant the fork prompt:\n%s", call.prompt, want)
	}
	for _, want := range []string{"<system-reminder>", "<earlier>", "sonnet's answer from four thousand characters", "the passage"} {
		if !strings.Contains(call.prompt, want) {
			t.Fatalf("prompt lacks %q:\n%s", want, call.prompt)
		}
	}
	if strings.Contains(call.prompt, "person: hi") {
		t.Fatalf("the prompt carries Chat's turns, which the session file already holds:\n%s", call.prompt)
	}

	end := waitSideChatDone(t, ended)
	if end.State != wshrpc.SideChatState_Done || end.Answer != "the whole session's answer" || end.Model != wshrpc.SideChatEngine_Resumed || end.ChatId != chat.Id || end.Tokens != 41 {
		t.Fatalf("end event = %+v", end)
	}
	listed, err := ws.SideChatListCommand(context.Background(), wshrpc.CommandSideChatListData{BlockId: block})
	if err != nil {
		t.Fatal(err)
	}
	if len(listed) != 1 || listed[0].Id != chat.Id || len(listed[0].Messages) != 2 {
		t.Fatalf("chats = %+v, want the one chat with both exchanges", listed)
	}
	first, second := listed[0].Messages[0], listed[0].Messages[1]
	if first.Model != wshrpc.SideChatEngine_Sonnet || first.Fallback != wshrpc.SideChatFallback_Asleep || first.Answer != earlier.Answer {
		t.Fatalf("the earlier message changed: %+v", first)
	}
	if second.State != wshrpc.SideChatState_Done || second.Model != wshrpc.SideChatEngine_Resumed || second.Answer != "the whole session's answer" || second.Tokens != 41 || second.Error != "" {
		t.Fatalf("resumed message = %+v, want it done with the answer and the tokens", second)
	}
	pubMu.Lock()
	defer pubMu.Unlock()
	for _, u := range published {
		if u.Model != wshrpc.SideChatEngine_Resumed || u.ChatId != chat.Id {
			t.Fatalf("an update of the resumed message names engine %q, chat %q: %+v", u.Model, u.ChatId, u)
		}
	}
}

// an error from the call fails the message, with the error's text and the resumed engine; nothing falls back to sonnet
func TestSideChatResumedCallErrorFailsTheMessage(t *testing.T) {
	store := useSideChatStore(t, filepath.Join(t.TempDir(), "sidechat.json"))
	block := insertSideChatBlock(t, "", sleepingClaudeMeta(t.TempDir(), "--resume", "sess-123"))
	ended := make(chan wshrpc.SideChatUpdateData, 8)
	publish := func(u wshrpc.SideChatUpdateData) {
		if u.State == wshrpc.SideChatState_Done || u.State == wshrpc.SideChatState_Failed {
			ended <- u
		}
	}
	useSideChats(t, newSideChats(store, publish))
	stubClaude(t, func(context.Context, stubbedClaudeCall) (string, consult.Usage, error) {
		return "", consult.Usage{}, errors.New("No conversation found with session ID: sess-123")
	})

	th, err := (&WshServer{}).SideChatAskCommand(context.Background(), wshrpc.CommandSideChatAskData{BlockId: block, Question: "q", Engine: wshrpc.SideChatEngine_Resumed})
	if err != nil {
		t.Fatal(err)
	}
	end := waitSideChatDone(t, ended)
	if end.State != wshrpc.SideChatState_Failed || !strings.Contains(end.Error, "No conversation found") || end.Model != wshrpc.SideChatEngine_Resumed {
		t.Fatalf("end event = %+v, want it failed with the call's error, the resumed engine's", end)
	}
	got, _ := store.Chat(th.Id)
	if m := got.Messages[0]; m.State != wshrpc.SideChatState_Failed || m.Model != wshrpc.SideChatEngine_Resumed || m.Fallback != "" {
		t.Fatalf("message = %+v, want it failed, not handed to sonnet", m)
	}
}

// the runner reads the block again when it runs, after its wait for a slot: an agent that was woken and slept again on
// another session in between is forked on that one
func TestSideChatResumedRunnerReadsTheBlockWhenItRuns(t *testing.T) {
	root := t.TempDir()
	one, two := filepath.Join(root, "one"), filepath.Join(root, "two")
	block := insertSideChatBlock(t, "", sleepingClaudeMeta(one, "--resume", "sess-A"))
	calls := stubClaude(t, func(context.Context, stubbedClaudeCall) (string, consult.Usage, error) {
		return "answer", consult.Usage{TotalTokens: 3}, nil
	})
	ctx := context.Background()

	text, tokens, err := sideChatResumed(ctx, block, "the prompt", nil, func(string) {})
	if err != nil || text != "answer" || tokens != 3 {
		t.Fatalf("answer %q, tokens %d, error %v", text, tokens, err)
	}
	if call := <-calls; call.cwd != one || !slices.Contains(call.opts.ExtraArgs, "sess-A") || call.prompt != "the prompt" {
		t.Fatalf("first call = %+v", call)
	}

	update := waveobj.MetaMapType{waveobj.MetaKey_CmdArgs: []any{"--resume", "sess-B"}, waveobj.MetaKey_CmdCwd: two}
	if _, err := wstore.UpdateObjectMeta(ctx, waveobj.MakeORef(waveobj.OType_Block, block), update, false); err != nil {
		t.Fatal(err)
	}
	if _, _, err := sideChatResumed(ctx, block, "again", nil, nil); err != nil {
		t.Fatal(err)
	}
	if call := <-calls; call.cwd != two || !slices.Contains(call.opts.ExtraArgs, "sess-B") || slices.Contains(call.opts.ExtraArgs, "sess-A") {
		t.Fatalf("second call = %+v, want the block as it is now", call)
	}

	// a block that lost its session by then is an error and no call
	if _, err := wstore.UpdateObjectMeta(ctx, waveobj.MakeORef(waveobj.OType_Block, block), waveobj.MetaMapType{waveobj.MetaKey_CmdArgs: []any{}}, false); err != nil {
		t.Fatal(err)
	}
	if _, _, err := sideChatResumed(ctx, block, "third", nil, nil); err == nil || !strings.Contains(err.Error(), "session") {
		t.Fatalf("error = %v, want one that names the session", err)
	}
	select {
	case call := <-calls:
		t.Fatalf("claude was called for a block with no session: %+v", call)
	default:
	}
}
