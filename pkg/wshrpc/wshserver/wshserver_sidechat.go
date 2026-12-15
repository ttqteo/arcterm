// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"log"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentctl"
	"github.com/wavetermdev/waveterm/pkg/agentobserve"
	"github.com/wavetermdev/waveterm/pkg/blockcontroller"
	"github.com/wavetermdev/waveterm/pkg/claudeaccount"
	"github.com/wavetermdev/waveterm/pkg/consult"
	"github.com/wavetermdev/waveterm/pkg/sidechat"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// The side chat on Chat's right rail (specs 2026-12-08-ask-in-side-chat-design and 2026-12-15-btw-side-chat-design):
// pkg/sidechat owns the prompts, the chat store and who answers; this file is its wavesrv half: the three rpc commands
// (Ask, List, and End, the arc mod's hand-back of a fork's answer), the session's mod stream the fork is sent over, the
// headless fork of a sleeping agent's session file that "Ask the whole session" runs (no wake), the agent's own Claude
// account for a call, and the clean-up of the chats of closed agents.

// the chats, several per agent block, in the data dir for wavesrv's life: a restart keeps them. A file that cannot be read
// is logged and the store starts empty, so a broken file does not stop the side chat. A var so tests give the store a
// file of their own.
var sideChatStore = sync.OnceValue(func() *sidechat.Store {
	store, err := sidechat.OpenStore(filepath.Join(wavebase.GetWaveDataDir(), "sidechat.json"))
	if err != nil {
		log.Printf("sidechat: %v\n", err)
	}
	return store
})

// agentctlForker is the live session's fork: the arc mod's control stream (pkg/agentctl). A side question goes as a
// message with SideKey and SidePrompt, which is no prompt (agentctl.Msg), so the sleep loop is not told the agent was used.
type agentctlForker struct{}

func (agentctlForker) Has(blockID string) bool { return agentctl.Has(blockID) }

func (agentctlForker) Send(blockID, key, prompt string) bool {
	return agentctl.Send(blockID, agentctl.Msg{SideKey: key, SidePrompt: prompt})
}

// sideChatAsleep says whether a block's agent sleeps, which is the reason sonnet answers a block that has no mod stream.
// A var so tests need no block in the DB.
var sideChatAsleep = func(blockID string) bool {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	return blockAsleep(ctx, blockID)
}

// the questions' answerers: the block's fork where it has a mod stream, else sonnet with no tools, and for "Ask the whole
// session" the headless fork of a sleeping agent's session file (sideChatResumed); at most sidechat.Parallel sonnet and
// resumed calls at once, each update published to the frontend. A var so tests run the turns on a stub.
var sideChats = sync.OnceValue(func() *sidechat.Chats {
	return newSideChats(sideChatStore(), publishSideChatUpdate)
})

// newSideChats is the production answerers over store, publishing to publish (nil for nowhere). The tests build theirs
// through it, so the wiring they exercise is the production one.
func newSideChats(store *sidechat.Store, publish func(wshrpc.SideChatUpdateData)) *sidechat.Chats {
	chats := sidechat.NewChats(store, sidechat.RunSonnet, sidechat.Timeout, publish, agentctlForker{},
		func(blockID string) bool { return sideChatAsleep(blockID) })
	chats.Resumed = sideChatResumed
	return chats
}

func publishSideChatUpdate(u wshrpc.SideChatUpdateData) {
	wps.Broker.Publish(wps.WaveEvent{Event: wps.Event_SideChatUpdate, Data: u})
}

// the lookups of a launch's account (blockcontroller's makeSwapToken calls the same two), as vars so tests need no
// stored token
var (
	sideChatPickedEnv  = claudeaccount.PickedLaunchEnv
	sideChatProjectEnv = claudeaccount.ProjectLaunchEnv
	// sideChatBlockExists reports whether the store still holds a block.
	sideChatBlockExists = func(ctx context.Context, blockID string) (bool, error) {
		return wstore.DBExistsORef(ctx, waveobj.MakeORef(waveobj.OType_Block, blockID))
	}
)

// the dispatcher finds a command by name through reflection (pkg/wshutil/wshadapter.go), so a signature that drifts from
// the interface would only answer "command not implemented" at run time: this makes it a build error
var _ wshrpc.SideChatCommands = (*WshServer)(nil)

