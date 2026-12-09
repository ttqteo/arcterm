// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"encoding/json"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/orchestrate"
	"github.com/wavetermdev/waveterm/pkg/storage"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestBusyProjectsOfNamesWorkingAgentsAndGoingRuns(t *testing.T) {
	agents := []wshrpc.AgentInfo{
		{ProjectPath: "/p/a", State: baseds.AgentState_Working},
		{ProjectPath: "/p/b", State: baseds.AgentState_Idle},
	}
	runs := []*waveobj.Run{
		{ProjectPath: "/p/c", Status: jarvis.RunStatus_Executing},
		{ProjectPath: "/p/d", Status: jarvis.RunStatus_Done},
		{ProjectPath: "/p/e", Status: jarvis.RunStatus_Blocked},
	}
	busy := busyProjectsOf(agents, runs)
	// busyProjectsOf keys by the cleaned path, which is \p\a on Windows.
	if busy[filepath.Clean("/p/a")] != "agent working in this project" || busy[filepath.Clean("/p/c")] != "run in progress in this project" {
		t.Fatalf("got %v", busy)
	}
	for _, idle := range []string{"/p/b", "/p/d", "/p/e"} {
		if _, ok := busy[filepath.Clean(idle)]; ok {
			t.Fatalf("%s is not busy: %v", idle, busy)
		}
	}
}

func TestStorageCommandsBeforeStartSayItIsNotStarted(t *testing.T) {
	prev := storageScanner
	storageScanner = nil
	t.Cleanup(func() { storageScanner = prev })
	if _, err := (&WshServer{}).GetStorageCommand(context.Background()); err == nil {
		t.Fatal("want an error before StartStorage")
	}
}

// GetStorageStateCommand answers the three fields a `wsh storage --wait` loop reads, as the scanner's report holds them,
// without the report's categories and items.
func TestGetStorageStateCommand(t *testing.T) {
	prev := storageScanner
	t.Cleanup(func() { storageScanner = prev })

	storageScanner = nil
	if _, err := (&WshServer{}).GetStorageStateCommand(context.Background()); err == nil {
		t.Fatal("want an error before StartStorage")
	}

	base := t.TempDir()
	scannedAt := time.UnixMilli(1_700_000_000_000)
	env := &storage.Env{
		Now:           func() time.Time { return scannedAt },
		ProjectPaths:  func() []string { return nil },
		RunOfWorktree: orchestrate.RunOfWorktree,
		RunState: func(context.Context, string) (storage.RunState, error) {
			return storage.RunState{}, nil
		},
		BusyProjects:    func(context.Context) (map[string]string, error) { return map[string]string{}, nil },
		LiveTranscripts: func(context.Context) ([]string, error) { return nil, nil },
		WorktreeRoot:    orchestrate.WorktreeRoot,
		DataDir:         filepath.Join(base, "data"),
		TrashDir:        filepath.Join(base, "trash"),
		AttachmentsDir:  filepath.Join(base, "attachments"),
		SessionDirs:     []string{filepath.Join(base, "projects")},
	}
	storageScanner = storage.NewScanner(env, nil)
	before, err := (&WshServer{}).GetStorageStateCommand(context.Background())
	if err != nil || before.ScannedTs != 0 || before.Scanning || before.Sizing != nil {
		t.Fatalf("before the first scan the state is empty, got %+v err=%v", before, err)
	}

	storageScanner.ScanNow(context.Background())
	report, err := (&WshServer{}).GetStorageCommand(context.Background())
	if err != nil {
		t.Fatalf("GetStorage: %v", err)
	}
	state, err := (&WshServer{}).GetStorageStateCommand(context.Background())
	if err != nil {
		t.Fatalf("GetStorageState: %v", err)
	}
	if report.ScannedTs != scannedAt.UnixMilli() {
		t.Fatalf("the scan did not stamp its time: %+v", report.ScannedTs)
	}
	if state.ScannedTs != report.ScannedTs || state.Scanning != report.Scanning || !reflect.DeepEqual(state.Sizing, report.Sizing) {
		t.Fatalf("state %+v does not match the report's scannedts %d, scanning %v, sizing %+v",
			state, report.ScannedTs, report.Scanning, report.Sizing)
	}

	// the three fields are taken from the report as it stands, a sizing queue included
	sized := storage.StorageReport{ScannedTs: 7, Scanning: true, Categories: []storage.StorageCategoryReport{{Bytes: 1}},
		Sizing: &storage.StorageSizing{Queued: []string{"/a"}, Walking: "/b", Done: 1, Total: 3}}
	got := sized.State()
	if got.ScannedTs != 7 || !got.Scanning || got.Sizing != sized.Sizing {
		t.Fatalf("State() = %+v, want the report's three fields", got)
	}
	raw, err := json.Marshal(got)
	if err != nil || len(raw) == 0 || strings.Contains(string(raw), "categories") {
		t.Fatalf("a state carries no categories: %s err=%v", raw, err)
	}
}

