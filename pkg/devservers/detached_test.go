// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package devservers

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

// the chain `wsh detach npm run dev` leaves: astro under a cmd under npm, whose parent (wsh) has exited
func detachedChain() map[int32]Proc {
	return procMap(
		Proc{Pid: 50, Ppid: 40, Name: "node.exe", Cmdline: "node astro.mjs dev", CreateMs: 12_000},
		Proc{Pid: 40, Ppid: 30, Name: "cmd.exe", Cmdline: "cmd /c astro dev", CreateMs: 11_500},
		Proc{Pid: 30, Ppid: 9, Name: "node.exe", Cmdline: "npm-cli.js run dev", CreateMs: 10_100},
	)
}

func TestOwnerOfDetachedLaunchIsItsBlock(t *testing.T) {
	agent := ServerOwner{Kind: OwnerAgent, BlockId: "b1", TabId: "t1", Name: "Môi trường dev", Harness: "claude"}
	holders := map[int32]ServerOwner{30: DetachedHolder(agent, 10_000)}
	o, _ := OwnerOf(50, detachedChain(), aliveIn(50, 40, 30), holders)
	if o.Kind != OwnerAgent || o.TabId != "t1" || !o.Detached {
		t.Fatalf("owner = %+v; want the agent that ran wsh detach, marked detached", o)
	}
}

func TestOwnerOfDetachedLaunchPassesOverAReusedPid(t *testing.T) {
	agent := ServerOwner{Kind: OwnerAgent, BlockId: "b1", TabId: "t1", Name: "dev"}
	// recorded a minute before pid 30's process was created: another launch, long gone, held that pid
	holders := map[int32]ServerOwner{30: DetachedHolder(agent, 10_100-60_000)}
	if o, l := OwnerOf(50, detachedChain(), aliveIn(50, 40, 30), holders); o.Kind != OwnerDetached || l != "npm-cli.js run dev" {
		t.Fatalf("owner = %+v, %q; want no owner, as before the record", o, l)
	}
}

// probeOf is a process list for a test: the pids that run, with the creation time read for each (a pid in `created`
// with a value below 0 runs but its creation time can't be read). probeOf(nil) is a list that was read and holds no
// process; a list that could not be read is a nil probe.
func probeOf(created map[int32]int64) *ProcProbe {
	return &ProcProbe{
		Alive: func(pid int32) bool { _, ok := created[pid]; return ok },
		CreateMs: func(pid int32) (int64, bool) {
			ct, ok := created[pid]
			return ct, ok && ct >= 0
		},
	}
}

func recordAll(t *testing.T, path string, ls ...DetachedLaunch) {
	t.Helper()
	for _, l := range ls {
		if err := RecordDetached(path, l); err != nil {
			t.Fatal(err)
		}
	}
}

func pidsOf(ls []DetachedLaunch) []int32 {
	out := []int32{}
	for _, l := range ls {
		out = append(out, l.Pid)
	}
	return out
}

