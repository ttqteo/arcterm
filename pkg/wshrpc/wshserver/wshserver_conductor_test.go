// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"os"
	"runtime"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/machineid"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

const conductorTestProject = "proj"

// conductorRig scripts what the conductor's start reads and calls outside the store: the project registry, the first
// window's workspace and the tab start. The stub inserts the tab it "opens" with the meta the spec asked for, so the
// start's own check that a conductor's tab still exists reads a real store.
type conductorRig struct {
	dir      string
	mu       sync.Mutex
	specs    []jarvis.PlainAgentSpec
	tabs     []string
	spawnErr error
}

func newConductorRig(t *testing.T) *conductorRig {
	t.Helper()
	rig := &conductorRig{dir: t.TempDir()}
	t.Cleanup(effortstore.UseRootForTest(t.TempDir()))
	useRemoteWindow(t, "w1")
	oldPath, oldSpawn := conductorProjectPath, jarvis.SpawnPlainAgent
	t.Cleanup(func() { conductorProjectPath, jarvis.SpawnPlainAgent = oldPath, oldSpawn })
	conductorProjectPath = func(project string) string {
		if project == conductorTestProject {
			return rig.dir
		}
		return ""
	}
	jarvis.SpawnPlainAgent = func(ctx context.Context, spec jarvis.PlainAgentSpec) (string, string, error) {
		rig.mu.Lock()
		defer rig.mu.Unlock()
		rig.specs = append(rig.specs, spec)
		if rig.spawnErr != nil {
			return "", "", rig.spawnErr
		}
		tab := uuid.NewString()
		if err := wstore.DBInsert(ctx, &waveobj.Tab{OID: tab, Meta: spec.TabMeta}); err != nil {
			return "", "", err
		}
		rig.tabs = append(rig.tabs, tab)
		return tab, "block-of-" + tab, nil
	}
	return rig
}

// newConductorEffort stores an active initiative of the test project with chunks a (pending) and b (done), and the
// conductor record c (nil for none).
func newConductorEffort(t *testing.T, c *waveobj.EffortConductor) string {
	t.Helper()
	e := &waveobj.Effort{
		Title: "Ship the sync", Status: "active", Project: conductorTestProject, Conductor: c,
		Chunks: []waveobj.EffortChunk{{Label: "a", Status: "pending"}, {Label: "b", Status: "done"}},
	}
	if err := effortstore.Create(context.Background(), e); err != nil {
		t.Fatal(err)
	}
	return e.OID
}

func conductorOf(t *testing.T, oid string) *waveobj.EffortConductor {
	t.Helper()
	e, err := effortstore.Get(context.Background(), oid)
	if err != nil {
		t.Fatal(err)
	}
	return e.Conductor
}

// liveTab inserts a tab that exists and returns its id.
func liveTab(t *testing.T) string {
	t.Helper()
	id := uuid.NewString()
	if err := wstore.DBInsert(context.Background(), &waveobj.Tab{OID: id, Meta: waveobj.MetaMapType{}}); err != nil {
		t.Fatal(err)
	}
	return id
}

func setEffort(t *testing.T, oid string, fn func(*waveobj.Effort)) {
	t.Helper()
	if err := effortstore.Update(context.Background(), oid, func(e *waveobj.Effort) error { fn(e); return nil }); err != nil {
		t.Fatal(err)
	}
}

