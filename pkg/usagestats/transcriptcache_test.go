package usagestats

import (
	"cmp"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/pisession"
)

// The transcript cache must change what a call reads, never what it returns. refTranscriptRecords and its helpers are
// the computation as it was before the cache, read straight off the files; every shape's cached output is held to it.

func refSubagentRecords(parentPath string) []Record {
	var recs []Record
	_ = filepath.WalkDir(subagentsDir(parentPath), func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".jsonl") {
			return nil
		}
		recs = append(recs, extractClaude(readClaudeLines(path))...)
		return nil
	})
	return recs
}

func refPiSubagentRecords(parentPath string) []Record {
	var recs []Record
	root := strings.TrimSuffix(parentPath, ".jsonl")
	_ = filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".jsonl") {
			return nil
		}
		file, err := pisession.Read(path)
		if err != nil {
			return nil
		}
		recs = append(recs, extractPi(file, time.Time{})...)
		return nil
	})
	return recs
}

func refTranscriptRecords(path string) []Record {
	if isAgyTranscriptPath(path) {
		return extractAgy(readAgyLines(path))
	}
	lines := readLines(path)
	if len(lines) == 0 {
		return nil
	}
	if isOpencodeShadowPath(path) {
		return extractOpencodeShadow(lines)
	}
	if isPiTranscriptPath(path) {
		file, err := pisession.Read(path)
		if err != nil {
			return nil
		}
		return append(extractPi(file, time.Time{}), refPiSubagentRecords(path)...)
	}
	recs := extractClaude(filterUsageLines(lines))
	if len(recs) == 0 {
		return extractCodex(lines)
	}
	return append(recs, refSubagentRecords(path)...)
}

func refTranscriptUsage(path string) []Bucket {
	recs := refTranscriptRecords(path)
	if len(recs) == 0 {
		return nil
	}
	return bucket(dedupe(recs))
}

func refLastCacheWrite(path string) *CacheWrite {
	lines := readLines(path)
	if len(lines) == 0 {
		return nil
	}
	var last *Record
	for _, r := range extractClaude(filterUsageLines(lines)) {
		if r.CacheCreate <= 0 {
			continue
		}
		if last == nil || r.TS.After(last.TS) {
			rc := r
			last = &rc
		}
	}
	if last == nil {
		return nil
	}
	return &CacheWrite{TS: last.TS, OneHour: last.CacheCreate1h > 0}
}

// sortedBuckets orders buckets by their key: bucket() hands them out in map order.
func sortedBuckets(in []Bucket) []Bucket {
	out := slices.Clone(in)
	key := func(b Bucket) string {
		return strings.Join([]string{b.Harness, b.Provider, b.Model, b.Day, b.Session}, "|")
	}
	slices.SortFunc(out, func(a, b Bucket) int { return cmp.Compare(key(a), key(b)) })
	return out
}

func sameBuckets(a, b []Bucket) bool {
	return reflect.DeepEqual(sortedBuckets(a), sortedBuckets(b))
}

func sameCacheWrite(a, b *CacheWrite) bool {
	if a == nil || b == nil {
		return a == b
	}
	return a.TS.Equal(b.TS) && a.OneHour == b.OneHour
}

// countScans counts, by path, the files scanLines opens until the test ends.
func countScans(t *testing.T) func(path string) int {
	t.Helper()
	var mu sync.Mutex
	counts := map[string]int{}
	onScanLines = func(path string) {
		mu.Lock()
		counts[path]++
		mu.Unlock()
	}
	t.Cleanup(func() { onScanLines = nil })
	return func(path string) int {
		mu.Lock()
		defer mu.Unlock()
		return counts[path]
	}
}

var transcriptBase = time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)

// cacheTurnLine is one claude turn that wrote cacheCreate tokens to the prompt cache, cache1h of them on the 1h bucket.
func cacheTurnLine(id string, ts time.Time, cacheCreate, cache1h int) string {
	return fmt.Sprintf(`{"type":"assistant","timestamp":%q,"requestId":"req_%s","message":{"id":"msg_%s","model":"claude-opus-4-8","usage":{"input_tokens":10,"output_tokens":5,"cache_creation_input_tokens":%d,"cache_creation":{"ephemeral_1h_input_tokens":%d}}}}`+"\n",
		ts.UTC().Format(time.RFC3339), id, id, cacheCreate, cache1h)
}