func writeLog(t *testing.T, content string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "out.log")
	if err := os.WriteFile(p, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestOSProcProbeSeesThisProcessAndNotAPidNoOneHas(t *testing.T) {
	probe, err := OSProcProbe(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	self := int32(os.Getpid())
	if !probe.Alive(self) {
		t.Fatalf("pid %d (this test) reads as not running", self)
	}
	ct, ok := probe.CreateMs(self)
	if age := time.Since(time.UnixMilli(ct)); !ok || age < 0 || age > 24*time.Hour {
		t.Fatalf("creation time of this test = %d, %v (%v ago); want one read, a moment ago", ct, ok, age)
	}
	if boot := probe.BootMs; boot <= 0 || boot > ct {
		t.Fatalf("boot time = %d; want one read, before this test started at %d", boot, ct)
	}
	const nobody = int32(2_147_000_000)
	if probe.Alive(nobody) {
		t.Fatalf("pid %d reads as running", nobody)
	}
	if _, ok := probe.CreateMs(nobody); ok {
		t.Fatalf("pid %d has a creation time", nobody)
	}
}

func TestListDetachedListsARunningLaunchWithNoStop(t *testing.T) {
	path := filepath.Join(t.TempDir(), "detached.json")
	recordAll(t, path, DetachedLaunch{Pid: 100, StartMs: 50_000, Cmd: "curl big"})
	got, err := ListDetached(path, probeOf(map[int32]int64{100: 50_300}), 90_000)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0].Pid != 100 || got[0].StopMs != 0 || len(got[0].Tail) != 0 {
		t.Fatalf("list = %+v; want pid 100 running with no stop time and no tail", got)
	}
}

func TestListDetachedNoFileListsNothingAndWritesNothing(t *testing.T) {
	path := filepath.Join(t.TempDir(), "detached.json")
	got, err := ListDetached(path, probeOf(nil), 1)
	if err != nil || got == nil || len(got) != 0 {
		t.Fatalf("list = %#v, %v; want an empty list and no error", got, err)
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatalf("listing created %s (%v); a fresh install has nothing to write", path, err)
	}
}

func TestListDetachedStopsALaunchWhosePidIsGone(t *testing.T) {
	path := filepath.Join(t.TempDir(), "detached.json")
	log := writeLog(t, "start\n\nmiddle\r\nlast line\n\n  \n")
	recordAll(t, path, DetachedLaunch{Pid: 100, StartMs: 50_000, Log: log})
	got, err := ListDetached(path, probeOf(map[int32]int64{}), 90_000)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0].StopMs != 90_000 {
		t.Fatalf("list = %+v; want pid 100 stopped at now (90000)", got)
	}
	if want := []string{"start", "middle", "last line"}; !reflect.DeepEqual(got[0].Tail, want) {
		t.Fatalf("tail = %q; want the log's non-empty lines %q", got[0].Tail, want)
	}
}

func TestListDetachedStopsALaunchWhosePidWasReused(t *testing.T) {
	path := filepath.Join(t.TempDir(), "detached.json")
	log := writeLog(t, "done\n")
	recordAll(t, path,
		// created a minute after the launch: another process holds the pid
		DetachedLaunch{Pid: 100, StartMs: 50_000, Log: log},
		// created inside the slack, on either side
		DetachedLaunch{Pid: 101, StartMs: 50_000},
		DetachedLaunch{Pid: 102, StartMs: 50_000},
	)
	probe := probeOf(map[int32]int64{
		100: 50_000 + 60_000,
		101: 50_000 + detachStartSlackMs,
		102: 50_000 - detachStartSlackMs,
	})
	got, err := ListDetached(path, probe, 90_000)
	if err != nil {
		t.Fatal(err)
	}
	by := map[int32]DetachedLaunch{}
	for _, l := range got {
		by[l.Pid] = l
	}
	if l := by[100]; l.StopMs != 90_000 || !reflect.DeepEqual(l.Tail, []string{"done"}) {
		t.Fatalf("pid 100 = %+v; want stopped at 90000 with the log's tail", l)
	}
	if by[101].StopMs != 0 || by[102].StopMs != 0 {
		t.Fatalf("pids at the edge of the slack = %+v, %+v; want both running", by[101], by[102])
	}
}

func TestListDetachedLeavesALaunchWhoseCreationTimeCannotBeReadRunning(t *testing.T) {
	path := filepath.Join(t.TempDir(), "detached.json")
	recordAll(t, path, DetachedLaunch{Pid: 100, StartMs: 50_000})
	// the process is there but the OS won't say when it started (access denied)
	got, err := ListDetached(path, probeOf(map[int32]int64{100: -1}), 90_000)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0].StopMs != 0 {
		t.Fatalf("list = %+v; want pid 100 running: an unread creation time never stops a launch", got)
	}
}

