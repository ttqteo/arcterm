// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package usagestats

import (
	"context"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// TestMain gives the keep tests a real store in a throwaway data dir.
func TestMain(m *testing.M) {
	dir, err := os.MkdirTemp("", "usagestats-test-*")
	if err != nil {
		panic(err)
	}
	wavebase.DataHome_VarCache = dir
	if err := wavebase.EnsureWaveDBDir(); err != nil {
		panic(err)
	}
	if err := wstore.InitWStore(); err != nil {
		panic(err)
	}
	code := m.Run()
	os.RemoveAll(dir)
	os.Exit(code)
}

// keptFor is what Kept(sinceDay) holds for session, buckets ordered by day then model
func keptFor(t *testing.T, sinceDay, session string) ([]Bucket, []SessionMeta) {
	t.Helper()
	buckets, metas, err := Kept(context.Background(), sinceDay)
	if err != nil {
		t.Fatal(err)
	}
	var bs []Bucket
	for _, b := range buckets {
		if b.Session == session {
			bs = append(bs, b)
		}
	}
	slices.SortFunc(bs, func(a, b Bucket) int { return strings.Compare(a.Day+a.Model, b.Day+b.Model) })
	var ms []SessionMeta
	for _, m := range metas {
		if m.Session == session {
			ms = append(ms, m)
		}
	}
	return bs, ms
}

func TestKeepThenKeptRoundTrips(t *testing.T) {
	session := uuid.NewString()
	cost := 0.125
	buckets := []Bucket{
		{Harness: "pi", Provider: "openai-codex", Model: "gpt-5.5", Day: "2026-11-01", Session: session,
			Input: 1, Output: 2, Reasoning: 3, CacheRead: 4, CacheCreate: 5, CacheCreate1h: 6, ReportedCostUsd: &cost, Msgs: 7},
		{Harness: "pi", Provider: "anthropic", Model: "opus", Day: "2026-11-02", Session: session, Input: 8, Msgs: 1},
	}
	metas := []SessionMeta{{Harness: "pi", Session: session, Cwd: "/repo/app", Title: "Fix the scan"}}
	if err := Keep(context.Background(), buckets, metas); err != nil {
		t.Fatal(err)
	}
	gotBuckets, gotMetas := keptFor(t, "", session)
	if !reflect.DeepEqual(gotBuckets, buckets) || !reflect.DeepEqual(gotMetas, metas) {
		t.Fatalf("kept %+v %+v, want %+v %+v", gotBuckets, gotMetas, buckets, metas)
	}
	if gotBuckets[1].ReportedCostUsd != nil {
		t.Fatalf("nil reported cost came back as %v", *gotBuckets[1].ReportedCostUsd)
	}
	gotBuckets, gotMetas = keptFor(t, "2026-11-02", session)
	if !reflect.DeepEqual(gotBuckets, buckets[1:]) || !reflect.DeepEqual(gotMetas, metas) {
		t.Fatalf("kept since 2026-11-02: %+v %+v, want the second bucket and the session", gotBuckets, gotMetas)
	}
}

// a codex session is one running total dated by its last token count: a later day's keep moves it
func TestKeepMovesACodexSessionToItsLaterDay(t *testing.T) {
	session := "rollout-" + uuid.NewString()
	first := Bucket{Harness: "codex", Provider: "openai", Model: "gpt-5.6", Day: "2026-11-01", Session: session, Input: 10, Output: 1, Msgs: 1}
	later := first
	later.Day, later.Input = "2026-11-03", 30
	for _, b := range []Bucket{first, later} {
		if err := Keep(context.Background(), []Bucket{b}, nil); err != nil {
			t.Fatal(err)
		}
	}
	if got, _ := keptFor(t, "", session); !reflect.DeepEqual(got, []Bucket{later}) {
		t.Fatalf("kept %+v, want only the later day's %+v", got, later)
	}
}