func appendToFile(t *testing.T, path, text string) {
	t.Helper()
	f, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.WriteString(text); err != nil {
		t.Fatal(err)
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}
}

func outputTotal(buckets []Bucket) int {
	total := 0
	for _, b := range buckets {
		total += b.Output
	}
	return total
}

// claudeWithSubagents writes a claude parent of four turns (one streamed twice: five records) and two subagent files,
// one nested in the other's own subagents dir. Five records leave the parse's record slice spare capacity: a
// composition that appended onto it would write into the cache's backing array.
func claudeWithSubagents(t *testing.T, dir string) (parent, sub, nested string) {
	t.Helper()
	at := func(m int) time.Time { return transcriptBase.Add(time.Duration(m) * time.Minute) }
	parent = writeScanFile(t,
		claudeTurnLine("p1", at(0), 10, "/repo")+claudeTurnLine("p1", at(0).Add(time.Second), 40, "/repo")+
			claudeTurnLine("p2", at(1), 20, "/repo")+claudeTurnLine("p3", at(2), 30, "/repo")+claudeTurnLine("p4", at(2).Add(time.Second), 35, "/repo"),
		dir, "proj", "sess.jsonl")
	sub = writeScanFile(t, claudeTurnLine("s1", at(3), 7, "/repo")+claudeTurnLine("s2", at(4), 8, "/repo"),
		dir, "proj", "sess", "subagents", "agent-1.jsonl")
	nested = writeScanFile(t, claudeTurnLine("n1", at(5), 9, "/repo"),
		dir, "proj", "sess", "subagents", "agent-1", "subagents", "agent-2.jsonl")
	return parent, sub, nested
}

const codexRollout = `{"timestamp":"2026-06-26T03:07:50.000Z","type":"turn_context","payload":{"model":"gpt-5.5"}}` + "\n" +
	`{"timestamp":"2026-06-26T03:08:00.000Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":9458,"cached_input_tokens":7040,"output_tokens":89,"total_tokens":9547}}}}` + "\n"

// two TranscriptUsage calls on a transcript nothing wrote to in between read each file once: the parent and each
// subagent.
func TestTranscriptUsageReadsUnchangedFileOnce(t *testing.T) {
	parent, sub, nested := claudeWithSubagents(t, t.TempDir())
	reads := countScans(t)

	first, err := TranscriptUsage(parent)
	if err != nil || len(first) == 0 {
		t.Fatalf("first call = %+v, %v", first, err)
	}
	second, err := TranscriptUsage(parent)
	if err != nil {
		t.Fatal(err)
	}
	if !sameBuckets(first, second) {
		t.Fatalf("the second call gave %+v, the first %+v", second, first)
	}
	for _, p := range []string{parent, sub, nested} {
		if n := reads(p); n != 1 {
			t.Errorf("%s read %d times by two calls, want 1", filepath.Base(p), n)
		}
	}
}