// After a restart a service can hold a launch's pid, and Windows denies its creation time.
func TestListDetachedStopsALaunchFromBeforeTheBootWhoseCreationTimeCannotBeRead(t *testing.T) {
	const boot = int64(10_000_000)
	for _, tc := range []struct {
		name     string
		startMs  int64
		createMs int64
		bootMs   int64
		stopped  bool
	}{
		{"before the boot", boot - 2*60*60*1000, -1, boot, true},
		{"after the boot", boot + 5_000, -1, boot, false},
		{"within the slack of the boot", boot - detachBootSlackMs + 1, -1, boot, false},
		{"boot time not read", boot - 2*60*60*1000, -1, 0, false},
		{"creation time read and matching wins over the boot", boot - 2*60*60*1000, boot - 2*60*60*1000, boot, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "detached.json")
			recordAll(t, path, DetachedLaunch{Pid: 100, StartMs: tc.startMs})
			probe := probeOf(map[int32]int64{100: tc.createMs})
			probe.BootMs = tc.bootMs
			now := boot + 60_000
			got, err := ListDetached(path, probe, now)
			if err != nil || len(got) != 1 {
				t.Fatalf("list = %+v, %v; want the one launch", got, err)
			}
			if stopped := got[0].StopMs == now; stopped != tc.stopped {
				t.Fatalf("stop time = %d; want stopped = %v", got[0].StopMs, tc.stopped)
			}
		})
	}
}

func TestListDetachedKeepsTheStopTimeAndTailOnceWritten(t *testing.T) {
	path := filepath.Join(t.TempDir(), "detached.json")
	log := writeLog(t, "first\nlast\n")
	recordAll(t, path, DetachedLaunch{Pid: 100, StartMs: 50_000, Log: log})
	if _, err := ListDetached(path, probeOf(nil), 90_000); err != nil {
		t.Fatal(err)
	}
	// the log goes (a temp dir cleanup) and a later read has another time
	if err := os.Remove(log); err != nil {
		t.Fatal(err)
	}
	got, err := ListDetached(path, probeOf(nil), 200_000)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0].StopMs != 90_000 || !reflect.DeepEqual(got[0].Tail, []string{"first", "last"}) {
		t.Fatalf("re-read = %+v; want the stop time 90000 and the tail as first written", got)
	}
	// a stop is final: the pid running again (a reuse inside the slack) does not make the launch run
	got, err = ListDetached(path, probeOf(map[int32]int64{100: 50_100}), 300_000)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 1 || got[0].StopMs != 90_000 {
		t.Fatalf("after the pid ran again = %+v; want it still stopped at 90000", got)
	}
}

func TestListDetachedStopWithoutALogStillWrites(t *testing.T) {
	path := filepath.Join(t.TempDir(), "detached.json")
	recordAll(t, path,
		DetachedLaunch{Pid: 100, StartMs: 50_000, Log: filepath.Join(t.TempDir(), "never-written.log")},
		DetachedLaunch{Pid: 101, StartMs: 50_001},
	)
	got, err := ListDetached(path, probeOf(nil), 90_000)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0].StopMs != 90_000 || got[1].StopMs != 90_000 || len(got[0].Tail) != 0 || len(got[1].Tail) != 0 {
		t.Fatalf("list = %+v; want both stopped with no tail", got)
	}
}

func TestListDetachedTailIsTheLastTwentyLinesCutShort(t *testing.T) {
	path := filepath.Join(t.TempDir(), "detached.json")
	var b strings.Builder
	for i := 1; i <= 30; i++ {
		fmt.Fprintf(&b, "line %d\n", i)
	}
	b.WriteString(strings.Repeat("é", 700) + "\n")
	recordAll(t, path, DetachedLaunch{Pid: 100, StartMs: 50_000, Log: writeLog(t, b.String())})
	got, err := ListDetached(path, probeOf(nil), 90_000)
	if err != nil {
		t.Fatal(err)
	}
	tail := got[0].Tail
	if len(tail) != 20 || tail[0] != "line 12" || tail[18] != "line 30" {
		t.Fatalf("tail = %q; want 20 lines from line 12 to the long one", tail)
	}
	if last := []rune(tail[19]); len(last) != 500 || string(last) != strings.Repeat("é", 500) {
		t.Fatalf("last tail line has %d characters; want 500 of them", len(last))
	}
}

