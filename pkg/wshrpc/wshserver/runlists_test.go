// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"encoding/json"
	"reflect"
	"slices"
	"sort"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// fillByReflection sets every exported field of v (and what it holds) to a non-zero value: strings, numbers and bools
// to one, a slice or map to one element, a pointer to a filled value. depth bounds a type that holds itself.
func fillByReflection(v reflect.Value, depth int) {
	if depth > 8 {
		return
	}
	switch v.Kind() {
	case reflect.String:
		v.SetString("x")
	case reflect.Bool:
		v.SetBool(true)
	case reflect.Int, reflect.Int8, reflect.Int16, reflect.Int32, reflect.Int64:
		v.SetInt(1)
	case reflect.Uint, reflect.Uint8, reflect.Uint16, reflect.Uint32, reflect.Uint64:
		v.SetUint(1)
	case reflect.Float32, reflect.Float64:
		v.SetFloat(1)
	case reflect.Pointer:
		v.Set(reflect.New(v.Type().Elem()))
		fillByReflection(v.Elem(), depth+1)
	case reflect.Slice:
		s := reflect.MakeSlice(v.Type(), 1, 1)
		fillByReflection(s.Index(0), depth+1)
		v.Set(s)
	case reflect.Map:
		m := reflect.MakeMap(v.Type())
		k := reflect.New(v.Type().Key()).Elem()
		fillByReflection(k, depth+1)
		e := reflect.New(v.Type().Elem()).Elem()
		fillByReflection(e, depth+1)
		m.SetMapIndex(k, e)
		v.Set(m)
	case reflect.Interface:
		if v.NumMethod() == 0 {
			v.Set(reflect.ValueOf("x"))
		}
	case reflect.Struct:
		for i := 0; i < v.NumField(); i++ {
			if v.Type().Field(i).IsExported() {
				fillByReflection(v.Field(i), depth+1)
			}
		}
	}
}

