package usagestats

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentobserve"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

func TestExtractClaude(t *testing.T) {
	line := `{"type":"assistant","timestamp":"2026-06-26T10:00:00.000Z","requestId":"req_1","message":{"id":"msg_1","model":"claude-opus-4-8","usage":{"input_tokens":100,"output_tokens":50,"cache_read_input_tokens":1000,"cache_creation_input_tokens":200,"cache_creation":{"ephemeral_1h_input_tokens":150}}}}`
	got := extractClaude([]string{line})
	if len(got) != 1 {
		t.Fatalf("want 1 record, got %d", len(got))
	}
	r := got[0]
	if r.Harness != "claude" || r.Provider != "anthropic" || r.Model != "claude-opus-4-8" {
		t.Errorf("harness/provider/model = %q/%q/%q", r.Harness, r.Provider, r.Model)
	}
	if r.Input != 100 || r.Output != 50 || r.CacheRead != 1000 || r.CacheCreate != 200 || r.CacheCreate1h != 150 {
		t.Errorf("tokens = %+v", r)
	}
	if r.ID != "msg_1:req_1" {
		t.Errorf("id = %q", r.ID)
	}
	if !r.TS.Equal(time.Date(2026, 6, 26, 10, 0, 0, 0, time.UTC)) {
		t.Errorf("ts = %v", r.TS)
	}
}

func TestExtractClaudeSkips(t *testing.T) {
	cases := []string{
		`{"type":"user","message":{}}`, // non-assistant
		`{not json`,                    // malformed
		`{"type":"assistant","message":{"model":"claude-opus-4"}}`, // no usage/timestamp
	}
	if got := extractClaude(cases); len(got) != 0 {
		t.Fatalf("want 0, got %d", len(got))
	}
}

func TestFilterUsageLines(t *testing.T) {
	in := []string{
		`{"type":"assistant","message":{"usage":{"input_tokens":1}}}`,   // kept
		`{"type":"user","message":{}}`,                                  // dropped
		`{"payload":{"info":{"total_token_usage":{"input_tokens":9}}}}`, // Codex: dropped (no "usage" match)
	}
	orig := append([]string(nil), in...) // snapshot to assert non-destructiveness
	got := filterUsageLines(in)
	if len(got) != 1 || got[0] != in[0] {
		t.Fatalf("want only the assistant-usage line, got %+v", got)
	}
	for i := range orig {
		if in[i] != orig[i] {
			t.Fatalf("filterUsageLines mutated its input at %d: %q != %q", i, in[i], orig[i])
		}
	}
}

func TestReadClaudeLinesKeepsOnlyUsageLines(t *testing.T) {
	usage := `{"type":"assistant","message":{"usage":{"input_tokens":1}}}`
	title := `{"type":"ai-title","aiTitle":"a name","sessionId":"s"}`                                  // kept: the per-session view reads it
	long := `{"type":"assistant","message":{"usage":{}},"pad":"` + strings.Repeat("x", 200_000) + `"}` // past the scanner's default 64 KB line cap
	path := filepath.Join(t.TempDir(), "t.jsonl")
	body := strings.Join([]string{
		usage,
		title,
		`{"type":"user","message":{}}`, // dropped
		`{"payload":{"info":{"total_token_usage":{"input_tokens":9}}}}`, // Codex: dropped (no "usage" match)
		"   ",
		long, // no trailing newline
	}, "\r\n")
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := readClaudeLines(path); !slices.Equal(got, []string{usage, title, long}) {
		t.Fatalf("want the two usage lines and the ai-title line, got %d lines", len(got))
	}
	if got := readLines(path); len(got) != 5 {
		t.Fatalf("readLines: want the 5 non-blank lines, got %d", len(got))
	}
}

func TestExtractClaudeNoDedupKeyWhenMissing(t *testing.T) {
	line := `{"type":"assistant","timestamp":"2026-06-26T10:00:00.000Z","message":{"id":"msg_1","model":"claude-opus-4","usage":{"output_tokens":5}}}`
	got := extractClaude([]string{line})
	if got[0].ID != "" {
		t.Errorf("want empty id, got %q", got[0].ID)
	}
}

func TestExtractorsSetHarnessAndProvider(t *testing.T) {
	claude := extractClaude([]string{`{"type":"assistant","timestamp":"2026-08-10T10:00:00Z","requestId":"r1","message":{"id":"m1","model":"claude-opus-4-1","usage":{"input_tokens":1}}}`})
	if len(claude) != 1 || claude[0].Harness != "claude" || claude[0].Provider != "anthropic" {
		t.Fatalf("claude identity = %#v", claude)
	}

	codex := extractCodex([]string{
		`{"type":"turn_context","payload":{"model":"gpt-5-codex"}}`,
		`{"type":"event_msg","timestamp":"2026-08-10T10:00:00Z","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":2,"output_tokens":3,"total_tokens":5}}}}`,
	})
	if len(codex) != 1 || codex[0].Harness != "codex" || codex[0].Provider != "openai" {
		t.Fatalf("codex identity = %#v", codex)
	}
}

func TestBucketSeparatesHarnessProviderModelAndDay(t *testing.T) {
	ts := time.Date(2026, 8, 10, 12, 0, 0, 0, time.Local)
	records := []Record{
		{TS: ts, Harness: "claude", Provider: "anthropic", Model: "opus", Input: 1},
		{TS: ts, Harness: "opencode", Provider: "anthropic", Model: "opus", Input: 2},
		{TS: ts, Harness: "opencode", Provider: "openai", Model: "gpt-5.6-sol", Input: 3},
	}
	got := bucket(records)
	if len(got) != 3 {
		t.Fatalf("got %d buckets: %#v", len(got), got)
	}
}

func TestExtractOpencodeCurrentAssistantMessage(t *testing.T) {
	data := []byte(`{
		"id":"msg_1","role":"assistant",
		"time":{"created":1786356000000},
		"providerID":"openai","modelID":"gpt-5.6-sol","cost":0,
		"tokens":{"input":11,"output":12,"reasoning":13,"cache":{"read":14,"write":15}}
	}`)
	r, ok := extractOpencode(data)
	if !ok {
		t.Fatal("record was not extracted")
	}
	if r.Harness != "opencode" || r.Provider != "openai" || r.Model != "gpt-5.6-sol" {
		t.Fatalf("identity = %#v", r)
	}
	if r.Input != 11 || r.Output != 12 || r.Reasoning != 13 || r.CacheRead != 14 || r.CacheCreate != 15 {
		t.Fatalf("tokens = %#v", r)
	}
	if r.ReportedCostUsd == nil || *r.ReportedCostUsd != 0 {
		t.Fatalf("reported cost = %#v", r.ReportedCostUsd)
	}
}

func TestExtractOpencodeRejectsIncompleteMessages(t *testing.T) {
	cases := [][]byte{
		[]byte(`not json`),
		[]byte(`{"role":"user","time":{"created":1786356000000},"providerID":"openai","modelID":"gpt"}`),
		[]byte(`{"role":"assistant","time":{"created":1786356000000},"modelID":"gpt","tokens":{}}`),
		[]byte(`{"role":"assistant","time":{"created":1786356000000},"providerID":"openai","modelID":"gpt"}`),
	}
	for _, data := range cases {
		if _, ok := extractOpencode(data); ok {
			t.Fatalf("accepted %s", data)
		}
	}
}

func TestExtractCodex(t *testing.T) {
	turn := `{"timestamp":"2026-06-26T03:07:50.000Z","type":"turn_context","payload":{"model":"gpt-5.5"}}`
	count := `{"timestamp":"2026-06-26T03:08:00.663Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":9458,"cached_input_tokens":7040,"output_tokens":89,"total_tokens":9547}}}}`
	got := extractCodex([]string{turn, count})
	if len(got) != 1 {
		t.Fatalf("want 1, got %d", len(got))
	}
	r := got[0]
	if r.Harness != "codex" || r.Provider != "openai" || r.Model != "gpt-5.5" {
		t.Errorf("harness/provider/model = %q/%q/%q", r.Harness, r.Provider, r.Model)
	}
	if r.Input != 9458-7040 || r.CacheRead != 7040 || r.Output != 89 || r.CacheCreate != 0 {
		t.Errorf("tokens = %+v", r)
	}
	if total := r.Input + r.Output + r.CacheRead + r.CacheCreate; total != 9547 {
		t.Errorf("tokensOf = %d, want 9547", total)
	}
}

