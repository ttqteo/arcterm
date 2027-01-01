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
// its block. Every way an agent block goes calls here through DeleteBlock, which DeleteTab runs on each of its blocks.
// The same write also drops every pin no stored block runs any more (one left by a close before this rule), so the
// pins settle to the live ones.

// liveTranscriptPaths is the transcript path of every stored block, as a var so a test can fail it.
var liveTranscriptPaths = wstore.GetBlockTranscriptPaths

// SessionIdOfTranscript is the session id an agent's pin and its later mark are filed under: its transcript's file stem,
// as the app's sessionIdFromTranscript (frontend/app/view/agents/launch.ts) takes it. "" when there is no transcript.
func SessionIdOfTranscript(path string) string {
	base := path[strings.LastIndexAny(path, `/\`)+1:]
	return strings.TrimSuffix(base, ".jsonl")
}

// blockSessionId is the session id of the agent block runs, "" for a block that runs no agent session.
func blockSessionId(block *waveobj.Block) string {
	if block == nil {
		return ""
	}
	return SessionIdOfTranscript(block.Meta.GetString(waveobj.MetaKey_AgentTranscriptPath, ""))
}

// endedSessionPins is which of a workspace's pins go as the closing session does: its own, and every pin whose session
// no stored block runs. When the blocks cannot be read, only the closing session's pin goes. The pins are written whole
// by the app, so they decode as a JSON object. It reads every stored block: call it outside the write's transaction.
func endedSessionPins(ctx context.Context, meta waveobj.MetaMapType, closing string) map[string]bool {
	drop := map[string]bool{}
	pins, _ := meta[waveobj.MetaKey_SessionPins].(map[string]any)
	if len(pins) == 0 {
		return drop
	}
	if _, pinned := pins[closing]; pinned {
		drop[closing] = true
	}
	if paths, err := liveTranscriptPaths(ctx); err != nil {
		log.Printf("reading the sessions blocks run, to settle the pins: %v", err)
	} else {
		live := map[string]bool{}
		for _, p := range paths {
			live[SessionIdOfTranscript(p)] = true
		}
		for id := range pins {
			if !live[id] {
				drop[id] = true
			}
		}
	}
	return drop
}

// dropSessionPins takes the pins in drop off a workspace's meta, in place.
func dropSessionPins(meta waveobj.MetaMapType, drop map[string]bool) {
	pins, _ := meta[waveobj.MetaKey_SessionPins].(map[string]any)
	next := make(map[string]any, len(pins))
	for k, v := range pins {
		if !drop[k] {
			next[k] = v
		}
	}
	if len(next) == 0 {
		delete(meta, waveobj.MetaKey_SessionPins)
	} else {
		meta[waveobj.MetaKey_SessionPins] = next
	}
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
	drop := endedSessionPins(ctx, ws.Meta, sessionId)
	if len(drop) == 0 {
		return nil
	}
	if err := wstore.DBUpdateFn(ctx, wsId, func(ws *waveobj.Workspace) { dropSessionPins(ws.Meta, drop) }); err != nil {
		return fmt.Errorf("unpinning session %s: %w", sessionId, err)
	}
	return nil
}
