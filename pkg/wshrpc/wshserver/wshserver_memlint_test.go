// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const memlintTestDir = `C:\Users\someone\.claude\projects\C--work\memory`

func memlintTestPath(t *testing.T) string {
	t.Helper()
	return filepath.Join(t.TempDir(), "memlint-snooze.json")
}

func TestMemlintSnoozeWriteRejectsAnUnknownOp(t *testing.T) {
	path := memlintTestPath(t)
	for _, op := range []string{"", "ADD", "delete", "undo"} {
		_, err := writeMemlintSnooze(path, wshrpc.CommandWriteMemlintSnoozeData{
			Dir: memlintTestDir, Op: op, Problems: []string{"x"}, Id: "abc",
		}, 1000)
		if err == nil {
			t.Errorf("op %q was accepted", op)
		}
	}
	if _, err := os.Stat(path); err == nil {
		t.Fatal("a refused write still created the file")
	}
}

func TestMemlintSnoozeWriteRejectsAnEmptyDir(t *testing.T) {
	path := memlintTestPath(t)
	for _, op := range []string{wshrpc.MemlintSnoozeOp_Add, wshrpc.MemlintSnoozeOp_Remove} {
		_, err := writeMemlintSnooze(path, wshrpc.CommandWriteMemlintSnoozeData{
			Op: op, Problems: []string{"x"}, Id: "abc",
		}, 1000)
		if err == nil {
			t.Errorf("op %q with no dir was accepted", op)
		}
	}
	if _, err := (&WshServer{}).ReadMemlintSnoozeCommand(context.Background(), wshrpc.CommandReadMemlintSnoozeData{}); err == nil {
		t.Error("a read with no dir was accepted")
	}
	if _, err := os.Stat(path); err == nil {
		t.Fatal("a refused write still created the file")
	}
}

func TestMemlintSnoozeWriteAddsThenRemoves(t *testing.T) {
	path := memlintTestPath(t)
	until := int64(1000 + 86_400_000)

	snoozed, err := writeMemlintSnooze(path, wshrpc.CommandWriteMemlintSnoozeData{
		Dir: memlintTestDir, Op: wshrpc.MemlintSnoozeOp_Add, Problems: []string{"a", "b"}, Until: &until,
	}, 1000)
	if err != nil || len(snoozed) != 1 {
		t.Fatalf("add = %+v, %v", snoozed, err)
	}
	if snoozed[0].Id == "" || !slices.Equal(snoozed[0].Problems, []string{"a", "b"}) || snoozed[0].Until == nil || *snoozed[0].Until != until || snoozed[0].At != 1000 {
		t.Fatalf("add answered %+v", snoozed[0])
	}

	forever, err := writeMemlintSnooze(path, wshrpc.CommandWriteMemlintSnoozeData{
		Dir: memlintTestDir, Op: wshrpc.MemlintSnoozeOp_Add, Problems: []string{"c"},
	}, 1001)
	if err != nil || len(forever) != 2 || forever[1].Until != nil {
		t.Fatalf("add with no until = %+v, %v", forever, err)
	}

	left, err := writeMemlintSnooze(path, wshrpc.CommandWriteMemlintSnoozeData{
		Dir: memlintTestDir, Op: wshrpc.MemlintSnoozeOp_Remove, Id: snoozed[0].Id,
	}, 1002)
	if err != nil || len(left) != 1 || left[0].Id != forever[1].Id {
		t.Fatalf("remove = %+v, %v", left, err)
	}
}

func TestMemlintSnoozeWriteAddNeedsProblemsAndRemoveNeedsAnId(t *testing.T) {
	path := memlintTestPath(t)
	if _, err := writeMemlintSnooze(path, wshrpc.CommandWriteMemlintSnoozeData{
		Dir: memlintTestDir, Op: wshrpc.MemlintSnoozeOp_Add,
	}, 1000); err == nil {
		t.Error("an add with no problems was accepted")
	}
	if _, err := writeMemlintSnooze(path, wshrpc.CommandWriteMemlintSnoozeData{
		Dir: memlintTestDir, Op: wshrpc.MemlintSnoozeOp_Remove,
	}, 1000); err == nil {
		t.Error("a remove with no id was accepted")
	}
}