func TestListDetachedTailReadsOnlyTheEndOfABigLog(t *testing.T) {
	path := filepath.Join(t.TempDir(), "detached.json")
	// 200 KB of one repeated line: the window starts mid-line, and that cut line is not kept
	log := writeLog(t, strings.Repeat("0123456789abcdef\n", 12_000)+"the end\n")
	recordAll(t, path, DetachedLaunch{Pid: 100, StartMs: 50_000, Log: log})
	got, err := ListDetached(path, probeOf(nil), 90_000)
	if err != nil {
		t.Fatal(err)
	}
	tail := got[0].Tail
	if len(tail) != 20 || tail[19] != "the end" || tail[0] != "0123456789abcdef" {
		t.Fatalf("tail = %q; want 19 whole lines and the end", tail)
	}
}

func TestListDetachedOrdersOldestFirstAndKeepsStoppedBeside(t *testing.T) {
	path := filepath.Join(t.TempDir(), "detached.json")
	recordAll(t, path,
		DetachedLaunch{Pid: 102, StartMs: 3000},
		DetachedLaunch{Pid: 100, StartMs: 1000},
		DetachedLaunch{Pid: 101, StartMs: 2000},
	)
	// the oldest stops: it keeps its place
	got, err := ListDetached(path, probeOf(map[int32]int64{101: 2000, 102: 3000}), 90_000)
	if err != nil {
		t.Fatal(err)
	}
	if want := []int32{100, 101, 102}; !reflect.DeepEqual(pidsOf(got), want) || got[0].StopMs == 0 {
		t.Fatalf("list = %+v; want pids %v with the first stopped", got, want)
	}
}

func TestListDetachedDropsAStoppedLaunchAfterFiveMinutes(t *testing.T) {
	path := filepath.Join(t.TempDir(), "detached.json")
	recordAll(t, path, DetachedLaunch{Pid: 100, StartMs: 1000}, DetachedLaunch{Pid: 101, StartMs: 2000})
	probe := probeOf(map[int32]int64{101: 2000}) // 100 is gone, 101 runs on
	const stop, fiveMin = int64(90_000), int64(5 * 60_000)
	for _, c := range []struct {
		now  int64
		want []int32
	}{
		{stop, []int32{100, 101}},
		{stop + fiveMin - 1, []int32{100, 101}},
		{stop + fiveMin, []int32{101}},
		{stop + 100*fiveMin, []int32{101}}, // a running launch never goes, however old
	} {
		got, err := ListDetached(path, probe, c.now)
		if err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(pidsOf(got), c.want) {
			t.Fatalf("list at %d = %v; want %v", c.now, pidsOf(got), c.want)
		}
	}
}

func TestDismissDetachedDropsAStoppedLaunchForGood(t *testing.T) {
	path := filepath.Join(t.TempDir(), "detached.json")
	recordAll(t, path, DetachedLaunch{Pid: 100, StartMs: 50_000}, DetachedLaunch{Pid: 101, StartMs: 50_001})
	probe := probeOf(map[int32]int64{101: 50_001})
	if got, _ := ListDetached(path, probe, 90_000); len(got) != 2 || got[0].StopMs == 0 {
		t.Fatalf("list = %+v; want 100 stopped and 101 running", got)
	}
	if err := DismissDetached(path, 100, 50_000); err != nil {
		t.Fatal(err)
	}
	got, err := ListDetached(path, probe, 95_000)
	if err != nil {
		t.Fatal(err)
	}
	if want := []int32{101}; !reflect.DeepEqual(pidsOf(got), want) {
		t.Fatalf("list after dismiss = %v; want only %v", pidsOf(got), want)
	}
	// the pid reading as running again does not bring a dismissed launch back
	if got, _ := ListDetached(path, probeOf(map[int32]int64{100: 50_000, 101: 50_001}), 99_000); !reflect.DeepEqual(pidsOf(got), []int32{101}) {
		t.Fatalf("list = %v; want a dismissed launch to stay gone", pidsOf(got))
	}
	// dismissing it again is no error
	if err := DismissDetached(path, 100, 50_000); err != nil {
		t.Fatalf("dismissing twice: %v", err)
	}
}