// SideChatAskCommand puts a question in a chat of an agent block (a new chat when data.ChatId is empty) and answers that
// chat at once, with the question queued, or answering when the block's fork has it: the answer arrives through
// Event_SideChatUpdate. Nothing is sent to the agent as a prompt: its mod, when it has one, is sent the question to fork.
func (ws *WshServer) SideChatAskCommand(ctx context.Context, data wshrpc.CommandSideChatAskData) (*wshrpc.SideChatThread, error) {
	if data.BlockId == "" {
		return nil, errors.New("side chat needs the agent's block id")
	}
	if strings.TrimSpace(data.Question) == "" {
		return nil, errors.New("side chat needs a question")
	}
	if data.Engine == wshrpc.SideChatEngine_Resumed {
		// refused here, before anything is stored: a block with no session file has nothing for the fork to read
		if _, err := sideChatResumedTargetOfBlock(ctx, data.BlockId); err != nil {
			return nil, err
		}
	}
	env := sideChatEnv(ctx, data.BlockId)
	pruneSideChats(ctx, sideChatStore())
	thread, err := sideChats().Ask(data, env)
	if err != nil {
		return nil, err
	}
	return &thread, nil
}

// SideChatListCommand answers an agent block's chats, newest first by when each started. A block with no questions has an
// empty list, never nil and not an error.
func (ws *WshServer) SideChatListCommand(ctx context.Context, data wshrpc.CommandSideChatListData) ([]wshrpc.SideChatThread, error) {
	if data.BlockId == "" {
		return nil, errors.New("side chat needs the agent's block id")
	}
	store := sideChatStore()
	pruneSideChats(ctx, store)
	return store.List(data.BlockId), nil
}

// SideChatEndCommand is the arc mod handing back a fork's answer (`wsh sidechat end`): the side question Key of the block
// ends with Text, or, when the fork gave none, Error, which makes sonnet answer the same message. A key nothing waits for,
// or another block's, is an error.
func (ws *WshServer) SideChatEndCommand(ctx context.Context, data wshrpc.CommandSideChatEndData) error {
	if data.BlockId == "" {
		return errors.New("side chat needs the agent's block id")
	}
	if data.Key == "" {
		return errors.New("side chat needs the key of the question it ends")
	}
	return sideChats().End(data.BlockId, data.Key, data.Text, data.Error, data.Tokens)
}

// sideChatRunClaude is the headless claude call of "Ask the whole session". A var so tests stub the call.
var sideChatRunClaude = consult.RunClaude

// sideChatResumedTarget is what a sleeping agent's block says about its session: the session to fork, the folder claude
// finds it from (a session lives under the folder its agent ran in, so a resume from another folder finds nothing), and
// the model the agent runs on ("" when its args name none).
type sideChatResumedTarget struct {
	Session, Dir, Model string
}

// sideChatResumedTargetOfBlock reads blockID's meta for sideChatResumedTargetOf.
func sideChatResumedTargetOfBlock(ctx context.Context, blockID string) (sideChatResumedTarget, error) {
	meta, err := readBlockMeta(ctx, blockID)
	if err != nil {
		return sideChatResumedTarget{}, err
	}
	return sideChatResumedTargetOf(meta)
}

// sideChatResumedTargetOf reads the session, folder and model of a block that runs a Claude agent. The session is the
// `--resume` value of the block's command line (sleepAgent writes it first in cmd:args, and agentobserve.SessionRef reads
// one from a command line, a transcript path as its id), the folder its cmd:cwd with a ~ expanded the way its launch
// expands it, and the model the --model its args name. A block that is no Claude agent, or whose command line names no
// session (a bare --resume is claude's own picker, and --continue names none), has nothing to fork and is an error.
func sideChatResumedTargetOf(meta waveobj.MetaMapType) (sideChatResumedTarget, error) {
	if cmd := meta.GetString(waveobj.MetaKey_Cmd, ""); cmd != "claude" {
		what := "no command"
		if cmd != "" {
			what = fmt.Sprintf("%q", cmd)
		}
		return sideChatResumedTarget{}, fmt.Errorf("side chat: asking the whole session needs a Claude agent, and this block runs %s", what)
	}
	args := meta.GetStringList(waveobj.MetaKey_CmdArgs)
	session := agentobserve.SessionRef(sideChatCommandLine("claude", args))
	if session == "" {
		return sideChatResumedTarget{}, errors.New("side chat: this Claude agent's command line names no session to resume, so there is no session file to ask")
	}
	dir := meta.GetString(waveobj.MetaKey_CmdCwd, "")
	if dir != "" {
		expanded, err := wavebase.ExpandHomeDir(dir)
		if err != nil {
			return sideChatResumedTarget{}, fmt.Errorf("side chat: the agent's folder %q: %w", dir, err)
		}
		dir = expanded
	}
	return sideChatResumedTarget{Session: session, Dir: dir, Model: sideChatModelArg(args)}, nil
}

// sideChatCommandLine is the command line agentobserve reads sessions from, written from a binary and its args: an arg
// with a space in it is quoted, as cmdTokens takes one.
func sideChatCommandLine(bin string, args []string) string {
	parts := make([]string, 0, len(args)+1)
	parts = append(parts, bin)
	for _, a := range args {
		if strings.ContainsAny(a, " \t") {
			a = `"` + a + `"`
		}
		parts = append(parts, a)
	}
	return strings.Join(parts, " ")
}

