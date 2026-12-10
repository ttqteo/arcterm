// Copyright 2025, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/runroute"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wcore"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

func (ws *WshServer) CreateChannelCommand(ctx context.Context, data wshrpc.CommandCreateChannelData) (*waveobj.Channel, error) {
	// One channel per project: the channel is storage for "work in this project", and the cockpit labels
	// every channel with its project's name, so a second one at the same path is a row the user cannot
	// tell from the first. Mirrors wconfig.ProjectNameAtPath, which already refuses a second project at
	// one path. Returning the existing channel rather than an error is deliberate — two windows racing
	// the frontend's find-or-create both want the same end state, and an error there is a failed launch.
	if strings.TrimSpace(data.ProjectPath) == "" {
		ch, err := wstore.CreateChannel(ctx, data.Name, "")
		if err != nil {
			return nil, fmt.Errorf("creating channel: %w", err)
		}
		return ch, nil
	}
	ch, err := wstore.EnsureChannelAtPath(ctx, data.Name, data.ProjectPath)
	if err != nil {
		return nil, fmt.Errorf("creating channel: %w", err)
	}
	return ch, nil
}

// SyncProjectChannels gives every registered project a channel, so the registry is the one project list:
// surfaces that act on a channel (run defaults, autonomy, Jarvis replies) see a project before its first
// run. Runs at startup and on every config change; idempotent. A failure is logged per project rather than
// returned — one bad entry must not stop the rest, and the next config change retries it.
func SyncProjectChannels(ctx context.Context, projects map[string]wconfig.ProjectKeywords) {
	for name, p := range projects {
		if strings.TrimSpace(p.Path) == "" {
			continue
		}
		if _, err := wstore.EnsureChannelAtPath(ctx, name, p.Path); err != nil {
			log.Printf("project %q: ensuring its channel: %v\n", name, err)
		}
	}
}

func (ws *WshServer) DeleteChannelCommand(ctx context.Context, data wshrpc.CommandDeleteChannelData) error {
	if err := wstore.DeleteChannel(ctx, data.ChannelId); err != nil {
		return fmt.Errorf("deleting channel: %w", err)
	}
	return nil
}

func (ws *WshServer) GetChannelsCommand(ctx context.Context) (*wshrpc.CommandGetChannelsRtnData, error) {
	chans, err := wstore.GetChannels(ctx)
	if err != nil {
		return nil, fmt.Errorf("listing channels: %w", err)
	}
	return &wshrpc.CommandGetChannelsRtnData{Channels: chans}, nil
}

func (ws *WshServer) GetChannelRunsCommand(ctx context.Context, data wshrpc.CommandGetChannelRunsData) (*wshrpc.CommandGetChannelRunsRtnData, error) {
	// the shared list: a view polls this, and the runs are only read, serialized whole or cut into copies by listedRuns
	runs, err := wstore.GetChannelRunsShared(ctx, data.ChannelId)
	if err != nil {
		return nil, fmt.Errorf("getting channel runs: %w", err)
	}
	runs, _ = withoutBrainstormSessions(runs)
	if data.LandLine {
		runs = runsInLandLine(runs)
	}
	return &wshrpc.CommandGetChannelRunsRtnData{Runs: listedRuns(runs, data.OriginOnly, data.GoalMax)}, nil
}

// runsInLandLine is the runs whose land is queued or pending: the project's line, which is all orchestrate.LandPlace
// reads of a run besides the one it places. A new slice of the same runs; runs is not changed.
func runsInLandLine(runs []*waveobj.Run) []*waveobj.Run {
	out := make([]*waveobj.Run, 0)
	for _, r := range runs {
		if r == nil || r.Land == nil {
			continue
		}
		if r.Land.State == orchestrate.LandState_Queued || r.Land.State == orchestrate.LandState_Pending {
			out = append(out, r)
		}
	}
	return out
}

// GetRunCommand reads one run and its channel. A brainstorm session's run is not found, as no run list holds it.
func (ws *WshServer) GetRunCommand(ctx context.Context, data wshrpc.CommandGetRunData) (*wshrpc.CommandGetRunRtnData, error) {
	run, err := wstore.FindRun(ctx, strings.TrimSpace(data.RunId))
	if err != nil {
		return nil, fmt.Errorf("reading run: %w", err)
	}
	if run == nil || jarvis.IsBrainstormSession(run) {
		return &wshrpc.CommandGetRunRtnData{}, nil
	}
	ch, err := wstore.DBGet[*waveobj.Channel](ctx, run.ChannelOID)
	if err != nil {
		return nil, fmt.Errorf("reading run %s's channel: %w", run.ID, err)
	}
	if ch == nil {
		return &wshrpc.CommandGetRunRtnData{}, nil
	}
	return &wshrpc.CommandGetRunRtnData{Run: run, Channel: ch}, nil
}

