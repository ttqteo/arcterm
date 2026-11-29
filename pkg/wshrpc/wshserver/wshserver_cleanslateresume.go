// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"log"

	"github.com/wavetermdev/waveterm/pkg/cleanslate"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/runpause"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// The Clean Slate Resume: one call that brings back what the stop stopped, in the order it was stopped (the runs, then
// the agents, each list in its stop order), then releases the job queue if the Clean Slate held it, and ends the
// Clean Slate. What came back by hand meanwhile is skipped. What cannot be brought back stays in the Clean Slate, so the
// card and `wsh cleanslate show` still list it and the next Resume tries it again.

// the side effects, as vars so tests script them without a store, a queue or a process
var (
	cleanSlateLoad    = cleanslate.Load
	cleanSlateReplace = cleanslate.Replace
	cleanSlateClear   = cleanslate.Clear
	// cleanSlateRunNow is the run as it is now, nil when it is gone
	cleanSlateRunNow = func(ctx context.Context, channelId, runId string) (*waveobj.Run, error) {
		r, err := wstore.GetRun(ctx, channelId, runId)
		if errors.Is(err, wstore.ErrNotFound) {
			return nil, nil
		}
		return r, err
	}
	cleanSlateResumeRun = func(ctx context.Context, channelId, runId string) error {
		return runpause.Resume(ctx, channelId, runId, runpause.By_Manual)
	}
	cleanSlateWake = func(ctx context.Context, row *agentRow) error {
		return wakeAgent(ctx, row, "", false)
	}
	cleanSlateReleaseQueue = func() error {
		return wconfig.SetBaseConfigValue(waveobj.MetaMapType{wconfig.ConfigKey_JobsHold: false})
	}
)

func (ws *WshServer) CleanSlateResumeCommand(ctx context.Context) (*wshrpc.CleanSlateResumeData, error) {
	// a Resume cut off part way would leave the record listing what it already brought back: it finishes, whatever
	// its caller does
	ctx = context.WithoutCancel(ctx)
	cleanSlateMu.Lock()
	defer cleanSlateMu.Unlock()
	rec, err := cleanSlateLoad()
	if err != nil {
		return nil, err
	}
	if rec == nil {
		return nil, fmt.Errorf("no Clean Slate is in force: there is nothing to resume")
	}
	out, left := cleanSlateResume(ctx, rec)
	if len(left.Runs) == 0 && len(left.Agents) == 0 {
		if err := cleanSlateClear(); err != nil {
			return nil, fmt.Errorf("clean slate: everything is back, but ending it failed: %w", err)
		}
	} else {
		out.Kept = true
		if err := cleanSlateReplace(left); err != nil {
			return nil, fmt.Errorf("clean slate: keeping what could not be resumed: %w", err)
		}
	}
	log.Printf("clean slate: resumed %d runs, woke %d agents, %d skipped, %d failed\n", len(out.Runs), len(out.Agents), len(out.Skipped), len(out.Failed))
	return out, nil
}

// cleanSlateResume brings back what rec stopped and returns what it did, and the record of what is still left: rec with
// only the runs and agents that failed, the queue no longer counted as held once it was released, and Failed set to
// this Resume's failures.
func cleanSlateResume(ctx context.Context, rec *wshrpc.CleanSlateData) (*wshrpc.CleanSlateResumeData, wshrpc.CleanSlateData) {
	out := &wshrpc.CleanSlateResumeData{}
	left := wshrpc.CleanSlateData{StoppedTs: rec.StoppedTs, HeldQueue: rec.HeldQueue, Trees: rec.Trees, Left: rec.Left}
	skip := func(kind, id, name, reason string) {
		out.Skipped = append(out.Skipped, wshrpc.CleanSlateItem{Kind: kind, Id: id, Name: name, Reason: reason})
	}
	fail := func(kind, id, name, reason string) {
		out.Failed = append(out.Failed, wshrpc.CleanSlateItem{Kind: kind, Id: id, Name: name, Reason: reason})
	}

	for _, r := range rec.Runs {
		cur, err := cleanSlateRunNow(ctx, r.ChannelId, r.RunId)
		switch {
		case err != nil:
			fail("run", r.RunId, r.Goal, "reading it: "+err.Error())
			left.Runs = append(left.Runs, r)
			continue
		case cur == nil:
			skip("run", r.RunId, r.Goal, "it is gone")
			continue
		case cur.Status != jarvis.RunStatus_Paused || cur.Pause == nil:
			skip("run", r.RunId, r.Goal, "it is not paused any more (resumed by hand, or ended)")
			continue
		}
		if err := cleanSlateResumeRun(ctx, r.ChannelId, r.RunId); err != nil {
			fail("run", r.RunId, r.Goal, err.Error())
			left.Runs = append(left.Runs, r)
			continue
		}
		out.Runs = append(out.Runs, r)
	}

	if len(rec.Agents) > 0 {
		rows, err := cleanSlateRoster(ctx)
		if err != nil {
			for _, a := range rec.Agents {
				fail("agent", a.TabId, a.Name, "listing the agents: "+err.Error())
			}
			left.Agents = rec.Agents
		} else {
			for _, a := range rec.Agents {
				if ok, reason := wakeOne(ctx, rows, a); ok {
					out.Agents = append(out.Agents, a)
				} else if reason.failed {
					fail("agent", a.TabId, a.Name, reason.text)
					left.Agents = append(left.Agents, a)
				} else {
					skip("agent", a.TabId, a.Name, reason.text)
				}
			}
		}
	}

	if rec.HeldQueue {
		// released only while it is still held; a person who released it already has nothing left to release
		if !cleanSlateQueueHeld() {
			skip("job", "", "the heavy-job queue", "it was released already")
			left.HeldQueue = false
		} else if err := cleanSlateReleaseQueue(); err != nil {
			fail("job", "", "the heavy-job queue", "releasing it: "+err.Error())
		} else {
			out.ReleasedQueue = true
			left.HeldQueue = false
		}
	}
	left.Failed = out.Failed
	return out, left
}

// wakeReason is why an agent was not woken: failed when it should have been and could not, else it was skipped.
type wakeReason struct {
	text   string
	failed bool
}

// wakeOne wakes the Clean Slate's agent a, found in rows by its tab. It is skipped when its tab is gone or it is
// awake already (woken by hand); a conversation already open in another tab, or a wake that fails, is a failure.
func wakeOne(ctx context.Context, rows []agentRow, a wshrpc.CleanSlateAgent) (bool, wakeReason) {
	var row *agentRow
	for i := range rows {
		if rows[i].TabId == a.TabId {
			row = &rows[i]
			break
		}
	}
	switch {
	case row == nil:
		return false, wakeReason{text: "its tab is gone"}
	case row.State != wshrpc.AgentsState_Sleeping:
		return false, wakeReason{text: "it is awake already"}
	}
	if err := heldElsewhere(rows, row); err != nil {
		return false, wakeReason{text: err.Error(), failed: true}
	}
	if err := cleanSlateWake(ctx, row); err != nil {
		return false, wakeReason{text: err.Error(), failed: true}
	}
	return true, wakeReason{}
}
