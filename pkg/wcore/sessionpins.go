// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wcore

import (
	"context"
	"fmt"
	"log"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// Closing an agent unpins its session. The pins live on the workspace (`session:pins`, session id -> when it was
// pinned; frontend/app/view/agents/pinmodel.ts), keyed by the session's id, so without this a closed agent's pin stayed
// behind and came back on a resume the person had long forgotten pinning. Sleeping keeps the pin: a sleeping agent keeps
// its block. Both ways an agent block goes call here: DeleteBlock (its × or the last block of a tab) and DeleteTab.
// The same write also drops every pin no stored block runs any more (one left by a close before this rule), so the
// pins settle to the live ones.

// liveTranscriptPaths is the transcript path of every stored block, as a var so a test can fail it.
var liveTranscriptPaths = wstore.GetBlockTranscriptPaths

// sessionIdOfTranscript is the session id an agent's pin is filed under: its transcript's file stem, as the app's
// sessionIdFromTranscript (frontend/app/view/agents/launch.ts) takes it. "" when there is no transcript.
func sessionIdOfTranscript(path string) string {
	base := path[strings.LastIndexAny(path, `/\`)+1:]
	return strings.TrimSuffix(base, ".jsonl")
}

// blockSessionId is the session id of the agent block runs, "" for a block that runs no agent session.
func blockSessionId(block *waveobj.Block) string {
	if block == nil {
		return ""
	}
	return sessionIdOfTranscript(block.Meta.GetString(waveobj.MetaKey_AgentTranscriptPath, ""))
}

// settleSessionPins drops from a workspace's meta, in place, the pins of the closing sessions and every pin whose
// session no stored block runs, and reports whether it changed anything. When the blocks cannot be read, only the
// closing sessions' pins go. The pins are written whole by the app, so they decode as a JSON object.
func settleSessionPins(ctx context.Context, meta waveobj.MetaMapType, closing ...string) bool {
	pins, ok := meta[waveobj.MetaKey_SessionPins].(map[string]any)
	if !ok || len(pins) == 0 {
		return false
	}
	drop := map[string]bool{}
	for _, id := range closing {
		if id != "" {
			drop[id] = true
		}
	}
	if paths, err := liveTranscriptPaths(ctx); err != nil {
		log.Printf("reading the sessions blocks run, to settle the pins: %v", err)
	} else {
		live := map[string]bool{}
		for _, p := range paths {
			live[sessionIdOfTranscript(p)] = true
		}
		for id := range pins {
			if !live[id] {
				drop[id] = true
			}
		}
	}
	next := make(map[string]any, len(pins))
	for k, v := range pins {
		if !drop[k] {
			next[k] = v
		}
	}
	if len(next) == len(pins) {
		return false
	}
	if len(next) == 0 {
		delete(meta, waveobj.MetaKey_SessionPins)
	} else {
		meta[waveobj.MetaKey_SessionPins] = next
	}
	return true
}

// unpinClosedBlock settles the pins of the workspace of the tab block sits in, as the block closes: its own session's
// pin goes. A block that runs no session, or sits outside a tab, leaves the pins alone.
func unpinClosedBlock(ctx context.Context, block *waveobj.Block) error {
	sessionId := blockSessionId(block)
	parent := waveobj.ParseORefNoErr(block.ParentORef)
	if sessionId == "" || parent == nil || parent.OType != waveobj.OType_Tab {
		return nil
	}
	wsId, err := wstore.DBFindWorkspaceForTabId(ctx, parent.OID)
	if err != nil || wsId == "" {
		return err
	}
	ws, err := wstore.DBGet[*waveobj.Workspace](ctx, wsId)
	if err != nil || ws == nil {
		return err
	}
	if !settleSessionPins(ctx, ws.Meta, sessionId) {
		return nil
	}
	if err := wstore.DBUpdate(ctx, ws); err != nil {
		return fmt.Errorf("unpinning session %s: %w", sessionId, err)
	}
	return nil
}

// unpinClosingTab settles, in ws (in memory), the pins as tab's blocks close. DeleteTab writes ws back whole after
// its blocks are deleted, so the pins must leave its copy too, not only the store's.
func unpinClosingTab(ctx context.Context, ws *waveobj.Workspace, tab *waveobj.Tab) {
	var ids []string
	for _, blockId := range tab.BlockIds {
		block, _ := wstore.DBGet[*waveobj.Block](ctx, blockId)
		if id := blockSessionId(block); id != "" {
			ids = append(ids, id)
		}
	}
	if len(ids) > 0 {
		settleSessionPins(ctx, ws.Meta, ids...)
	}
}