func TestEffortAutoRefusals(t *testing.T) {
	ctx := context.Background()
	ws := &WshServer{}
	live := liveTab(t)
	cases := []struct {
		name  string
		setup func(t *testing.T, oid string)
		oid   func(oid string) string
		want  []string
	}{
		{name: "a missing initiative", oid: func(string) string { return "no-such-effort" }, want: []string{"no-such-effort"}},
		{name: "an empty oid", oid: func(string) string { return "" }, want: []string{"initiative"}},
		{name: "a done initiative", setup: func(t *testing.T, oid string) { setEffort(t, oid, func(e *waveobj.Effort) { e.Status = "done" }) },
			want: []string{"EC-CONDUCTOR-STATUS", "done"}},
		{name: "an archived initiative", setup: func(t *testing.T, oid string) { setEffort(t, oid, func(e *waveobj.Effort) { e.Status = "archived" }) },
			want: []string{"EC-CONDUCTOR-STATUS", "archived"}},
		{name: "no project", setup: func(t *testing.T, oid string) { setEffort(t, oid, func(e *waveobj.Effort) { e.Project = "" }) },
			want: []string{"EC-CONDUCTOR-PROJECT", "wsh effort project"}},
		{name: "a project the registry has no folder for",
			setup: func(t *testing.T, oid string) {
				setEffort(t, oid, func(e *waveobj.Effort) { e.Project = "unregistered" })
			},
			want: []string{"EC-CONDUCTOR-PROJECT", "unregistered", "wsh effort project"}},
		{name: "a conductor whose tab is still there",
			setup: func(t *testing.T, oid string) {
				setEffort(t, oid, func(e *waveobj.Effort) { e.Conductor = &waveobj.EffortConductor{Tab: live, HandoffTs: 9} })
			},
			want: []string{"EC-CONDUCTOR-EXISTS", live}},
		{name: "a finished initiative that waits for its Merge",
			setup: func(t *testing.T, oid string) {
				setEffort(t, oid, func(e *waveobj.Effort) {
					e.Conductor = &waveobj.EffortConductor{Tab: "gone", HandoffTs: 9, Finished: true, Landing: "branch", Branch: "wave/init-abc", Worktree: "/trees/init-abc"}
				})
			},
			want: []string{"EC-CONDUCTOR-REVIEW", "wave/init-abc", "Merge"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			rig := newConductorRig(t)
			oid := newConductorEffort(t, nil)
			if tc.setup != nil {
				tc.setup(t, oid)
			}
			before, err := effortstore.Get(ctx, oid)
			if err != nil {
				t.Fatal(err)
			}
			target := oid
			if tc.oid != nil {
				target = tc.oid(oid)
			}
			_, err = ws.EffortAutoCommand(ctx, wshrpc.CommandEffortAutoData{EffortOID: target, Goal: "ship it"})
			if err == nil {
				t.Fatal("want a refusal")
			}
			for _, w := range tc.want {
				if !strings.Contains(err.Error(), w) {
					t.Errorf("refusal %q does not name %q", err, w)
				}
			}
			if len(rig.specs) != 0 {
				t.Errorf("a refused start opened %d tabs", len(rig.specs))
			}
			after, err := effortstore.Get(ctx, oid)
			if err != nil {
				t.Fatal(err)
			}
			if after.Version != before.Version {
				t.Errorf("a refused start wrote the initiative (version %d -> %d)", before.Version, after.Version)
			}
		})
	}
}

// a finished initiative that still holds its branch is refused a new conductor (its record would be replaced, and the
// branch and tree with it); one that was merged, one on the main landing and one whose conductor is still running are not
func TestRefuseConductorStart(t *testing.T) {
	newConductorRig(t)
	e := func(status string, c *waveobj.EffortConductor) *waveobj.Effort {
		return &waveobj.Effort{OID: "e1", Status: status, Project: conductorTestProject, Conductor: c}
	}
	branch := waveobj.EffortConductor{Finished: true, Landing: "branch", Branch: "wave/init-e1", Worktree: "/trees/init-e1"}

	err := refuseConductorStart(e("active", &branch), false)
	if err == nil {
		t.Fatal("a finished initiative that waits for its Merge was let through")
	}
	for _, w := range []string{"EC-CONDUCTOR-REVIEW", "e1", "wave/init-e1", "Merge"} {
		if !strings.Contains(err.Error(), w) {
			t.Errorf("refusal %q does not name %q", err, w)
		}
	}

	merged, onMain, running := branch, branch, branch
	merged.Branch, merged.Worktree = "", ""
	onMain.Landing = "main"
	running.Finished = false
	for name, c := range map[string]*waveobj.EffortConductor{
		"merged (branch and tree cleared)": &merged, "on the main landing": &onMain,
		"whose conductor is not finished": &running, "no conductor": nil,
	} {
		if err := refuseConductorStart(e("active", c), false); err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}
	if err := refuseConductorStart(e("done", &branch), false); err == nil || !strings.Contains(err.Error(), "EC-CONDUCTOR-STATUS") {
		t.Errorf("a done initiative: err = %v, want EC-CONDUCTOR-STATUS", err)
	}
}

