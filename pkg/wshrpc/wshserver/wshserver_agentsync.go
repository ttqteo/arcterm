// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"fmt"
	"log"
	"os"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentsync"
	"github.com/wavetermdev/waveterm/pkg/claudecontext"
	"github.com/wavetermdev/waveterm/pkg/sessiontrash"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// defaultPaths is a seam: tests point the agentsync RPCs at a temp home.
var defaultPaths = agentsync.DefaultPaths

// agentSyncMu serializes the syncs: the desk's launch, a start wavesrv makes itself and Setup's Sync now can run at
// once, and two seeds of the same skills root would delete and write the same files.
var agentSyncMu sync.Mutex

// applyAgentSync is agentsync.Apply, one sync at a time.
func applyAgentSync(p agentsync.Paths, dryRun bool) ([]agentsync.Action, error) {
	agentSyncMu.Lock()
	defer agentSyncMu.Unlock()
	return agentsync.Apply(p, dryRun)
}

// spawnAgentSync is the harness sync (steering and skills) wavesrv runs before it starts an agent itself, as the
// desk's launch does (launchAgent in frontend/app/cockpit/cockpit-actions.ts). Without it an agent wavesrv starts gets
// the skills the previous build installed: after an update a conductor started before any desk launch found no
// arc:conductor. A var so tests count it and keep it off the user's home.
var spawnAgentSync = func() error {
	_, err := applyAgentSync(defaultPaths(), false)
	return err
}

// syncBeforeSpawn runs spawnAgentSync and logs a failure under who: as at the desk, a failed sync never blocks a start.
func syncBeforeSpawn(who string) {
	if err := spawnAgentSync(); err != nil {
		log.Printf("%s: syncing harness config before the start: %v\n", who, err)
	}
}

// SyncHarnessAtBoot syncs the harnesses once at startup, before wavesrv restarts the agents and leads the last server
// left: a new build's shipped skills reach them, and every agent started before the next desk launch.
func SyncHarnessAtBoot() {
	syncBeforeSpawn("boot")
}

func (ws *WshServer) AgentSyncStatusCommand(ctx context.Context) (*wshrpc.CommandAgentSyncStatusRtnData, error) {
	p := defaultPaths()
	rows, err := agentsync.Status(p)
	if err != nil {
		return nil, fmt.Errorf("reading harness sync status: %w", err)
	}
	out := make([]wshrpc.AgentSyncHarness, len(rows))
	for i, r := range rows {
		out[i] = wshrpc.AgentSyncHarness{
			Runtime: r.Runtime, Label: r.Label, Present: r.Present, Path: r.Path, Steering: r.Steering,
			SkillsManaged: r.SkillsManaged, SkillsUnmanaged: r.SkillsUnmanaged, Note: r.Note, NoteTone: r.NoteTone,
		}
	}
	return &wshrpc.CommandAgentSyncStatusRtnData{Harnesses: out, SteeringDoc: p.SteeringDoc, SkillsRoot: p.SkillsRoot}, nil
}

func (ws *WshServer) AgentSyncApplyCommand(ctx context.Context, data wshrpc.CommandAgentSyncApplyData) (*wshrpc.CommandAgentSyncApplyRtnData, error) {
	actions, err := applyAgentSync(defaultPaths(), data.DryRun)
	if err != nil {
		return nil, fmt.Errorf("syncing harness config: %w", err)
	}
	out := make([]wshrpc.AgentSyncAction, len(actions))
	for i, a := range actions {
		out[i] = wshrpc.AgentSyncAction{Kind: a.Kind, Runtime: a.Runtime, Path: a.Path, Detail: a.Detail}
	}
	return &wshrpc.CommandAgentSyncApplyRtnData{Actions: out}, nil
}

func (ws *WshServer) AgentSyncAdoptCommand(ctx context.Context, data wshrpc.CommandAgentSyncAdoptData) (*wshrpc.CommandAgentSyncAdoptRtnData, error) {
	// adopting moves skills out of the real harness homes, which a snapshot must leave alone: it plans only,
	// and the reply says so
	snapshot := wavebase.IsSnapshot()
	plan, err := agentsync.Adopt(defaultPaths(), data.Apply && !snapshot, data.Keep, data.Skip...)
	rtn := &wshrpc.CommandAgentSyncAdoptRtnData{
		Moves: skillMoves(plan.Moves), Unresolved: plan.Unresolved, DryRun: data.Apply && snapshot,
	}
	if err != nil {
		// a partial plan is data the caller must see, and the rpc adapter sends only the error when a handler
		// returns one, so the reason rides in the reply beside the plan
		rtn.Error = fmt.Sprintf("adopting harness skills: %v", err)
	}
	return rtn, nil
}

func (ws *WshServer) AgentSyncSteeringReadCommand(ctx context.Context) (*wshrpc.CommandAgentSyncSteeringReadRtnData, error) {
	path := defaultPaths().SteeringDoc
	content, err := os.ReadFile(path)
	if err != nil && !os.IsNotExist(err) {
		return nil, fmt.Errorf("reading the shared steering doc: %w", err)
	}
	var mtime int64
	if st, statErr := os.Stat(path); statErr == nil {
		mtime = st.ModTime().UnixMilli()
	}
	return &wshrpc.CommandAgentSyncSteeringReadRtnData{Path: path, Content: string(content), Mtime: mtime}, nil
}

func (ws *WshServer) AgentSyncSteeringWriteCommand(ctx context.Context, data wshrpc.CommandAgentSyncSteeringWriteData) (*wshrpc.CommandAgentSyncSteeringWriteRtnData, error) {
	res, err := agentsync.WriteSteering(defaultPaths(), data.Content, data.BaseMtime)
	if err != nil {
		return nil, fmt.Errorf("writing the shared steering doc: %w", err)
	}
	return &wshrpc.CommandAgentSyncSteeringWriteRtnData{Mtime: res.Mtime, Conflict: res.Conflict}, nil
}

