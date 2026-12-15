// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"log"
	"path/filepath"
	"strings"
	"sync"

	"github.com/wavetermdev/waveterm/pkg/blockcontroller"
	"github.com/wavetermdev/waveterm/pkg/claudeaccount"
	"github.com/wavetermdev/waveterm/pkg/sidechat"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// The side chat on Chat's right rail (spec 2026-12-08-ask-in-side-chat-design): pkg/sidechat owns the prompt, the thread
// store and the runner; this file is its wavesrv half: the two rpc commands, the agent's own Claude account for the
// call, and the clean-up of the threads of closed agents. The commands are Ask, List and End (the mod's hand-back of a
// fork's answer; its body comes with the chats' own work).

// the threads, one per agent block, in the data dir for wavesrv's life: a restart keeps them. A file that cannot be read
// is logged and the store starts empty, so a broken file does not stop the side chat. A var so tests give the store a
// file of their own.
var sideChatStore = sync.OnceValue(func() *sidechat.Store {
	store, err := sidechat.OpenStore(filepath.Join(wavebase.GetWaveDataDir(), "sidechat.json"))
	if err != nil {
		log.Printf("sidechat: %v\n", err)
	}
	return store
})

// the questions' runner: sonnet with no tools, at most sidechat.Parallel at once, each update published to the frontend.
// A var so tests run the turns on a stub.
var sideChats = sync.OnceValue(func() *sidechat.Chats {
	return sidechat.NewChats(sideChatStore(), sidechat.RunSonnet, sidechat.Timeout, publishSideChatUpdate)
})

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

// SideChatAskCommand puts a question about a passage in an agent block's thread and answers the thread at once, with the
// question queued: the answer streams through Event_SideChatUpdate. Nothing is sent to the agent.
func (ws *WshServer) SideChatAskCommand(ctx context.Context, data wshrpc.CommandSideChatAskData) (*wshrpc.SideChatThread, error) {
	if data.BlockId == "" {
		return nil, errors.New("side chat needs the agent's block id")
	}
	if strings.TrimSpace(data.Question) == "" {
		return nil, errors.New("side chat needs a question")
	}
	env := sideChatEnv(ctx, data.BlockId)
	pruneSideChats(ctx, sideChatStore())
	thread, err := sideChats().Ask(data.BlockId, data.Quote, data.Question, data.Turns, env)
	if err != nil {
		return nil, err
	}
	thread.Id = data.BlockId // the block's one thread is one chat, named as List names it
	return &thread, nil
}

// SideChatListCommand answers an agent block's chats, newest first. Until the store keeps several chats per block it holds
// the block's one thread, which comes back as a list of one chat whose id is the block's. A block with no questions has
// an empty list, never nil and not an error.
func (ws *WshServer) SideChatListCommand(ctx context.Context, data wshrpc.CommandSideChatListData) ([]wshrpc.SideChatThread, error) {
	if data.BlockId == "" {
		return nil, errors.New("side chat needs the agent's block id")
	}
	store := sideChatStore()
	pruneSideChats(ctx, store)
	thread, ok := store.Get(data.BlockId)
	if !ok {
		return []wshrpc.SideChatThread{}, nil
	}
	thread.Id = data.BlockId
	return []wshrpc.SideChatThread{thread}, nil
}

// SideChatEndCommand is the arc mod handing back a fork's answer. It has no body until the chats keep forks.
func (ws *WshServer) SideChatEndCommand(ctx context.Context, data wshrpc.CommandSideChatEndData) error {
	return errors.New("side chat: the fork hand-back is not built yet")
}

// pruneSideChats drops the threads of agents that are closed. It is housekeeping, so it never fails a command: a block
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
		log.Printf("sidechat: could not tell which agents are closed, kept every thread: %v\n", dbErr)
	}
	if err != nil {
		log.Printf("sidechat: pruning the threads of closed agents: %v\n", err)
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
