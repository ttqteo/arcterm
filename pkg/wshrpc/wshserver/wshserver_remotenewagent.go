// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"log"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/agentsync"
	"github.com/wavetermdev/waveterm/pkg/claudequota"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/remotemode"
	"github.com/wavetermdev/waveterm/pkg/runroute"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wcore"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// errRemoteNoWindow is the Sheet-failed board's text: the phone's owner is away from the desk, and an agent's tab
// needs one of the app's windows to live in.
var errRemoteNoWindow = errors.New("arcterm has no window open on the PC. Open a window there, then press Start agent again.")

// What the phone's new-agent hooks read from the machine, as vars so tests give them fixtures.
var (
	remoteProjectList = pickerProjects
	remoteChannels    = wstore.GetChannels
	remoteModels      = func(ctx context.Context) []runroute.ModelEntry { return runroute.ModelsForRuntime(ctx, "claude") }
	// remotePreferredRoute is the app's preferred route (Settings): its runtime and model.
	remotePreferredRoute = func() (runtime, model string) {
		s := wconfig.GetWatcher().GetFullConfig().Settings
		return s.HarnessPreferredRuntime, s.HarnessPreferredModel
	}
	remoteQuota = claudequota.Get
	remoteNow   = time.Now
	// the client's windows, as the first one is where a new tab goes
	remoteClientData = wcore.GetClientData
	remoteWindow     = wcore.GetWindow
	// remoteAgentSync is the harness sync the desk runs before it launches an agent
	remoteAgentSync = func() error {
		_, err := agentsync.Apply(defaultPaths(), false)
		return err
	}
)

// RemoteProjects is remotemode.ProjectsHook: the folders the New agent sheet lists (the New project picker's list),
// each with the model it starts with, the models the sheet offers, and the quota line.
func RemoteProjects(ctx context.Context) (remotemode.NewAgentOptions, error) {
	found := remoteProjectList()
	channels, err := remoteChannels(ctx)
	if err != nil {
		return remotemode.NewAgentOptions{}, fmt.Errorf("reading the projects' channels: %w", err)
	}
	catalog := remoteModels(ctx)
	prefRuntime, prefModel := remotePreferredRoute()
	choices := modelChoices(catalog)
	listed := make(map[string]bool, len(choices))
	for _, m := range choices {
		listed[m.Id] = true
	}
	projects := make([]remotemode.ProjectChoice, 0, len(found))
	for _, p := range found {
		var route *waveobj.RoutePin
		if override := jarvis.OverrideFromMeta(wstore.MatchChannelAtPath(channels, p.Path)); override != nil {
			route = override.Route
		}
		model := projectDefaultModel(route, prefRuntime, prefModel, catalog)
		// the sheet sends the model it shows and the create refuses one the list does not name, so a default that is
		// no alias (a route pinned to a dated id) is a choice too
		if model != "" && !listed[model] {
			listed[model] = true
			choices = append(choices, remotemode.ModelChoice{Id: model, Label: model})
		}
		projects = append(projects, remotemode.ProjectChoice{Name: p.Name, Path: p.Path, LastActive: p.LastActiveTs, Model: model})
	}
	return remotemode.NewAgentOptions{Projects: projects, Models: choices, Quota: remoteQuotaLine(ctx)}, nil
}

// projectDefaultModel is the model a project's new agent starts with, the first of: its channel's override route when
// that is a claude route naming a model; the app's preferred route when that is claude and names a model; the model
// claude's own settings name (the catalog's Default entry). "" when none is named: claude then chooses, with no --model.
func projectDefaultModel(route *waveobj.RoutePin, prefRuntime, prefModel string, catalog []runroute.ModelEntry) string {
	if route != nil && route.Runtime == "claude" {
		if m := strings.TrimSpace(route.Model); m != "" {
			return m
		}
	}
	if prefRuntime == "claude" {
		if m := strings.TrimSpace(prefModel); m != "" {
			return m
		}
	}
	for _, e := range catalog {
		if m := strings.TrimSpace(e.Model); e.Default && m != "" {
			return m
		}
	}
	return ""
}

