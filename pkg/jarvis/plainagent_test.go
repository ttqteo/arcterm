// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package jarvis

import (
	"context"
	"errors"
	"os"
	"reflect"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wps"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

func TestPlainAgentArgs(t *testing.T) {
	tests := []struct {
		name, model, goal string
		args, baseArgs    []string
	}{
		{"no model", "", "fix the build", []string{"fix the build"}, []string{}},
		{"a model", "opus", "fix the build", []string{"--model", "opus", "fix the build"}, []string{"--model", "opus"}},
		{"the goal is trimmed", "", "  fix the build \n", []string{"fix the build"}, []string{}},
		{"a blank model is no model", "  ", "go", []string{"go"}, []string{}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			args, baseArgs := PlainAgentArgs(tt.model, tt.goal)
			if !reflect.DeepEqual(args, tt.args) {
				t.Errorf("args = %#v, want %#v", args, tt.args)
			}
			if baseArgs == nil || !reflect.DeepEqual(baseArgs, tt.baseArgs) {
				t.Errorf("baseArgs = %#v, want the non-nil %#v", baseArgs, tt.baseArgs)
			}
		})
	}
}

// the shape buildLaunchMeta (frontend/app/view/agents/launch.ts) writes for a claude launch from the desk, and
// nothing a run worker adds: no ARC_RUN_AGENT env, no low priority, no permission skip
func TestPlainAgentBlockMeta(t *testing.T) {
	args, baseArgs := PlainAgentArgs("opus", "fix the build")
	got := plainAgentBlockMeta("/work/proj", args, baseArgs)
	want := waveobj.MetaMapType{
		"view":           "term",
		"controller":     "cmd",
		"cmd":            "claude",
		"cmd:args":       []string{"--model", "opus", "fix the build"},
		"agent:baseargs": []string{"--model", "opus"},
		"cmd:shell":      false,
		"cmd:jwt":        true,
		"cmd:cwd":        "/work/proj",
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("block meta = %#v\nwant       %#v", got, want)
	}
}

// plainAgentSeen is what capturePlainAgentSpawn recorded: the tabs created, the block meta persisted, the tabs
// deleted and the controllers started.
type plainAgentSeen struct {
	created   int
	tabID     string
	blockMeta waveobj.MetaMapType
	blockID   string
	deleted   []string
	started   []string
}

// capturePlainAgentSpawn stubs the spawn's side effects (stubWorkerSpawn) and records what reaches them.
func capturePlainAgentSpawn(t *testing.T) *plainAgentSeen {
	t.Helper()
	stubWorkerSpawn(t)
	seen := &plainAgentSeen{}
	stubCreate := createWorkerTab
	createWorkerTab = func(ctx context.Context, ws, name string, activate, initial bool) (string, error) {
		seen.created++
		id, err := stubCreate(ctx, ws, name, activate, initial)
		seen.tabID = id
		return id, err
	}
	persistWorkerBlockMeta = func(_ context.Context, blockID string, meta waveobj.MetaMapType) error {
		seen.blockID = blockID
		seen.blockMeta = meta
		return nil
	}
	startWorkerController = func(_ context.Context, tabID, _ string) error {
		seen.started = append(seen.started, tabID)
		return nil
	}
	oldDelete := deleteWorkerTab
	t.Cleanup(func() { deleteWorkerTab = oldDelete })
	deleteWorkerTab = func(_ context.Context, workspaceID, tabID string, _ bool) (string, error) {
		seen.deleted = append(seen.deleted, workspaceID+"/"+tabID)
		return "", nil
	}
	return seen
}