// listedRuns is runs as a list asks for them: only the ones a session started when originOnly, and each one cut
// (cutRun) when goalMax > 0. A cut run is a copy, so the store's own is never changed.
func listedRuns(runs []*waveobj.Run, originOnly bool, goalMax int) []*waveobj.Run {
	if !originOnly && goalMax <= 0 {
		return runs
	}
	out := make([]*waveobj.Run, 0, len(runs))
	for _, r := range runs {
		if r == nil || (originOnly && r.OriginTabId == "") {
			continue
		}
		if goalMax > 0 {
			r = cutRun(r, goalMax)
		}
		out = append(out, r)
	}
	return out
}

// cutRun is the run as a list row carries it: the goal cut to goalMax runes, no report, and the evidence without its
// sections (summary, files, verifs, artifacts, usage, dag), keeping its totals and the verification History counts.
// Those sections and the report were 28 of a project's 35 MB of runs; a view that shows them reads the run itself.
// A row that left out a report which was not blank says so (Reported), since the palette's Open the diff needs to know
// a report was filed and reads no run whole; the report's text is never kept.
func cutRun(r *waveobj.Run, goalMax int) *waveobj.Run {
	longGoal := utf8.RuneCountInString(r.Goal) > goalMax
	if !longGoal && r.Report == "" && r.Evidence == nil {
		return r
	}
	cp := *r
	if longGoal {
		cp.Goal = string([]rune(r.Goal)[:goalMax])
	}
	cp.Reported = strings.TrimSpace(r.Report) != ""
	cp.Report = ""
	if r.Evidence != nil {
		ev := *r.Evidence
		ev.Summary, ev.Files, ev.Verifs, ev.Artifacts, ev.Usage, ev.Dag = "", nil, nil, nil, nil, nil
		cp.Evidence = &ev
	}
	return &cp
}

func (ws *WshServer) GetChannelRunChangesCommand(ctx context.Context, data wshrpc.CommandGetChannelRunChangesData) (*wshrpc.CommandGetChannelRunChangesRtnData, error) {
	ids, runs, err := wstore.GetChannelRunChanges(ctx, data.ChannelId, data.Known)
	if err != nil {
		return nil, fmt.Errorf("getting channel run changes: %w", err)
	}
	// a brainstorm session's run (builder check, judge) is never in the caller's known map, so it is always among the
	// returned rows and its id is found here
	runs, dropped := withoutBrainstormSessions(runs)
	if len(dropped) > 0 {
		ids = slices.DeleteFunc(ids, func(id string) bool { return dropped[id] })
	}
	// a cut run is a copy that keeps its version, so the caller's Known map still matches it
	return &wshrpc.CommandGetChannelRunChangesRtnData{RunIds: ids, Runs: listedRuns(runs, false, data.GoalMax)}, nil
}

// withoutBrainstormSessions drops the brainstorm sessions' runs (builder check, approach judge), which no run list
// shows, and returns the ids it dropped.
func withoutBrainstormSessions(runs []*waveobj.Run) ([]*waveobj.Run, map[string]bool) {
	var dropped map[string]bool
	kept := make([]*waveobj.Run, 0, len(runs))
	for _, r := range runs {
		if !jarvis.IsBrainstormSession(r) {
			kept = append(kept, r)
			continue
		}
		if dropped == nil {
			dropped = map[string]bool{}
		}
		dropped[r.OID] = true
	}
	return kept, dropped
}

func (ws *WshServer) GetChannelMessagesCommand(ctx context.Context, data wshrpc.CommandGetChannelMessagesData) (*wshrpc.CommandGetChannelMessagesRtnData, error) {
	msgs, err := wstore.GetChannelMessages(ctx, data.ChannelId, data.Before, data.Limit)
	if err != nil {
		return nil, fmt.Errorf("getting channel messages: %w", err)
	}
	return &wshrpc.CommandGetChannelMessagesRtnData{Messages: msgs}, nil
}