func TestExtractCodexMaxCumulative(t *testing.T) {
	turn := `{"type":"turn_context","payload":{"model":"gpt-5.5"}}`
	small := `{"timestamp":"2026-06-26T03:08:00.000Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":100,"output_tokens":10,"total_tokens":110}}}}`
	big := `{"timestamp":"2026-06-26T03:20:00.000Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":5000,"cached_input_tokens":1000,"output_tokens":500,"total_tokens":5500}}}}`
	got := extractCodex([]string{turn, small, big})
	if len(got) != 1 {
		t.Fatalf("want 1, got %d", len(got))
	}
	if total := got[0].Input + got[0].Output + got[0].CacheRead; total != 5500 {
		t.Errorf("want total 5500, got %d", total)
	}
}

// the first record with the largest cumulative total wins, wherever it sits in the file
func TestExtractCodexKeepsFirstLargestTotal(t *testing.T) {
	big := `{"timestamp":"2026-06-26T03:08:00.000Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":5000,"cached_input_tokens":1000,"output_tokens":500,"total_tokens":5500}}}}`
	small := `{"timestamp":"2026-06-26T03:10:00.000Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":100,"output_tokens":10,"total_tokens":110}}}}`
	tie := `{"timestamp":"2026-06-26T03:20:00.000Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":5400,"output_tokens":100,"total_tokens":5500}}}}`
	got := extractCodex([]string{big, small, tie})
	want := Record{TS: time.Date(2026, 6, 26, 3, 8, 0, 0, time.UTC), Harness: "codex", Provider: "openai", Model: "codex", Input: 4000, Output: 500, CacheRead: 1000}
	if len(got) != 1 || got[0] != want {
		t.Fatalf("got %+v, want [%+v]", got, want)
	}
}

// without total_tokens the total is input + output, so the later, larger record still wins
func TestExtractCodexTotalFallsBackToInputPlusOutput(t *testing.T) {
	small := `{"timestamp":"2026-06-26T03:08:00.000Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":100,"output_tokens":10}}}}`
	big := `{"timestamp":"2026-06-26T03:20:00.000Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":3000,"cached_input_tokens":200,"output_tokens":300}}}}`
	got := extractCodex([]string{small, big})
	want := Record{TS: time.Date(2026, 6, 26, 3, 20, 0, 0, time.UTC), Harness: "codex", Provider: "openai", Model: "codex", Input: 2800, Output: 300, CacheRead: 200}
	if len(got) != 1 || got[0] != want {
		t.Fatalf("got %+v, want [%+v]", got, want)
	}
}

// usage counts only from an event_msg whose payload is a token_count
func TestExtractCodexIgnoresOtherEventShapes(t *testing.T) {
	counted := `{"timestamp":"2026-06-26T03:08:00.000Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":10,"output_tokens":1,"total_tokens":11}}}}`
	otherPayload := `{"timestamp":"2026-06-26T03:09:00.000Z","type":"event_msg","payload":{"type":"agent_message","info":{"total_token_usage":{"input_tokens":900,"output_tokens":90,"total_tokens":990}}}}`
	otherType := `{"timestamp":"2026-06-26T03:10:00.000Z","type":"response_item","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":800,"output_tokens":80,"total_tokens":880}}}}`
	got := extractCodex([]string{counted, otherPayload, otherType})
	want := Record{TS: time.Date(2026, 6, 26, 3, 8, 0, 0, time.UTC), Harness: "codex", Provider: "openai", Model: "codex", Input: 10, Output: 1}
	if len(got) != 1 || got[0] != want {
		t.Fatalf("got %+v, want [%+v]", got, want)
	}
}

func TestExtractCodexFallbackModelAndJunk(t *testing.T) {
	count := `{"timestamp":"2026-06-26T03:08:00.000Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":10,"output_tokens":1,"total_tokens":11}}}}`
	if got := extractCodex([]string{count}); got[0].Model != "codex" {
		t.Errorf("want fallback model codex, got %q", got[0].Model)
	}
	junk := []string{`{not json`, `{"type":"event_msg","payload":{"type":"token_count","info":null}}`, `{"type":"response_item","payload":{}}`}
	if got := extractCodex(junk); len(got) != 0 {
		t.Fatalf("want 0 from junk, got %d", len(got))
	}
}

func TestDedupe(t *testing.T) {
	mk := func(id string, out int) Record {
		return Record{ID: id, Provider: "claude", Model: "claude-opus-4", Input: 100, Output: out}
	}
	// same key -> keep max output
	got := dedupe([]Record{mk("k", 10), mk("k", 50), mk("k", 30)})
	if len(got) != 1 || got[0].Output != 50 {
		t.Fatalf("want 1 record out=50, got %+v", got)
	}
	// keyless records are all kept; distinct keys kept separate
	got = dedupe([]Record{mk("", 1), mk("", 2), mk("a", 1), mk("b", 1)})
	if len(got) != 4 {
		t.Fatalf("want 4, got %d", len(got))
	}
}

// a scan dedupes each file's cached records in place: the records it keeps, their order and the copy kept of each ID
// are dedupe's over the accepted records of all files laid end to end, and none is copied out of the cache
func TestDedupedRefsMatchesDedupeAcrossFiles(t *testing.T) {
	at := time.Date(2026, 11, 20, 9, 0, 0, 0, time.UTC)
	mk := func(id string, out int, h int) Record {
		return Record{ID: id, Output: out, TS: at.Add(time.Duration(h) * time.Hour)}
	}
	perFile := [][]Record{
		{mk("a", 10, 0), mk("", 1, 1), mk("b", 5, 2), mk("old", 99, -48)},
		{mk("a", 30, 3), mk("c", 7, 4), mk("", 2, 5)},
		{mk("b", 5, 1), mk("a", 20, 6)},
	}
	since := at.Add(-time.Hour)
	keep := func(_ int, r *Record) bool { return !r.TS.Before(since) }
	var flat []Record
	for _, recs := range perFile {
		for _, r := range recs {
			if keep(0, &r) {
				flat = append(flat, r)
			}
		}
	}
	want := dedupe(flat)
	refs := dedupedRefs(perFile, keep)
	if len(refs) != len(want) {
		t.Fatalf("got %d records, want %d", len(refs), len(want))
	}
	for i, r := range refs {
		if *r != want[i] {
			t.Fatalf("record %d is %+v, want %+v", i, *r, want[i])
		}
	}
	if refs[2] != &perFile[1][0] {
		t.Fatalf("the kept copy of a is not the cached record itself")
	}
}

// a resumed session's file carries the parent's messages again: the same id in two sessions, at the same Output. The
// one kept must not depend on the order the files were read, or a message's tokens move between sessions per scan.
func TestDedupeKeepsTheSameCopyWhateverTheOrder(t *testing.T) {
	at := time.Date(2026, 11, 20, 9, 0, 0, 0, time.UTC)
	parent := Record{ID: "m1", Session: "parent", TS: at, Output: 40}
	resumed := Record{ID: "m1", Session: "resumed", TS: at.Add(time.Hour), Output: 40}
	a := dedupe([]Record{parent, resumed})
	b := dedupe([]Record{resumed, parent})
	if len(a) != 1 || len(b) != 1 || a[0].Session != "parent" || b[0].Session != "parent" {
		t.Fatalf("dedupe kept %+v and %+v, want the earliest copy (parent) both times", a, b)
	}
}

func TestBucketDropsSyntheticAndGroups(t *testing.T) {
	day := time.Date(2026, 6, 26, 10, 0, 0, 0, time.Local)
	recs := []Record{
		{Provider: "claude", Model: "claude-opus-4-8", TS: day, Input: 100, Output: 50},
		{Provider: "claude", Model: "claude-opus-4-8", TS: day, CacheRead: 10},
		{Provider: "claude", Model: "<synthetic>", TS: day, Output: 999},
	}
	got := bucket(recs)
	if len(got) != 1 {
		t.Fatalf("want 1 bucket (synthetic dropped, opus merged), got %d", len(got))
	}
	b := got[0]
	if b.Model != "claude-opus-4-8" || b.Input != 100 || b.Output != 50 || b.CacheRead != 10 || b.Msgs != 2 {
		t.Errorf("bucket = %+v", b)
	}
	if b.Day != day.Format("2006-01-02") {
		t.Errorf("day = %q", b.Day)
	}
}

