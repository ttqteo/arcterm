// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentsessions"
	"github.com/wavetermdev/waveterm/pkg/claudequota"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/remotemode"
	"github.com/wavetermdev/waveterm/pkg/runroute"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

func TestProjectDefaultModel(t *testing.T) {
	catalog := []runroute.ModelEntry{
		{Runtime: "claude", Model: "haiku-default", Default: true},
		{Runtime: "claude", Model: "opus"},
		{Runtime: "claude", Model: "sonnet"},
	}
	noDefault := []runroute.ModelEntry{{Runtime: "claude", Model: "opus"}, {Runtime: "claude", Model: "sonnet"}}
	cases := []struct {
		name      string
		route     *waveobj.RoutePin
		prefRT    string
		prefModel string
		catalog   []runroute.ModelEntry
		want      string
	}{
		{"the channel's claude route wins over every other rung",
			&waveobj.RoutePin{Runtime: "claude", Model: "opus"}, "claude", "sonnet", catalog, "opus"},
		{"the route is trimmed",
			&waveobj.RoutePin{Runtime: "claude", Model: " opus "}, "claude", "sonnet", catalog, "opus"},
		{"a route without a model leaves the choice to the app's preferred route",
			&waveobj.RoutePin{Runtime: "claude"}, "claude", "sonnet", catalog, "sonnet"},
		{"a route of another runtime is not a claude model",
			&waveobj.RoutePin{Runtime: "pi", Model: "opencode/deepseek-v4-pro"}, "claude", "sonnet", catalog, "sonnet"},
		{"no route: the app's preferred claude route",
			nil, "claude", "sonnet", catalog, "sonnet"},
		{"a preferred route of another runtime falls to the catalog's own default",
			nil, "pi", "opencode/deepseek-v4-flash", catalog, "haiku-default"},
		{"a preferred claude route with no model falls to the catalog's default",
			nil, "claude", "", catalog, "haiku-default"},
		{"no preferred route: the catalog's default",
			nil, "", "", catalog, "haiku-default"},
		{"nothing names a model: none picked, claude's own default",
			nil, "", "", noDefault, ""},
		{"an empty catalog and nothing else: none picked",
			nil, "", "", nil, ""},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := projectDefaultModel(c.route, c.prefRT, c.prefModel, c.catalog); got != c.want {
				t.Errorf("projectDefaultModel = %q, want %q", got, c.want)
			}
		})
	}
}

func TestModelChoices(t *testing.T) {
	cases := []struct {
		name    string
		catalog []runroute.ModelEntry
		want    []remotemode.ModelChoice
	}{
		{"aliases in catalog order, labels capitalized, a repeat dropped",
			[]runroute.ModelEntry{{Model: "opus"}, {Model: "sonnet"}, {Model: "haiku"}, {Model: "sonnet"}},
			[]remotemode.ModelChoice{{Id: "opus", Label: "Opus"}, {Id: "sonnet", Label: "Sonnet"}, {Id: "haiku", Label: "Haiku"}}},
		{"a settings default that is not an alias is listed first, its id as its label",
			[]runroute.ModelEntry{{Model: "claude-opus-5-5", Default: true}, {Model: "opus"}, {Model: "sonnet"}},
			[]remotemode.ModelChoice{{Id: "claude-opus-5-5", Label: "claude-opus-5-5"}, {Id: "opus", Label: "Opus"}, {Id: "sonnet", Label: "Sonnet"}}},
		{"a settings default that is an alias stays where the alias is, once",
			[]runroute.ModelEntry{{Model: "sonnet", Default: true}, {Model: "opus"}, {Model: "sonnet"}},
			[]remotemode.ModelChoice{{Id: "opus", Label: "Opus"}, {Id: "sonnet", Label: "Sonnet"}}},
		{"a blank id is not a choice",
			[]runroute.ModelEntry{{Model: " "}, {Model: "haiku"}},
			[]remotemode.ModelChoice{{Id: "haiku", Label: "Haiku"}}},
		{"only a default: it is the only choice",
			[]runroute.ModelEntry{{Model: "claude-opus-5-5", Default: true}},
			[]remotemode.ModelChoice{{Id: "claude-opus-5-5", Label: "claude-opus-5-5"}}},
		{"no catalog: an empty list, not nil", nil, []remotemode.ModelChoice{}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := modelChoices(c.catalog)
			if got == nil || !reflect.DeepEqual(got, c.want) {
				t.Errorf("modelChoices = %#v, want %#v", got, c.want)
			}
		})
	}
}

