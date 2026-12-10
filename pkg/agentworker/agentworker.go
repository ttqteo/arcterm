// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package agentworker holds the pure decisions of agent workers: an agent another agent started with
// `wsh agents start` (spec docs/superpowers/specs/2026-12-05-kael-sync-agent-workers-design.md). The side effects
// (the roster, wake, sleep, tab create and delete) live in pkg/wshrpc/wshserver behind seams; this package imports
// only the standard library, waveobj, wshrpc and memgate (itself standard library only, for the one GB spelling), so
// wshserver, jarvis and agentsleep may all import it.
package agentworker

import (
	"fmt"
	"time"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

const (
	// WorkerIdle is how long a worker with nothing owed idles before it is put to sleep (its prompt-cache lifetime),
	// whatever the person's "Sleep idle agents" setting says: it is the spec's answer to a worker's RAM.
	WorkerIdle = 5 * time.Minute
	// CloseAfter is how long a worker sleeps after its notice was delivered, with no message since, before its tab
	// is closed.
	CloseAfter = time.Hour
	// BurstWindow is how far back the starts of one parent count as Earlier for the Token burn gate: a start made
	// within it of a new one is part of the same burst.
	BurstWindow = 10 * time.Second
	// DefaultWorkerBytes is the free RAM a start needs when no learned figure of what a claude session costs is
	// known (1 GiB).
	DefaultWorkerBytes uint64 = 1 << 30
)

// the two permission modes `wsh agents start --permission-mode` takes. arcterm knows only the skip flag
// (--dangerously-skip-permissions), so a mode is that flag on or off; ask is the stricter.
const (
	PermSkip = "skip" // the worker runs with --dangerously-skip-permissions
	PermAsk  = "ask"  // the worker asks before it acts
)

// ParentOf returns the tab id of the agent that started the worker whose tab meta is tabMeta, "" for a tab no
// `wsh agents start` made.
func ParentOf(tabMeta waveobj.MetaMapType) string {
	return tabMeta.GetString(waveobj.MetaKey_AgentParentTab, "")
}

// StricterOrEqual says a worker may run in mode asked when its parent runs in mode parent: a worker never has more
// permission than the agent that started it, so skip allows skip and ask, and ask allows only ask. An empty asked
// means the parent's own mode and is always allowed; a mode that is neither PermSkip nor PermAsk is refused.
func StricterOrEqual(parent, asked string) bool {
	switch asked {
	case "", PermAsk:
		return true
	case PermSkip:
		return parent == PermSkip
	}
	return false
}

// NoticeLine is the plain line a parent is told when its worker's turn ended: the worker's short tab id (its first 8
// characters, or all of tabId when shorter) and name, and the command that reads its answer. It is no agent
// envelope, since the worker sent nothing.
func NoticeLine(tabId, name string) string {
	short := tabId[:min(8, len(tabId))]
	return fmt.Sprintf("Worker %s (%q) is idle after the turn you gave it. Read its answer: wsh agents read %s", short, name, short)
}

// StoppedNoticeLine is the line a parent is told in NoticeLine's place when its worker's process exited before the turn
// it gave ended (killed, crashed): the worker stopped, it did not finish, so the line says so and points at what it
// wrote before it stopped.
func StoppedNoticeLine(tabId, name string) string {
	short := ShortTab(tabId)
	return fmt.Sprintf("Worker %s (%q) stopped before the turn you gave it ended: its process exited. Read what it wrote: wsh agents read %s", short, name, short)
}