// the rail asks for a session's cache status and its usage from the same transcript: the second asker reads nothing.
func TestLastCacheWriteSharesTranscriptParse(t *testing.T) {
	dir := t.TempDir()
	parent := writeScanFile(t, cacheTurnLine("p1", transcriptBase, 200, 0)+cacheTurnLine("p2", transcriptBase.Add(time.Minute), 300, 300),
		dir, "proj", "sess.jsonl")
	reads := countScans(t)

	if _, err := TranscriptUsage(parent); err != nil {
		t.Fatal(err)
	}
	afterUsage := reads(parent)
	if afterUsage != 1 {
		t.Fatalf("TranscriptUsage read the parent %d times, want 1", afterUsage)
	}
	cw, err := LastCacheWrite(parent)
	if err != nil || cw == nil || !cw.OneHour || !cw.TS.Equal(transcriptBase.Add(time.Minute)) {
		t.Fatalf("LastCacheWrite = %+v, %v; want the 1h write at +1m", cw, err)
	}
	if n := reads(parent); n != afterUsage {
		t.Fatalf("LastCacheWrite read the parent again: %d reads after TranscriptUsage's %d", n, afterUsage)
	}
	// and the other way round, on a file the cache has not seen
	other := writeScanFile(t, cacheTurnLine("o1", transcriptBase, 100, 0), dir, "proj", "other.jsonl")
	if cw, err := LastCacheWrite(other); err != nil || cw == nil {
		t.Fatalf("LastCacheWrite(other) = %+v, %v", cw, err)
	}
	if _, err := TranscriptUsage(other); err != nil {
		t.Fatal(err)
	}
	if n := reads(other); n != 1 {
		t.Fatalf("other read %d times by LastCacheWrite then TranscriptUsage, want 1", n)
	}
}

// a line appended to a transcript shows in the next call's usage and cache status.
func TestTranscriptUsageSeesAppendedLines(t *testing.T) {
	dir := t.TempDir()
	parent := writeScanFile(t, claudeTurnLine("p1", transcriptBase, 10, "/repo"), dir, "proj", "sess.jsonl")

	got, err := TranscriptUsage(parent)
	if err != nil || outputTotal(got) != 10 {
		t.Fatalf("before the append: %+v, %v; want output 10", got, err)
	}
	if cw, _ := LastCacheWrite(parent); cw != nil {
		t.Fatalf("before the append the transcript wrote no cache, got %+v", cw)
	}

	appendToFile(t, parent, claudeTurnLine("p2", transcriptBase.Add(time.Minute), 25, "/repo"))
	appendToFile(t, parent, cacheTurnLine("p3", transcriptBase.Add(2*time.Minute), 400, 400))
	got, err = TranscriptUsage(parent)
	if err != nil || outputTotal(got) != 10+25+5 {
		t.Fatalf("after the append: %+v, %v; want output 40", got, err)
	}
	cw, err := LastCacheWrite(parent)
	if err != nil || cw == nil || !cw.OneHour || !cw.TS.Equal(transcriptBase.Add(2*time.Minute)) {
		t.Fatalf("after the append LastCacheWrite = %+v, %v; want the 1h write at +2m", cw, err)
	}
}

// a subagent file that changes, or a new one, shows in the next call; the parent, unchanged, is not read again.
func TestTranscriptUsageSeesChangedSubagent(t *testing.T) {
	dir := t.TempDir()
	parent, sub, _ := claudeWithSubagents(t, dir)
	// the reference reads the files too, so it runs before the counter starts
	want := refTranscriptUsage(parent)
	reads := countScans(t)

	first, err := TranscriptUsage(parent)
	if err != nil {
		t.Fatal(err)
	}
	if !sameBuckets(first, want) {
		t.Fatalf("first call = %+v, want the uncached %+v", first, want)
	}

	appendToFile(t, sub, claudeTurnLine("s3", transcriptBase.Add(10*time.Minute), 100, "/repo"))
	got, err := TranscriptUsage(parent)
	if err != nil || outputTotal(got) != outputTotal(first)+100 {
		t.Fatalf("after the subagent grew: output %d, want %d (%v)", outputTotal(got), outputTotal(first)+100, err)
	}

	writeScanFile(t, claudeTurnLine("s4", transcriptBase.Add(11*time.Minute), 1000, "/repo"), dir, "proj", "sess", "subagents", "agent-3.jsonl")
	got, err = TranscriptUsage(parent)
	if err != nil || outputTotal(got) != outputTotal(first)+100+1000 {
		t.Fatalf("after a subagent was added: output %d, want %d (%v)", outputTotal(got), outputTotal(first)+1100, err)
	}
	if n := reads(parent); n != 1 {
		t.Errorf("the parent was read %d times across three calls with only subagent changes, want 1", n)
	}
}

type transcriptShape struct {
	name  string
	build func(t *testing.T, dir string) string
}