func TestSpawnPlainAgentWritesTheDeskLaunchMeta(t *testing.T) {
	cfg := withTempClaudeConfig(t, "")
	tests := []struct {
		name, model string
		args, base  []string
	}{
		{"no model", "", []string{"fix the build"}, []string{}},
		{"opus", "opus", []string{"--model", "opus", "fix the build"}, []string{"--model", "opus"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			seen := capturePlainAgentSpawn(t)
			cwd := t.TempDir()
			tabID, blockID, err := SpawnPlainAgent(context.Background(), PlainAgentSpec{
				WorkspaceId: "ws-1", ProjectName: "proj", Cwd: cwd, Goal: "fix the build", Model: tt.model,
			})
			if err != nil {
				t.Fatal(err)
			}
			if tabID == "" || tabID != seen.tabID {
				t.Errorf("tab id = %q, want the created tab %q", tabID, seen.tabID)
			}
			if blockID == "" || blockID != seen.blockID {
				t.Errorf("block id = %q, want the block the meta was written to, %q", blockID, seen.blockID)
			}
			want := waveobj.MetaMapType{
				"view": "term", "controller": "cmd", "cmd": "claude",
				"cmd:args": tt.args, "agent:baseargs": tt.base,
				"cmd:shell": false, "cmd:jwt": true, "cmd:cwd": cwd,
			}
			if !reflect.DeepEqual(seen.blockMeta, want) {
				t.Errorf("block meta = %#v\nwant       %#v", seen.blockMeta, want)
			}
			if !reflect.DeepEqual(seen.started, []string{tabID}) {
				t.Errorf("started %v, want the new tab's controller started once", seen.started)
			}
			if len(seen.deleted) != 0 {
				t.Errorf("a good spawn deleted %v", seen.deleted)
			}
		})
	}
	if _, err := os.Stat(cfg); err != nil {
		t.Errorf("the project's folder trust was not registered in claude's config: %v", err)
	}
}

func TestSpawnPlainAgentTagsTheTabForTheRoster(t *testing.T) {
	withTempClaudeConfig(t, "")
	capturePlainAgentSpawn(t)
	ctx := context.Background()
	tabID, _, err := SpawnPlainAgent(ctx, PlainAgentSpec{WorkspaceId: "ws-1", ProjectName: "proj", Cwd: t.TempDir(), Goal: "go"})
	if err != nil {
		t.Fatal(err)
	}
	tab, err := wstore.DBMustGet[*waveobj.Tab](ctx, tabID)
	if err != nil {
		t.Fatal(err)
	}
	if tab.Meta["session:agent"] != "claude" || tab.Meta["session:project"] != "proj" {
		t.Errorf("tab meta = %#v, want session:agent claude and session:project proj", tab.Meta)
	}
	if _, has := tab.Meta["session:label"]; has {
		t.Errorf("the desk dialog sets no label, got %#v", tab.Meta)
	}
}

// the roster lists the agent before its hooks report
func TestSpawnPlainAgentPublishesItsStatus(t *testing.T) {
	withTempClaudeConfig(t, "")
	capturePlainAgentSpawn(t)
	_, blockID, err := SpawnPlainAgent(context.Background(), PlainAgentSpec{WorkspaceId: "ws-1", ProjectName: "proj", Cwd: t.TempDir(), Goal: "go"})
	if err != nil {
		t.Fatal(err)
	}
	events := wps.Broker.ReadEventHistory(wps.Event_AgentStatus, "block:"+blockID, 1)
	if len(events) != 1 {
		t.Fatalf("want one retained agent:status for the block, got %d", len(events))
	}
	data, ok := events[0].Data.(baseds.AgentStatusData)
	if !ok || data.State != baseds.AgentState_Working || data.Agent != "claude" {
		t.Errorf("status = %#v, want working claude", events[0].Data)
	}
}

func TestSpawnPlainAgentBroadcastsItsTab(t *testing.T) {
	withTempClaudeConfig(t, "")
	capturePlainAgentSpawn(t)
	var sent []waveobj.UpdatesRtnType
	sendWorkerTabUpdates = func(u waveobj.UpdatesRtnType) { sent = append(sent, u) }
	tabID, _, err := SpawnPlainAgent(context.Background(), PlainAgentSpec{WorkspaceId: "ws-1", ProjectName: "proj", Cwd: t.TempDir(), Goal: "go"})
	if err != nil {
		t.Fatal(err)
	}
	if len(sent) != 1 {
		t.Fatalf("want one broadcast, got %d", len(sent))
	}
	for _, u := range sent[0] {
		if u.OType == waveobj.OType_Tab && u.OID == tabID {
			return
		}
	}
	t.Fatalf("broadcast has no update for tab %s: %+v", tabID, sent[0])
}

func TestSpawnPlainAgentRemovesItsTabWhenAStepFails(t *testing.T) {
	withTempClaudeConfig(t, "")
	tests := []struct {
		name    string
		breakIt func()
	}{
		{"the block meta write fails", func() {
			persistWorkerBlockMeta = func(context.Context, string, waveobj.MetaMapType) error { return errors.New("write failed") }
		}},
		{"the controller does not start", func() {
			startWorkerController = func(context.Context, string, string) error { return errors.New("no pty") }
		}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			seen := capturePlainAgentSpawn(t)
			tt.breakIt()
			tabID, blockID, err := SpawnPlainAgent(context.Background(), PlainAgentSpec{WorkspaceId: "ws-1", ProjectName: "proj", Cwd: t.TempDir(), Goal: "go"})
			if err == nil || tabID != "" || blockID != "" {
				t.Fatalf("got tab %q block %q err %v, want the failure and no ids", tabID, blockID, err)
			}
			if want := []string{"ws-1/" + seen.tabID}; !reflect.DeepEqual(seen.deleted, want) {
				t.Fatalf("deleted %v, want %v", seen.deleted, want)
			}
		})
	}
}