func skillMoves(moves []agentsync.SkillMove) []wshrpc.AgentSyncSkillMove {
	out := make([]wshrpc.AgentSyncSkillMove, 0, len(moves))
	for _, m := range moves {
		out = append(out, wshrpc.AgentSyncSkillMove{
			Runtime: m.Runtime, Name: m.Name, From: m.From, Seed: m.Seed,
			Keys: m.Keys, Files: m.Files, BodyDiff: m.BodyDiff, Vault: m.Vault,
		})
	}
	return out
}

func (ws *WshServer) AgentSyncSkillsCommand(ctx context.Context) (*wshrpc.CommandAgentSyncSkillsRtnData, error) {
	p := defaultPaths()
	rows, err := agentsync.SkillRows(p)
	if err != nil {
		return nil, fmt.Errorf("reading canonical skills: %w", err)
	}
	out := make([]wshrpc.AgentSyncSkill, len(rows))
	for i, r := range rows {
		out[i] = wshrpc.AgentSyncSkill{Name: r.Name, Description: r.Description, States: r.States, Deltas: r.Deltas, Shipped: r.Shipped}
		for _, a := range r.Additions {
			out[i].Additions = append(out[i].Additions, learnAddition(a.Key, a.Text, a.Learned, a.Count))
		}
	}
	cols := make([]wshrpc.AgentSyncSkillColumn, 0)
	for _, c := range agentsync.SkillColumns(p) {
		cols = append(cols, wshrpc.AgentSyncSkillColumn{Runtime: c.Runtime, Label: c.Label, Present: c.Present, Path: c.Path})
	}
	plan, err := agentsync.PlanAdopt(p, nil)
	if err != nil {
		return nil, fmt.Errorf("planning skill adoption: %w", err)
	}
	links, err := agentsync.SkillLinks(p)
	if err != nil {
		return nil, fmt.Errorf("listing linked skills: %w", err)
	}
	// never a nil slice: the wire field is omitted when empty, but a reader must not meet null
	linked := make([]wshrpc.AgentSyncSkillLink, 0, len(links))
	for _, l := range links {
		linked = append(linked, wshrpc.AgentSyncSkillLink{Runtime: l.Runtime, Name: l.Name, Path: l.Path, Target: l.Target})
	}
	unresolved := plan.Unresolved
	if unresolved == nil {
		unresolved = []string{}
	}
	return &wshrpc.CommandAgentSyncSkillsRtnData{
		Skills: out, Columns: cols, SkillsRoot: p.SkillsRoot,
		Unmanaged: skillMoves(plan.Moves), Unresolved: unresolved, Linked: linked,
	}, nil
}

func (ws *WshServer) ClaudeContextCommand(ctx context.Context, data wshrpc.CommandClaudeContextData) (*wshrpc.CommandClaudeContextRtnData, error) {
	files, err := claudecontext.Scan(data.Path, wavebase.GetHomeDir())
	if err != nil {
		return nil, err
	}
	out := make([]wshrpc.ClaudeContextFile, len(files))
	for i, f := range files {
		out[i] = wshrpc.ClaudeContextFile{
			Group: f.Group, Path: f.Path, Label: f.Label, Exists: f.Exists, Size: f.Size, ModTs: f.ModTs,
			Note: f.Note, Description: f.Description,
		}
	}
	return &wshrpc.CommandClaudeContextRtnData{Files: out}, nil
}

func (ws *WshServer) ClaudeMemoryDeleteCommand(ctx context.Context, data wshrpc.CommandClaudeMemoryDeleteData) (*wshrpc.CommandClaudeMemoryDeleteRtnData, error) {
	entry, err := claudecontext.DeleteMemory(data.Path, wavebase.GetHomeDir(), sessiontrash.TrashDir(), time.Now())
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandClaudeMemoryDeleteRtnData{TrashPath: entry}, nil
}

func skillDocRtn(doc agentsync.SkillDoc) *wshrpc.CommandAgentSyncSkillDocRtnData {
	return &wshrpc.CommandAgentSyncSkillDocRtnData{Path: doc.Path, Content: doc.Content, Mtime: doc.Mtime}
}

func (ws *WshServer) AgentSyncSkillReadCommand(ctx context.Context, data wshrpc.CommandAgentSyncSkillReadData) (*wshrpc.CommandAgentSyncSkillDocRtnData, error) {
	doc, err := agentsync.ReadSkill(agentsync.DefaultPaths(), data.Name)
	if err != nil {
		return nil, err
	}
	return skillDocRtn(doc), nil
}

func (ws *WshServer) AgentSyncSkillWriteCommand(ctx context.Context, data wshrpc.CommandAgentSyncSkillWriteData) (*wshrpc.CommandAgentSyncSteeringWriteRtnData, error) {
	res, err := agentsync.WriteSkill(agentsync.DefaultPaths(), data.Name, data.Content, data.BaseMtime)
	if err != nil {
		return nil, err
	}
	return &wshrpc.CommandAgentSyncSteeringWriteRtnData{Mtime: res.Mtime, Conflict: res.Conflict}, nil
}

func (ws *WshServer) AgentSyncSkillCreateCommand(ctx context.Context, data wshrpc.CommandAgentSyncSkillCreateData) (*wshrpc.CommandAgentSyncSkillDocRtnData, error) {
	doc, err := agentsync.CreateSkill(agentsync.DefaultPaths(), data.Name, data.Description)
	if err != nil {
		return nil, err
	}
	return skillDocRtn(doc), nil
}