func transcriptShapes() []transcriptShape {
	at := func(m int) time.Time { return transcriptBase.Add(time.Duration(m) * time.Minute) }
	piChild := func(id, model string, minute, in, out int) string {
		ts := func(s int) string {
			return transcriptBase.Add(time.Duration(minute)*time.Minute + time.Duration(s)*time.Second).Format(time.RFC3339)
		}
		return fmt.Sprintf(`{"type":"session","version":3,"id":%q,"timestamp":%q,"cwd":"/repo"}`, id, ts(0)) + "\n" +
			fmt.Sprintf(`{"type":"model_change","id":"mc-%s","parentId":null,"timestamp":%q,"provider":"openai-codex","modelId":%q}`, id, ts(1), model) + "\n" +
			fmt.Sprintf(`{"type":"message","id":"a-%s","parentId":null,"timestamp":%q,"message":{"role":"assistant","content":"x","usage":{"input":%d,"output":%d,"totalTokens":%d,"cost":{"total":0.001}}}}`, id, ts(2), in, out, in+out) + "\n"
	}
	return []transcriptShape{
		{"claude with subagents", func(t *testing.T, dir string) string {
			parent, _, _ := claudeWithSubagents(t, dir)
			return parent
		}},
		{"claude without subagents", func(t *testing.T, dir string) string {
			return writeScanFile(t, claudeTurnLine("a", at(0), 10, "/r")+claudeTurnLine("b", at(1), 20, "/r")+cacheTurnLine("c", at(2), 50, 0), dir, "proj", "s.jsonl")
		}},
		{"codex", func(t *testing.T, dir string) string {
			return writeScanFile(t, codexRollout, dir, "rollout-x.jsonl")
		}},
		{"codex parent with a subagents dir", func(t *testing.T, dir string) string {
			parent := writeScanFile(t, codexRollout, dir, "rollout-x.jsonl")
			writeScanFile(t, claudeTurnLine("s1", at(1), 99, "/r"), dir, "rollout-x", "subagents", "agent-1.jsonl")
			return parent
		}},
		{"parent with no usage and a subagents dir", func(t *testing.T, dir string) string {
			parent := writeScanFile(t, `{"type":"user","message":{"content":"hi"}}`+"\n", dir, "proj", "sess.jsonl")
			writeScanFile(t, claudeTurnLine("s1", at(1), 99, "/r"), dir, "proj", "sess", "subagents", "agent-1.jsonl")
			return parent
		}},
		{"agy", func(t *testing.T, dir string) string {
			return writeAgyTranscript(t, filepath.Join(dir, ".gemini", "antigravity-cli", "brain"), "conv-1",
				`{"type":"USER_INPUT","created_at":"`+localTS("2026-10-06", "09:00:00")+`","content":"x"}`,
				agyPlanner(localTS("2026-10-06", "09:00:05"), 100, 10, 50),
				`{"type":"GENERIC","created_at":"`+localTS("2026-10-06", "09:00:06")+`","content":"`+strings.Repeat("x", 1<<20)+`"}`,
				agyPlanner(localTS("2026-10-07", "09:00:05"), 200, 20, 150))
		}},
		{"opencode shadow", func(t *testing.T, dir string) string {
			return writeScanFile(t, `{"type":"session","id":"ses_x","ts":1}`+"\n"+`{"type":"assistant","text":"on it","ts":5}`+"\n"+
				`{"type":"usage","messageID":"msg_1","role":"assistant","providerID":"openai","modelID":"gpt-5.2-codex","cost":0.4,"time":{"created":1786334673000},"tokens":{"input":1000,"output":50,"reasoning":30,"cache":{"read":200,"write":10}}}`+"\n"+
				`{"type":"usage","messageID":"msg_1","role":"assistant","providerID":"openai","modelID":"gpt-5.2-codex","cost":0.4,"time":{"created":1786334673000},"tokens":{"input":1200,"output":80,"reasoning":40,"cache":{"read":300,"write":10}}}`+"\n",
				dir, "opencode", "waveterm", "ses_x.jsonl")
		}},
		{"pi with child sessions", func(t *testing.T, dir string) string {
			sessions := filepath.Join(dir, ".pi", "agent", "sessions", "proj")
			parent := writeScanFile(t, piFixture+"\n", sessions, "parent.jsonl")
			child := writeScanFile(t, piChild("c1", "gpt-5.5", 10, 30, 8), sessions, "parent", "runAbc", "run-0", "session.jsonl")
			writeScanFile(t, piChild("c2", "claude-sonnet-4-6", 11, 15, 3), sessions, "parent", "runDef", "run-1", "session.jsonl")
			writeScanFile(t, piChild("c3", "gpt-5.5", 12, 5, 1), filepath.Dir(child), "session", "runNest", "run-0", "session.jsonl")
			writeScanFile(t, `{"type":"status","id":"s1"}`+"\n", filepath.Dir(child), "events.jsonl")
			return parent
		}},
		{"pi without children", func(t *testing.T, dir string) string {
			return writeScanFile(t, piFixture+"\n", dir, ".pi", "agent", "sessions", "proj", "s.jsonl")
		}},
		{"empty file", func(t *testing.T, dir string) string {
			return writeScanFile(t, "", dir, "proj", "empty.jsonl")
		}},
		{"missing file", func(t *testing.T, dir string) string {
			return filepath.Join(dir, "proj", "nope.jsonl")
		}},
	}
}