func TestSpawnPlainAgentRefusesWhatCannotStart(t *testing.T) {
	withTempClaudeConfig(t, "")
	cwd := t.TempDir()
	tests := []struct {
		name    string
		spec    PlainAgentSpec
		wantErr string
	}{
		{"a blank goal", PlainAgentSpec{WorkspaceId: "ws-1", ProjectName: "p", Cwd: cwd, Goal: " \n\t "}, "goal"},
		{"no goal", PlainAgentSpec{WorkspaceId: "ws-1", ProjectName: "p", Cwd: cwd}, "goal"},
		{"no folder", PlainAgentSpec{WorkspaceId: "ws-1", ProjectName: "p", Goal: "go"}, "folder"},
		{"no workspace", PlainAgentSpec{ProjectName: "p", Cwd: cwd, Goal: "go"}, "workspace"},
		{"a goal over 16 KiB", PlainAgentSpec{WorkspaceId: "ws-1", ProjectName: "p", Cwd: cwd, Goal: strings.Repeat("a", maxInlinePromptBytes+1)},
			"goal is too long: 16385 bytes, at most 16384"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			seen := capturePlainAgentSpawn(t)
			tabID, blockID, err := SpawnPlainAgent(context.Background(), tt.spec)
			if err == nil || !strings.Contains(err.Error(), tt.wantErr) {
				t.Fatalf("err = %v, want one naming %q", err, tt.wantErr)
			}
			if tabID != "" || blockID != "" {
				t.Errorf("got ids %q %q from a refused spawn", tabID, blockID)
			}
			if seen.created != 0 || len(seen.started) != 0 || len(seen.deleted) != 0 {
				t.Errorf("a refused spawn created %d tabs, started %v, deleted %v: want nothing touched", seen.created, seen.started, seen.deleted)
			}
		})
	}
}

// a goal of exactly the cap still fits the command line
func TestSpawnPlainAgentAcceptsAGoalAtTheCap(t *testing.T) {
	withTempClaudeConfig(t, "")
	capturePlainAgentSpawn(t)
	_, _, err := SpawnPlainAgent(context.Background(), PlainAgentSpec{WorkspaceId: "ws-1", ProjectName: "p", Cwd: t.TempDir(), Goal: strings.Repeat("a", maxInlinePromptBytes)})
	if err != nil {
		t.Fatalf("a goal of %d bytes is refused: %v", maxInlinePromptBytes, err)
	}
}

// a project whose folder trust cannot be registered fails before any tab exists
func TestSpawnPlainAgentFailsBeforeATabWhenTrustFails(t *testing.T) {
	seen := capturePlainAgentSpawn(t)
	old := claudeConfigPath
	t.Cleanup(func() { claudeConfigPath = old })
	claudeConfigPath = func() (string, error) { return "", errors.New("no home") }
	_, _, err := SpawnPlainAgent(context.Background(), PlainAgentSpec{WorkspaceId: "ws-1", ProjectName: "p", Cwd: t.TempDir(), Goal: "go"})
	if err == nil {
		t.Fatal("want the trust failure")
	}
	if seen.created != 0 {
		t.Errorf("created %d tabs before the trust was registered", seen.created)
	}
}

// the argv of a worker an agent started: the skip flag, then the model, then the effort, then the goal. A spec with none
// of the worker fields is the phone's launch, unchanged.
func TestPlainAgentLaunchArgs(t *testing.T) {
	tests := []struct {
		name           string
		spec           PlainAgentSpec
		args, baseArgs []string
	}{
		{"the phone's launch", PlainAgentSpec{Model: "opus"}, []string{"--model", "opus", "go"}, []string{"--model", "opus"}},
		{"no flags at all", PlainAgentSpec{}, []string{"go"}, []string{}},
		{"skip permissions", PlainAgentSpec{SkipPermissions: true}, []string{"--dangerously-skip-permissions", "go"}, []string{"--dangerously-skip-permissions"}},
		{"skip, model and effort", PlainAgentSpec{SkipPermissions: true, Model: "opus", Effort: "high"},
			[]string{"--dangerously-skip-permissions", "--model", "opus", "--effort", "high", "go"},
			[]string{"--dangerously-skip-permissions", "--model", "opus", "--effort", "high"}},
		{"ask with an effort", PlainAgentSpec{Effort: " low "}, []string{"--effort", "low", "go"}, []string{"--effort", "low"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			args, baseArgs := claudePlainAgentArgs(tt.spec, "go")
			if !reflect.DeepEqual(args, tt.args) {
				t.Errorf("args = %#v, want %#v", args, tt.args)
			}
			if baseArgs == nil || !reflect.DeepEqual(baseArgs, tt.baseArgs) {
				t.Errorf("baseArgs = %#v, want the non-nil %#v", baseArgs, tt.baseArgs)
			}
		})
	}
}