func TestEffortAutoStartsTheConductor(t *testing.T) {
	ctx := context.Background()
	rig := newConductorRig(t)
	oid := newConductorEffort(t, nil)

	rtn, err := (&WshServer{}).EffortAutoCommand(ctx, wshrpc.CommandEffortAutoData{EffortOID: "effort:" + oid, Goal: "  land the sync  "})
	if err != nil {
		t.Fatal(err)
	}
	if len(rig.specs) != 1 || len(rig.tabs) != 1 {
		t.Fatalf("opened %d tabs, want 1", len(rig.specs))
	}
	if rtn.TabId != rig.tabs[0] || rtn.Reopened {
		t.Errorf("rtn = %+v, want the new tab %s and no reopen", rtn, rig.tabs[0])
	}

	spec := rig.specs[0]
	e, _ := effortstore.Get(ctx, oid)
	if spec.WorkspaceId != "ws-w1" || spec.ProjectName != conductorTestProject || spec.Cwd != rig.dir {
		t.Errorf("spec places the tab at %q / %q / %q, want ws-w1 / %s / %s", spec.WorkspaceId, spec.ProjectName, spec.Cwd, conductorTestProject, rig.dir)
	}
	if spec.Harness != "claude" || !spec.SkipPermissions {
		t.Errorf("spec harness %q skip %v, want claude and the skip flag: nobody is at its terminal", spec.Harness, spec.SkipPermissions)
	}
	if !strings.Contains(spec.Goal, `autonomous initiative "Ship the sync" (effort `+oid+`)`) ||
		!strings.Contains(spec.Goal, "What it should achieve: land the sync") ||
		!strings.Contains(spec.Goal, "arc:conductor") || strings.Contains(spec.Goal, "initiative: restarted") {
		t.Errorf("launch prompt = %q", spec.Goal)
	}
	if got := spec.TabMeta.GetBool(waveobj.MetaKey_SessionConductor, false); !got {
		t.Errorf("tab meta %v lacks session:conductor", spec.TabMeta)
	}
	if got := spec.TabMeta.GetString(waveobj.MetaKey_SessionEffort, ""); got != "effort:"+oid {
		t.Errorf("session:effort = %q, want effort:%s", got, oid)
	}
	if got := spec.TabMeta.GetString(waveobj.MetaKey_SessionLabel, ""); got != "Conductor: Ship the sync" {
		t.Errorf("session:label = %q", got)
	}
	if spec.TabMeta.GetString("agent:parenttab", "") != "" {
		t.Error("the conductor is a top-level agent: it has no parent tab")
	}

	want := waveobj.EffortConductor{Tab: rtn.TabId, Harness: "claude", Goal: "land the sync"}
	if e.Conductor == nil || e.Conductor.Tab != want.Tab || e.Conductor.Harness != want.Harness || e.Conductor.Goal != want.Goal ||
		e.Conductor.HandoffTs != 0 || len(e.Conductor.Pending) != 0 {
		t.Errorf("record = %+v, want %+v in its kickoff", e.Conductor, want)
	}
	// the vault carries the record to the person's other machines, which tell it is not theirs by these
	if e.Conductor.Machine != machineid.Self() || e.Conductor.MachineOS != runtime.GOOS {
		t.Errorf("machine = %q on %q, want this one (%q on %q)", e.Conductor.Machine, e.Conductor.MachineOS, machineid.Self(), runtime.GOOS)
	}

	// a second start while its tab is open is refused, and opens nothing
	_, err = (&WshServer{}).EffortAutoCommand(ctx, wshrpc.CommandEffortAutoData{EffortOID: oid})
	if err == nil || !strings.Contains(err.Error(), "EC-CONDUCTOR-EXISTS") || !strings.Contains(err.Error(), rtn.TabId) {
		t.Fatalf("second start err = %v, want EC-CONDUCTOR-EXISTS naming %s", err, rtn.TabId)
	}
	if len(rig.specs) != 1 {
		t.Errorf("the refused second start opened a tab: %d", len(rig.specs))
	}
}

// the conductor's first act is the arc:conductor skill: the harness sync runs before its tab, as the desk's launch does,
// or an update's new skill is not where claude reads it yet (2026-12-06)
func TestEffortAutoSyncsTheHarnessesBeforeTheTab(t *testing.T) {
	rig := newConductorRig(t)
	oid := newConductorEffort(t, nil)
	syncs := useSpawnSync(t, nil)
	tabsAtSync := -1
	counted := spawnAgentSync
	spawnAgentSync = func() error { tabsAtSync = len(rig.specs); return counted() }

	if _, err := (&WshServer{}).EffortAutoCommand(context.Background(), wshrpc.CommandEffortAutoData{EffortOID: "effort:" + oid}); err != nil {
		t.Fatal(err)
	}
	if *syncs != 1 || tabsAtSync != 0 || len(rig.specs) != 1 {
		t.Errorf("synced %d times with %d tabs open, then opened %d; want one sync before the one tab", *syncs, tabsAtSync, len(rig.specs))
	}
}