// the real project list, channels, catalog, settings and quota are the machine's own; a test names its own
type remoteFixture struct {
	found     []agentsessions.ClaudeProject
	channels  []*waveobj.Channel
	chanErr   error
	catalog   []runroute.ModelEntry
	prefRT    string
	prefModel string
	quota     *claudequota.Quota
	now       time.Time
}

func useRemoteFixture(t *testing.T, f remoteFixture) {
	t.Helper()
	oldList, oldChans, oldModels, oldPref, oldQuota, oldNow := remoteProjectList, remoteChannels, remoteModels, remotePreferredRoute, remoteQuota, remoteNow
	t.Cleanup(func() {
		remoteProjectList, remoteChannels, remoteModels, remotePreferredRoute, remoteQuota, remoteNow = oldList, oldChans, oldModels, oldPref, oldQuota, oldNow
	})
	remoteProjectList = func() []agentsessions.ClaudeProject { return f.found }
	remoteChannels = func(context.Context) ([]*waveobj.Channel, error) { return f.channels, f.chanErr }
	remoteModels = func(context.Context) []runroute.ModelEntry { return f.catalog }
	remotePreferredRoute = func() (string, string) { return f.prefRT, f.prefModel }
	remoteQuota = func(context.Context) *claudequota.Quota { return f.quota }
	remoteNow = func() time.Time { return f.now }
}

func channelWithRoute(path string, route *waveobj.RoutePin) *waveobj.Channel {
	ch := &waveobj.Channel{OID: "ch-" + path, Name: path, ProjectPath: path, Meta: waveobj.MetaMapType{}}
	if route != nil {
		ch.Meta[jarvis.MetaKey_JarvisProfile] = waveobj.ProfileOverride{Route: route}
	}
	return ch
}

func TestRemoteProjects(t *testing.T) {
	now := time.Date(2026, 11, 29, 12, 0, 0, 0, time.UTC)
	pct := 72.0
	reset := time.Date(2026, 11, 29, 18, 40, 0, 0, time.UTC).Unix()
	useRemoteFixture(t, remoteFixture{
		found: []agentsessions.ClaudeProject{
			{Path: "/code/alpha", Name: "alpha", LastActiveTs: 3000, Sessions: 4},
			{Path: "/code/beta", Name: "beta", LastActiveTs: 2000, Sessions: 2},
			{Path: "/code/gamma", Name: "gamma", LastActiveTs: 1000, Sessions: 1},
		},
		channels: []*waveobj.Channel{
			channelWithRoute("/code/alpha", &waveobj.RoutePin{Runtime: "claude", Model: "opus"}),
			channelWithRoute("/code/beta", &waveobj.RoutePin{Runtime: "pi", Model: "opencode/deepseek-v4-pro"}),
			// gamma has a channel with no override at all
			channelWithRoute("/code/gamma", nil),
		},
		catalog: []runroute.ModelEntry{
			{Runtime: "claude", Model: "sonnet", Default: true},
			{Runtime: "claude", Model: "opus"},
			{Runtime: "claude", Model: "sonnet"},
			{Runtime: "claude", Model: "haiku"},
		},
		prefRT: "claude", prefModel: "haiku",
		quota: &claudequota.Quota{FiveHourPct: &pct, FiveHourReset: &reset},
		now:   now,
	})
	got, err := RemoteProjects(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	want := remotemode.NewAgentOptions{
		Projects: []remotemode.ProjectChoice{
			// the channel's own claude route
			{Name: "alpha", Path: "/code/alpha", LastActive: 3000, Model: "opus"},
			// a route of another runtime is skipped: the app's preferred claude route
			{Name: "beta", Path: "/code/beta", LastActive: 2000, Model: "haiku"},
			{Name: "gamma", Path: "/code/gamma", LastActive: 1000, Model: "haiku"},
		},
		Models: []remotemode.ModelChoice{{Id: "opus", Label: "Opus"}, {Id: "sonnet", Label: "Sonnet"}, {Id: "haiku", Label: "Haiku"}},
		Quota:  "5-hour window 72% used, resets at 18:40. This agent starts anyway.",
	}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("RemoteProjects =\n %#v\nwant\n %#v", got, want)
	}
}

