// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cleanslate

import (
	"path/filepath"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func useTempStore(t *testing.T) {
	t.Helper()
	dir := t.TempDir()
	old := storePath
	storePath = func() string { return filepath.Join(dir, "cleanslate.json") }
	t.Cleanup(func() { storePath = old })
}

func TestRecordKeepsTheStopUntilClearedAndASecondStopAddsInOrder(t *testing.T) {
	useTempStore(t)
	if d, err := Load(); err != nil || d != nil {
		t.Fatalf("no stop yet: Load = %+v, %v; want nil", d, err)
	}
	first := wshrpc.CleanSlateData{
		StoppedTs: 100,
		Runs:      []wshrpc.CleanSlateRun{{RunId: "r1"}},
		Agents:    []wshrpc.CleanSlateAgent{{TabId: "t1"}, {TabId: "t2"}},
		HeldQueue: true,
		Failed:    []wshrpc.CleanSlateItem{{Kind: "agent", Name: "a"}},
	}
	if _, err := Record(first); err != nil {
		t.Fatal(err)
	}
	// the second stop finds the queue held already (by the first), one new agent, and t1 again (woken by hand and
	// stopped again): t1 keeps its first place
	second := wshrpc.CleanSlateData{
		StoppedTs: 200,
		Runs:      []wshrpc.CleanSlateRun{{RunId: "r2"}},
		Agents:    []wshrpc.CleanSlateAgent{{TabId: "t3"}, {TabId: "t1", Interrupted: true}},
		Trees:     []wshrpc.CleanSlateTree{{Path: "p", Changed: 2}},
	}
	got, err := Record(second)
	if err != nil {
		t.Fatal(err)
	}
	if got.StoppedTs != 100 || !got.HeldQueue {
		t.Errorf("merged: stoppedts %d heldqueue %v, want the first stop's 100 and held", got.StoppedTs, got.HeldQueue)
	}
	var tabs []string
	for _, a := range got.Agents {
		tabs = append(tabs, a.TabId)
	}
	if len(got.Runs) != 2 || got.Runs[1].RunId != "r2" || len(tabs) != 3 || tabs[0] != "t1" || tabs[2] != "t3" || got.Agents[0].Interrupted {
		t.Errorf("merged runs %+v agents %v, want r1 r2 and t1 t2 t3 with t1's first entry", got.Runs, tabs)
	}
	if len(got.Failed) != 0 || len(got.Trees) != 1 {
		t.Errorf("merged failed %+v trees %+v: want the second stop's", got.Failed, got.Trees)
	}
	loaded, err := Load()
	if err != nil || loaded == nil || len(loaded.Agents) != 3 {
		t.Fatalf("Load after Record = %+v, %v", loaded, err)
	}
	// a Resume that brought back all but one agent keeps only that one
	if err := Replace(wshrpc.CleanSlateData{StoppedTs: 100, Agents: []wshrpc.CleanSlateAgent{{TabId: "t3"}}}); err != nil {
		t.Fatal(err)
	}
	if left, err := Load(); err != nil || left == nil || len(left.Agents) != 1 || left.Agents[0].TabId != "t3" || len(left.Runs) != 0 {
		t.Fatalf("after Replace: Load = %+v, %v; want t3 alone", left, err)
	}
	if err := Clear(); err != nil {
		t.Fatal(err)
	}
	if d, err := Load(); err != nil || d != nil {
		t.Fatalf("after Clear: Load = %+v, %v; want nil", d, err)
	}
	if err := Clear(); err != nil {
		t.Fatalf("Clear with no record: %v", err)
	}
}