func TestEffortAutoFailedSpawnLeavesNoRecord(t *testing.T) {
	ctx := context.Background()
	rig := newConductorRig(t)
	rig.spawnErr = errors.New("no memory for another agent")
	oid := newConductorEffort(t, nil)

	_, err := (&WshServer{}).EffortAutoCommand(ctx, wshrpc.CommandEffortAutoData{EffortOID: oid, Goal: "x"})
	if err == nil || !strings.Contains(err.Error(), "no memory for another agent") {
		t.Fatalf("err = %v, want the spawn's reason", err)
	}
	if c := conductorOf(t, oid); c != nil {
		t.Errorf("record = %+v after a failed start, want none", c)
	}

	// the same start goes through once the spawn works: nothing was left claimed
	rig.spawnErr = nil
	if _, err := (&WshServer{}).EffortAutoCommand(ctx, wshrpc.CommandEffortAutoData{EffortOID: oid}); err != nil {
		t.Fatalf("retry after a failed start: %v", err)
	}
}

func TestEffortAutoNoWindowFailsBeforeAnyTab(t *testing.T) {
	ctx := context.Background()
	rig := newConductorRig(t)
	useRemoteWindow(t) // no window open
	oid := newConductorEffort(t, nil)

	if _, err := (&WshServer{}).EffortAutoCommand(ctx, wshrpc.CommandEffortAutoData{EffortOID: oid}); err == nil {
		t.Fatal("want a refusal with no window to open the tab in")
	}
	if len(rig.specs) != 0 {
		t.Errorf("opened %d tabs with no window", len(rig.specs))
	}
	if c := conductorOf(t, oid); c != nil {
		t.Errorf("record = %+v after a failed start, want none", c)
	}
}

// a conductor whose tab the person closed is reopened with its record kept: the hand-off fields stay, the owed lines
// are taken off the record and are the new tab's first turn, with "restarted" after them
func TestEffortAutoReopensAClosedConductor(t *testing.T) {
	ctx := context.Background()
	rig := newConductorRig(t)
	oid := newConductorEffort(t, &waveobj.EffortConductor{
		Tab: uuid.NewString(), Harness: "claude", Goal: "the old goal", Done: "synced", NotDoing: "the rest", FailedIf: "it loses data",
		Landing: "main", Baseline: 2, HandoffTs: 77, Pending: []string{"initiative: chunk due: a", "initiative: chunk unblocked: b"},
		DueTold: []string{"a|2026-12-01"},
	})

	rtn, err := (&WshServer{}).EffortAutoCommand(ctx, wshrpc.CommandEffortAutoData{EffortOID: oid})
	if err != nil {
		t.Fatal(err)
	}
	if !rtn.Reopened {
		t.Error("Reopened = false for a record that was kept")
	}
	if len(rig.specs) != 1 {
		t.Fatalf("opened %d tabs, want 1", len(rig.specs))
	}
	prompt := rig.specs[0].Goal
	for _, w := range []string{
		"What it should achieve: the old goal",
		"Its kickoff is done: read it with `wsh effort show " + oid + " --kickoff`.",
		"\n\ninitiative: chunk due: a\ninitiative: chunk unblocked: b\ninitiative: restarted",
	} {
		if !strings.Contains(prompt, w) {
			t.Errorf("launch prompt %q lacks %q", prompt, w)
		}
	}
	c := conductorOf(t, oid)
	if c.Tab != rtn.TabId {
		t.Errorf("Tab = %q, want the new %q", c.Tab, rtn.TabId)
	}
	if c.Done != "synced" || c.NotDoing != "the rest" || c.FailedIf != "it loses data" || c.Landing != "main" ||
		c.Baseline != 2 || c.HandoffTs != 77 || !slices.Equal(c.DueTold, []string{"a|2026-12-01"}) || c.Goal != "the old goal" {
		t.Errorf("a reopen changed what the hand-off recorded: %+v", c)
	}
	if len(c.Pending) != 0 {
		t.Errorf("Pending = %q after the lines were sent in the first turn", c.Pending)
	}

	// a goal given on the reopen replaces the old one
	setEffort(t, oid, func(e *waveobj.Effort) { e.Conductor.Tab = uuid.NewString() })
	if _, err := (&WshServer{}).EffortAutoCommand(ctx, wshrpc.CommandEffortAutoData{EffortOID: oid, Goal: "a new goal"}); err != nil {
		t.Fatal(err)
	}
	if got := conductorOf(t, oid).Goal; got != "a new goal" {
		t.Errorf("Goal = %q, want the one given", got)
	}
	if got := rig.specs[1].Goal; !strings.Contains(got, "What it should achieve: a new goal") || !strings.HasSuffix(got, "initiative: restarted") {
		t.Errorf("second launch prompt = %q", got)
	}
}