// the sheet sends the model it shows, and the create refuses one the list does not name: a project's default that the
// catalog's aliases leave out must be a choice too
func TestRemoteProjectsListsTheDefaultsItNames(t *testing.T) {
	useRemoteFixture(t, remoteFixture{
		found:    []agentsessions.ClaudeProject{{Path: "/code/alpha", Name: "alpha", LastActiveTs: 1}},
		channels: []*waveobj.Channel{channelWithRoute("/code/alpha", &waveobj.RoutePin{Runtime: "claude", Model: "claude-opus-5-5"})},
		catalog:  []runroute.ModelEntry{{Runtime: "claude", Model: "opus"}, {Runtime: "claude", Model: "sonnet"}},
		now:      time.Now(),
	})
	got, err := RemoteProjects(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if got.Projects[0].Model != "claude-opus-5-5" {
		t.Fatalf("default model = %q, want the route's", got.Projects[0].Model)
	}
	ids := map[string]bool{}
	for _, m := range got.Models {
		if ids[m.Id] {
			t.Errorf("model %q is listed twice: %+v", m.Id, got.Models)
		}
		ids[m.Id] = true
	}
	if !ids["claude-opus-5-5"] || !ids["opus"] || !ids["sonnet"] {
		t.Errorf("models = %+v, want the aliases and the project's default", got.Models)
	}
}

// the phone reads [] where there is nothing, never null
func TestRemoteProjectsEmptyListsAreArrays(t *testing.T) {
	useRemoteFixture(t, remoteFixture{now: time.Now()})
	got, err := RemoteProjects(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(got)
	if err != nil {
		t.Fatal(err)
	}
	if string(raw) != `{"projects":[],"models":[],"quota":""}` {
		t.Errorf("empty options = %s", raw)
	}
}

func TestRemoteProjectsQuotaIsAskedOnlyAboveTheLine(t *testing.T) {
	now := time.Date(2026, 11, 29, 12, 0, 0, 0, time.UTC)
	reset := time.Date(2026, 11, 29, 18, 40, 0, 0, time.UTC).Unix()
	past := now.Add(-time.Minute).Unix()
	low, high := 69.0, 90.0
	for name, q := range map[string]*claudequota.Quota{
		"no quota":          nil,
		"under 70":          {FiveHourPct: &low, FiveHourReset: &reset},
		"a reset not ahead": {FiveHourPct: &high, FiveHourReset: &past},
		"no five-hour use":  {FiveHourReset: &reset},
	} {
		t.Run(name, func(t *testing.T) {
			useRemoteFixture(t, remoteFixture{quota: q, now: now})
			got, err := RemoteProjects(context.Background())
			if err != nil {
				t.Fatal(err)
			}
			if got.Quota != "" {
				t.Errorf("quota = %q, want none", got.Quota)
			}
		})
	}
}

func TestRemoteProjectsFailsWhenTheChannelsCannotBeRead(t *testing.T) {
	useRemoteFixture(t, remoteFixture{
		found:   []agentsessions.ClaudeProject{{Path: "/code/alpha", Name: "alpha"}},
		chanErr: errors.New("db is locked"),
		now:     time.Now(),
	})
	_, err := RemoteProjects(context.Background())
	if err == nil || !strings.Contains(err.Error(), "db is locked") {
		t.Fatalf("err = %v, want one naming why the channels could not be read", err)
	}
}

// ---- RemoteNewAgent ----

type spawnCall struct {
	spec  jarvis.PlainAgentSpec
	calls int
}

// useRemoteWindow gives the client the windows named, each its own workspace "ws-<window id>".
func useRemoteWindow(t *testing.T, windowIds ...string) {
	t.Helper()
	oldClient, oldWindow := remoteClientData, remoteWindow
	t.Cleanup(func() { remoteClientData, remoteWindow = oldClient, oldWindow })
	remoteClientData = func(context.Context) (*waveobj.Client, error) {
		return &waveobj.Client{OID: "client", WindowIds: windowIds}, nil
	}
	remoteWindow = func(_ context.Context, id string) (*waveobj.Window, error) {
		return &waveobj.Window{OID: id, WorkspaceId: "ws-" + id}, nil
	}
}

// stubSpawn replaces the agent's start: the hook's own work is what is under test.
func stubSpawn(t *testing.T, tab string, err error) *spawnCall {
	t.Helper()
	got := &spawnCall{}
	old := jarvis.SpawnPlainAgent
	t.Cleanup(func() { jarvis.SpawnPlainAgent = old })
	jarvis.SpawnPlainAgent = func(_ context.Context, spec jarvis.PlainAgentSpec) (string, string, error) {
		got.calls++
		got.spec = spec
		if err != nil {
			return "", "", err
		}
		return tab, "block-of-" + tab, nil
	}
	return got
}

// a start wavesrv makes runs the harness sync the desk runs before a launch; useSpawnSync counts it, so a test never runs
// it over the user's home
func useSpawnSync(t *testing.T, err error) *int {
	t.Helper()
	useAgentSyncHome(t)
	calls := new(int)
	old := spawnAgentSync
	t.Cleanup(func() { spawnAgentSync = old })
	spawnAgentSync = func() error { *calls++; return err }
	return calls
}

func TestRemoteNewAgentStartsInTheFirstWindowsWorkspace(t *testing.T) {
	withConfigHome(t, t.TempDir())
	useRemoteWindow(t, "w1", "w2")
	syncs := useSpawnSync(t, nil)
	spawn := stubSpawn(t, "tab-new", nil)
	dir := t.TempDir()

	tab, err := RemoteNewAgent(context.Background(), remotemode.NewAgentRequest{Path: dir, Goal: "fix the build", Model: "opus"}, "alpha")
	if err != nil {
		t.Fatal(err)
	}
	if tab != "tab-new" {
		t.Errorf("tab = %q, want the spawned agent's", tab)
	}
	if spawn.calls != 1 {
		t.Fatalf("SpawnPlainAgent called %d times, want 1", spawn.calls)
	}
	want := jarvis.PlainAgentSpec{WorkspaceId: "ws-w1", ProjectName: "alpha", Cwd: dir, Goal: "fix the build", Model: "opus"}
	// DeepEqual, not ==: the spec carries meta maps now, which stay nil on the phone's start
	if !reflect.DeepEqual(spawn.spec, want) {
		t.Errorf("spec = %+v, want %+v", spawn.spec, want)
	}
	// the argv the spawn builds from it: the picked model, then the goal
	args, _ := jarvis.PlainAgentArgs(spawn.spec.Model, spawn.spec.Goal)
	if !reflect.DeepEqual(args, []string{"--model", "opus", "fix the build"}) {
		t.Errorf("args = %q", args)
	}
	if *syncs != 1 {
		t.Errorf("harness sync ran %d times, want once before the start", *syncs)
	}
}

func TestRemoteNewAgentNoModelLeavesClaudesDefault(t *testing.T) {
	withConfigHome(t, t.TempDir())
	useRemoteWindow(t, "w1")
	useSpawnSync(t, nil)
	spawn := stubSpawn(t, "tab-new", nil)
	if _, err := RemoteNewAgent(context.Background(), remotemode.NewAgentRequest{Path: t.TempDir(), Goal: "look around"}, "alpha"); err != nil {
		t.Fatal(err)
	}
	if args, _ := jarvis.PlainAgentArgs(spawn.spec.Model, spawn.spec.Goal); !reflect.DeepEqual(args, []string{"look around"}) {
		t.Errorf("args = %q, want the goal alone", args)
	}
}

func TestRemoteNewAgentRegistersAProjectNotRegisteredYet(t *testing.T) {
	withConfigHome(t, t.TempDir())
	useRemoteWindow(t, "w1")
	useSpawnSync(t, nil)
	stubSpawn(t, "tab-new", nil)
	dir := t.TempDir()
	if _, err := RemoteNewAgent(context.Background(), remotemode.NewAgentRequest{Path: dir, Goal: "go"}, "alpha"); err != nil {
		t.Fatal(err)
	}
	if name, ok := wconfig.ProjectNameAtPath(dir); !ok || name != "alpha" {
		t.Errorf("project at the path = (%q, %v), want alpha", name, ok)
	}
	// the registration makes its channel, as the New project picker's does
	if ch, err := wstore.ChannelAtPath(context.Background(), dir); err != nil || ch == nil {
		t.Errorf("no channel for the registered project (err %v)", err)
	}
}

// the picker's name can already be registered somewhere else: registering would move that project
func TestRemoteNewAgentLeavesAProjectNamedElsewhereAlone(t *testing.T) {
	withConfigHome(t, t.TempDir())
	useRemoteWindow(t, "w1")
	useSpawnSync(t, nil)
	spawn := stubSpawn(t, "tab-new", nil)
	registered, other := t.TempDir(), t.TempDir()
	if err := registerProject(context.Background(), "alpha", registered); err != nil {
		t.Fatal(err)
	}
	if _, err := RemoteNewAgent(context.Background(), remotemode.NewAgentRequest{Path: other, Goal: "go"}, "alpha"); err != nil {
		t.Fatal(err)
	}
	if name, ok := wconfig.ProjectNameAtPath(registered); !ok || name != "alpha" {
		t.Errorf("alpha no longer at its own path: (%q, %v)", name, ok)
	}
	if name, ok := wconfig.ProjectNameAtPath(other); ok {
		t.Errorf("the other folder was registered as %q", name)
	}
	// the agent still starts, its tab carrying the name
	if spawn.calls != 1 || spawn.spec.ProjectName != "alpha" || spawn.spec.Cwd != other {
		t.Errorf("spawn = %+v after %d calls, want one start of alpha in %s", spawn.spec, spawn.calls, other)
	}
}

// and the path can already be registered under another name: the desk refuses the second registration, the phone starts
func TestRemoteNewAgentLeavesAPathRegisteredUnderAnotherNameAlone(t *testing.T) {
	withConfigHome(t, t.TempDir())
	useRemoteWindow(t, "w1")
	useSpawnSync(t, nil)
	spawn := stubSpawn(t, "tab-new", nil)
	dir := t.TempDir()
	if err := registerProject(context.Background(), "waveterm", dir); err != nil {
		t.Fatal(err)
	}
	if _, err := RemoteNewAgent(context.Background(), remotemode.NewAgentRequest{Path: dir, Goal: "go"}, "alpha"); err != nil {
		t.Fatal(err)
	}
	if name, _ := wconfig.ProjectNameAtPath(dir); name != "waveterm" {
		t.Errorf("project at the path = %q, want waveterm kept", name)
	}
	if spawn.calls != 1 || spawn.spec.ProjectName != "alpha" {
		t.Errorf("spawn = %+v after %d calls, want one start with the picker's name", spawn.spec, spawn.calls)
	}
}

func TestRemoteNewAgentWithNoWindowSaysSo(t *testing.T) {
	withConfigHome(t, t.TempDir())
	useRemoteWindow(t) // the client has no window
	syncs := useSpawnSync(t, nil)
	spawn := stubSpawn(t, "tab-new", nil)
	dir := t.TempDir()

	tab, err := RemoteNewAgent(context.Background(), remotemode.NewAgentRequest{Path: dir, Goal: "go"}, "alpha")
	const text = "arcterm has no window open on the PC. Open a window there, then press Start agent again."
	if err == nil || err.Error() != text {
		t.Fatalf("err = %v, want exactly %q", err, text)
	}
	if tab != "" {
		t.Errorf("tab = %q, want none", tab)
	}
	if spawn.calls != 0 || *syncs != 0 {
		t.Errorf("spawned %d, synced %d: a failed window lookup does neither", spawn.calls, *syncs)
	}
	if name, ok := wconfig.ProjectNameAtPath(dir); ok {
		t.Errorf("a create that could not start registered the project as %q", name)
	}
}

func TestRemoteNewAgentClientReadFailureIsAFailedCreate(t *testing.T) {
	withConfigHome(t, t.TempDir())
	useSpawnSync(t, nil)
	spawn := stubSpawn(t, "tab-new", nil)
	old := remoteClientData
	t.Cleanup(func() { remoteClientData = old })
	remoteClientData = func(context.Context) (*waveobj.Client, error) { return nil, errors.New("store closed") }
	_, err := RemoteNewAgent(context.Background(), remotemode.NewAgentRequest{Path: t.TempDir(), Goal: "go"}, "alpha")
	if err == nil || !strings.Contains(err.Error(), "store closed") || spawn.calls != 0 {
		t.Errorf("err = %v, spawn calls = %d", err, spawn.calls)
	}
}

func TestRemoteNewAgentPassesAFailedStartOn(t *testing.T) {
	withConfigHome(t, t.TempDir())
	useRemoteWindow(t, "w1")
	useSpawnSync(t, nil)
	stubSpawn(t, "", errors.New("registering claude folder trust for x: disk full"))
	tab, err := RemoteNewAgent(context.Background(), remotemode.NewAgentRequest{Path: t.TempDir(), Goal: "go"}, "alpha")
	if err == nil || err.Error() != "registering claude folder trust for x: disk full" || tab != "" {
		t.Errorf("tab = %q, err = %v, want the start's own reason", tab, err)
	}
}

// the desk shows a failed sync as a warning and launches anyway
func TestRemoteNewAgentStartsAfterAFailedSync(t *testing.T) {
	withConfigHome(t, t.TempDir())
	useRemoteWindow(t, "w1")
	syncs := useSpawnSync(t, errors.New("steering doc is read-only"))
	spawn := stubSpawn(t, "tab-new", nil)
	tab, err := RemoteNewAgent(context.Background(), remotemode.NewAgentRequest{Path: t.TempDir(), Goal: "go"}, "alpha")
	if err != nil || tab != "tab-new" {
		t.Fatalf("tab = %q, err = %v, want the agent started", tab, err)
	}
	if *syncs != 1 || spawn.calls != 1 {
		t.Errorf("synced %d, spawned %d, want one each", *syncs, spawn.calls)
	}
}

// a folder that is gone since the list was read cannot be registered, so the create fails with why
func TestRemoteNewAgentFailsWhenTheFolderIsGone(t *testing.T) {
	withConfigHome(t, t.TempDir())
	useRemoteWindow(t, "w1")
	useSpawnSync(t, nil)
	spawn := stubSpawn(t, "tab-new", nil)
	_, err := RemoteNewAgent(context.Background(), remotemode.NewAgentRequest{Path: "/no/such/dir/definitely-missing", Goal: "go"}, "alpha")
	if err == nil || !strings.Contains(err.Error(), "does not exist") || spawn.calls != 0 {
		t.Errorf("err = %v, spawn calls = %d", err, spawn.calls)
	}
}