func TestDismissDetachedRefusesARunningLaunchAndForgivesAnUnknownOne(t *testing.T) {
	path := filepath.Join(t.TempDir(), "detached.json")
	recordAll(t, path, DetachedLaunch{Pid: 100, StartMs: 50_000})
	probe := probeOf(map[int32]int64{100: 50_000})
	if _, err := ListDetached(path, probe, 90_000); err != nil {
		t.Fatal(err)
	}
	if err := DismissDetached(path, 100, 50_000); err == nil {
		t.Fatal("dismissing a running launch returned nil; it must refuse")
	}
	// the same pid with another start time is another launch
	if err := DismissDetached(path, 100, 49_000); err != nil {
		t.Fatalf("dismissing an unknown launch: %v; want nil, its goal (being gone) holds", err)
	}
	if got, _ := ListDetached(path, probe, 91_000); len(got) != 1 || got[0].Pid != 100 {
		t.Fatalf("list = %+v; want the running launch untouched", got)
	}
	if err := DismissDetached(filepath.Join(t.TempDir(), "none.json"), 1, 2); err != nil {
		t.Fatalf("no file: %v; want nil", err)
	}
}

func TestRecordDetachedKeepsAnEarlierRecordOfTheSamePid(t *testing.T) {
	path := filepath.Join(t.TempDir(), "detached.json")
	recordAll(t, path,
		DetachedLaunch{Pid: 110, StartMs: 1000, Cmd: "first"},
		DetachedLaunch{Pid: 110, StartMs: 9_999, Cmd: "second", Owner: ServerOwner{Kind: OwnerTerminal}},
	)
	launches, err := DetachedLaunches(path)
	if err != nil {
		t.Fatal(err)
	}
	if len(launches) != 2 || launches[0].Cmd != "first" || launches[1].Cmd != "second" {
		t.Fatalf("launches = %+v; want both pid 110 launches, oldest first", launches)
	}
	// the same pid and start time is the same launch, recorded twice
	recordAll(t, path, DetachedLaunch{Pid: 110, StartMs: 9_999, Cmd: "second again"})
	launches, _ = DetachedLaunches(path)
	if len(launches) != 2 || launches[1].Cmd != "second again" {
		t.Fatalf("launches = %+v; want the repeat to replace its own record", launches)
	}
}

func TestRecordDetachedKeepsAStoppedStateWhenARecordRepeats(t *testing.T) {
	path := filepath.Join(t.TempDir(), "detached.json")
	recordAll(t, path, DetachedLaunch{Pid: 100, StartMs: 50_000, Cmd: "a"})
	if _, err := ListDetached(path, probeOf(nil), 90_000); err != nil {
		t.Fatal(err)
	}
	recordAll(t, path, DetachedLaunch{Pid: 100, StartMs: 50_000, Cmd: "b"})
	launches, _ := DetachedLaunches(path)
	if len(launches) != 1 || launches[0].Cmd != "b" || launches[0].StopMs != 90_000 {
		t.Fatalf("launches = %+v; want the new facts and the stop kept", launches)
	}
}

// seed writes launches straight into a version-2 file
func seed(t *testing.T, path string, ls ...DetachedLaunch) {
	t.Helper()
	if err := writeDetached(path, 2, ls); err != nil {
		t.Fatal(err)
	}
}

func TestRecordDetachedCapDropsDismissedThenStoppedOldestFirst(t *testing.T) {
	path := filepath.Join(t.TempDir(), "detached.json")
	var seeded []DetachedLaunch
	for i := range detachedKeep {
		l := DetachedLaunch{Pid: int32(100 + i), StartMs: int64(1000 + i)}
		switch {
		case i == 5 || i == 9: // dismissed, and newer than some stopped ones
			l.StopMs, l.Dismissed = 2000, true
		case i < 4: // stopped, the oldest of all
			l.StopMs = 2000
		}
		seeded = append(seeded, l)
	}
	seed(t, path, seeded...)
	// three new launches: the two dismissed go first, then the oldest stopped one
	recordAll(t, path,
		DetachedLaunch{Pid: 500, StartMs: 5000},
		DetachedLaunch{Pid: 501, StartMs: 5001},
		DetachedLaunch{Pid: 502, StartMs: 5002},
	)
	launches, err := DetachedLaunches(path)
	if err != nil {
		t.Fatal(err)
	}
	if len(launches) != detachedKeep {
		t.Fatalf("kept %d; want %d", len(launches), detachedKeep)
	}
	have := map[int32]bool{}
	for _, l := range launches {
		have[l.Pid] = true
	}
	for _, gone := range []int32{105, 109, 100} {
		if have[gone] {
			t.Fatalf("pid %d is still in the file; the cap should have dropped it first", gone)
		}
	}
	for _, kept := range []int32{101, 102, 103, 104, 500, 501, 502} {
		if !have[kept] {
			t.Fatalf("pid %d was dropped; want it kept", kept)
		}
	}
}