func (ws *WshServer) PostChannelMessageCommand(ctx context.Context, data wshrpc.CommandPostChannelMessageData) (*waveobj.ChannelMessage, error) {
	if data.Data != "" && !json.Valid([]byte(data.Data)) {
		return nil, fmt.Errorf("posting channel message: data is not valid JSON")
	}
	msg := wstore.NewChannelMessage(data.Kind, data.Author, data.Text, data.RefORef, time.Now().UnixMilli())
	msg.Data = data.Data
	stored, err := wstore.PostChannelMessage(ctx, data.ChannelId, msg)
	if err != nil {
		return nil, fmt.Errorf("posting channel message: %w", err)
	}
	wcore.SendWaveObjUpdate(waveobj.MakeORef(waveobj.OType_Channel, data.ChannelId))
	return stored, nil
}

func (ws *WshServer) SetChannelTierCommand(ctx context.Context, data wshrpc.CommandSetChannelTierData) error {
	if data.ChannelId == "" {
		return fmt.Errorf("channelid is required")
	}
	gk, err := jarvis.GatekeeperForTier(data.Tier)
	if err != nil {
		return err
	}
	err = wstore.DBUpdateFn(ctx, data.ChannelId, func(ch *waveobj.Channel) {
		if ch.Meta == nil {
			ch.Meta = make(waveobj.MetaMapType)
		}
		ch.Meta[jarvis.MetaKey_GatekeeperEnabled] = gk
	})
	if err != nil {
		return fmt.Errorf("updating channel tier: %w", err)
	}
	wcore.SendWaveObjUpdate(waveobj.MakeORef(waveobj.OType_Channel, data.ChannelId))
	return nil
}

func (ws *WshServer) SetChannelReadCommand(ctx context.Context, data wshrpc.CommandSetChannelReadData) error {
	if data.ChannelId == "" {
		return fmt.Errorf("channelid is required")
	}
	if err := wstore.SetChannelRead(ctx, data.ChannelId, data.Ts); err != nil {
		return fmt.Errorf("updating channel read ts: %w", err)
	}
	wcore.SendWaveObjUpdate(waveobj.MakeORef(waveobj.OType_Channel, data.ChannelId))
	return nil
}

func (ws *WshServer) SetChannelProfileCommand(ctx context.Context, data wshrpc.CommandSetChannelProfileData) error {
	if data.ChannelId == "" {
		return fmt.Errorf("channelid is required")
	}
	if data.Override != nil && data.Override.Route != nil {
		if _, err := runroute.Resolve(*data.Override.Route); err != nil {
			return fmt.Errorf("validating route: %w", err)
		}
	}
	if err := validateEngineDefaults(data.Override); err != nil {
		return fmt.Errorf("validating engine defaults: %w", err)
	}
	if data.Override != nil && data.Override.Principles != nil {
		global := jarvis.LoadGlobalProfile()
		// a legacy string arriving from an old client becomes a structured patch before validation/storage.
		patch := jarvis.NormalizePrinciplePatch(global.Principles, data.Override.Principles)
		if err := jarvis.ValidatePrinciplePatch(global.Principles, patch); err != nil {
			return fmt.Errorf("validating principle patch: %w", err)
		}
		if patch.IsEmpty() {
			patch = nil
		}
		data.Override.Principles = patch
	}
	empty := jarvis.ProfileOverrideIsEmpty(data.Override)
	err := wstore.DBUpdateFn(ctx, data.ChannelId, func(ch *waveobj.Channel) {
		if ch.Meta == nil {
			ch.Meta = make(waveobj.MetaMapType)
		}
		if empty {
			delete(ch.Meta, jarvis.MetaKey_JarvisProfile)
		} else {
			ch.Meta[jarvis.MetaKey_JarvisProfile] = data.Override
		}
	})
	if err != nil {
		return fmt.Errorf("updating channel profile: %w", err)
	}
	wcore.SendWaveObjUpdate(waveobj.MakeORef(waveobj.OType_Channel, data.ChannelId))
	return nil
}

func (ws *WshServer) GetAttentionCommand(ctx context.Context) (*wshrpc.CommandGetAttentionRtnData, error) {
	items, err := jarvis.GatherAttention(ctx)
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandGetAttentionRtnData{Items: items}, nil
}