// a record with no tab (a start that died between its claim and its tab) is a gone tab too
func TestEffortAutoReopensARecordThatNeverGotItsTab(t *testing.T) {
	ctx := context.Background()
	rig := newConductorRig(t)
	oid := newConductorEffort(t, &waveobj.EffortConductor{Harness: "claude"})
	rtn, err := (&WshServer{}).EffortAutoCommand(ctx, wshrpc.CommandEffortAutoData{EffortOID: oid})
	if err != nil {
		t.Fatal(err)
	}
	if !rtn.Reopened || len(rig.specs) != 1 || conductorOf(t, oid).Tab != rtn.TabId {
		t.Errorf("rtn %+v, specs %d, record %+v", rtn, len(rig.specs), conductorOf(t, oid))
	}
}

func TestEffortAutoFailedReopenKeepsTheRecord(t *testing.T) {
	ctx := context.Background()
	rig := newConductorRig(t)
	rig.spawnErr = errors.New("window gone")
	gone := uuid.NewString()
	oid := newConductorEffort(t, &waveobj.EffortConductor{
		Tab: gone, Harness: "claude", Goal: "the old goal", Done: "synced", Landing: "main", HandoffTs: 77,
		Pending: []string{"initiative: chunk due: a"},
	})

	if _, err := (&WshServer{}).EffortAutoCommand(ctx, wshrpc.CommandEffortAutoData{EffortOID: oid, Goal: "new"}); err == nil {
		t.Fatal("want the spawn's failure")
	}
	c := conductorOf(t, oid)
	if c == nil || c.Tab != gone || c.Done != "synced" || c.HandoffTs != 77 || c.Goal != "the old goal" {
		t.Fatalf("record = %+v, want the old one kept as it was", c)
	}
	if !slices.Equal(c.Pending, []string{"initiative: chunk due: a"}) {
		t.Errorf("Pending = %q: the lines taken for the first turn must go back when it did not start", c.Pending)
	}
}

// a finished conductor does not block a new run; its record is replaced, and put back if the new one cannot start
func TestEffortAutoAfterAFinishedConductor(t *testing.T) {
	ctx := context.Background()
	rig := newConductorRig(t)
	live := liveTab(t)
	oid := newConductorEffort(t, &waveobj.EffortConductor{Tab: live, Harness: "claude", Done: "old", HandoffTs: 5, Finished: true})

	rig.spawnErr = errors.New("window gone")
	if _, err := (&WshServer{}).EffortAutoCommand(ctx, wshrpc.CommandEffortAutoData{EffortOID: oid}); err == nil {
		t.Fatal("want the spawn's failure")
	}
	if c := conductorOf(t, oid); c == nil || !c.Finished || c.Done != "old" || c.Tab != live {
		t.Fatalf("record = %+v after a failed start, want the finished one back", c)
	}

	rig.spawnErr = nil
	rtn, err := (&WshServer{}).EffortAutoCommand(ctx, wshrpc.CommandEffortAutoData{EffortOID: oid, Goal: "again"})
	if err != nil {
		t.Fatal(err)
	}
	c := conductorOf(t, oid)
	if rtn.Reopened || c.Finished || c.Done != "" || c.HandoffTs != 0 || c.Tab != rtn.TabId || c.Goal != "again" {
		t.Errorf("rtn %+v, record %+v: want a fresh conductor in its kickoff", rtn, c)
	}
}

func TestEffortAutoTwoStartsAtOnceOpenOneTab(t *testing.T) {
	ctx := context.Background()
	rig := newConductorRig(t)
	oid := newConductorEffort(t, nil)

	var wg sync.WaitGroup
	errs := make([]error, 2)
	for i := range errs {
		wg.Go(func() {
			_, errs[i] = (&WshServer{}).EffortAutoCommand(ctx, wshrpc.CommandEffortAutoData{EffortOID: oid})
		})
	}
	wg.Wait()
	failed := 0
	for _, err := range errs {
		if err != nil {
			failed++
			if !strings.Contains(err.Error(), "EC-CONDUCTOR-EXISTS") {
				t.Errorf("the loser's err = %v, want EC-CONDUCTOR-EXISTS", err)
			}
		}
	}
	if failed != 1 || len(rig.specs) != 1 {
		t.Fatalf("%d refused, %d tabs opened; want one of each", failed, len(rig.specs))
	}
}