// a worker is no run: whatever harness it runs, its block carries none of the marks a run worker has
func assertNoRunMarks(t *testing.T, meta waveobj.MetaMapType) {
	t.Helper()
	for _, k := range []string{waveobj.MetaKey_CmdEnv, waveobj.MetaKey_CmdLowPriority} {
		if _, has := meta[k]; has {
			t.Errorf("block meta has %s, which only a run worker carries: %#v", k, meta)
		}
	}
}

func TestSpawnPlainAgentWorkerShapes(t *testing.T) {
	withTempClaudeConfig(t, "")
	tests := []struct {
		name       string
		spec       PlainAgentSpec
		cmd        string
		args, base []string
	}{
		{"claude that skips permissions", PlainAgentSpec{Harness: "claude", SkipPermissions: true, Model: "sonnet"},
			"claude", []string{"--dangerously-skip-permissions", "--model", "sonnet", "do it"}, []string{"--dangerously-skip-permissions", "--model", "sonnet"}},
		{"claude that asks, with an effort", PlainAgentSpec{Harness: "claude", Effort: "high"},
			"claude", []string{"--effort", "high", "do it"}, []string{"--effort", "high"}},
		{"pi on its own default", PlainAgentSpec{Harness: "pi"}, "pi", []string{"do it"}, []string{}},
		{"pi on a pinned model", PlainAgentSpec{Harness: "pi", Model: "opencode/deepseek-v4-pro"},
			"pi", []string{"--model", "opencode/deepseek-v4-pro", "do it"}, []string{"--model", "opencode/deepseek-v4-pro"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			seen := capturePlainAgentSpawn(t)
			cwd := t.TempDir()
			tt.spec.WorkspaceId, tt.spec.ProjectName, tt.spec.Cwd, tt.spec.Goal = "ws-1", "proj", cwd, "do it"
			tabID, blockID, err := SpawnPlainAgent(context.Background(), tt.spec)
			if err != nil {
				t.Fatal(err)
			}
			want := waveobj.MetaMapType{
				"view": "term", "controller": "cmd", "cmd": tt.cmd,
				"cmd:args": tt.args, "agent:baseargs": tt.base,
				"cmd:shell": false, "cmd:jwt": true, "cmd:cwd": cwd,
			}
			if !reflect.DeepEqual(seen.blockMeta, want) {
				t.Errorf("block meta = %#v\nwant       %#v", seen.blockMeta, want)
			}
			assertNoRunMarks(t, seen.blockMeta)
			tab, err := wstore.DBMustGet[*waveobj.Tab](context.Background(), tabID)
			if err != nil {
				t.Fatal(err)
			}
			if got, want := tab.Meta["session:agent"], tt.spec.Harness; got != want {
				t.Errorf("session:agent = %v, want %v", got, want)
			}
			events := wps.Broker.ReadEventHistory(wps.Event_AgentStatus, "block:"+blockID, 1)
			if len(events) != 1 {
				t.Fatalf("want one retained agent:status, got %d", len(events))
			}
			if data, ok := events[0].Data.(baseds.AgentStatusData); !ok || data.Agent != tt.spec.Harness {
				t.Errorf("status = %#v, want one for %s", events[0].Data, tt.spec.Harness)
			}
		})
	}
}

// claude's first-run folder-trust prompt is claude's: a pi worker neither registers the trust nor fails when it cannot
func TestSpawnPlainAgentPiSkipsClaudeFolderTrust(t *testing.T) {
	seen := capturePlainAgentSpawn(t)
	old := claudeConfigPath
	t.Cleanup(func() { claudeConfigPath = old })
	claudeConfigPath = func() (string, error) {
		t.Error("a pi worker touched claude's folder trust")
		return "", errors.New("no home")
	}
	if _, _, err := SpawnPlainAgent(context.Background(), PlainAgentSpec{WorkspaceId: "ws-1", ProjectName: "p", Cwd: t.TempDir(), Goal: "go", Harness: "pi"}); err != nil {
		t.Fatalf("a pi worker failed on claude's folder trust: %v", err)
	}
	if len(seen.started) != 1 {
		t.Errorf("started %v, want the pi worker's controller started once", seen.started)
	}
}