// for every shape, the cached TranscriptUsage and LastCacheWrite equal the pre-cache computation: on the first call,
// on a repeat, and when callers arrive together (the composition builds a slice of its own, never one a cache
// entry backs; run with -race).
func TestTranscriptCacheMatchesUncachedPerShape(t *testing.T) {
	for _, shape := range transcriptShapes() {
		t.Run(shape.name, func(t *testing.T) {
			path := shape.build(t, t.TempDir())
			want, wantCW := refTranscriptUsage(path), refLastCacheWrite(path)

			const callers = 8
			results := make([][]Bucket, callers)
			var wg sync.WaitGroup
			for i := range callers {
				wg.Go(func() { results[i], _ = TranscriptUsage(path) })
			}
			wg.Wait()
			for i, got := range results {
				if !sameBuckets(got, want) {
					t.Fatalf("concurrent call %d = %+v, want the uncached %+v", i, got, want)
				}
			}
			for round := range 2 {
				got, err := TranscriptUsage(path)
				if err != nil || !sameBuckets(got, want) {
					t.Fatalf("repeat call %d = %+v, %v; want the uncached %+v", round, got, err, want)
				}
				cw, err := LastCacheWrite(path)
				if err != nil || !sameCacheWrite(cw, wantCW) {
					t.Fatalf("repeat LastCacheWrite %d = %+v, %v; want the uncached %+v", round, cw, err, wantCW)
				}
			}
			// the shapes that carry usage give some: an empty answer there would make the equality above vacuous
			switch shape.name {
			case "empty file", "missing file", "parent with no usage and a subagents dir":
			default:
				if len(want) == 0 {
					t.Fatalf("the fixture for %q carries no usage", shape.name)
				}
			}
		})
	}
}

// the composition builds a slice of its own. The parse a cache entry holds has spare capacity (extractClaude and
// extractPi grow by append), so an append of the subagents' records onto it would write them into the entry's
// backing array, where concurrent callers write at once. The race detector finds that on a platform that runs it;
// this finds it anywhere, by reading the capacity the entry's slice does not show.
func TestTranscriptCompositionLeavesCachedRecordsAlone(t *testing.T) {
	for _, shape := range transcriptShapes() {
		if shape.name != "claude with subagents" && shape.name != "pi with child sessions" {
			continue
		}
		t.Run(shape.name, func(t *testing.T) {
			path := shape.build(t, t.TempDir())
			// fill the entry without composing, so the snapshot is taken before anything could have written to it
			own := cachedTranscript(transcriptParent, path).own
			if cap(own) <= len(own) {
				t.Fatalf("the cached records have no spare capacity (%d of %d): this test would prove nothing", len(own), cap(own))
			}
			before := slices.Clone(own[:cap(own)])
			if got, err := TranscriptUsage(path); err != nil || len(got) == 0 {
				t.Fatalf("no usage read: %+v, %v", got, err)
			}
			if !reflect.DeepEqual(before, own[:cap(own)]) {
				t.Fatal("TranscriptUsage wrote into the backing array of the records its cache entry holds")
			}
		})
	}
}