func handedOffData(oid string) wshrpc.CommandEffortHandoffData {
	return wshrpc.CommandEffortHandoffData{EffortOID: oid, Done: " synced ", NotDoing: " the rest ", FailedIf: " it loses data ", Landing: "main"}
}

func TestEffortHandoffFillsTheKickoff(t *testing.T) {
	ctx := context.Background()
	newConductorRig(t)
	oid := newConductorEffort(t, &waveobj.EffortConductor{Tab: "t", Harness: "claude", Goal: "g", Pending: []string{"initiative: chunk due: a"}})
	setEffort(t, oid, func(e *waveobj.Effort) {
		e.Chunks = append(e.Chunks, waveobj.EffortChunk{Label: "c", Status: "skipped"}, waveobj.EffortChunk{Label: "d", Status: "proposed"},
			waveobj.EffortChunk{Label: "e", Status: "pending", Later: true})
	})

	if err := (&WshServer{}).EffortHandoffCommand(ctx, handedOffData("effort:"+oid)); err != nil {
		t.Fatal(err)
	}
	c := conductorOf(t, oid)
	if c.Done != "synced" || c.NotDoing != "the rest" || c.FailedIf != "it loses data" || c.Landing != "main" {
		t.Errorf("answers = %+v, want the four, trimmed", c)
	}
	if c.Baseline != 2 {
		t.Errorf("Baseline = %d, want 2: the chunks that count (not skipped, not proposed, not saved for later)", c.Baseline)
	}
	if !slices.Equal(c.Planned, []string{"a", "b"}) {
		t.Errorf("Planned = %q, want the labels Baseline counted, so the check-in can name what was added since", c.Planned)
	}
	if c.HandoffTs <= 0 {
		t.Errorf("HandoffTs = %d, want a time", c.HandoffTs)
	}
	if c.Tab != "t" || c.Goal != "g" || !slices.Equal(c.Pending, []string{"initiative: chunk due: a"}) {
		t.Errorf("the hand-off changed what it does not own: %+v", c)
	}
}

// branchHandoff is a hand-off on the branch landing.
func branchHandoff(oid string) wshrpc.CommandEffortHandoffData {
	d := handedOffData(oid)
	d.Landing = "branch"
	return d
}

// the branch landing opens the initiative's branch at the hand-off and the record keeps what opened, beside the answers
func TestEffortHandoffOpensTheBranch(t *testing.T) {
	ctx := context.Background()
	newConductorRig(t)
	oid := newConductorEffort(t, &waveobj.EffortConductor{Tab: "t", Harness: "claude", Goal: "g"})
	var opened []string
	swap(t, &openInitiativeBranch, func(ctx context.Context, e *waveobj.Effort) (string, string, string, string, error) {
		opened = append(opened, e.OID)
		return "wave/init-abc", "/trees/init-abc", "develop", "c0ffee", nil
	})

	if err := (&WshServer{}).EffortHandoffCommand(ctx, branchHandoff(oid)); err != nil {
		t.Fatal(err)
	}
	if len(opened) != 1 || opened[0] != oid {
		t.Fatalf("the branch was opened for %q, want once for %s", opened, oid)
	}
	c := conductorOf(t, oid)
	if c.Landing != "branch" || c.Done != "synced" || c.HandoffTs <= 0 {
		t.Errorf("answers = %+v, want the branch landing with the others and a time", c)
	}
	if c.Branch != "wave/init-abc" || c.Worktree != "/trees/init-abc" || c.BaseBranch != "develop" || c.BaseCommit != "c0ffee" {
		t.Errorf("branch fields = %q %q %q %q, want what the open returned", c.Branch, c.Worktree, c.BaseBranch, c.BaseCommit)
	}
	if c.SyncedTs != 0 || c.MergeHold != "" || c.DiffStat != "" {
		t.Errorf("a hand-off wrote what only later steps own: %+v", c)
	}
}