// sideChatModelArg is the model a claude command line's args name: the last `--model x` or `--model=x`, since a wake that
// pinned the model writes its own last (blockcontroller.WithModelArg). A bare --model, with no value or another flag after
// it, names none.
func sideChatModelArg(args []string) string {
	model := ""
	for i := 0; i < len(args); i++ {
		switch a := args[i]; {
		case a == "--model":
			if i+1 < len(args) && !strings.HasPrefix(args[i+1], "-") {
				model = args[i+1]
				i++
			}
		case strings.HasPrefix(a, "--model="):
			model = strings.TrimPrefix(a, "--model=")
		}
	}
	return model
}

// sideChatResumed is the "Ask the whole session" call (sidechat.Chats.Resumed): one headless fork of the sleeping agent's
// own session file, in the folder the agent ran in, on the ask's env (the agent's Claude account) and the agent's model, no
// tools and no wake. It reads the block again when it runs, after the turn's wait for a slot, so it forks the session the
// block names then. onText gets the fork's text as it arrives, so the answer streams. The ctx carries the turn's timeout.
func sideChatResumed(ctx context.Context, blockID, prompt string, env []string, onText func(string)) (string, int, error) {
	target, err := sideChatResumedTargetOfBlock(ctx, blockID)
	if err != nil {
		return "", 0, err
	}
	// the model rides in ResumedArgs, not in CallOpts.Model, so it is on the command line once
	text, usage, err := sideChatRunClaude(ctx, target.Dir, prompt, consult.CallOpts{
		Env:       env,
		OnText:    onText,
		ExtraArgs: sidechat.ResumedArgs(target.Session, target.Model),
	}, nil)
	return text, usage.TotalTokens, err
}

// pruneSideChats drops the chats of agents that are closed. It is housekeeping, so it never fails a command: a block
// the DB cannot say anything about counts as live, and a write error is only logged.
func pruneSideChats(ctx context.Context, store *sidechat.Store) {
	var dbErr error
	err := store.Prune(func(blockID string) bool {
		exists, err := sideChatBlockExists(ctx, blockID)
		if err != nil {
			dbErr = err
			return true
		}
		return exists
	})
	if dbErr != nil {
		log.Printf("sidechat: could not tell which agents are closed, kept every chat: %v\n", dbErr)
	}
	if err != nil {
		log.Printf("sidechat: pruning the chats of closed agents: %v\n", err)
	}
}

// sideChatEnv is the env of an ask about blockID's agent: the Claude account the agent runs on, so the question's cost
// lands on the clock the person watches on that agent. nil when the block, or any account for it, is not found, and the
// call then runs on the active account.
func sideChatEnv(ctx context.Context, blockID string) []string {
	block, err := wstore.DBGet[*waveobj.Block](ctx, blockID)
	if err != nil || block == nil {
		if err != nil {
			log.Printf("sidechat: reading block %s for its account: %v\n", blockID, err)
		}
		return nil
	}
	project := ""
	if tabID, err := wstore.DBFindTabForBlockId(ctx, blockID); err == nil && tabID != "" {
		if tab, err := wstore.DBGet[*waveobj.Tab](ctx, tabID); err == nil && tab != nil {
			project = tab.Meta.GetString(waveobj.MetaKey_SessionProject, "")
		}
	}
	cwd := block.Meta.GetString(waveobj.MetaKey_CmdCwd, "")
	return sideChatEnvFrom(block.Meta, project, cwd, wconfig.GetWatcher().GetFullConfig().Projects, wavebase.GetHomeDir())
}

// sideChatEnvFrom is the choice of account behind sideChatEnv, in the order blockcontroller's makeSwapToken uses for the
// agent's own launch: the account picked for the block in the New dialog, else the account of the project (the tab's
// launch-time project, else the project holding the block's folder), else none.
//
// The call is always `claude`, whatever the agent is. A Claude agent therefore gets the account it runs on; a codex or
// pi agent gets its project's Claude account when the project names one, and otherwise the call runs on the active
// account, as chatjudge and chatsuggest do. In that last case the question's cost does not land on "this agent's"
// clock, because the agent has no Claude clock; it lands on the active account's.
func sideChatEnvFrom(meta waveobj.MetaMapType, project, cwd string, projects map[string]wconfig.ProjectKeywords, home string) []string {
	env := sideChatPickedEnv(meta.GetString(blockcontroller.MetaKey_ClaudeAccount, ""))
	if env == nil {
		env = sideChatProjectEnv(project, cwd, projects, home)
	}
	return claudeaccount.EnvList(env)
}