// resetUsageCaches empties both parse caches, so the next call parses cold.
func resetUsageCaches(t *testing.T) {
	t.Helper()
	for _, m := range []*sync.Map{&parseCache.entries, &transcriptCache.entries} {
		m.Range(func(k, _ any) bool { m.Delete(k); return true })
	}
}

// ScanUsage's parse of a claude file (deduped within the file, with session, cwd and title) and TranscriptUsage's are
// different parses of one path: run in either order on the same files, each gives what it gives on a cold cache.
func TestTranscriptCacheAndScanUsageDoNotCollide(t *testing.T) {
	dir := t.TempDir()
	root := filepath.Join(dir, "claude")
	parent, _, _ := claudeWithSubagents(t, root)
	scan := func() ([]Bucket, []SessionMeta) {
		buckets, metas := scanRoots(root, filepath.Join(dir, "codex-missing"), filepath.Join(dir, "opencode-missing"), filepath.Join(dir, "pi-missing"), filepath.Join(dir, "agy-missing"), 0)
		slices.SortFunc(metas, func(a, b SessionMeta) int { return cmp.Compare(a.Harness+"|"+a.Session, b.Harness+"|"+b.Session) })
		return buckets, metas
	}
	usage := func() []Bucket {
		buckets, err := TranscriptUsage(parent)
		if err != nil {
			t.Fatal(err)
		}
		return buckets
	}

	resetUsageCaches(t)
	wantScan, wantMetas := scan()
	resetUsageCaches(t)
	wantUsage := usage()
	if len(wantScan) == 0 || len(wantUsage) == 0 || sameBuckets(wantScan, wantUsage) {
		t.Fatalf("the two parses must differ for this test to mean anything: scan %+v, usage %+v", wantScan, wantUsage)
	}

	resetUsageCaches(t)
	usage()
	gotScan, gotMetas := scan()
	if !sameBuckets(gotScan, wantScan) || !reflect.DeepEqual(gotMetas, wantMetas) {
		t.Errorf("ScanUsage after TranscriptUsage = %+v %+v, want the cold %+v %+v", gotScan, gotMetas, wantScan, wantMetas)
	}
	resetUsageCaches(t)
	scan()
	if got := usage(); !sameBuckets(got, wantUsage) {
		t.Errorf("TranscriptUsage after ScanUsage = %+v, want the cold %+v", got, wantUsage)
	}
}

// a file found missing drops its entry, and gives what an empty transcript gives.
func TestTranscriptCacheDropsMissingFile(t *testing.T) {
	parent := writeScanFile(t, cacheTurnLine("p1", transcriptBase, 200, 0), t.TempDir(), "proj", "sess.jsonl")
	if got, _ := TranscriptUsage(parent); len(got) == 0 {
		t.Fatal("no usage read")
	}
	key := transcriptKey{transcriptParent, parent}
	if _, ok := transcriptCache.entries.Load(key); !ok {
		t.Fatal("the parse was not cached")
	}
	if err := os.Remove(parent); err != nil {
		t.Fatal(err)
	}
	if got, err := TranscriptUsage(parent); got != nil || err != nil {
		t.Fatalf("missing file: usage = %+v, %v; want nil", got, err)
	}
	if cw, err := LastCacheWrite(parent); cw != nil || err != nil {
		t.Fatalf("missing file: cache write = %+v, %v; want nil", cw, err)
	}
	if _, ok := transcriptCache.entries.Load(key); ok {
		t.Fatal("the entry of a missing file was kept")
	}
}