// modelChoices is the sheet's model row from claude's catalog: the aliases in catalog order, each labelled with its id
// capitalized. The settings default (the entry marked Default) joins them first, labelled with its id, when it is no
// alias. Never nil, and no id twice.
func modelChoices(catalog []runroute.ModelEntry) []remotemode.ModelChoice {
	choices := []remotemode.ModelChoice{}
	seen := map[string]bool{}
	var settingsDefault string
	for _, e := range catalog {
		id := strings.TrimSpace(e.Model)
		switch {
		case id == "":
		case e.Default:
			if settingsDefault == "" {
				settingsDefault = id
			}
		case !seen[id]:
			seen[id] = true
			choices = append(choices, remotemode.ModelChoice{Id: id, Label: capitalizeWord(id)})
		}
	}
	if settingsDefault != "" && !seen[settingsDefault] {
		choices = append([]remotemode.ModelChoice{{Id: settingsDefault, Label: settingsDefault}}, choices...)
	}
	return choices
}

func capitalizeWord(s string) string {
	r, n := utf8.DecodeRuneInString(s)
	if n == 0 {
		return s
	}
	return string(unicode.ToUpper(r)) + s[n:]
}

// remoteQuotaLine is the sheet's quota line: informational, "" when the 5-hour window is not near its end.
func remoteQuotaLine(ctx context.Context) string {
	q := remoteQuota(ctx)
	if q == nil {
		return ""
	}
	return remotemode.NewAgentQuotaLine(q.FiveHourPct, q.FiveHourReset, remoteNow(), nil)
}

// RemoteNewAgent is remotemode.NewAgentHook: it opens a plain claude agent for the phone in the project at req.Path
// (the listed project projectName) and returns its tab. The tab goes in the first window's workspace, wavesrv making
// it itself since the phone's owner is away from the desk.
func RemoteNewAgent(ctx context.Context, req remotemode.NewAgentRequest, projectName string) (string, error) {
	// the window first: a create that cannot start leaves nothing registered
	workspaceId, err := remoteWorkspaceId(ctx)
	if err != nil {
		return "", err
	}
	if err := ensureRemoteProject(ctx, projectName, req.Path); err != nil {
		return "", err
	}
	// the desk shows a failed sync as a warning and launches anyway
	if err := remoteAgentSync(); err != nil {
		log.Printf("remote new agent: syncing harness config before the start: %v\n", err)
	}
	tab, _, err := jarvis.SpawnPlainAgent(ctx, jarvis.PlainAgentSpec{
		WorkspaceId: workspaceId,
		ProjectName: projectName,
		Cwd:         req.Path,
		Goal:        req.Goal,
		Model:       req.Model,
	})
	if err != nil {
		return "", err
	}
	return tab, nil
}

// remoteWorkspaceId is the workspace of the client's first window, as the cockpit's own tab creation picks it.
func remoteWorkspaceId(ctx context.Context) (string, error) {
	client, err := remoteClientData(ctx)
	if err != nil {
		return "", fmt.Errorf("reading the app's windows: %w", err)
	}
	if len(client.WindowIds) == 0 {
		return "", errRemoteNoWindow
	}
	win, err := remoteWindow(ctx, client.WindowIds[0])
	if err != nil {
		return "", fmt.Errorf("reading the app's first window: %w", err)
	}
	return win.WorkspaceId, nil
}

// ensureRemoteProject registers the listed folder as a project, with its channel, the way the New project picker does.
// It leaves alone a registration that is somebody else's: the folder already registered under another name (a second
// would be refused), and a name registered at another folder (registering would move that project). The agent starts
// in both, its tab carrying the picker's name.
func ensureRemoteProject(ctx context.Context, name, path string) error {
	at, atPath := wconfig.ProjectNameAtPath(path)
	switch {
	case atPath && at != name:
		return nil
	case atPath:
		// already this project: only make sure its channel is there
		if _, err := wstore.EnsureChannelAtPath(ctx, name, path); err != nil {
			return fmt.Errorf("making the channel of project %q: %w", name, err)
		}
		return nil
	case projectNameRegistered(name):
		return nil
	}
	return registerProject(ctx, name, path)
}

// projectNameRegistered is whether a project of that name is in the projects file, at whichever folder.
func projectNameRegistered(name string) bool {
	m, _ := wconfig.ReadWaveHomeConfigFile(wconfig.ProjectsFile)
	_, ok := m[name]
	return ok
}
