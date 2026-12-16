// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

func TestCreateProjectCommandRejectsMissingPath(t *testing.T) {
	ws := &WshServer{}
	err := ws.CreateProjectCommand(context.Background(), wshrpc.CommandCreateProjectData{
		Name: "x", Path: "/no/such/dir/definitely-missing",
	})
	if err == nil {
		t.Fatal("expected error for a non-existent path")
	}
}

func TestCreateProjectCommandRejectsEmptyName(t *testing.T) {
	ws := &WshServer{}
	err := ws.CreateProjectCommand(context.Background(), wshrpc.CommandCreateProjectData{
		Name: "  ", Path: t.TempDir(),
	})
	if err == nil {
		t.Fatal("expected error for an empty name")
	}
}

func TestCreateProjectCommandWritesValid(t *testing.T) {
	withConfigHome(t, t.TempDir())
	ws := &WshServer{}
	dir := t.TempDir()
	if err := ws.CreateProjectCommand(context.Background(), wshrpc.CommandCreateProjectData{
		Name: "proj", Path: dir,
	}); err != nil {
		t.Fatalf("expected success, got %v", err)
	}
	// the channel exists when the command returns, so the caller's channel refresh finds the new project
	ch, err := wstore.ChannelAtPath(context.Background(), dir)
	if err != nil || ch == nil {
		t.Fatalf("no channel for the registered project (err %v)", err)
	}
}

// The caller reads the config as soon as the command returns (the launcher, a CDP arrange's getfullconfig): the
// project must be in it then, not when the watcher gets to the file event. The watcher watches TestMain's config
// dir, not this test's, so here no event ever comes.
func TestProjectCommandsPublishTheConfigBeforeReturning(t *testing.T) {
	withConfigHome(t, t.TempDir())
	ws := &WshServer{}
	dir := t.TempDir()
	if err := ws.CreateProjectCommand(context.Background(), wshrpc.CommandCreateProjectData{Name: "proj", Path: dir}); err != nil {
		t.Fatalf("create: %v", err)
	}
	if _, ok := wconfig.GetWatcher().GetFullConfig().Projects["proj"]; !ok {
		t.Fatal("createproject returned before its project was in the config")
	}
	if err := ws.DeleteProjectCommand(context.Background(), wshrpc.CommandDeleteProjectData{Name: "proj"}); err != nil {
		t.Fatalf("delete: %v", err)
	}
	if _, ok := wconfig.GetWatcher().GetFullConfig().Projects["proj"]; ok {
		t.Fatal("deleteproject returned with its project still in the config")
	}
}

// A second project at a path already registered is what made the channel named "waveterm" file under the
// group header RW-TEST-CHECKPOINT: the frontend resolves a channel's project by path, and two names at one
// path leave it picking an arbitrary winner. Refuse the registration instead.
func TestCreateProjectCommandRejectsADuplicatePath(t *testing.T) {
	withConfigHome(t, t.TempDir())
	ws := &WshServer{}
	dir := t.TempDir()
	if err := ws.CreateProjectCommand(context.Background(), wshrpc.CommandCreateProjectData{Name: "waveterm", Path: dir}); err != nil {
		t.Fatalf("first registration: %v", err)
	}

	err := ws.CreateProjectCommand(context.Background(), wshrpc.CommandCreateProjectData{Name: "rw-test-checkpoint", Path: dir})
	if err == nil {
		t.Fatal("expected a second project at the same path to be refused")
	}
	// the message has to name the project holding the path — otherwise the user cannot tell what to delete.
	if !strings.Contains(err.Error(), "waveterm") {
		t.Fatalf("error must name the project already there, got %q", err)
	}
}

// re-registering the same project at its own path is an update, not a collision: the launcher persists a
// live-derived project on first launch and must not start failing once it is registered.
func TestCreateProjectCommandAllowsReregisteringItself(t *testing.T) {
	withConfigHome(t, t.TempDir())
	ws := &WshServer{}
	dir := t.TempDir()
	for i := 0; i < 2; i++ {
		if err := ws.CreateProjectCommand(context.Background(), wshrpc.CommandCreateProjectData{Name: "proj", Path: dir}); err != nil {
			t.Fatalf("registration %d: %v", i+1, err)
		}
	}
}

func TestDeleteProjectCommandRejectsEmptyName(t *testing.T) {
	ws := &WshServer{}
	err := ws.DeleteProjectCommand(context.Background(), wshrpc.CommandDeleteProjectData{Name: "  "})
	if err == nil {
		t.Fatal("expected error for an empty name")
	}
}

// The switcher's label and group are written beside the path and read back at once; the key and path stay put, and
// clearing both leaves no empty keys in projects.json.
func TestSetProjectDisplayCommandSetsAndClears(t *testing.T) {
	withConfigHome(t, t.TempDir())
	ws := &WshServer{}
	ctx := context.Background()
	dir := t.TempDir()
	if err := ws.CreateProjectCommand(ctx, wshrpc.CommandCreateProjectData{Name: "SIEM-parser", Path: dir}); err != nil {
		t.Fatalf("create: %v", err)
	}
	if err := ws.SetProjectDisplayCommand(ctx, wshrpc.CommandSetProjectDisplayData{Name: "SIEM-parser", Label: " Parser ", Group: " SIEM "}); err != nil {
		t.Fatalf("set: %v", err)
	}
	p := wconfig.GetWatcher().GetFullConfig().Projects["SIEM-parser"]
	if p.Label != "Parser" || p.Group != "SIEM" || p.Path != dir {
		t.Fatalf("after set got %+v", p)
	}
	// a label equal to the key is no label
	if err := ws.SetProjectDisplayCommand(ctx, wshrpc.CommandSetProjectDisplayData{Name: "SIEM-parser", Label: "SIEM-parser"}); err != nil {
		t.Fatalf("clear: %v", err)
	}
	p = wconfig.GetWatcher().GetFullConfig().Projects["SIEM-parser"]
	if p.Label != "" || p.Group != "" || p.Path != dir {
		t.Fatalf("after clear got %+v", p)
	}
	m, _ := wconfig.ReadWaveHomeConfigFile(wconfig.ProjectsFile)
	if _, ok := m.GetMap("SIEM-parser")["label"]; ok {
		t.Fatal("a cleared label left its key in projects.json")
	}
}

func TestSetProjectDisplayCommandRejectsAnUnknownProject(t *testing.T) {
	withConfigHome(t, t.TempDir())
	ws := &WshServer{}
	err := ws.SetProjectDisplayCommand(context.Background(), wshrpc.CommandSetProjectDisplayData{Name: "nope", Label: "x"})
	if err == nil {
		t.Fatal("expected an unknown project to be refused")
	}
}