// callers that arrive together on a cold transcript read it once between them.
func TestTranscriptUsageConcurrentCallersReadOnce(t *testing.T) {
	parent, sub, _ := claudeWithSubagents(t, t.TempDir())
	reads := countScans(t)
	var wg sync.WaitGroup
	for range 8 {
		wg.Go(func() { _, _ = TranscriptUsage(parent) })
	}
	wg.Wait()
	for _, p := range []string{parent, sub} {
		if n := reads(p); n != 1 {
			t.Errorf("%s read %d times by 8 callers, want 1", filepath.Base(p), n)
		}
	}
}

// a codex parent never counts its subagents dir, and a parent with no claude usage of its own has no subagents
// counted either: the pre-cache rule, kept.
func TestTranscriptCacheSkipsSubagentsOfNonClaudeParent(t *testing.T) {
	dir := t.TempDir()
	parent := writeScanFile(t, codexRollout, dir, "rollout-x.jsonl")
	writeScanFile(t, claudeTurnLine("s1", transcriptBase, 99, "/r"), dir, "rollout-x", "subagents", "agent-1.jsonl")
	got, err := TranscriptUsage(parent)
	if err != nil || len(got) != 1 || got[0].Harness != "codex" || got[0].Output != 89 {
		t.Fatalf("codex parent = %+v, %v; want only the codex bucket", got, err)
	}
}

// LastCacheWrite answers from the parent's own claude records alone: no subagent's write, no codex, agy or pi
// parse. TranscriptUsage runs first on every file, so a leak from its parse would show.
func TestLastCacheWriteUnchangedForCodexAndSubagentOnly(t *testing.T) {
	dir := t.TempDir()
	check := func(t *testing.T, path string, want *CacheWrite) {
		t.Helper()
		if _, err := TranscriptUsage(path); err != nil {
			t.Fatal(err)
		}
		got, err := LastCacheWrite(path)
		if err != nil || !sameCacheWrite(got, want) {
			t.Fatalf("LastCacheWrite = %+v, %v; want %+v", got, err, want)
		}
		if old := refLastCacheWrite(path); !sameCacheWrite(old, want) {
			t.Fatalf("the uncached answer is %+v, not the %+v this test expects", old, want)
		}
	}

	t.Run("codex", func(t *testing.T) {
		check(t, writeScanFile(t, codexRollout, dir, "rollout-x.jsonl"), nil)
	})
	t.Run("only a subagent wrote cache", func(t *testing.T) {
		parent := writeScanFile(t, claudeTurnLine("p1", transcriptBase, 10, "/r"), dir, "a", "sess.jsonl")
		writeScanFile(t, cacheTurnLine("s1", transcriptBase.Add(time.Hour), 300, 300), dir, "a", "sess", "subagents", "agent-1.jsonl")
		check(t, parent, nil)
		got, _ := TranscriptUsage(parent)
		if cacheTotal := func() (n int) {
			for _, b := range got {
				n += b.CacheCreate
			}
			return
		}(); cacheTotal != 300 {
			t.Fatalf("TranscriptUsage did not count the subagent's cache write (%d), so the check above proved nothing", cacheTotal)
		}
	})
	t.Run("the parent wrote cache before its subagent did", func(t *testing.T) {
		parent := writeScanFile(t, cacheTurnLine("p1", transcriptBase, 200, 0), dir, "b", "sess.jsonl")
		writeScanFile(t, cacheTurnLine("s1", transcriptBase.Add(time.Hour), 300, 300), dir, "b", "sess", "subagents", "agent-1.jsonl")
		check(t, parent, &CacheWrite{TS: transcriptBase, OneHour: false})
	})
	t.Run("agy", func(t *testing.T) {
		path := writeAgyTranscript(t, filepath.Join(dir, ".gemini", "antigravity-cli", "brain"), "conv-1",
			agyPlanner(localTS("2026-10-06", "09:00:05"), 100, 10, 50))
		check(t, path, nil)
	})
	t.Run("pi", func(t *testing.T) {
		check(t, writeScanFile(t, piFixture+"\n", dir, ".pi", "agent", "sessions", "proj", "s.jsonl"), nil)
	})
}