// the main landing needs no branch: nothing is opened and the record has no branch fields
func TestEffortHandoffMainOpensNothing(t *testing.T) {
	ctx := context.Background()
	newConductorRig(t)
	oid := newConductorEffort(t, &waveobj.EffortConductor{Tab: "t"})
	swap(t, &openInitiativeBranch, func(context.Context, *waveobj.Effort) (string, string, string, string, error) {
		t.Error("a main landing opened a branch")
		return "", "", "", "", nil
	})
	if err := (&WshServer{}).EffortHandoffCommand(ctx, handedOffData(oid)); err != nil {
		t.Fatal(err)
	}
	if c := conductorOf(t, oid); c.Branch != "" || c.Worktree != "" || c.BaseBranch != "" || c.BaseCommit != "" {
		t.Errorf("a main landing wrote branch fields: %+v", c)
	}
}

// a branch that cannot be made refuses the hand-off and leaves the initiative in its kickoff; so do the refusals that
// need no git, which run before anything is opened
func TestEffortHandoffBranchRefusalsLeaveTheKickoff(t *testing.T) {
	ctx := context.Background()

	t.Run("an open that fails", func(t *testing.T) {
		newConductorRig(t)
		oid := newConductorEffort(t, &waveobj.EffortConductor{Tab: "t"})
		swap(t, &openInitiativeBranch, func(context.Context, *waveobj.Effort) (string, string, string, string, error) {
			return "", "", "", "", errors.New("EC-CONDUCTOR-LANDING: no room for a tree")
		})
		before, _ := effortstore.Get(ctx, oid)
		err := (&WshServer{}).EffortHandoffCommand(ctx, branchHandoff(oid))
		if err == nil || !strings.Contains(err.Error(), "EC-CONDUCTOR-LANDING") || !strings.Contains(err.Error(), "no room for a tree") {
			t.Fatalf("err = %v, want the open's refusal", err)
		}
		after, _ := effortstore.Get(ctx, oid)
		if after.Conductor.HandoffTs != 0 || after.Version != before.Version {
			t.Errorf("a refused hand-off changed the kickoff: HandoffTs %d, version %d -> %d", after.Conductor.HandoffTs, before.Version, after.Version)
		}
	})

	t.Run("a refusal that needs no git opens nothing", func(t *testing.T) {
		newConductorRig(t)
		oid := newConductorEffort(t, &waveobj.EffortConductor{Tab: "t"})
		swap(t, &openInitiativeBranch, func(context.Context, *waveobj.Effort) (string, string, string, string, error) {
			t.Error("a hand-off that was going to be refused opened a branch")
			return "", "", "", "", nil
		})
		data := branchHandoff(oid)
		data.Done = ""
		if err := (&WshServer{}).EffortHandoffCommand(ctx, data); err == nil || !strings.Contains(err.Error(), "EC-CONDUCTOR-KICKOFF") {
			t.Fatalf("err = %v, want EC-CONDUCTOR-KICKOFF", err)
		}
	})

	t.Run("a project on a detached head", func(t *testing.T) {
		newConductorRig(t)
		dir, git := newLandingRepo(t)
		swap(t, &conductorProjectPath, func(string) string { return dir })
		git("checkout", "--detach")
		oid := newConductorEffort(t, &waveobj.EffortConductor{Tab: "t"})
		err := (&WshServer{}).EffortHandoffCommand(ctx, branchHandoff(oid))
		if err == nil || !strings.Contains(err.Error(), "EC-CONDUCTOR-LANDING") || !strings.Contains(err.Error(), "detached HEAD") {
			t.Fatalf("err = %v, want EC-CONDUCTOR-LANDING naming the detached HEAD", err)
		}
		if c := conductorOf(t, oid); c.HandoffTs != 0 || c.Branch != "" {
			t.Errorf("a refused hand-off changed the kickoff: %+v", c)
		}
		if branchExists(dir, "wave/init-"+oid[:8]) {
			t.Error("a refused hand-off left a branch")
		}
	})
}

// a hand-off whose write fails after the branch opened takes the tree and the branch back
func TestEffortHandoffFailedWriteRemovesTheBranch(t *testing.T) {
	ctx := context.Background()
	newConductorRig(t)
	dir, _ := newLandingRepo(t)
	swap(t, &conductorProjectPath, func(string) string { return dir })
	oid := newConductorEffort(t, &waveobj.EffortConductor{Tab: "t"})
	key := "init-" + oid[:8]

	var tree string
	realOpen := openInitiativeBranch
	swap(t, &openInitiativeBranch, func(ctx context.Context, e *waveobj.Effort) (string, string, string, string, error) {
		branch, wt, base, commit, err := realOpen(ctx, e)
		tree = wt
		// the kickoff is handed off by someone else while the branch is being made: the write refuses
		setEffort(t, oid, func(e *waveobj.Effort) { e.Conductor.HandoffTs = 5 })
		return branch, wt, base, commit, err
	})
	err := (&WshServer{}).EffortHandoffCommand(ctx, branchHandoff(oid))
	if err == nil || !strings.Contains(err.Error(), "already handed off") {
		t.Fatalf("err = %v, want the write's refusal", err)
	}
	if tree == "" {
		t.Fatal("the branch was never opened")
	}
	if _, serr := os.Stat(tree); !os.IsNotExist(serr) {
		t.Errorf("the tree %s is still there: %v", tree, serr)
	}
	if branchExists(dir, "wave/"+key) {
		t.Errorf("branch wave/%s is still there", key)
	}
	if c := conductorOf(t, oid); c.Branch != "" || c.Worktree != "" {
		t.Errorf("the record holds a branch that was removed: %+v", c)
	}
}

