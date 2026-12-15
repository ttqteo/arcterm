// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/wavetermdev/waveterm/pkg/blockcontroller"
	"github.com/wavetermdev/waveterm/pkg/claudeaccount"
	"github.com/wavetermdev/waveterm/pkg/sidechat"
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
	if _, ok := store.Get("b1"); ok {
		t.Fatal("a refused ask left a thread behind")
	}
	if got, err := ws.SideChatListCommand(ctx, wshrpc.CommandSideChatListData{}); err == nil || !strings.Contains(err.Error(), "block id") || got != nil {
		t.Fatalf("a list with no block id: chats %v, error %v, want an error that names the block id", got, err)
	}
}

// the persistence half of the feature, which the scenario cannot show: a store opened from a file an earlier wavesrv wrote
// answers its thread through the command, as a list of one chat whose id is the block's
func TestSideChatListAnswersTheThreadAStoreOpenedFromAFileHolds(t *testing.T) {
	path := filepath.Join(t.TempDir(), "sidechat.json")
	block := insertSideChatBlock(t, "", waveobj.MetaMapType{})
	earlier, err := sidechat.OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := earlier.Append(block, sideChatMsg("m1", "why did it choose that?")); err != nil {
		t.Fatal(err)
	}
	if _, err := earlier.Append(block, sideChatMsg("m2", "and the second one?")); err != nil {
		t.Fatal(err)
	}

	useSideChatStore(t, path) // a fresh store over the existing file, as after a restart
	chats, err := (&WshServer{}).SideChatListCommand(context.Background(), wshrpc.CommandSideChatListData{BlockId: block})
	if err != nil {
		t.Fatal(err)
	}
	if len(chats) != 1 {
		t.Fatalf("chats = %+v, want the one thread the file holds as one chat", chats)
	}
	th := chats[0]
	if th.BlockId != block || th.Id != block || len(th.Messages) != 2 {
		t.Fatalf("chat = %+v, want id and block %s and the two messages the file holds", th, block)
	}
	if m := th.Messages[0]; m.Id != "m1" || m.Question != "why did it choose that?" || m.Answer != "an answer" || m.State != wshrpc.SideChatState_Done {
		t.Fatalf("first message = %+v", m)
	}
	if th.Messages[1].Id != "m2" || th.Ts != 100 {
		t.Fatalf("second message / ts = %+v / %d", th.Messages[1], th.Ts)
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

// the hand-back of a fork's answer has no body until the chats keep forks (the next task): it says so rather than
// dropping the answer on the floor
func TestSideChatEndIsNotBuiltYet(t *testing.T) {
	err := (&WshServer{}).SideChatEndCommand(context.Background(), wshrpc.CommandSideChatEndData{BlockId: "b1", Key: "m1", Text: "an answer"})
	if err == nil || !strings.Contains(err.Error(), "not built yet") {
		t.Fatalf("end error = %v, want one that says the hand-back is not built yet", err)
	}
}

// a thread whose block is gone is dropped, from the store and from its file; a live block's stays
func TestSideChatPrunesTheThreadsOfClosedBlocks(t *testing.T) {
	path := filepath.Join(t.TempDir(), "sidechat.json")
	store := useSideChatStore(t, path)
	live, gone := insertSideChatBlock(t, "", waveobj.MetaMapType{}), uuid.NewString()
	for _, id := range []string{live, gone} {
		if _, err := store.Append(id, sideChatMsg("m-"+id[:4], "q")); err != nil {
			t.Fatal(err)
		}
	}

	chats, err := (&WshServer{}).SideChatListCommand(context.Background(), wshrpc.CommandSideChatListData{BlockId: gone})
	if err != nil || len(chats) != 0 {
		t.Fatalf("the closed block's chats = %+v, %v, want them dropped", chats, err)
	}
	if _, ok := store.Get(gone); ok {
		t.Fatal("the closed block's thread is still in the store")
	}
	if _, ok := store.Get(live); !ok {
		t.Fatal("the live block's thread was dropped")
	}
	reopened, err := sidechat.OpenStore(path)
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := reopened.Get(gone); ok {
		t.Fatal("the closed block's thread is still in the file")
	}
	if _, ok := reopened.Get(live); !ok {
		t.Fatal("the live block's thread is not in the file")
	}
}

// a DB that cannot say whether a block is there prunes nothing: a live agent's thread is worth more than the clean-up
func TestSideChatPruneKeepsEveryThreadWhenTheDBFails(t *testing.T) {
	store := useSideChatStore(t, filepath.Join(t.TempDir(), "sidechat.json"))
	id := uuid.NewString()
	if _, err := store.Append(id, sideChatMsg("m1", "q")); err != nil {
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

	envs := make(chan []string, 1)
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
	chats := sidechat.NewChats(store, run, time.Minute, publish)
	old := sideChats
	sideChats = func() *sidechat.Chats { return chats }
	t.Cleanup(func() { sideChats = old })

	ws := &WshServer{}
	th, err := ws.SideChatAskCommand(context.Background(), wshrpc.CommandSideChatAskData{
		BlockId: block, Quote: "the passage", Question: "  why that one?  ", Turns: []string{"user: hi", "agent: hello"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if th == nil || th.BlockId != block || len(th.Messages) != 1 {
		t.Fatalf("thread = %+v, want one message for block %s", th, block)
	}
	if m := th.Messages[0]; m.Question != "why that one?" || m.Quote != "the passage" || m.State != wshrpc.SideChatState_Queued {
		t.Fatalf("message = %+v, want the trimmed question, the passage and state queued", m)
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
	if len(got.Messages) != 1 || got.Messages[0].State != wshrpc.SideChatState_Done || got.Messages[0].Answer != "an answer about it" || got.Messages[0].Tokens != 7 {
		t.Fatalf("chat after the answer = %+v", got)
	}
}