func TestRunStorageState(t *testing.T) {
	land := func(state string) *waveobj.RunLand { return &waveobj.RunLand{State: state} }
	cases := []struct {
		name string
		run  *waveobj.Run
		want storage.RunState
	}{
		{"missing run", nil, storage.RunState{}},
		{"done without a land path", &waveobj.Run{Status: jarvis.RunStatus_Done}, storage.RunState{Found: true, Finished: true, Status: "done"}},
		{"done, land path, no land", &waveobj.Run{Status: jarvis.RunStatus_Done, LandPath: "/l"}, storage.RunState{Found: true, Status: "landing"}},
		{"done, land pending", &waveobj.Run{Status: jarvis.RunStatus_Done, LandPath: "/l", Land: land("pending")}, storage.RunState{Found: true, Status: "landing"}},
		{"done, land held", &waveobj.Run{Status: jarvis.RunStatus_Done, LandPath: "/l", Land: land("held")}, storage.RunState{Found: true, Status: "landing"}},
		{"done, landed", &waveobj.Run{Status: jarvis.RunStatus_Done, LandPath: "/l", Land: land("landed")}, storage.RunState{Found: true, Finished: true, Status: "done"}},
		{"cancelled", &waveobj.Run{Status: jarvis.RunStatus_Cancelled, LandPath: "/l"}, storage.RunState{Found: true, Finished: true, Status: "cancelled"}},
		{"blocked", &waveobj.Run{Status: jarvis.RunStatus_Blocked}, storage.RunState{Found: true, Status: "blocked"}},
		{"executing", &waveobj.Run{Status: jarvis.RunStatus_Executing}, storage.RunState{Found: true, Status: "executing"}},
	}
	for _, c := range cases {
		if got := runStorageState(c.run); got != c.want {
			t.Errorf("%s: got %+v, want %+v", c.name, got, c.want)
		}
	}
}

func TestWebviewCacheDirsForOmitsAMacDevApp(t *testing.T) {
	const home, data = "/Users/u", "/Users/u/Library/Application Support/dev.arc.app-dev/data"
	if dirs := webviewCacheDirsFor("darwin", true, home, data); len(dirs) != 0 {
		t.Fatalf("a Mac dev app shares the packaged cache, got %v", dirs)
	}
	if dirs := webviewCacheDirsFor("darwin", false, home, "/Users/u/Library/Application Support/dev.arc.app/data"); len(dirs) != 2 {
		t.Fatalf("the packaged Mac app clears NetworkCache and CacheStorage, got %v", dirs)
	}
	if dirs := webviewCacheDirsFor("windows", true, `C:\base\data`, `C:\base\data`); len(dirs) == 0 {
		t.Fatal("a Windows dev app has its own EBWebView and keeps the card")
	}
}