func TestEffortHandoffRefusals(t *testing.T) {
	ctx := context.Background()
	cases := []struct {
		name   string
		record *waveobj.EffortConductor
		setup  func(e *waveobj.Effort)
		data   func(d *wshrpc.CommandEffortHandoffData)
		want   []string
	}{
		{name: "no conductor", record: nil, want: []string{"EC-CONDUCTOR-KICKOFF", "no conductor", "wsh effort auto"}},
		{name: "already handed off", record: &waveobj.EffortConductor{Tab: "t", HandoffTs: 5}, want: []string{"EC-CONDUCTOR-KICKOFF", "already handed off"}},
		{name: "an empty done line", record: &waveobj.EffortConductor{Tab: "t"},
			data: func(d *wshrpc.CommandEffortHandoffData) { d.Done = "  \n" }, want: []string{"EC-CONDUCTOR-KICKOFF", "done line"}},
		{name: "no chunks", record: &waveobj.EffortConductor{Tab: "t"},
			setup: func(e *waveobj.Effort) { e.Chunks = nil }, want: []string{"EC-CONDUCTOR-KICKOFF", "chunk"}},
		{name: "every chunk skipped", record: &waveobj.EffortConductor{Tab: "t"},
			setup: func(e *waveobj.Effort) {
				e.Chunks = []waveobj.EffortChunk{{Label: "a", Status: "skipped"}, {Label: "b", Status: "skipped"}}
			},
			want: []string{"EC-CONDUCTOR-KICKOFF", "chunk"}},
		{name: "only proposed and saved-for-later chunks", record: &waveobj.EffortConductor{Tab: "t"},
			setup: func(e *waveobj.Effort) {
				e.Chunks = []waveobj.EffortChunk{{Label: "a", Status: "proposed"}, {Label: "b", Status: "pending", Later: true}, {Label: "c", Status: "skipped"}}
			},
			want: []string{"EC-CONDUCTOR-KICKOFF", "chunk", "proposed", "later"}},
		{name: "an unknown landing", record: &waveobj.EffortConductor{Tab: "t"},
			data: func(d *wshrpc.CommandEffortHandoffData) { d.Landing = "trunk" }, want: []string{"EC-CONDUCTOR-KICKOFF", "landing", "trunk", "branch", "main"}},
		{name: "no landing", record: &waveobj.EffortConductor{Tab: "t"},
			data: func(d *wshrpc.CommandEffortHandoffData) { d.Landing = "" }, want: []string{"EC-CONDUCTOR-KICKOFF", "landing"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			newConductorRig(t)
			oid := newConductorEffort(t, tc.record)
			if tc.setup != nil {
				setEffort(t, oid, tc.setup)
			}
			before, _ := effortstore.Get(ctx, oid)
			data := handedOffData(oid)
			if tc.data != nil {
				tc.data(&data)
			}
			err := (&WshServer{}).EffortHandoffCommand(ctx, data)
			if err == nil {
				t.Fatal("want a refusal")
			}
			for _, w := range tc.want {
				if !strings.Contains(err.Error(), w) {
					t.Errorf("refusal %q does not name %q", err, w)
				}
			}
			after, _ := effortstore.Get(ctx, oid)
			if after.Version != before.Version {
				t.Errorf("a refused hand-off wrote the initiative (version %d -> %d)", before.Version, after.Version)
			}
		})
	}

	t.Run("a missing initiative", func(t *testing.T) {
		newConductorRig(t)
		err := (&WshServer{}).EffortHandoffCommand(ctx, handedOffData("no-such-effort"))
		if err == nil || !strings.Contains(err.Error(), "no-such-effort") {
			t.Fatalf("err = %v, want one naming the missing initiative", err)
		}
	})
}