func jsonKeys(t *testing.T, raw json.RawMessage) []string {
	t.Helper()
	var m map[string]json.RawMessage
	if err := json.Unmarshal(raw, &m); err != nil {
		t.Fatalf("decoding %s: %v", raw, err)
	}
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

func sortedWords(s string) []string {
	w := strings.Fields(s)
	sort.Strings(w)
	return w
}

// cutRunListKeys are the top-level keys of a run as a list row carries it: every key of a run but `report`, plus
// `reported`, which only a cut row sets (the report it left out was not blank).
const cutRunListKeys = `oid version channeloid id goal runtime model reasoning playbookid mode workspaceid projectpath landpath basebranch
basecommit endcommit principles status phases createdts statusts completedts cancelledts sleptms evidence land reported
verificationackts parentleadoref origintabid origintranscript specpath afterrunid originnotify originnotifiedts effortref
dagoref sessionid leadsessionids taskid review stagerole branch workerroute reviewerpicks reviewerroute
lightreviewerroute autonomous orchestration parallelism prototype plangatepending planfeedback workflowscan
consultsessions brainstormlead pause pausedunder lastresumedts noautopauseuntil conductoreffort meta`

// cutRunEvidenceKeys are the keys of a list row's evidence: its totals and verification, none of the sections.
const cutRunEvidenceKeys = `capturedts hash addtotal deltotal runtimems durationms harness model verification`

// A new field on waveobj.Run or on RunEvidence fails this until its author decides, in cutRun, whether a run list
// carries it: a list row that carries a large field costs every answer of every list 4,000 times over.
func TestCutRunCarriesTheListFields(t *testing.T) {
	var run waveobj.Run
	fillByReflection(reflect.ValueOf(&run).Elem(), 0)
	if run.Report == "" || run.Evidence == nil || run.Evidence.Summary == "" || len(run.Evidence.Files) == 0 ||
		len(run.Evidence.Verifs) == 0 || len(run.Evidence.Artifacts) == 0 || len(run.Evidence.Usage) == 0 || run.Evidence.Dag == nil {
		t.Fatalf("the fill left a field empty: report %q, evidence %+v", run.Report, run.Evidence)
	}
	wholeJSON, err := json.Marshal(&run) // the cut must not change what it was given, evidence and all
	if err != nil {
		t.Fatalf("encoding the run: %v", err)
	}
	cut := cutRun(&run, 300)
	if after, _ := json.Marshal(&run); string(after) != string(wholeJSON) {
		t.Fatal("cutRun changed the run it was given")
	}
	raw, err := json.Marshal(cut)
	if err != nil {
		t.Fatalf("encoding the cut run: %v", err)
	}
	const hint = "a field was added to (or removed from) waveobj.%s: decide in cutRun (wshserver_channels.go) whether a run list " +
		"carries it, and say so in %s"
	if got, want := jsonKeys(t, raw), sortedWords(cutRunListKeys); !slices.Equal(got, want) {
		t.Fatalf(hint+"\n got  %v\n want %v", "Run", "cutRunListKeys", got, want)
	}
	var row struct {
		Evidence json.RawMessage `json:"evidence"`
	}
	if err := json.Unmarshal(raw, &row); err != nil {
		t.Fatalf("decoding the cut run: %v", err)
	}
	if got, want := jsonKeys(t, row.Evidence), sortedWords(cutRunEvidenceKeys); !slices.Equal(got, want) {
		t.Fatalf(hint+"\n got  %v\n want %v", "RunEvidence", "cutRunEvidenceKeys", got, want)
	}
}

func TestRunsInLandLine(t *testing.T) {
	// The store outlives the test, so the land driver must never take these lands: a Fixture land is skipped by its scan.
	land := func(state string) *waveobj.RunLand { return &waveobj.RunLand{State: state, Fixture: true} }
	runs := []*waveobj.Run{
		{ID: "queued", Land: land("queued")},
		{ID: "pending", Land: land("pending")},
		{ID: "landed", Land: land("landed")},
		{ID: "held", Land: land("held")},
		{ID: "resolving", Land: land("resolving")},
		{ID: "none"},
		nil,
	}
	before := slices.Clone(runs)
	got := runsInLandLine(runs)
	var ids []string
	for _, r := range got {
		ids = append(ids, r.ID)
	}
	if !slices.Equal(ids, []string{"queued", "pending"}) {
		t.Fatalf("the land line is the queued and pending lands, got %v", ids)
	}
	if !slices.Equal(runs, before) || len(runs) != 7 {
		t.Fatal("runsInLandLine changed the slice it was given")
	}
	if got[0] != runs[0] || got[1] != runs[1] {
		t.Fatal("a run in line is the run itself, not a copy")
	}
	if got := runsInLandLine(nil); got == nil || len(got) != 0 {
		t.Fatalf("no runs is an empty list, got %#v", got)
	}

	ctx := context.Background()
	ws := &WshServer{}
	ch, err := wstore.CreateChannel(ctx, "land-line", "/p")
	if err != nil {
		t.Fatalf("create channel: %v", err)
	}
	long := strings.Repeat("g", 400)
	for _, r := range []waveobj.Run{
		{ID: "q-origin", Goal: long, Status: "done", CreatedTs: 1, OriginTabId: "tab-1", Land: land("queued"), Report: "# report"},
		{ID: "q-plain", Goal: long, Status: "done", CreatedTs: 2, Land: land("queued")},
		{ID: "p-origin", Goal: "g", Status: "done", CreatedTs: 3, OriginTabId: "tab-1", Land: land("pending")},
		{ID: "landed-origin", Goal: "g", Status: "done", CreatedTs: 4, OriginTabId: "tab-1", Land: land("landed")},
		{ID: "no-land", Goal: "g", Status: "done", CreatedTs: 5},
	} {
		if err := wstore.AppendRun(ctx, ch.OID, r); err != nil {
			t.Fatalf("append %s: %v", r.ID, err)
		}
	}
	idsOf := func(runs []*waveobj.Run) []string {
		var out []string
		for _, r := range runs {
			out = append(out, r.ID)
		}
		return out
	}
	rtn, err := ws.GetChannelRunsCommand(ctx, wshrpc.CommandGetChannelRunsData{ChannelId: ch.OID, LandLine: true})
	if err != nil || !slices.Equal(idsOf(rtn.Runs), []string{"q-origin", "q-plain", "p-origin"}) {
		t.Fatalf("landline = %v err=%v, want the queued and pending runs", idsOf(rtn.Runs), err)
	}
	if len(rtn.Runs[0].Goal) != 400 || rtn.Runs[0].Report != "# report" {
		t.Fatal("landline alone leaves each run whole")
	}
	rtn, err = ws.GetChannelRunsCommand(ctx, wshrpc.CommandGetChannelRunsData{ChannelId: ch.OID, LandLine: true, OriginOnly: true, GoalMax: 300})
	if err != nil || !slices.Equal(idsOf(rtn.Runs), []string{"q-origin", "p-origin"}) {
		t.Fatalf("landline with originonly = %v err=%v, want the line's runs a session started", idsOf(rtn.Runs), err)
	}
	if len(rtn.Runs[0].Goal) != 300 || rtn.Runs[0].Report != "" {
		t.Fatalf("landline with goalmax comes cut: goal %d bytes, report %q", len(rtn.Runs[0].Goal), rtn.Runs[0].Report)
	}
	rtn, err = ws.GetChannelRunsCommand(ctx, wshrpc.CommandGetChannelRunsData{ChannelId: ch.OID})
	if err != nil || len(rtn.Runs) != 5 {
		t.Fatalf("without landline the list is every run, got %v err=%v", idsOf(rtn.Runs), err)
	}
}

func TestRunChangesCutWithGoalMax(t *testing.T) {
	ctx := context.Background()
	ws := &WshServer{}
	ch, err := wstore.CreateChannel(ctx, "changes-cut", "/p")
	if err != nil {
		t.Fatalf("create channel: %v", err)
	}
	long := strings.Repeat("g", 400)
	ev := &waveobj.RunEvidence{Hash: "h", Summary: "long summary", AddTotal: 3, Files: []waveobj.EvidenceFile{{}}}
	if err := wstore.AppendRun(ctx, ch.OID, waveobj.Run{ID: "r1", Goal: long, Status: "done", CreatedTs: 1, Report: "# report", Evidence: ev}); err != nil {
		t.Fatalf("append run: %v", err)
	}

	cut, err := ws.GetChannelRunChangesCommand(ctx, wshrpc.CommandGetChannelRunChangesData{ChannelId: ch.OID, GoalMax: 300})
	if err != nil || len(cut.Runs) != 1 || len(cut.RunIds) != 1 || cut.RunIds[0] != "r1" {
		t.Fatalf("changes with goalmax = %+v err=%v", cut, err)
	}
	r := cut.Runs[0]
	if len(r.Goal) != 300 || r.Report != "" || r.Evidence == nil || r.Evidence.Summary != "" || r.Evidence.Files != nil || r.Evidence.Hash != "h" {
		t.Fatalf("a run with goalmax comes cut: goal %d bytes, report %q, evidence %+v", len(r.Goal), r.Report, r.Evidence)
	}
	if r.Version < 1 {
		t.Fatalf("a cut run keeps its version, so the delta still works: %d", r.Version)
	}

	whole, err := ws.GetChannelRunChangesCommand(ctx, wshrpc.CommandGetChannelRunChangesData{ChannelId: ch.OID})
	if err != nil || len(whole.Runs) != 1 {
		t.Fatalf("changes without goalmax = %+v err=%v", whole, err)
	}
	w := whole.Runs[0]
	if w.Goal != long || w.Report != "# report" || w.Evidence == nil || w.Evidence.Summary != "long summary" || len(w.Evidence.Files) != 1 {
		t.Fatalf("a run without goalmax comes whole: %+v", w)
	}
	if w.Version != r.Version {
		t.Fatalf("version %d whole, %d cut", w.Version, r.Version)
	}

	// the delta still works on a cut list: holding the cut run's version, nothing comes back
	held, err := ws.GetChannelRunChangesCommand(ctx, wshrpc.CommandGetChannelRunChangesData{
		ChannelId: ch.OID, GoalMax: 300, Known: map[string]int{"r1": r.Version},
	})
	if err != nil || len(held.Runs) != 0 || len(held.RunIds) != 1 {
		t.Fatalf("changes with the run held = %+v err=%v", held, err)
	}
}
