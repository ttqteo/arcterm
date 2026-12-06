// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/conductor"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const regroundBlock = "b0000000-0000-4000-8000-000000000001"

// regroundFixture makes an initiative holding conductor, and scripts the tab the block sits in: its id and its meta.
// The tab's meta names the initiative as a conductor's tab does (session:conductor, session:effort), unless meta is
// replaced by the caller.
func regroundFixture(t *testing.T, c *waveobj.EffortConductor, tab string, meta func(oid string) waveobj.MetaMapType) (oid string) {
	t.Helper()
	oid = conductorTestEffort(t, c)
	old := regroundTabOf
	t.Cleanup(func() { regroundTabOf = old })
	regroundTabOf = func(_ context.Context, blockId string) (string, waveobj.MetaMapType, error) {
		if blockId != regroundBlock {
			t.Errorf("looked up block %q, want %q", blockId, regroundBlock)
		}
		return tab, meta(oid), nil
	}
	return oid
}

func conductorTabMeta(oid string) waveobj.MetaMapType {
	return waveobj.MetaMapType{
		waveobj.MetaKey_SessionConductor: true,
		waveobj.MetaKey_SessionEffort:    waveobj.OType_Effort + ":" + oid,
	}
}

func TestEffortRegroundHandedOffConductor(t *testing.T) {
	oid := regroundFixture(t, &waveobj.EffortConductor{Tab: "tab-cond", HandoffTs: 1700000000000}, "tab-cond", conductorTabMeta)
	got, err := (&WshServer{}).EffortRegroundCommand(context.Background(), wshrpc.CommandEffortRegroundData{SourceBlock: "block:" + regroundBlock})
	if err != nil {
		t.Fatal(err)
	}
	e, err := effortstore.Get(context.Background(), oid)
	if err != nil {
		t.Fatal(err)
	}
	if want := conductor.RegroundText(e); got != want || got == "" {
		t.Fatalf("got %q, want the conductor's RegroundText %q", got, want)
	}
}

// the hook runs in every Claude session: anything but a handed-off conductor's own tab gets nothing, and no error
func TestEffortRegroundIsEmptyForEveryoneElse(t *testing.T) {
	handedOff := &waveobj.EffortConductor{Tab: "tab-cond", HandoffTs: 1700000000000}
	cases := []struct {
		name string
		c    *waveobj.EffortConductor
		tab  string
		meta func(oid string) waveobj.MetaMapType
	}{
		{"a plain agent tab", handedOff, "tab-cond", func(string) waveobj.MetaMapType { return waveobj.MetaMapType{} }},
		{"a conductor still in its kickoff", &waveobj.EffortConductor{Tab: "tab-cond"}, "tab-cond", conductorTabMeta},
		{"a conductor tab the record no longer names", &waveobj.EffortConductor{Tab: "tab-other", HandoffTs: 1700000000000}, "tab-cond", conductorTabMeta},
		{"an initiative with no conductor", nil, "tab-cond", conductorTabMeta},
		{"a conductor tab naming no initiative", handedOff, "tab-cond", func(string) waveobj.MetaMapType {
			return waveobj.MetaMapType{waveobj.MetaKey_SessionConductor: true}
		}},
		{"a conductor tab naming an initiative that is gone", handedOff, "tab-cond", func(string) waveobj.MetaMapType {
			return waveobj.MetaMapType{
				waveobj.MetaKey_SessionConductor: true,
				waveobj.MetaKey_SessionEffort:    waveobj.OType_Effort + ":no-such-effort",
			}
		}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			regroundFixture(t, tc.c, tc.tab, tc.meta)
			got, err := (&WshServer{}).EffortRegroundCommand(context.Background(), wshrpc.CommandEffortRegroundData{SourceBlock: "block:" + regroundBlock})
			if err != nil || got != "" {
				t.Fatalf("got (%q, %v), want (\"\", nil)", got, err)
			}
		})
	}
}

func TestEffortRegroundRefusesAMalformedSource(t *testing.T) {
	for _, src := range []string{"", "tab:" + regroundBlock, "not-an-oref"} {
		_, err := (&WshServer{}).EffortRegroundCommand(context.Background(), wshrpc.CommandEffortRegroundData{SourceBlock: src})
		if err == nil || !strings.HasPrefix(err.Error(), "EC-") {
			t.Errorf("source %q: err = %v, want an EC- refusal", src, err)
		}
	}
}

// a store that cannot answer is an error the caller sees: the hook prints nothing for it, but the log keeps it
func TestEffortRegroundReportsAStoreFailure(t *testing.T) {
	old := regroundTabOf
	t.Cleanup(func() { regroundTabOf = old })
	regroundTabOf = func(context.Context, string) (string, waveobj.MetaMapType, error) {
		return "", nil, errors.New("db closed")
	}
	_, err := (&WshServer{}).EffortRegroundCommand(context.Background(), wshrpc.CommandEffortRegroundData{SourceBlock: "block:" + regroundBlock})
	if err == nil || !strings.Contains(err.Error(), "db closed") {
		t.Fatalf("err = %v, want the store's failure", err)
	}
}
