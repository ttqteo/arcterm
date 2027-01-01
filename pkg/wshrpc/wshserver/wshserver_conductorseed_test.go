// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"reflect"
	"runtime"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/machineid"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func seedRig(t *testing.T, c *waveobj.EffortConductor) string {
	t.Helper()
	t.Cleanup(effortstore.UseRootForTest(t.TempDir()))
	e := &waveobj.Effort{OID: "11111111-1111-4111-8111-111111111111", Title: "seed me", Status: "active", Conductor: c}
	if err := effortstore.Create(context.Background(), e); err != nil {
		t.Fatal(err)
	}
	return e.OID
}

func storedConductor(t *testing.T, oid string) *waveobj.EffortConductor {
	t.Helper()
	e, err := effortstore.Get(context.Background(), oid)
	if err != nil {
		t.Fatal(err)
	}
	return e.Conductor
}

func TestEffortConductorSeedRefusedOutsideTheDevApp(t *testing.T) {
	before := &waveobj.EffortConductor{Tab: "t1", HandoffTs: 5}
	oid := seedRig(t, before)
	devMode(t, false)
	devApp(t, false)
	err := (&WshServer{}).EffortConductorSeedCommand(context.Background(), wshrpc.CommandEffortConductorSeedData{
		EffortOID: oid, Conductor: &waveobj.EffortConductor{Tab: "evil", HandoffTs: 9, PausedTs: 9},
	})
	if err == nil || !strings.Contains(err.Error(), "effortconductorseed is for the dev app only") {
		t.Fatalf("a seed outside the dev app must be refused, got %v", err)
	}
	if got := storedConductor(t, oid); !reflect.DeepEqual(got, before) {
		t.Fatalf("a refused seed must write nothing, the record is now %+v", got)
	}
	// clearing is the same door
	if err := (&WshServer{}).EffortConductorSeedCommand(context.Background(), wshrpc.CommandEffortConductorSeedData{EffortOID: oid}); err == nil {
		t.Fatal("clearing outside the dev app must be refused too")
	}
	if got := storedConductor(t, oid); !reflect.DeepEqual(got, before) {
		t.Fatalf("a refused clear must write nothing, the record is now %+v", got)
	}
}

func TestEffortConductorSeedSetsAndClearsInTheDevApp(t *testing.T) {
	oid := seedRig(t, nil)
	devMode(t, false)
	devApp(t, true)
	ctx := context.Background()

	seed := &waveobj.EffortConductor{Tab: "t1", Harness: "claude", Baseline: 2, HandoffTs: 5, CheckIn: true, Planned: []string{"a", "b"}}
	if err := (&WshServer{}).EffortConductorSeedCommand(ctx, wshrpc.CommandEffortConductorSeedData{EffortOID: oid, Conductor: seed}); err != nil {
		t.Fatalf("a dev app must accept the seed, got %v", err)
	}
	got := storedConductor(t, oid)
	// this machine's, as a started conductor's record is
	if got.Machine != machineid.Self() || got.MachineOS != runtime.GOOS {
		t.Fatalf("machine = %q on %q, want this one's", got.Machine, got.MachineOS)
	}
	got.Machine, got.MachineOS = "", ""
	if !reflect.DeepEqual(got, seed) {
		t.Fatalf("stored conductor = %+v, want %+v", got, seed)
	}
	// the store holds a copy: the caller's record, changed afterwards, does not reach it
	seed.Planned[0] = "mutated"
	seed.CheckIn = false
	if got := storedConductor(t, oid); got.Planned[0] != "a" || !got.CheckIn {
		t.Fatalf("the stored conductor shares the seed it was given: %+v", got)
	}

	// a second seed replaces the record, whole
	if err := (&WshServer{}).EffortConductorSeedCommand(ctx, wshrpc.CommandEffortConductorSeedData{
		EffortOID: oid, Conductor: &waveobj.EffortConductor{Tab: "t2", HandoffTs: 7, PausedTs: 8},
	}); err != nil {
		t.Fatal(err)
	}
	if got := storedConductor(t, oid); got.Tab != "t2" || got.PausedTs != 8 || got.CheckIn || got.Planned != nil {
		t.Fatalf("a seed replaces the record whole, got %+v", got)
	}

	// a record that names a machine keeps it
	if err := (&WshServer{}).EffortConductorSeedCommand(ctx, wshrpc.CommandEffortConductorSeedData{
		EffortOID: oid, Conductor: &waveobj.EffortConductor{Tab: "t3", Machine: "another", MachineOS: "plan9"},
	}); err != nil {
		t.Fatal(err)
	}
	if got := storedConductor(t, oid); got.Machine != "another" || got.MachineOS != "plan9" {
		t.Fatalf("machine = %q on %q, want the seed's", got.Machine, got.MachineOS)
	}

	// no record clears it
	if err := (&WshServer{}).EffortConductorSeedCommand(ctx, wshrpc.CommandEffortConductorSeedData{EffortOID: oid}); err != nil {
		t.Fatal(err)
	}
	if got := storedConductor(t, oid); got != nil {
		t.Fatalf("a seed with no conductor clears it, got %+v", got)
	}
}

func TestEffortConductorSeedAcceptsDevMode(t *testing.T) {
	// WAVETERM_DEV alone (a `task dev` backend with no ARC_DEV_APP) is the other way in
	oid := seedRig(t, nil)
	devMode(t, true)
	devApp(t, false)
	if err := (&WshServer{}).EffortConductorSeedCommand(context.Background(), wshrpc.CommandEffortConductorSeedData{
		EffortOID: oid, Conductor: &waveobj.EffortConductor{Tab: "t1"},
	}); err != nil {
		t.Fatalf("dev mode must accept the seed, got %v", err)
	}
	if got := storedConductor(t, oid); got == nil || got.Tab != "t1" {
		t.Fatalf("stored conductor = %+v", got)
	}
}

func TestEffortConductorSeedNamesTheInitiative(t *testing.T) {
	seedRig(t, nil)
	devApp(t, true)
	err := (&WshServer{}).EffortConductorSeedCommand(context.Background(), wshrpc.CommandEffortConductorSeedData{
		EffortOID: "99999999-9999-4999-8999-999999999999", Conductor: &waveobj.EffortConductor{Tab: "t1"},
	})
	if err == nil {
		t.Fatal("seeding an initiative that does not exist must fail")
	}
	if err := (&WshServer{}).EffortConductorSeedCommand(context.Background(), wshrpc.CommandEffortConductorSeedData{}); err == nil {
		t.Fatal("seeding with no initiative named must fail")
	}
}