func TestRecordDetachedPassesTheCapRatherThanDropARunningLaunch(t *testing.T) {
	path := filepath.Join(t.TempDir(), "detached.json")
	for i := range detachedKeep + 3 {
		recordAll(t, path, DetachedLaunch{Pid: int32(100 + i), StartMs: int64(1000 + i)})
	}
	launches, err := DetachedLaunches(path)
	if err != nil {
		t.Fatal(err)
	}
	if len(launches) != detachedKeep+3 {
		t.Fatalf("kept %d; want all %d: every launch is running, and none may be lost", len(launches), detachedKeep+3)
	}
	if last := launches[len(launches)-1]; last.Pid != int32(100+detachedKeep+2) {
		t.Fatalf("newest is %+v; want oldest first", last)
	}
}

func TestListDetachedMigratesAVersionOneFileOnce(t *testing.T) {
	path := filepath.Join(t.TempDir(), "detached.json")
	old := `[{"pid":100,"startms":1000,"cmd":"gone","owner":{"kind":"agent"}},{"pid":101,"startms":2000,"cmd":"still","owner":{"kind":"agent"}}]`
	if err := os.WriteFile(path, []byte(old), 0o644); err != nil {
		t.Fatal(err)
	}
	// both readers see a version-1 file as it is
	if ls, err := DetachedLaunches(path); err != nil || len(ls) != 2 {
		t.Fatalf("DetachedLaunches on a version-1 file = %+v, %v; want both launches", ls, err)
	}
	// a record before the first list leaves the file pending: still a bare array
	recordAll(t, path, DetachedLaunch{Pid: 102, StartMs: 3000})
	data, _ := os.ReadFile(path)
	if len(data) == 0 || data[0] != '[' {
		t.Fatalf("file after a record = %s; want it still a version-1 array", data)
	}
	probe := probeOf(map[int32]int64{101: 2000, 102: 3000})
	got, err := ListDetached(path, probe, 90_000)
	if err != nil {
		t.Fatal(err)
	}
	if want := []int32{101, 102}; !reflect.DeepEqual(pidsOf(got), want) {
		t.Fatalf("first list = %v; want only the running launches %v", pidsOf(got), want)
	}
	var file struct {
		V        int              `json:"v"`
		Launches []DetachedLaunch `json:"launches"`
	}
	data, _ = os.ReadFile(path)
	if err := json.Unmarshal(data, &file); err != nil || file.V != 2 || len(file.Launches) != 3 {
		t.Fatalf("file after the list = %s (%v); want version 2 with all three launches", data, err)
	}
	if l := file.Launches[0]; l.Pid != 100 || !l.Dismissed || l.StopMs != 90_000 {
		t.Fatalf("migrated launch = %+v; want the stopped one written dismissed at now", l)
	}
	// a second list at another time and with another process list does not migrate again
	got, err = ListDetached(path, probeOf(map[int32]int64{100: 1000, 101: 2000, 102: 3000}), 120_000)
	if err != nil {
		t.Fatal(err)
	}
	if want := []int32{101, 102}; !reflect.DeepEqual(pidsOf(got), want) {
		t.Fatalf("second list = %v; want %v", pidsOf(got), want)
	}
	after, _ := os.ReadFile(path)
	if string(after) != string(data) {
		t.Fatalf("second list rewrote the file:\n%s\nwas\n%s", after, data)
	}
	// both readers still work on the new format
	if ls, err := DetachedLaunches(path); err != nil || len(ls) != 3 {
		t.Fatalf("DetachedLaunches on a version-2 file = %+v, %v; want all three", ls, err)
	}
}