func TestScanRootsPrunesByModtime(t *testing.T) {
	dir := t.TempDir()
	claude := filepath.Join(dir, "claude")
	proj := filepath.Join(claude, "proj")
	if err := os.MkdirAll(proj, 0o755); err != nil {
		t.Fatal(err)
	}
	line := `{"type":"assistant","timestamp":"` + time.Now().UTC().Format(time.RFC3339) + `","message":{"id":"m","model":"claude-haiku-4-5","usage":{"input_tokens":7}}}`
	fresh := filepath.Join(proj, "fresh.jsonl")
	stale := filepath.Join(proj, "stale.jsonl")
	for _, p := range []string{fresh, stale} {
		if err := os.WriteFile(p, []byte(line+"\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	old := time.Now().AddDate(0, 0, -30)
	if err := os.Chtimes(stale, old, old); err != nil {
		t.Fatal(err)
	}
	// window 7d (+1d margin) => stale (30d old) pruned, fresh kept
	got, _ := scanRoots(claude, filepath.Join(dir, "codex-missing"), filepath.Join(dir, "opencode-missing"), filepath.Join(dir, "pi-missing"), filepath.Join(dir, "agy-missing"), 7)
	if len(got) != 1 || got[0].Model != "claude-haiku-4-5" {
		t.Fatalf("want 1 haiku bucket from fresh file only, got %+v", got)
	}
	// windowDays 0 => no prune => both files counted (same model/day, one bucket per session)
	all, _ := scanRoots(claude, filepath.Join(dir, "codex-missing"), filepath.Join(dir, "opencode-missing"), filepath.Join(dir, "pi-missing"), filepath.Join(dir, "agy-missing"), 0)
	if len(all) != 2 || all[0].Msgs+all[1].Msgs != 2 {
		t.Fatalf("want 2 buckets of 1 msg each with no prune, got %+v", all)
	}
}

func TestScanRootsDropsTurnsBeforeWindowFromFreshTranscript(t *testing.T) {
	dir := t.TempDir()
	proj := filepath.Join(dir, "claude", "proj")
	if err := os.MkdirAll(proj, 0o755); err != nil {
		t.Fatal(err)
	}
	since := windowStart(time.Now(), 7)
	turn := func(id string, ts time.Time, input int) string {
		return `{"type":"assistant","timestamp":"` + ts.UTC().Format(time.RFC3339Nano) + `","message":{"id":"` + id +
			`","model":"claude-haiku-4-5","usage":{"input_tokens":` + fmt.Sprintf("%d", input) + `}}}` + "\n"
	}
	// one long-running session: written today, but its first turns are older than the window
	body := turn("old", time.Now().AddDate(0, 0, -20), 1) +
		turn("edge", since.Add(-time.Second), 10) +
		turn("first", since, 100) +
		turn("now", time.Now(), 1000)
	if err := os.WriteFile(filepath.Join(proj, "s.jsonl"), []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
	got, _ := scanRoots(filepath.Join(dir, "claude"), filepath.Join(dir, "codex-missing"), filepath.Join(dir, "opencode-missing"), filepath.Join(dir, "pi-missing"), filepath.Join(dir, "agy-missing"), 7)
	total := 0
	for _, b := range got {
		total += b.Input
	}
	if total != 1100 {
		t.Fatalf("want only the in-window turns (1100 input tokens), got %d from %+v", total, got)
	}
}

// sumTranscript is the deduped five-class token total of one transcript and the subagent
// transcripts it spawned, the same records TranscriptUsage buckets. Tests use it to pin the totals.
func sumTranscript(path string) (int, error) {
	total := 0
	for _, r := range dedupe(transcriptRecords(path)) {
		total += r.Input + r.Output + r.Reasoning + r.CacheRead + r.CacheCreate
	}
	return total, nil
}

func TestSumTranscript(t *testing.T) {
	dir := t.TempDir()

	// Claude file: two assistant lines, second is a streaming re-emit of the first
	// (same message.id + requestId) so dedupe must keep only the larger-output copy.
	claude := filepath.Join(dir, "claude.jsonl")
	lines := "" +
		`{"type":"assistant","timestamp":"2026-06-26T10:00:00.000Z","requestId":"r1","message":{"id":"m1","model":"claude-opus-4-8","usage":{"input_tokens":100,"output_tokens":10,"cache_read_input_tokens":1000,"cache_creation_input_tokens":200}}}` + "\n" +
		`{"type":"assistant","timestamp":"2026-06-26T10:00:01.000Z","requestId":"r1","message":{"id":"m1","model":"claude-opus-4-8","usage":{"input_tokens":100,"output_tokens":50,"cache_read_input_tokens":1000,"cache_creation_input_tokens":200}}}` + "\n"
	if err := os.WriteFile(claude, []byte(lines), 0o644); err != nil {
		t.Fatal(err)
	}
	// deduped to the output:50 copy → 100+50+1000+200 = 1350
	got, err := sumTranscript(claude)
	if err != nil || got != 1350 {
		t.Fatalf("claude sum = %d, err = %v; want 1350", got, err)
	}

	// Codex file: one token_count with a cumulative total; Input = input - cached.
	codex := filepath.Join(dir, "rollout-x.jsonl")
	codexLines := "" +
		`{"timestamp":"2026-06-26T03:07:50.000Z","type":"turn_context","payload":{"model":"gpt-5.5"}}` + "\n" +
		`{"timestamp":"2026-06-26T03:08:00.000Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":9458,"cached_input_tokens":7040,"output_tokens":89,"total_tokens":9547}}}}` + "\n"
	if err := os.WriteFile(codex, []byte(codexLines), 0o644); err != nil {
		t.Fatal(err)
	}
	// Input = 9458-7040 = 2418; Output = 89; CacheRead = 7040; CacheCreate = 0 → 9547
	gotCodex, err := sumTranscript(codex)
	if err != nil || gotCodex != 9547 {
		t.Fatalf("codex sum = %d, err = %v; want 9547", gotCodex, err)
	}

	// Missing/unreadable file → 0, no error.
	gotMissing, err := sumTranscript(filepath.Join(dir, "does-not-exist.jsonl"))
	if err != nil || gotMissing != 0 {
		t.Fatalf("missing sum = %d, err = %v; want 0", gotMissing, err)
	}
}

func TestTranscriptUsage(t *testing.T) {
	dir := t.TempDir()

	// Claude file: two models (opus + haiku), opus streamed twice on one id → dedupe keeps output:50.
	claude := filepath.Join(dir, "claude.jsonl")
	lines := "" +
		`{"type":"assistant","timestamp":"2026-06-26T10:00:00.000Z","requestId":"r1","message":{"id":"m1","model":"claude-opus-4-8","usage":{"input_tokens":100,"output_tokens":10,"cache_read_input_tokens":1000,"cache_creation_input_tokens":200}}}` + "\n" +
		`{"type":"assistant","timestamp":"2026-06-26T10:00:01.000Z","requestId":"r1","message":{"id":"m1","model":"claude-opus-4-8","usage":{"input_tokens":100,"output_tokens":50,"cache_read_input_tokens":1000,"cache_creation_input_tokens":200}}}` + "\n" +
		`{"type":"assistant","timestamp":"2026-06-26T10:01:00.000Z","requestId":"r2","message":{"id":"m2","model":"claude-haiku-4-5","usage":{"input_tokens":12,"output_tokens":2}}}` + "\n"
	if err := os.WriteFile(claude, []byte(lines), 0o644); err != nil {
		t.Fatal(err)
	}
	got, err := TranscriptUsage(claude)
	if err != nil {
		t.Fatalf("err = %v", err)
	}
	if len(got) != 2 {
		t.Fatalf("want 2 buckets (opus, haiku), got %d: %+v", len(got), got)
	}
	byModel := map[string]Bucket{}
	for _, b := range got {
		byModel[b.Model] = b
	}
	opus := byModel["claude-opus-4-8"]
	if opus.Input != 100 || opus.Output != 50 || opus.CacheRead != 1000 || opus.CacheCreate != 200 || opus.Msgs != 1 {
		t.Errorf("opus bucket = %+v", opus)
	}
	if h := byModel["claude-haiku-4-5"]; h.Input != 12 || h.Output != 2 {
		t.Errorf("haiku bucket = %+v", h)
	}

	// Codex rollout: one cumulative record, no cache-write class.
	codex := filepath.Join(dir, "rollout-x.jsonl")
	codexLines := "" +
		`{"timestamp":"2026-06-26T03:07:50.000Z","type":"turn_context","payload":{"model":"gpt-5.5"}}` + "\n" +
		`{"timestamp":"2026-06-26T03:08:00.000Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":9458,"cached_input_tokens":7040,"output_tokens":89,"total_tokens":9547}}}}` + "\n"
	if err := os.WriteFile(codex, []byte(codexLines), 0o644); err != nil {
		t.Fatal(err)
	}
	cg, err := TranscriptUsage(codex)
	if err != nil || len(cg) != 1 {
		t.Fatalf("codex buckets = %+v, err = %v; want 1", cg, err)
	}
	if cg[0].Harness != "codex" || cg[0].Provider != "openai" || cg[0].Input != 2418 || cg[0].CacheRead != 7040 || cg[0].Output != 89 || cg[0].CacheCreate != 0 {
		t.Errorf("codex bucket = %+v", cg[0])
	}

	// Missing/empty → nil, no error.
	if mg, err := TranscriptUsage(filepath.Join(dir, "nope.jsonl")); err != nil || mg != nil {
		t.Fatalf("missing = %+v, err = %v; want nil/nil", mg, err)
	}
}

func TestTranscriptUsageIncludesSubagents(t *testing.T) {
	dir := t.TempDir()

	// Parent Claude session: one opus turn.
	parent := filepath.Join(dir, "sess.jsonl")
	parentLine := `{"type":"assistant","timestamp":"2026-06-26T10:00:00.000Z","requestId":"r1","message":{"id":"m1","model":"claude-opus-4-8","usage":{"input_tokens":100,"output_tokens":50}}}` + "\n"
	if err := os.WriteFile(parent, []byte(parentLine), 0o644); err != nil {
		t.Fatal(err)
	}

	// Subagent transcript: <parent-without-.jsonl>/subagents/agent-1.jsonl (one haiku turn).
	subDir := filepath.Join(dir, "sess", "subagents")
	if err := os.MkdirAll(subDir, 0o755); err != nil {
		t.Fatal(err)
	}
	subLine := `{"type":"assistant","timestamp":"2026-06-26T10:01:00.000Z","requestId":"r2","message":{"id":"m2","model":"claude-haiku-4-5","usage":{"input_tokens":30,"output_tokens":8}}}` + "\n"
	if err := os.WriteFile(filepath.Join(subDir, "agent-1.jsonl"), []byte(subLine), 0o644); err != nil {
		t.Fatal(err)
	}

	// Nested subagent (a subagent that itself spawned one) must be included via the recursive walk.
	nestedDir := filepath.Join(subDir, "agent-1", "subagents")
	if err := os.MkdirAll(nestedDir, 0o755); err != nil {
		t.Fatal(err)
	}
	nestedLine := `{"type":"assistant","timestamp":"2026-06-26T10:02:00.000Z","requestId":"r3","message":{"id":"m3","model":"claude-haiku-4-5","usage":{"input_tokens":5,"output_tokens":1}}}` + "\n"
	if err := os.WriteFile(filepath.Join(nestedDir, "agent-2.jsonl"), []byte(nestedLine), 0o644); err != nil {
		t.Fatal(err)
	}

	got, err := TranscriptUsage(parent)
	if err != nil {
		t.Fatalf("err = %v", err)
	}
	byModel := map[string]Bucket{}
	for _, b := range got {
		byModel[b.Model] = b
	}
	if len(got) != 2 {
		t.Fatalf("want 2 buckets (parent opus + subagent haiku), got %d: %+v", len(got), got)
	}
	if op := byModel["claude-opus-4-8"]; op.Input != 100 || op.Output != 50 || op.Msgs != 1 {
		t.Errorf("parent opus bucket = %+v", op)
	}
	// Both haiku turns (subagent + nested) share model+day → one merged bucket.
	if h := byModel["claude-haiku-4-5"]; h.Input != 35 || h.Output != 9 || h.Msgs != 2 {
		t.Errorf("subagent haiku bucket = %+v, want input=35 output=9 msgs=2", h)
	}

	// sumTranscript folds parent + both subagents: (100+50) + (30+8) + (5+1) = 194.
	sum, err := sumTranscript(parent)
	if err != nil || sum != 194 {
		t.Fatalf("sum = %d, err = %v; want 194", sum, err)
	}
}

func TestLastCacheWrite(t *testing.T) {
	dir := t.TempDir()

	// Two cache-writing assistant messages: an earlier one on the default (5m) bucket, a later
	// one on the extended 1h bucket. LastCacheWrite must report the later one.
	path := filepath.Join(dir, "claude.jsonl")
	lines := "" +
		`{"type":"assistant","timestamp":"2026-06-26T10:00:00.000Z","requestId":"r1","message":{"id":"m1","model":"claude-opus-4-8","usage":{"input_tokens":10,"output_tokens":5,"cache_creation_input_tokens":200}}}` + "\n" +
		`{"type":"assistant","timestamp":"2026-06-26T10:05:00.000Z","requestId":"r2","message":{"id":"m2","model":"claude-opus-4-8","usage":{"input_tokens":10,"output_tokens":5,"cache_creation_input_tokens":300,"cache_creation":{"ephemeral_1h_input_tokens":300}}}}` + "\n" +
		`{"type":"assistant","timestamp":"2026-06-26T10:02:00.000Z","requestId":"r3","message":{"id":"m3","model":"claude-opus-4-8","usage":{"input_tokens":10,"output_tokens":5}}}` + "\n" // no cache write, in between -- must not win on TS ordering alone
	if err := os.WriteFile(path, []byte(lines), 0o644); err != nil {
		t.Fatal(err)
	}

	got, err := LastCacheWrite(path)
	if err != nil {
		t.Fatalf("err = %v", err)
	}
	if got == nil {
		t.Fatal("want non-nil CacheWrite")
	}
	if !got.OneHour {
		t.Errorf("want OneHour=true (the 10:05 write used the extended bucket), got false")
	}
	if !got.TS.Equal(time.Date(2026, 6, 26, 10, 5, 0, 0, time.UTC)) {
		t.Errorf("ts = %v, want 10:05:00", got.TS)
	}

	// No cache-write activity at all -> nil, no error.
	noCache := filepath.Join(dir, "no-cache.jsonl")
	noCacheLine := `{"type":"assistant","timestamp":"2026-06-26T10:00:00.000Z","message":{"id":"m1","model":"claude-opus-4-8","usage":{"input_tokens":10,"output_tokens":5}}}`
	if err := os.WriteFile(noCache, []byte(noCacheLine+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	got2, err := LastCacheWrite(noCache)
	if err != nil || got2 != nil {
		t.Fatalf("want nil/no-error for no cache activity, got %+v, err=%v", got2, err)
	}

	// Codex-shaped transcript -> nil (extractClaude yields nothing for it), no error.
	codex := filepath.Join(dir, "rollout-x.jsonl")
	codexLine := `{"timestamp":"2026-06-26T03:08:00.000Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":100,"output_tokens":10,"total_tokens":110}}}}`
	if err := os.WriteFile(codex, []byte(codexLine+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	got3, err := LastCacheWrite(codex)
	if err != nil || got3 != nil {
		t.Fatalf("want nil/no-error for codex transcript, got %+v, err=%v", got3, err)
	}

	// Missing file -> nil, no error (mirrors sumTranscript's missing-file behavior).
	got4, err := LastCacheWrite(filepath.Join(dir, "does-not-exist.jsonl"))
	if err != nil || got4 != nil {
		t.Fatalf("want nil/no-error for missing file, got %+v, err=%v", got4, err)
	}
}

func TestWindowTokens(t *testing.T) {
	// Two records straddling a cutoff. WindowTokens sums records with TS >= cutoff.
	older := Record{TS: time.Date(2026, 6, 26, 8, 0, 0, 0, time.UTC), Provider: "claude", Model: "claude-opus-4-8", Input: 100, Output: 10}
	newer := Record{TS: time.Date(2026, 6, 26, 12, 0, 0, 0, time.UTC), Provider: "claude", Model: "claude-opus-4-8", Input: 200, Output: 20, CacheRead: 5}
	recs := []Record{older, newer}

	cutoffs := []time.Time{
		time.Date(2026, 6, 26, 10, 0, 0, 0, time.UTC), // excludes older, includes newer
		time.Time{}, // all-time: includes both
	}
	got := sumRecordsSinceCutoffs(recs, cutoffs)
	// cutoff[0]: only newer → 200+20+5 = 225 ; cutoff[1]: both → 110 + 225 = 335
	if got[0] != 225 || got[1] != 335 {
		t.Fatalf("window sums = %v; want [225 335]", got)
	}
}

func TestScanRootsWindowsOpencodeByMessageTimestamp(t *testing.T) {
	dir := t.TempDir()
	msgRoot := filepath.Join(dir, "opencode-message")
	if err := os.MkdirAll(msgRoot, 0o755); err != nil {
		t.Fatal(err)
	}
	msg := func(created int64, cost float64, input int) []byte {
		return []byte(`{"id":"m","role":"assistant","time":{"created":` +
			fmt.Sprintf("%d", created) +
			`},"providerID":"openai","modelID":"gpt-5.6-sol","cost":` +
			fmt.Sprintf("%g", cost) +
			`,"tokens":{"input":` +
			fmt.Sprintf("%d", input) +
			`,"output":0,"reasoning":0,"cache":{"read":0,"write":0}}}`)
	}
	// old message (30 days ago), file freshly written
	oldMsg := filepath.Join(msgRoot, "old.json")
	oldTS := time.Now().AddDate(0, 0, -30)
	if err := os.WriteFile(oldMsg, msg(oldTS.UnixMilli(), 1.0, 100), 0o644); err != nil {
		t.Fatal(err)
	}
	// recent message (today), file freshly written
	newMsg := filepath.Join(msgRoot, "new.json")
	if err := os.WriteFile(newMsg, msg(time.Now().UnixMilli(), 0.5, 200), 0o644); err != nil {
		t.Fatal(err)
	}
	got, _ := scanRoots(filepath.Join(dir, "claude-missing"), filepath.Join(dir, "codex-missing"), msgRoot, filepath.Join(dir, "pi-missing"), filepath.Join(dir, "agy-missing"), 7)
	if len(got) != 1 {
		t.Fatalf("want 1 bucket (old excluded by timestamp despite fresh modtime), got %+v", got)
	}
	b := got[0]
	if b.Harness != "opencode" || b.Provider != "openai" || b.Model != "gpt-5.6-sol" || b.Input != 200 {
		t.Fatalf("bucket = %+v", b)
	}
	if b.ReportedCostUsd == nil || *b.ReportedCostUsd != 0.5 {
		t.Fatalf("reported cost = %#v, want present 0.5", b.ReportedCostUsd)
	}
}

func TestBucketSumsReportedCostPreservingPresence(t *testing.T) {
	ts := time.Date(2026, 8, 10, 12, 0, 0, 0, time.Local)
	zero := 0.0
	half := 0.5
	records := []Record{
		{TS: ts, Harness: "opencode", Provider: "openai", Model: "gpt-5.6-sol", Input: 1, ReportedCostUsd: &zero},
		{TS: ts, Harness: "opencode", Provider: "openai", Model: "gpt-5.6-sol", Input: 1, ReportedCostUsd: &half},
		{TS: ts, Harness: "opencode", Provider: "openai", Model: "gpt-5.6-sol", Input: 1},
	}
	got := bucket(records)
	if len(got) != 1 {
		t.Fatalf("want 1 bucket, got %d: %#v", len(got), got)
	}
	if got[0].ReportedCostUsd == nil || *got[0].ReportedCostUsd != 0.5 {
		t.Fatalf("reported cost = %#v, want present sum 0.5", got[0].ReportedCostUsd)
	}
	if got[0].Input != 3 {
		t.Fatalf("input = %d, want 3", got[0].Input)
	}
}

// extractOpencodeShadow parses the usage records the opencode status plugin appends to the shadow
// transcript. Each record is an assistant-message object (reusing extractOpencode's validation) plus
// a messageID used as the dedup key: the plugin re-emits a message's accumulated usage on every
// step-finish, so snapshots for one message must collapse to the final one.
func TestExtractOpencodeShadow(t *testing.T) {
	lines := []string{
		`{"type":"usage","messageID":"msg_1","role":"assistant","providerID":"openai","modelID":"gpt-5.2-codex","cost":0.5,"time":{"created":1786334672800},"tokens":{"input":1000,"output":50,"reasoning":30,"cache":{"read":200,"write":10}}}`,
		// a later step-finish snapshot of the same message accumulates tokens
		`{"type":"usage","messageID":"msg_1","role":"assistant","providerID":"openai","modelID":"gpt-5.2-codex","cost":0.6,"time":{"created":1786334673000},"tokens":{"input":1200,"output":80,"reasoning":40,"cache":{"read":300,"write":10}}}`,
		`{"type":"usage","messageID":"msg_2","role":"assistant","providerID":"anthropic","modelID":"claude-sonnet-4-6","time":{"created":1786334674000},"tokens":{"input":10,"output":5,"reasoning":0,"cache":{"read":0,"write":0}}}`,
		// non-assistant, malformed, and usage-less shadow lines must be skipped
		`{"type":"usage","messageID":"msg_3","role":"user","providerID":"openai","modelID":"gpt","time":{"created":1},"tokens":{"input":1}}`,
		`not json`,
		`{"type":"session","id":"ses_x","title":"t"}`,
		`{"type":"assistant","text":"no tokens on this one","ts":1}`,
	}
	got := extractOpencodeShadow(lines)
	if len(got) != 3 {
		t.Fatalf("want 3 records, got %d: %#v", len(got), got)
	}
	// dedupe collapses msg_1's snapshots to the largest-output (final) copy
	ded := dedupe(got)
	if len(ded) != 2 {
		t.Fatalf("dedupe want 2, got %d: %#v", len(ded), ded)
	}
	byID := map[string]Record{}
	for _, r := range ded {
		byID[r.ID] = r
	}
	m1 := byID["msg_1"]
	if m1.Harness != "opencode" || m1.Provider != "openai" || m1.Model != "gpt-5.2-codex" {
		t.Errorf("msg_1 identity = %#v", m1)
	}
	if m1.Input != 1200 || m1.Output != 80 || m1.Reasoning != 40 || m1.CacheRead != 300 || m1.CacheCreate != 10 {
		t.Errorf("msg_1 tokens = %#v", m1)
	}
	if m1.ReportedCostUsd == nil || *m1.ReportedCostUsd != 0.6 {
		t.Errorf("msg_1 reported cost = %#v, want 0.6", m1.ReportedCostUsd)
	}
	if !m1.TS.Equal(time.UnixMilli(1786334673000)) {
		t.Errorf("msg_1 ts = %v", m1.TS)
	}
	m2 := byID["msg_2"]
	if m2.Harness != "opencode" || m2.Provider != "anthropic" || m2.Model != "claude-sonnet-4-6" {
		t.Errorf("msg_2 identity = %#v", m2)
	}
	if m2.ReportedCostUsd != nil {
		t.Errorf("msg_2 reported cost = %#v, want absent", m2.ReportedCostUsd)
	}
}

// A shadow transcript is a JSONL mix of session/user/assistant/tool/state lines plus the plugin's
// usage records. TranscriptUsage must route it to the opencode parser and ignore everything that is
// not a usage record, producing one bucket per (provider, model, day).
func TestTranscriptUsageOpencodeShadow(t *testing.T) {
	dir := t.TempDir()
	shadow := filepath.Join(dir, "opencode", "waveterm", "ses_x.jsonl")
	if err := os.MkdirAll(filepath.Dir(shadow), 0o755); err != nil {
		t.Fatal(err)
	}
	content := "" +
		`{"type":"session","id":"ses_x","title":"new session","ts":1}` + "\n" +
		`{"type":"state","state":"working","ts":2}` + "\n" +
		`{"type":"user","text":"fix the flaky test","ts":3}` + "\n" +
		`{"type":"tool","name":"bash","state":"running","input":"go test ./...","ts":4}` + "\n" +
		`{"type":"assistant","text":"on it","ts":5}` + "\n" +
		`{"type":"usage","messageID":"msg_1","role":"assistant","providerID":"openai","modelID":"gpt-5.2-codex","cost":0.4,"time":{"created":1786334673000},"tokens":{"input":1000,"output":50,"reasoning":30,"cache":{"read":200,"write":10}}}` + "\n" +
		`{"type":"usage","messageID":"msg_1","role":"assistant","providerID":"openai","modelID":"gpt-5.2-codex","cost":0.4,"time":{"created":1786334673000},"tokens":{"input":1200,"output":80,"reasoning":40,"cache":{"read":300,"write":10}}}` + "\n"
	if err := os.WriteFile(shadow, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}

	got, err := TranscriptUsage(shadow)
	if err != nil {
		t.Fatalf("err = %v", err)
	}
	if len(got) != 1 {
		t.Fatalf("want 1 bucket, got %d: %#v", len(got), got)
	}
	b := got[0]
	if b.Harness != "opencode" || b.Provider != "openai" || b.Model != "gpt-5.2-codex" {
		t.Errorf("bucket identity = %#v", b)
	}
	// deduped msg_1 final snapshot: input 1200, output 80, reasoning 40, cacheRead 300, cacheWrite 10
	if b.Input != 1200 || b.Output != 80 || b.Reasoning != 40 || b.CacheRead != 300 || b.CacheCreate != 10 || b.Msgs != 1 {
		t.Errorf("bucket = %#v", b)
	}
	if b.ReportedCostUsd == nil || *b.ReportedCostUsd != 0.4 {
		t.Errorf("reported cost = %#v, want 0.4", b.ReportedCostUsd)
	}

	// sumTranscript totals all five classes on the deduped final snapshot.
	sum, err := sumTranscript(shadow)
	if err != nil || sum != 1200+80+40+300+10 {
		t.Fatalf("sum = %d, err = %v; want %d", sum, err, 1200+80+40+300+10)
	}
}

// A claude transcript path never routes to the opencode parser (unchanged behavior); a path that is
// NOT under opencode/waveterm is not treated as a shadow even when it carries usage records.
func TestTranscriptUsageIgnoresNonShadowOpencodeRecords(t *testing.T) {
	dir := t.TempDir()
	claude := filepath.Join(dir, "proj", "sess.jsonl")
	if err := os.MkdirAll(filepath.Dir(claude), 0o755); err != nil {
		t.Fatal(err)
	}
	claudeLine := `{"type":"assistant","timestamp":"2026-06-26T10:00:00.000Z","requestId":"r1","message":{"id":"m1","model":"claude-opus-4-8","usage":{"input_tokens":100,"output_tokens":50}}}` + "\n"
	if err := os.WriteFile(claude, []byte(claudeLine), 0o644); err != nil {
		t.Fatal(err)
	}
	got, err := TranscriptUsage(claude)
	if err != nil || len(got) != 1 || got[0].Harness != "claude" {
		t.Fatalf("claude bucket = %#v, err = %v; want one claude bucket", got, err)
	}

	// A plain .jsonl outside opencode/waveterm carrying usage-shaped lines stays on the claude/codex
	// path and yields nothing (the lines are neither claude nor codex shape).
	other := filepath.Join(dir, "misc", "x.jsonl")
	if err := os.MkdirAll(filepath.Dir(other), 0o755); err != nil {
		t.Fatal(err)
	}
	usageLine := `{"type":"usage","messageID":"m1","role":"assistant","providerID":"openai","modelID":"gpt-5.2-codex","time":{"created":1786334673000},"tokens":{"input":1,"output":1,"reasoning":0,"cache":{"read":0,"write":0}}}`
	if err := os.WriteFile(other, []byte(usageLine+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if got2, err := TranscriptUsage(other); err != nil || got2 != nil {
		t.Fatalf("non-shadow usage-only file = %#v, err = %v; want nil/nil", got2, err)
	}
}

// The Usage scan must not count the backend's own headless maintenance passes as the user's agent
// activity, and it skips their directory outright so the files are never parsed. The planted
// transcript is a normal assistant/usage line — only the directory skip can exclude it.
func TestWalkClaudeFiles_SkipsHeadlessDir(t *testing.T) {
	saved := wavebase.DataHome_VarCache
	wavebase.DataHome_VarCache = filepath.Join(t.TempDir(), "data")
	t.Cleanup(func() { wavebase.DataHome_VarCache = saved })

	slug := agentobserve.HeadlessAgentSlug()
	if slug == "" {
		t.Fatal("HeadlessAgentSlug is empty with a data home set")
	}
	root := t.TempDir()
	for _, dir := range []string{slug, "C--Users-x-repo"} {
		if err := os.MkdirAll(filepath.Join(root, dir), 0700); err != nil {
			t.Fatal(err)
		}
		line := `{"type":"assistant","timestamp":"2026-06-26T10:00:00.000Z","message":{"model":"m","usage":{"input_tokens":1}}}`
		if err := os.WriteFile(filepath.Join(root, dir, "s.jsonl"), []byte(line), 0600); err != nil {
			t.Fatal(err)
		}
	}

	files := walkClaudeFiles(root, time.Time{})
	if len(files) != 1 {
		t.Fatalf("expected 1 file after pruning the headless dir, got %d: %+v", len(files), files)
	}
	if filepath.Base(filepath.Dir(files[0].path)) == slug {
		t.Error("headless transcript was not pruned")
	}
}

// Wave's own backend model calls are print-mode runs. Their tokens are real but they are not the
// user's agent activity, and several of them run with a real project as their working directory, so
// the headless-directory prune cannot catch those — the entrypoint field is what does.
func TestExtractClaude_SkipsPrintModeRecords(t *testing.T) {
	const usage = `"usage":{"input_tokens":100,"output_tokens":50}`
	headless := `{"type":"assistant","timestamp":"2026-06-26T10:00:00.000Z","entrypoint":"` +
		agentobserve.HeadlessEntrypoint + `","message":{"model":"m",` + usage + `}}`
	if got := extractClaude([]string{headless}); len(got) != 0 {
		t.Errorf("print-mode usage should not be counted, got %+v", got)
	}
	interactive := `{"type":"assistant","timestamp":"2026-06-26T10:00:00.000Z","entrypoint":"cli","message":{"model":"m",` + usage + `}}`
	if got := extractClaude([]string{interactive}); len(got) != 1 {
		t.Fatalf("interactive usage should be counted, got %+v", got)
	}
}

// A board drawer's turns are print-mode runs too, but their tokens are the person's own spend on the board's project:
// they count, with the project folder as their cwd, while the other print-mode records stay out.
func TestExtractClaude_CountsBoardDrawerRecords(t *testing.T) {
	const usage = `"usage":{"input_tokens":100,"output_tokens":50}`
	drawer := `{"type":"assistant","timestamp":"2026-06-26T10:00:00.000Z","entrypoint":"` + agentobserve.BoardDrawerEntrypoint +
		`","cwd":"/home/u/repo","message":{"model":"claude-sonnet-4-6",` + usage + `}}`
	headless := `{"type":"assistant","timestamp":"2026-06-26T10:00:01.000Z","entrypoint":"` + agentobserve.HeadlessEntrypoint +
		`","cwd":"/home/u/repo","message":{"model":"claude-sonnet-4-6",` + usage + `}}`
	got := extractClaude([]string{drawer, headless})
	if len(got) != 1 || got[0].Cwd != "/home/u/repo" || got[0].Input != 100 || got[0].Output != 50 {
		t.Fatalf("only the drawer's usage should be counted, got %+v", got)
	}
}

// parseFiles re-reads a file only when its modtime or size changed: an unchanged file is served from
// the cache, and one that grew is parsed again.
func TestParseFilesReparsesOnlyChangedFiles(t *testing.T) {
	path := filepath.Join(t.TempDir(), "s.jsonl")
	turn := func(input int) string {
		return fmt.Sprintf(`{"type":"assistant","timestamp":"2026-06-26T10:00:00Z","message":{"model":"claude-haiku-4-5","usage":{"input_tokens":%d}}}`+"\n", input)
	}
	inputs := func() []int {
		var out []int
		for _, r := range parseFiles([]scanFile{{path: path, kind: scanClaude}}) {
			out = append(out, r.Input)
		}
		return out
	}
	if err := os.WriteFile(path, []byte(turn(1)), 0o644); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if got := inputs(); !slices.Equal(got, []int{1}) {
		t.Fatalf("first parse = %v, want [1]", got)
	}
	// same size, same modtime, different content: only a cached parse still answers 1
	if err := os.WriteFile(path, []byte(turn(2)), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(path, info.ModTime(), info.ModTime()); err != nil {
		t.Fatal(err)
	}
	if got := inputs(); !slices.Equal(got, []int{1}) {
		t.Fatalf("unchanged file = %v, want the cached [1]", got)
	}
	if err := os.WriteFile(path, []byte(turn(2)+turn(3)), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := inputs(); !slices.Equal(got, []int{2, 3}) {
		t.Fatalf("grown file = %v, want [2 3]", got)
	}
}

func writeScanFile(t *testing.T, body string, pathParts ...string) string {
	t.Helper()
	path := filepath.Join(pathParts...)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

// claudeTurnLine is one billed claude turn carrying the fields the scan reads off a real line.
func claudeTurnLine(id string, ts time.Time, output int, cwd string) string {
	return fmt.Sprintf(`{"type":"assistant","timestamp":%q,"cwd":%q,"requestId":"req_%s","message":{"id":"msg_%s","model":"claude-opus-4-8","usage":{"input_tokens":10,"output_tokens":%d}}}`+"\n",
		ts.UTC().Format(time.RFC3339), cwd, id, id, output)
}

// the session key only splits buckets: summed back over sessions they are, field for field, the
// buckets the four-part key produced, so no existing usage total moves.
func TestBucketSessionSumsMatchOldKey(t *testing.T) {
	day1 := time.Date(2026, 10, 1, 12, 0, 0, 0, time.Local)
	day2 := day1.AddDate(0, 0, 1)
	half, quarter := 0.5, 0.25
	records := []Record{
		{TS: day1, Harness: "claude", Session: "c1", Provider: "anthropic", Model: "opus", Input: 1, Output: 2, CacheRead: 3, CacheCreate: 4, CacheCreate1h: 1},
		{TS: day1, Harness: "claude", Session: "c2", Provider: "anthropic", Model: "opus", Input: 10, Output: 20, CacheRead: 30, CacheCreate: 40, CacheCreate1h: 5},
		{TS: day1, Harness: "claude", Session: "c2", Provider: "anthropic", Model: "opus", Input: 100, Output: 200},
		{TS: day1, Harness: "claude", Session: "c3", Provider: "anthropic", Model: "haiku", Input: 7},
		{TS: day2, Harness: "claude", Session: "c1", Provider: "anthropic", Model: "opus", Input: 1000},
		{TS: day1, Harness: "claude", Session: "c3", Provider: "anthropic", Model: "<synthetic>", Input: 9999},
		{TS: day1, Harness: "pi", Session: "p1", Provider: "openai-codex", Model: "gpt-5.5", Input: 5, Reasoning: 2, ReportedCostUsd: &half},
		{TS: day1, Harness: "pi", Session: "p2", Provider: "openai-codex", Model: "gpt-5.5", Input: 6, Reasoning: 3, ReportedCostUsd: &quarter},
		{TS: day1, Harness: "pi", Session: "p2", Provider: "anthropic", Model: "opus", Output: 8, ReportedCostUsd: &quarter},
	}
	type oldKey struct{ harness, provider, model, day string }
	type sums struct {
		input, output, reasoning, cacheRead, cacheCreate, cacheCreate1h, msgs int
		hasCost                                                               bool
		cost                                                                  float64
	}
	fold := func(buckets []Bucket) map[oldKey]sums {
		out := map[oldKey]sums{}
		for _, b := range buckets {
			k := oldKey{b.Harness, b.Provider, b.Model, b.Day}
			s := out[k]
			s.input += b.Input
			s.output += b.Output
			s.reasoning += b.Reasoning
			s.cacheRead += b.CacheRead
			s.cacheCreate += b.CacheCreate
			s.cacheCreate1h += b.CacheCreate1h
			s.msgs += b.Msgs
			if b.ReportedCostUsd != nil {
				s.hasCost = true
				s.cost += *b.ReportedCostUsd
			}
			out[k] = s
		}
		return out
	}
	// with the session blanked the five-part key is the old four-part one
	sessionless := slices.Clone(records)
	for i := range sessionless {
		sessionless[i].Session = ""
	}
	old := bucket(sessionless)
	keyed := bucket(records)
	if len(old) != 5 || len(keyed) != 7 {
		t.Fatalf("want 5 old buckets split into 7 by session, got %d and %d", len(old), len(keyed))
	}
	want, got := fold(old), fold(keyed)
	if len(got) != len(want) {
		t.Fatalf("session buckets fold to %d old keys, want %d", len(got), len(want))
	}
	for k, w := range want {
		if got[k] != w {
			t.Errorf("%+v: summed over sessions = %+v, old key = %+v", k, got[k], w)
		}
	}
}

// each harness names a session by where its file sits, and a subagent's file sits under its parent.
func TestSessionKeyPerHarness(t *testing.T) {
	dir := t.TempDir()
	claude := filepath.Join(dir, "claude")
	pi := filepath.Join(dir, "pi")
	codex := filepath.Join(dir, "codex")
	opencode := filepath.Join(dir, "opencode", "storage", "message")
	want := map[string]string{
		writeScanFile(t, "", claude, "C--repo", "c1.jsonl"):                                                      "c1",
		writeScanFile(t, "", claude, "C--repo", "c1", "subagents", "agent-a.jsonl"):                              "c1",
		writeScanFile(t, "", claude, "C--repo--worktrees-x", "c2.jsonl"):                                         "c2",
		writeScanFile(t, "", pi, "--C--repo--", "2026-10-01T02-31-47-396Z_p1.jsonl"):                             "p1",
		writeScanFile(t, "", pi, "--C--repo--", "2026-10-01T02-31-47-396Z_p1", "run9", "run-0", "session.jsonl"): "p1",
		writeScanFile(t, "", pi, "--C--repo--", "2026-10-02T02-31-47-396Z_p2.jsonl"):                             "p2",
		writeScanFile(t, "", codex, "2026", "10", "01", "rollout-2026-10-01T02-31-47-x1.jsonl"):                  "rollout-2026-10-01T02-31-47-x1",
		writeScanFile(t, "", opencode, "ses_o1", "msg_1.json"):                                                   "ses_o1",
		writeScanFile(t, "", opencode, "ses_o1", "msg_2.json"):                                                   "ses_o1",
		writeScanFile(t, "", opencode, "ses_o2", "msg_3.json"):                                                   "ses_o2",
	}
	files := slices.Concat(walkClaudeFiles(claude, time.Time{}), walkPiFiles(pi, time.Time{}),
		walkCodexFiles(codex, time.Time{}), walkOpencodeFiles(opencode, time.Time{}))
	if len(files) != len(want) {
		t.Fatalf("walked %d files, want %d: %+v", len(files), len(want), files)
	}
	for _, f := range files {
		if f.session != want[f.path] {
			t.Errorf("%s: session = %q, want %q", f.path, f.session, want[f.path])
		}
	}
}

// dedupe runs over the whole corpus before bucketing, so a message two session files both hold is
// one message in one session, at its final snapshot.
func TestMessageInTwoFilesCountedOnce(t *testing.T) {
	claude := filepath.Join(t.TempDir(), "claude")
	now := time.Now()
	writeScanFile(t, claudeTurnLine("shared", now, 5, "/repo"), claude, "slug", "c1.jsonl")
	writeScanFile(t, claudeTurnLine("shared", now, 9, "/repo")+claudeTurnLine("own", now, 1, "/repo"), claude, "slug", "c2.jsonl")
	got, metas := scanRoots(claude, filepath.Join(claude, "no-codex"), filepath.Join(claude, "no-opencode"), filepath.Join(claude, "no-pi"), filepath.Join(claude, "no-agy"), 0)
	msgs, output := 0, 0
	for _, b := range got {
		msgs += b.Msgs
		output += b.Output
	}
	if msgs != 2 || output != 10 {
		t.Fatalf("want the shared message once at its final snapshot (2 msgs, 10 output), got %d msgs, %d output: %+v", msgs, output, got)
	}
	if len(got) != 1 || got[0].Session != "c2" || len(metas) != 1 {
		t.Fatalf("want it billed to c2 alone, got buckets %+v, sessions %+v", got, metas)
	}
}

func TestScanSessionMeta(t *testing.T) {
	dir := t.TempDir()
	now := time.Now()
	nowStr := now.UTC().Format(time.RFC3339)
	old := now.AddDate(0, 0, -20)
	claude := filepath.Join(dir, "claude")
	title := func(text string) string {
		return fmt.Sprintf(`{"type":"ai-title","aiTitle":%q,"sessionId":"x"}`+"\n", text)
	}

	// c1's own transcript was last written before the window: only its subagent ran inside it
	parent := writeScanFile(t, title("first title")+claudeTurnLine("c1old", old, 1, "/repo/app")+title("Fix the scan"), claude, "slug", "c1.jsonl")
	if err := os.Chtimes(parent, old, old); err != nil {
		t.Fatal(err)
	}
	writeScanFile(t, title("subagent title")+claudeTurnLine("c1sub", now, 1, "/elsewhere"), claude, "slug", "c1", "subagents", "agent-a.jsonl")
	// c2 is freshly written but every turn in it predates the window
	writeScanFile(t, claudeTurnLine("c2old", old, 1, "/repo/stale"), claude, "slug", "c2.jsonl")
	writeScanFile(t, claudeTurnLine("c3", now, 1, "/repo/untitled"), claude, "slug", "c3.jsonl")

	pi := filepath.Join(dir, "pi")
	piSession := func(id, cwd, userText, extra string) string {
		return fmt.Sprintf(`{"type":"session","version":3,"id":%q,"timestamp":%q,"cwd":%q}`, id, nowStr, cwd) + "\n" +
			`{"type":"model_change","id":"mc","parentId":null,"timestamp":"` + nowStr + `","provider":"openai-codex","modelId":"gpt-5.5"}` + "\n" +
			fmt.Sprintf(`{"type":"message","id":"u1","parentId":"mc","timestamp":%q,"message":{"role":"user","content":%q}}`, nowStr, userText) + "\n" +
			// pi's entry ids are random, so each session's billed entry carries its own
			fmt.Sprintf(`{"type":"message","id":"%s-a1","parentId":"u1","timestamp":%q,"message":{"role":"assistant","content":"ok","usage":{"input":1,"output":1,"totalTokens":2,"cost":{"total":0}}}}`, id, nowStr) + "\n" + extra
	}
	writeScanFile(t, piSession("p1", "/repo/pi", "do the thing", `{"type":"session_info","id":"i1","parentId":"p1-a1","name":"Named session"}`+"\n"),
		pi, "--repo--", "2026-10-01T02-31-47-396Z_p1.jsonl")
	writeScanFile(t, piSession("child", "/elsewhere", "subagent prompt", ""),
		pi, "--repo--", "2026-10-01T02-31-47-396Z_p1", "run9", "run-0", "session.jsonl")
	writeScanFile(t, piSession("p2", "/repo/pi2", "first line of the prompt\nsecond line", ""),
		pi, "--repo--", "2026-10-02T02-31-47-396Z_p2.jsonl")

	codex := filepath.Join(dir, "codex")
	writeScanFile(t, `{"type":"session_meta","timestamp":"`+nowStr+`","payload":{"session_id":"sid","cwd":"/repo/codex"}}`+"\n"+
		`{"type":"turn_context","timestamp":"`+nowStr+`","payload":{"model":"gpt-5.6"}}`+"\n"+
		`{"type":"event_msg","timestamp":"`+nowStr+`","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":5,"output_tokens":1,"total_tokens":6}}}}`+"\n",
		codex, "2026", "10", "08", "rollout-x1.jsonl")

	storage := filepath.Join(dir, "opencode", "storage")
	writeScanFile(t, fmt.Sprintf(`{"id":"m","role":"assistant","time":{"created":%d},"providerID":"openai","modelID":"gpt-5.6","tokens":{"input":3}}`, now.UnixMilli()),
		storage, "message", "ses_o1", "msg_1.json")
	writeScanFile(t, `{"id":"ses_o1","directory":"/repo/opencode","title":"Review the plan"}`, storage, "session", "proj1", "ses_o1.json")
	writeScanFile(t, `{"id":"ses_o2","directory":"/repo/unused","title":"No usage"}`, storage, "session", "proj1", "ses_o2.json")

	buckets, metas := scanRoots(claude, codex, filepath.Join(storage, "message"), pi, filepath.Join(storage, "no-agy"), 7)
	want := map[SessionMeta]bool{
		{Harness: "claude", Session: "c1", Cwd: "/repo/app", Title: "Fix the scan"}:               true,
		{Harness: "claude", Session: "c3", Cwd: "/repo/untitled"}:                                 true,
		{Harness: "pi", Session: "p1", Cwd: "/repo/pi", Title: "Named session"}:                   true,
		{Harness: "pi", Session: "p2", Cwd: "/repo/pi2", Title: "first line of the prompt"}:       true,
		{Harness: "codex", Session: "rollout-x1", Cwd: "/repo/codex"}:                             true,
		{Harness: "opencode", Session: "ses_o1", Cwd: "/repo/opencode", Title: "Review the plan"}: true,
	}
	if len(metas) != len(want) {
		t.Fatalf("directory has %d sessions, want %d: %+v", len(metas), len(want), metas)
	}
	bucketed := map[string]bool{}
	for _, b := range buckets {
		bucketed[b.Harness+"/"+b.Session] = true
	}
	for _, m := range metas {
		if !want[m] {
			t.Errorf("unexpected session %+v", m)
		}
		if !bucketed[m.Harness+"/"+m.Session] {
			t.Errorf("session %+v has no bucket in the window", m)
		}
	}
	if len(bucketed) != len(want) {
		t.Errorf("buckets name %d sessions, want %d: %v", len(bucketed), len(want), bucketed)
	}
}

// the cwd and title ride the cached parse: a scan of an unchanged file answers them without reading it.
func TestParseCacheKeepsMeta(t *testing.T) {
	claude := filepath.Join(t.TempDir(), "claude")
	now := time.Now()
	body := func(title, cwd string) string {
		return fmt.Sprintf(`{"type":"ai-title","aiTitle":%q}`+"\n", title) + claudeTurnLine("m", now, 1, cwd)
	}
	path := writeScanFile(t, body("First", "/repo/aaa"), claude, "slug", "c1.jsonl")
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	scan := func() SessionMeta {
		_, metas := scanRoots(claude, filepath.Join(claude, "no-codex"), filepath.Join(claude, "no-opencode"), filepath.Join(claude, "no-pi"), filepath.Join(claude, "no-agy"), 0)
		if len(metas) != 1 {
			t.Fatalf("want 1 session, got %+v", metas)
		}
		return metas[0]
	}
	want := SessionMeta{Harness: "claude", Session: "c1", Cwd: "/repo/aaa", Title: "First"}
	if got := scan(); got != want {
		t.Fatalf("first scan = %+v, want %+v", got, want)
	}
	// same size, same modtime, different content: only a cached parse still answers the first one
	writeScanFile(t, body("Other", "/repo/bbb"), path)
	if err := os.Chtimes(path, info.ModTime(), info.ModTime()); err != nil {
		t.Fatal(err)
	}
	if got := scan(); got != want {
		t.Fatalf("unchanged file = %+v, want the cached %+v", got, want)
	}
	writeScanFile(t, body("Renamed", "/repo/bbb"), path)
	if got := scan(); got.Title != "Renamed" || got.Cwd != "/repo/bbb" {
		t.Fatalf("changed file = %+v, want it read again", got)
	}
}

// scans that run at once (the Usage surface fires several) read a file the cache lacks once between them: the
// others wait on that read rather than parse the same transcript beside it.
func TestCachedFileParseSharesInflightRead(t *testing.T) {
	claude := filepath.Join(t.TempDir(), "claude")
	path := writeScanFile(t, claudeTurnLine("m", time.Now(), 1, "/repo"), claude, "slug", "c1.jsonl")
	parseCache.Delete(path)
	t.Cleanup(func() { parseCache.Delete(path) })

	release := make(chan struct{})
	var reads atomic.Int32
	orig := readFileParse
	readFileParse = func(f scanFile) fileParse {
		// another test's scan still running in the background reads through the same seam: count this file alone
		if f.path != path {
			return orig(f)
		}
		reads.Add(1)
		<-release
		return orig(f)
	}
	t.Cleanup(func() { readFileParse = orig })

	const callers = 4
	results := make(chan fileParse, callers)
	for range callers {
		go func() { results <- cachedFileParse(scanFile{path: path, kind: scanClaude}) }()
	}
	// let every caller reach the read or the wait on it before the read finishes
	deadline := time.Now().Add(5 * time.Second)
	for reads.Load() == 0 || inflightCount() < 1 {
		if time.Now().After(deadline) {
			t.Fatal("no read started")
		}
		time.Sleep(time.Millisecond)
	}
	time.Sleep(50 * time.Millisecond)
	close(release)
	for range callers {
		if p := <-results; len(p.records) != 1 {
			t.Fatalf("a caller got %d records, want 1", len(p.records))
		}
	}
	if n := reads.Load(); n != 1 {
		t.Fatalf("file read %d times, want 1", n)
	}
}

func TestSessionIdOf(t *testing.T) {
	for _, c := range []struct{ harness, path, want string }{
		{"claude", filepath.Join("projects", "C--repo", "1f0c-uuid.jsonl"), "1f0c-uuid"},
		{"pi", filepath.Join("sessions", "--repo--", "2026-11-05T01-02-03-000Z_9a1b-uuid.jsonl"), "9a1b-uuid"},
		{"pi", filepath.Join("sessions", "--repo--", "plain.jsonl"), "plain"},
	} {
		if got := SessionIdOf(c.harness, c.path); got != c.want {
			t.Errorf("SessionIdOf(%q, %q) = %q, want %q", c.harness, c.path, got, c.want)
		}
	}
}