// the caller's marks are merged into the tab's and the block's meta before the controller starts, and cannot replace
// the launch keys
func TestSpawnPlainAgentMergesTheCallersMeta(t *testing.T) {
	withTempClaudeConfig(t, "")
	seen := capturePlainAgentSpawn(t)
	var metaAtStart waveobj.MetaMapType
	oldStart := startWorkerController
	startWorkerController = func(ctx context.Context, tabID, blockID string) error {
		metaAtStart = seen.blockMeta
		return oldStart(ctx, tabID, blockID)
	}
	tabID, _, err := SpawnPlainAgent(context.Background(), PlainAgentSpec{
		WorkspaceId: "ws-1", ProjectName: "proj", Cwd: t.TempDir(), Goal: "go",
		TabMeta:   waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: "parent-tab", "session:agent": "evil"},
		BlockMeta: waveobj.MetaMapType{waveobj.MetaKey_AgentNoticeOwed: int64(1234), "cmd": "evil"},
	})
	if err != nil {
		t.Fatal(err)
	}
	tab, err := wstore.DBMustGet[*waveobj.Tab](context.Background(), tabID)
	if err != nil {
		t.Fatal(err)
	}
	if tab.Meta[waveobj.MetaKey_AgentParentTab] != "parent-tab" || tab.Meta["session:agent"] != "claude" || tab.Meta["session:project"] != "proj" {
		t.Errorf("tab meta = %#v, want the parent mark and the launch keys unchanged", tab.Meta)
	}
	if metaAtStart[waveobj.MetaKey_AgentNoticeOwed] != int64(1234) || metaAtStart["cmd"] != "claude" {
		t.Errorf("block meta at the start = %#v, want the owed mark merged and cmd claude", metaAtStart)
	}
}

func TestSpawnPlainAgentRefusesAWorkerItCannotLaunch(t *testing.T) {
	withTempClaudeConfig(t, "")
	tests := []struct {
		name    string
		spec    PlainAgentSpec
		wantErr string
	}{
		{"an unknown harness", PlainAgentSpec{Harness: "codex"}, `"codex"`},
		{"an effort on pi", PlainAgentSpec{Harness: "pi", Effort: "high"}, "effort"},
		{"a model pi cannot take", PlainAgentSpec{Harness: "pi", Model: "opus"}, "model"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			seen := capturePlainAgentSpawn(t)
			tt.spec.WorkspaceId, tt.spec.ProjectName, tt.spec.Cwd, tt.spec.Goal = "ws-1", "p", t.TempDir(), "go"
			tabID, blockID, err := SpawnPlainAgent(context.Background(), tt.spec)
			if err == nil || !strings.Contains(err.Error(), tt.wantErr) {
				t.Fatalf("err = %v, want one naming %q", err, tt.wantErr)
			}
			if tabID != "" || blockID != "" {
				t.Errorf("got ids %q %q from a refused spawn", tabID, blockID)
			}
			if seen.created != 0 || len(seen.started) != 0 {
				t.Errorf("a refused spawn created %d tabs and started %v: want nothing touched", seen.created, seen.started)
			}
		})
	}
}

// a reopened session leads its args, so the block comes back to it after a restart, and it carries no goal
func TestPlainAgentLaunchResumes(t *testing.T) {
	bin, args, baseArgs, err := plainAgentLaunch(PlainAgentSpec{Resume: "sess-1", Model: "opus"}, "")
	if err != nil || bin != plainAgentCmd {
		t.Fatalf("launch = %q, %v", bin, err)
	}
	if want := []string{"--resume", "sess-1", "--model", "opus"}; !reflect.DeepEqual(args, want) {
		t.Errorf("args = %#v, want %#v", args, want)
	}
	if want := []string{"--model", "opus"}; !reflect.DeepEqual(baseArgs, want) {
		t.Errorf("baseArgs = %#v, want %#v", baseArgs, want)
	}
	if _, _, _, err := plainAgentLaunch(PlainAgentSpec{Harness: "pi", Resume: "sess-1"}, ""); err == nil {
		t.Error("a pi session was reopened as claude's are")
	}
}