func TestListDetachedWithoutAProcessListLeavesAVersionOneFileForTheNextList(t *testing.T) {
	path := filepath.Join(t.TempDir(), "detached.json")
	old := `[{"pid":100,"startms":1000,"cmd":"gone","owner":{"kind":"agent"}},{"pid":101,"startms":2000,"cmd":"still","owner":{"kind":"agent"}}]`
	if err := os.WriteFile(path, []byte(old), 0o644); err != nil {
		t.Fatal(err)
	}
	// the process list could not be read: nothing is known to have stopped, so nothing migrates
	got, err := ListDetached(path, nil, 90_000)
	if err != nil {
		t.Fatal(err)
	}
	if want := []int32{100, 101}; !reflect.DeepEqual(pidsOf(got), want) {
		t.Fatalf("list = %v; want both launches as stored %v", pidsOf(got), want)
	}
	for _, l := range got {
		if l.StopMs != 0 || l.Dismissed {
			t.Fatalf("launch %+v; a failed process read marks none stopped", l)
		}
	}
	if data, _ := os.ReadFile(path); string(data) != old {
		t.Fatalf("file after the list = %s; want it byte-identical, still a version-1 array", data)
	}
	// the next list with a real process list migrates: the launch whose pid is gone is written dismissed
	got, err = ListDetached(path, probeOf(map[int32]int64{101: 2000}), 120_000)
	if err != nil {
		t.Fatal(err)
	}
	if want := []int32{101}; !reflect.DeepEqual(pidsOf(got), want) {
		t.Fatalf("list with a process list = %v; want only the running launch %v", pidsOf(got), want)
	}
	var file struct {
		V        int              `json:"v"`
		Launches []DetachedLaunch `json:"launches"`
	}
	data, _ := os.ReadFile(path)
	if err := json.Unmarshal(data, &file); err != nil || file.V != 2 || len(file.Launches) != 2 {
		t.Fatalf("file after the list = %s (%v); want version 2 with both launches", data, err)
	}
	if l := file.Launches[0]; l.Pid != 100 || !l.Dismissed || l.StopMs != 120_000 {
		t.Fatalf("migrated launch = %+v; want the stopped one written dismissed at now", l)
	}
}

func TestListDetachedWithoutAProcessListMarksNoRunningLaunchStopped(t *testing.T) {
	path := filepath.Join(t.TempDir(), "detached.json")
	seed(t, path,
		DetachedLaunch{Pid: 100, StartMs: 1000},
		DetachedLaunch{Pid: 101, StartMs: 2000, StopMs: 5000, Tail: []string{"done"}},
		DetachedLaunch{Pid: 102, StartMs: 3000, StopMs: 6000, Dismissed: true},
	)
	before, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	got, err := ListDetached(path, nil, 90_000)
	if err != nil {
		t.Fatal(err)
	}
	if want := []int32{100, 101}; !reflect.DeepEqual(pidsOf(got), want) {
		t.Fatalf("list = %v; want %v (the dismissed launch stays hidden)", pidsOf(got), want)
	}
	if got[0].StopMs != 0 || got[1].StopMs != 5000 || !reflect.DeepEqual(got[1].Tail, []string{"done"}) {
		t.Fatalf("list = %+v; want 100 still running and 101 as it was stored", got)
	}
	if after, _ := os.ReadFile(path); string(after) != string(before) {
		t.Fatalf("a failed process read rewrote the file:\n%s\nwas\n%s", after, before)
	}
	// the next list with a real process list does stop the one whose pid is gone
	got, err = ListDetached(path, probeOf(nil), 120_000)
	if err != nil {
		t.Fatal(err)
	}
	if got[0].StopMs != 120_000 {
		t.Fatalf("list = %+v; want pid 100 stopped at 120000 once the process list reads", got)
	}
}
