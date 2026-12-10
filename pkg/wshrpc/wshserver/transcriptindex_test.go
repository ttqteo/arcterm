// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"bufio"
	"bytes"
	"encoding/hex"
	"fmt"
	"io"
	"math/rand"
	"os"
	"os/user"
	"path/filepath"
	"reflect"
	"runtime"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentsessions"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// fullScanTranscriptTurns is readTranscriptTurns as it was before the line index: the whole of f read line by line to
// count its lines and slide the window. Kept as the reference the indexed read must match in every field.
func fullScanTranscriptTurns(f io.Reader, maxLines, before int, fromStart bool, turns int, startsTurn func(string) bool) (*wshrpc.CommandGetAgentTranscriptRtnData, error) {
	if maxLines == 0 || (fromStart && maxLines < 0) {
		maxLines = defaultTranscriptTailLines
	}
	// a Reader, not a Scanner: a transcript line can run to MBs, past any Scanner buffer
	r := bufio.NewReaderSize(f, tailBlockSize)
	var window []string
	var starts []int    // where in window the turns it holds start, oldest first: only with turns and startsTurn
	var total, upTo int // upTo: the lines a tail window is taken from (those before before)
	var read, end int64
	partial := false
	for {
		ln, rerr := r.ReadString('\n')
		read += int64(len(ln))
		text, terminated := strings.CutSuffix(ln, "\n")
		if terminated {
			end = read
		}
		if strings.TrimSpace(text) != "" {
			idx := total
			total++
			partial = !terminated
			switch {
			case fromStart:
				if idx < maxLines {
					window = append(window, text)
				}
			case before > 0 && idx >= before:
				// past the window: counted, not kept
			default:
				upTo++
				window = append(window, text)
				drop := 0
				if maxLines > 0 && len(window) > maxLines {
					drop = 1
				}
				if turns > 0 && startsTurn != nil && startsTurn(text) {
					starts = append(starts, len(window)-1)
					if len(starts) > turns {
						drop = max(drop, starts[len(starts)-turns])
					}
				}
				if drop > 0 {
					window = window[drop:]
					kept := starts[:0]
					for _, at := range starts {
						if at >= drop {
							kept = append(kept, at-drop)
						}
					}
					starts = kept
				}
			}
		}
		if rerr == io.EOF {
			break
		}
		if rerr != nil {
			return nil, fmt.Errorf("read transcript: %w", rerr)
		}
	}
	start := 0
	if !fromStart {
		start = upTo - len(window)
	}
	// the window holds raw lines, so only the ones it returns are formatted, each once
	for i, ln := range window {
		window[i] = formatOutgoing(ln)
	}
	return &wshrpc.CommandGetAgentTranscriptRtnData{
		Lines:   window,
		Start:   start,
		Total:   total,
		End:     end,
		Partial: partial && start+len(window) == total,
	}, nil
}

// fullScanPath is the reference read of the transcript at path.
func fullScanPath(path string, maxLines, before int, fromStart bool, turns int, startsTurn func(string) bool) (*wshrpc.CommandGetAgentTranscriptRtnData, error) {
	f, _, err := openTranscript(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return fullScanTranscriptTurns(f, maxLines, before, fromStart, turns, startsTurn)
}

// byteCountReaderAt counts the bytes a read takes from a file.
type byteCountReaderAt struct {
	r io.ReaderAt
	n *atomic.Int64
}

func (c byteCountReaderAt) ReadAt(p []byte, off int64) (int, error) {
	n, err := c.r.ReadAt(p, off)
	c.n.Add(int64(n))
	return n, err
}

// slowReaderAt waits before each read, so that reads of one file that do not wait for each other overlap: a read of a
// file a few KB long is over before the next reader arrives otherwise.
type slowReaderAt struct {
	r     io.ReaderAt
	delay time.Duration
}

func (s slowReaderAt) ReadAt(p []byte, off int64) (int, error) {
	time.Sleep(s.delay)
	return s.r.ReadAt(p, off)
}

// countTranscriptBytes makes every indexed read of the test count, through the seam, the bytes it takes from the file.
func countTranscriptBytes(t testing.TB) *atomic.Int64 {
	return seamTranscriptReads(t, 0)
}

// seamTranscriptReads is countTranscriptBytes with each read of the file made to wait delay first.
func seamTranscriptReads(t testing.TB, delay time.Duration) *atomic.Int64 {
	var n atomic.Int64
	orig := transcriptReaderAt
	transcriptReaderAt = func(f *os.File) io.ReaderAt {
		var ra io.ReaderAt = byteCountReaderAt{f, &n}
		if delay > 0 {
			ra = slowReaderAt{ra, delay}
		}
		return ra
	}
	t.Cleanup(func() { transcriptReaderAt = orig })
	return &n
}

// byteCountReader counts the bytes a sequential read takes.
type byteCountReader struct {
	r io.Reader
	n *atomic.Int64
}

func (c byteCountReader) Read(p []byte) (int, error) {
	n, err := c.r.Read(p)
	c.n.Add(int64(n))
	return n, err
}

// randHex is n random hex digits: a pad with no repeated run, so no two stretches of a file look alike to the index's
// fingerprint.
func randHex(rng *rand.Rand, n int) string {
	b := make([]byte, (n+1)/2)
	rng.Read(b)
	return hex.EncodeToString(b)[:n]
}

// transcriptGen writes random transcript lines: prompts that start a turn, tool results, screenshots, request copies,
// plain replies, a line that opens with a no-break space, and between them blank lines, whitespace-only lines (also of
// Unicode spaces) and CRLF line ends.
type transcriptGen struct {
	rng *rand.Rand
	n   int
}

func (g *transcriptGen) record() string {
	g.n++
	pad := randHex(g.rng, g.rng.Intn(300))
	switch k := g.rng.Intn(20); {
	case k < 5:
		return fmt.Sprintf(`{"type":"user","message":{"content":"prompt %d %s"}}`, g.n, pad)
	case k < 7:
		return fmt.Sprintf(`{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t%d","content":"ok %s"}]}}`, g.n, pad)
	case k == 7:
		return fmt.Sprintf(`{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t%d","content":[{"type":"image","source":{"type":"base64","data":"U0hPVA==%s","media_type":"image/png"}}]}]}}`, g.n, pad)
	case k == 8:
		return fmt.Sprintf(`{"type":"api-request-blob","uuid":"u%d","message":{"content":"%s%s"}}`, g.n, pad, pad)
	case k == 9:
		return fmt.Sprintf("\u00a0{\"nbsp\":%d,\"pad\":\"%s\"}", g.n, pad)
	default:
		return fmt.Sprintf(`{"type":"assistant","message":{"content":[{"type":"text","text":"reply %d %s"}]}}`, g.n, pad)
	}
}

var transcriptSeparators = []string{
	"\n", "\n", "\n", "\n", "\n", "\n", "\n", "\r\n", "\n\n", "\n  \n", "\n\t\n", "\n\r\n", "\n\u00a0\u3000 \n", "\n\u00a0\n", "\n\v\f\n",
}

// lines is k records, each ended by a newline of some kind, the whole ending on one.
func (g *transcriptGen) lines(k int) string {
	var b strings.Builder
	for i := 0; i < k; i++ {
		b.WriteString(g.record())
		sep := transcriptSeparators[g.rng.Intn(len(transcriptSeparators))]
		b.WriteString(sep)
		if !strings.HasSuffix(sep, "\n") {
			b.WriteString("\n")
		}
	}
	return b.String()
}

// bigLine is a record over 1 MB, which no Scanner buffer holds.
func (g *transcriptGen) bigLine() string {
	return `{"type":"assistant","message":{"content":[{"type":"text","text":"` + randHex(g.rng, 1_200_000) + `"}]}}`
}

// simFile is a transcript on disk and the bytes it should hold, changed the ways a live one changes.
type simFile struct {
	t       *testing.T
	path    string
	content []byte
}

func (s *simFile) put(content string) {
	s.t.Helper()
	writeFile(s.t, s.path, content)
	s.content = []byte(content)
}

func (s *simFile) append(text string) {
	s.t.Helper()
	appendFile(s.t, s.path, text)
	s.content = append(s.content, text...)
}

func (s *simFile) truncate(size int) {
	s.t.Helper()
	if err := os.Truncate(s.path, int64(size)); err != nil {
		s.t.Fatalf("truncate: %v", err)
	}
	s.content = s.content[:size]
}

// replace swaps in a new file (another file id) at the path, as an editor that saves by rename does.
func (s *simFile) replace(content string) {
	s.t.Helper()
	tmp := s.path + ".new"
	writeFile(s.t, tmp, content)
	if err := os.Rename(tmp, s.path); err != nil {
		s.t.Fatalf("rename: %v", err)
	}
	s.content = []byte(content)
}

// rewriteTail overwrites the file in place from k bytes before its end with tail, which is longer than k: the same
// file, longer, whose first bytes are as they were and whose tail is not.
func (s *simFile) rewriteTail(k int, tail string) {
	s.t.Helper()
	f, err := os.OpenFile(s.path, os.O_WRONLY, 0)
	if err != nil {
		s.t.Fatalf("open: %v", err)
	}
	defer f.Close()
	at := len(s.content) - k
	if _, err := f.WriteAt([]byte(tail), int64(at)); err != nil {
		s.t.Fatalf("write at: %v", err)
	}
	s.content = append(s.content[:at], tail...)
}

// unterminated is the length of the bytes after the file's last newline.
func (s *simFile) unterminated() int {
	return len(s.content) - (bytes.LastIndexByte(s.content, '\n') + 1)
}

// compareTranscriptReads reads the transcript at path in every mode and with every window size through the index and
// the reference, and fails on the first field that differs.
func compareTranscriptReads(t *testing.T, label, path string, quick bool) {
	t.Helper()
	all, err := fullScanPath(path, -1, 0, false, 0, nil)
	if err != nil {
		t.Fatalf("%s: reference read: %v", label, err)
	}
	total := all.Total
	maxes := []int{-1, 0, 1, 3, 7, 50}
	befores := []int{0, 1, 2, total / 2, total - 1, total, total + 3}
	turnsOpts := []int{0, 1, 2, 3}
	if quick {
		maxes = []int{0, 3, -1}
		befores = []int{0, total / 2, total}
		turnsOpts = []int{0, 2}
	}
	type call struct {
		maxLines, before int
		fromStart        bool
		turns            int
		startsTurn       bool
	}
	// Narrow windows from the start of the file come first: they read none of the bytes a change may have touched, so a
	// stale index shows in their Total and End. A window over the changed bytes would find the lines not where the index
	// says (readTranscriptWindow), index afresh and mask it.
	calls := []call{{1, 0, true, 0, false}, {1, 1, false, 0, false}, {1, 2, false, 2, true}}
	for _, m := range maxes {
		for _, b := range befores {
			if b < 0 {
				continue
			}
			for _, tn := range turnsOpts {
				calls = append(calls, call{m, b, false, tn, tn > 0})
			}
			calls = append(calls, call{m, b, true, 0, false})
		}
		calls = append(calls, call{m, 0, false, 2, false}) // turns but no way to tell a turn: ignored
	}
	for _, c := range calls {
		var startsTurn func(string) bool
		if c.startsTurn {
			startsTurn = agentsessions.ClaudeStartsTurn
		}
		got, gerr := readTranscriptTurns(path, c.maxLines, c.before, c.fromStart, c.turns, startsTurn)
		want, werr := fullScanPath(path, c.maxLines, c.before, c.fromStart, c.turns, startsTurn)
		if (gerr == nil) != (werr == nil) {
			t.Fatalf("%s %+v: indexed err %v, reference err %v", label, c, gerr, werr)
		}
		if !reflect.DeepEqual(got, want) {
			t.Fatalf("%s %+v:\n got start %d total %d end %d partial %v, %d lines\nwant start %d total %d end %d partial %v, %d lines%s",
				label, c, got.Start, got.Total, got.End, got.Partial, len(got.Lines),
				want.Start, want.Total, want.End, want.Partial, len(want.Lines), firstLineDiff(got.Lines, want.Lines))
		}
	}
}

func firstLineDiff(got, want []string) string {
	for i := 0; i < min(len(got), len(want)); i++ {
		if got[i] != want[i] {
			return fmt.Sprintf("\nfirst differing line %d: got %.80q want %.80q", i, got[i], want[i])
		}
	}
	return ""
}

// The indexed read answers every field exactly as the full-file read did, in every mode, over files with blank,
// whitespace-only, CRLF, unterminated and over-1 MB lines, and across what a live transcript goes through between two
// reads: appends (one that finishes the unterminated line among them), truncation, replacement by a longer file, and an
// in-place rewrite that is longer and has another tail.
func TestTranscriptIndexMatchesFullScan(t *testing.T) {
	for seed := int64(1); seed <= 8; seed++ {
		big := seed%4 == 0
		t.Run(fmt.Sprintf("seed%d", seed), func(t *testing.T) {
			rng := rand.New(rand.NewSource(seed))
			g := &transcriptGen{rng: rng}
			s := &simFile{t: t, path: filepath.Join(t.TempDir(), "t.jsonl")}
			initial := g.lines(rng.Intn(130))
			if big {
				initial += g.bigLine() + "\n" + g.lines(12)
			}
			switch seed % 3 {
			case 1:
				initial += `{"type":"assistant","message":{"content":"unterminated`
			case 2:
				initial += "   "
			}
			s.put(initial)
			check := func(step string) {
				t.Helper()
				compareTranscriptReads(t, fmt.Sprintf("seed %d after %s", seed, step), s.path, big)
			}
			check("the file as it began")
			check("a read with nothing changed")

			s.append(g.lines(1 + rng.Intn(10)))
			check("lines appended")
			s.append(`{"type":"assistant","message":{"content":"par`)
			check("an unterminated line appended")
			s.append(`tial more`)
			check("the unterminated line grown")
			s.append(`"}}` + "\n")
			check("the unterminated line completed")
			s.append(g.lines(1 + rng.Intn(10)))
			check("lines appended again")
			s.append("  \t")
			check("a whitespace-only unterminated line appended")
			s.append("\n" + g.lines(2))
			check("the whitespace line ended and lines appended")

			s.truncate(len(s.content) - 1 - rng.Intn(len(s.content)/2)) // inside a line, most of the time
			check("truncated")
			s.append(g.lines(1 + rng.Intn(8)))
			check("lines appended after the truncation")

			s.replace(s.gen(g, rng, len(s.content)+1+rng.Intn(4000)))
			check("replaced by a longer file")
			s.append(g.lines(3))
			check("lines appended to the new file")

			// rewritten in place: the first bytes as they were, the tail another, the file longer
			k := s.unterminated() + 8 + rng.Intn(200)
			k = min(k, len(s.content))
			tail := g.lines(1)
			for len(tail) <= k {
				tail += g.lines(1)
			}
			s.rewriteTail(k, tail)
			check("rewritten in place with another tail")
			s.append(g.lines(2))
			check("lines appended after the rewrite")

			s.replace(g.lines(2 + rng.Intn(5)))
			check("replaced by a shorter file")
			s.truncate(0)
			check("truncated to nothing")
			s.append(g.lines(4))
			check("lines appended to the empty file")
		})
	}
}

// gen is a file's worth of lines at least size bytes long.
func (s *simFile) gen(g *transcriptGen, rng *rand.Rand, size int) string {
	var b strings.Builder
	for b.Len() < size {
		b.WriteString(g.lines(1 + rng.Intn(3)))
	}
	return b.String()
}

// transcriptOfLines is n lines, each about lineLen bytes: a file that is long and has many lines.
func transcriptOfLines(rng *rand.Rand, n, lineLen int) (string, []int) {
	var b strings.Builder
	offsets := make([]int, 0, n+1)
	for i := 0; i < n; i++ {
		offsets = append(offsets, b.Len())
		fmt.Fprintf(&b, `{"type":"assistant","message":{"content":"line %d %s"}}`+"\n", i, randHex(rng, lineLen))
	}
	offsets = append(offsets, b.Len())
	return b.String(), offsets
}

// After the first read a read costs the bytes appended since, the bytes it checks the file by and the window it returns:
// not the file. A replaced file is indexed again from its start.
func TestTranscriptIndexReadsOnlyAppendedBytes(t *testing.T) {
	rng := rand.New(rand.NewSource(7))
	content, offsets := transcriptOfLines(rng, 3000, 1300)
	path := filepath.Join(t.TempDir(), "t.jsonl")
	writeFile(t, path, content)
	size := int64(len(content))
	read := countTranscriptBytes(t)
	tail := func() *wshrpc.CommandGetAgentTranscriptRtnData {
		t.Helper()
		rtn, err := readTranscriptTurns(path, 200, 0, false, 0, nil)
		if err != nil {
			t.Fatal(err)
		}
		return rtn
	}
	windowBytes := func(lines []int, from, to int) int64 { return int64(lines[to] - lines[from]) }

	// the first read indexes the whole file, then reads the window
	tail()
	if got := read.Swap(0); got < size {
		t.Fatalf("first read took %d bytes of a %d-byte file: it must read all of it", got, size)
	}

	// a read with nothing appended: the check bytes and the window
	tail()
	if got, max := read.Swap(0), windowBytes(offsets, 2800, 3000)+transcriptFingerprintLen; got > max {
		t.Errorf("unchanged file: read %d bytes, want at most the window and the check, %d", got, max)
	}

	// a line appended: the scan reads it, the window reads it again with the lines before it, and the old and the new
	// check bytes; the file is 4 MB
	extra := `{"type":"assistant","message":{"content":"appended line"}}` + "\n"
	appendFile(t, path, extra)
	rtn := tail()
	got := read.Swap(0)
	if max := windowBytes(offsets, 2801, 3000) + 2*int64(len(extra)) + 2*transcriptFingerprintLen; got > max {
		t.Errorf("after one appended line: read %d bytes, want at most the window, the line and the checks, %d (the file is %d)", got, max, size)
	}
	if got < int64(len(extra)) || rtn.Total != 3001 || rtn.Start != 2801 || rtn.Lines[len(rtn.Lines)-1] != strings.TrimSuffix(extra, "\n") {
		t.Errorf("after one appended line: read %d bytes, total %d, start %d, last %.60q", got, rtn.Total, rtn.Start, rtn.Lines[len(rtn.Lines)-1])
	}

	// an earlier window reads only itself
	if _, err := readTranscriptTurns(path, 20, 1000, false, 0, nil); err != nil {
		t.Fatal(err)
	}
	if got, max := read.Swap(0), windowBytes(offsets, 980, 1000)+transcriptFingerprintLen; got > max {
		t.Errorf("window before line 1000: read %d bytes, want at most %d", got, max)
	}

	// another file at the same path: indexed from its start, though it begins as the old one did
	s := &simFile{t: t, path: path, content: []byte(content + extra)}
	s.replace(string(s.content) + extra)
	rtn = tail()
	if got := read.Swap(0); got < size {
		t.Errorf("replaced file: read %d bytes, want it indexed again from its start (%d)", got, size)
	}
	if rtn.Total != 3002 {
		t.Errorf("replaced file: total %d, want 3002", rtn.Total)
	}
}

// Reads of one path that run together index it once, not once each.
func TestTranscriptIndexColdReadsIndexOnce(t *testing.T) {
	rng := rand.New(rand.NewSource(11))
	content, offsets := transcriptOfLines(rng, 2000, 1500)
	path := filepath.Join(t.TempDir(), "t.jsonl")
	writeFile(t, path, content)
	read := seamTranscriptReads(t, 300*time.Microsecond)
	const readers = 16
	var wg sync.WaitGroup
	start := make(chan struct{})
	errs := make(chan error, readers)
	for i := 0; i < readers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			_, err := readTranscriptTurns(path, 10, 0, false, 0, nil)
			errs <- err
		}()
	}
	close(start)
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	// the file once, plus each reader's window and the check bytes it makes when the index is already there
	max := int64(len(content)) + readers*(int64(offsets[2000]-offsets[1990])+transcriptFingerprintLen)
	if got := read.Load(); got > max {
		t.Errorf("%d readers took %d bytes of a %d-byte file, want it indexed once (at most %d)", readers, got, len(content), max)
	}
}

// Sixteen readers read while one appends, whole lines and lines in two writes, and each answer is what the full-file
// read gives for the bytes the answer saw: a prefix of the file as it ended, up to a half-written line.
func TestTranscriptIndexConcurrentReads(t *testing.T) {
	rng := rand.New(rand.NewSource(3))
	const lines = 400
	var final bytes.Buffer
	ends := []int{0} // the offset past each line's newline; 0 is the start
	for i := 0; i < lines; i++ {
		if i%4 == 0 {
			fmt.Fprintf(&final, `{"type":"user","message":{"content":"prompt %d %s"}}`+"\n", i, randHex(rng, rng.Intn(120)))
		} else {
			fmt.Fprintf(&final, `{"type":"assistant","message":{"content":[{"type":"text","text":"reply %d %s"}]}}`+"\n", i, randHex(rng, rng.Intn(200)))
		}
		ends = append(ends, final.Len())
	}
	data := final.Bytes()
	path := filepath.Join(t.TempDir(), "t.jsonl")
	writeFile(t, path, string(data[:ends[20]]))
	seamTranscriptReads(t, 50*time.Microsecond) // each read of the file takes a while, so readers overlap

	atEnd := func(e int64) (int, bool) {
		for i, v := range ends {
			if int64(v) == e {
				return i, true
			}
		}
		return 0, false
	}
	check := func(r *rand.Rand) error {
		maxLines := []int{-1, 0, 1, 5, 50}[r.Intn(5)]
		before, fromStart, turns := 0, r.Intn(10) == 0, r.Intn(4)
		if r.Intn(2) == 0 {
			before = 1 + r.Intn(lines)
		}
		var startsTurn func(string) bool
		if turns > 0 {
			startsTurn = agentsessions.ClaudeStartsTurn
		}
		got, err := readTranscriptTurns(path, maxLines, before, fromStart, turns, startsTurn)
		if err != nil {
			return fmt.Errorf("read (%d, %d, %v, %d): %w", maxLines, before, fromStart, turns, err)
		}
		whole, ok := atEnd(got.End)
		if !ok {
			return fmt.Errorf("read (%d, %d, %v, %d): end %d is no line boundary of the file", maxLines, before, fromStart, turns, got.End)
		}
		// what the read saw after its last newline: nothing, a half-written line (which a window holding the last line
		// returns), or, when the window stops short of it, a half line the answer does not show
		seen := int(got.End)
		switch {
		case got.Total == whole:
		case got.Total == whole+1 && got.Partial:
			seen += len(got.Lines[len(got.Lines)-1])
		case got.Total == whole+1:
			seen++
		default:
			return fmt.Errorf("read (%d, %d, %v, %d): total %d beside %d whole lines at end %d", maxLines, before, fromStart, turns, got.Total, whole, got.End)
		}
		want, err := fullScanTranscriptTurns(bytes.NewReader(data[:seen]), maxLines, before, fromStart, turns, startsTurn)
		if err != nil {
			return err
		}
		if !reflect.DeepEqual(got, want) {
			return fmt.Errorf("read (%d, %d, %v, %d) of the first %d bytes: got start %d total %d end %d partial %v with %d lines, want start %d total %d end %d partial %v with %d lines",
				maxLines, before, fromStart, turns, seen, got.Start, got.Total, got.End, got.Partial, len(got.Lines), want.Start, want.Total, want.End, want.Partial, len(want.Lines))
		}
		return nil
	}

	var done atomic.Bool
	var wg sync.WaitGroup
	failures := make(chan error, 64)
	for i := 0; i < 16; i++ {
		wg.Add(1)
		go func(seed int64) {
			defer wg.Done()
			r := rand.New(rand.NewSource(seed))
			for n := 0; !done.Load() || n < 40; n++ {
				if err := check(r); err != nil {
					select {
					case failures <- err:
					default:
					}
					return
				}
			}
		}(int64(100 + i))
	}
	f, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0)
	if err != nil {
		t.Fatal(err)
	}
	for i := 20; i < lines; i++ {
		line := data[ends[i]:ends[i+1]]
		if i%5 == 0 {
			// in two writes: a reader that comes between them sees a half-written line
			half := len(line) / 2
			f.Write(line[:half])
			runtime.Gosched()
			time.Sleep(50 * time.Microsecond)
			f.Write(line[half:])
		} else {
			f.Write(line)
		}
		if i%3 == 0 {
			time.Sleep(100 * time.Microsecond)
		}
	}
	f.Close()
	done.Store(true)
	wg.Wait()
	close(failures)
	for err := range failures {
		t.Error(err)
	}
	if err := check(rand.New(rand.NewSource(1))); err != nil {
		t.Error(err)
	}
}

// The cache keeps the least recently read indexes up to its bound, never evicts one a read holds, and an evicted file
// answers the same, indexed again.
func TestTranscriptIndexCacheEvictsLeastRecentlyRead(t *testing.T) {
	dir := t.TempDir()
	paths := map[string]string{}
	for _, name := range []string{"a", "b", "c"} {
		paths[name] = filepath.Join(dir, name+".jsonl")
		writeFile(t, paths[name], strings.Repeat(name+" line\n", 50))
	}
	c := newTranscriptIndexCache(2)
	read := func(name string) *wshrpc.CommandGetAgentTranscriptRtnData {
		t.Helper()
		rtn, err := c.readTurns(paths[name], 5, 0, false, 0, nil)
		if err != nil {
			t.Fatal(err)
		}
		return rtn
	}
	has := func(name string) bool {
		c.mu.Lock()
		defer c.mu.Unlock()
		return c.byKey[paths[name]] != nil
	}
	read("a")
	read("b")
	read("a")
	read("c") // b was read least recently
	if c.len() != 2 || !has("a") || has("b") || !has("c") {
		t.Fatalf("after a, b, a, c with room for 2: len %d, a %v, b %v, c %v", c.len(), has("a"), has("b"), has("c"))
	}

	// the evicted file is indexed again and answers as the full read does
	count := countTranscriptBytes(t)
	got := read("b")
	want, _ := fullScanPath(paths["b"], 5, 0, false, 0, nil)
	if !reflect.DeepEqual(got, want) {
		t.Errorf("evicted file: got %+v want %+v", got, want)
	}
	if n := count.Load(); n < int64(len(strings.Repeat("b line\n", 50))) {
		t.Errorf("evicted file read %d bytes, want it indexed again from its start", n)
	}

	// an index a read holds stays, past the bound; it goes when the read lets go
	held := c.acquire(paths["a"])
	read("b")
	read("c")
	if !has("a") {
		t.Error("an index in use was evicted")
	}
	c.release(held)
	if c.len() > 2 {
		t.Errorf("after the read let go: %d indexes held, want at most 2", c.len())
	}

	// a file that is gone takes its index with it, and the read says so as before
	if err := os.Remove(paths["c"]); err != nil {
		t.Fatal(err)
	}
	if _, err := c.readTurns(paths["c"], 5, 0, false, 0, nil); err == nil || !strings.HasPrefix(err.Error(), noTranscriptFile+" ") {
		t.Errorf("read of a removed file: %v", err)
	}
	if has("c") {
		t.Error("the index of a removed file was kept")
	}
}

// The heap the index holds for the transcripts a launch reads, on this machine's own: it reads the n most recently
// written Claude session transcripts under ~/.claude/projects (ARC_TRANSCRIPT_INDEX_N, 54 by default: the most distinct
// transcripts a launch read in the app's logs, see transcriptIndexMaxFiles) through a cache of its own, and reports the
// heap that cache holds after a collection against the lines and bytes of those files. For the RAM watch row:
//
//	go test ./pkg/wshrpc/wshserver -run '^$' -bench '^BenchmarkTranscriptIndexHeap$' -benchtime 1x
func BenchmarkTranscriptIndexHeap(b *testing.B) {
	n := 54
	if v := os.Getenv("ARC_TRANSCRIPT_INDEX_N"); v != "" {
		if _, err := fmt.Sscan(v, &n); err != nil {
			b.Fatal(err)
		}
	}
	// TestMain points HOME at a throwaway dir, so the real one is the OS account's (ARC_MEASURE_HOME names another)
	home := os.Getenv("ARC_MEASURE_HOME")
	if home == "" {
		account, err := user.Current()
		if err != nil {
			b.Fatal(err)
		}
		home = account.HomeDir
	}
	pattern := filepath.Join(home, ".claude", "projects", "*", "*.jsonl")
	matches, err := filepath.Glob(pattern)
	if err != nil {
		b.Fatal(err)
	}
	type file struct {
		path string
		mod  time.Time
		size int64
	}
	var files []file
	for _, m := range matches {
		if info, err := os.Stat(m); err == nil {
			files = append(files, file{m, info.ModTime(), info.Size()})
		}
	}
	if len(files) == 0 {
		b.Fatalf("no Claude transcripts match %s", pattern)
	}
	sort.Slice(files, func(i, j int) bool { return files[i].mod.After(files[j].mod) })
	if len(files) > n {
		files = files[:n]
	}
	heap := func() uint64 {
		runtime.GC()
		runtime.GC()
		var m runtime.MemStats
		runtime.ReadMemStats(&m)
		return m.HeapAlloc
	}
	for i := 0; i < b.N; i++ {
		before := heap()
		c := newTranscriptIndexCache(transcriptIndexMaxFiles)
		var bytesTotal, biggest int64
		for _, f := range files {
			if _, err := c.readTurns(f.path, defaultTranscriptTailLines, 0, false, 0, nil); err != nil {
				b.Fatalf("%s: %v", f.path, err)
			}
			bytesTotal += f.size
			biggest = max(biggest, f.size)
		}
		after := heap()
		var lines, slots int
		for _, x := range c.byKey {
			lines += len(x.starts)
			slots += cap(x.starts)
		}
		runtime.KeepAlive(c)
		b.ReportMetric(float64(len(files)), "files")
		b.ReportMetric(float64(bytesTotal)/(1<<20), "diskMB")
		b.ReportMetric(float64(biggest)/(1<<20), "largestMB")
		b.ReportMetric(float64(lines), "lines")
		b.ReportMetric(float64(slots)*8/(1<<20), "slotsMB")
		b.ReportMetric(float64(int64(after)-int64(before))/(1<<20), "heapMB")
	}
}

// benchTranscript is a transcript of lines lines, about size bytes in all, written to path.
func benchTranscript(b *testing.B, path string, lines, size int) {
	b.Helper()
	rng := rand.New(rand.NewSource(1))
	var buf bytes.Buffer
	for i := 0; i < lines; i++ {
		pad := 100 + rng.Intn(2*(size/lines)-200)
		if i%4 == 0 {
			fmt.Fprintf(&buf, `{"type":"user","message":{"content":"prompt %d %s"}}`+"\n", i, randHex(rng, pad))
		} else {
			fmt.Fprintf(&buf, `{"type":"assistant","message":{"content":[{"type":"text","text":"reply %d %s"}]}}`+"\n", i, randHex(rng, pad))
		}
	}
	if err := os.WriteFile(path, buf.Bytes(), 0o644); err != nil {
		b.Fatal(err)
	}
}

// A tail read (200 lines) of a transcript of 20 MB and 10,000 lines, as it was (old: the whole file read each time) and
// through the index (new), cold (the first read of a file) and warm (a read after one more line was appended to a file
// already read). readB/op is the bytes taken from the file.
//
//	go test ./pkg/wshrpc/wshserver -run '^$' -bench '^BenchmarkReadTranscriptTail$' -benchmem -benchtime 100x
func BenchmarkReadTranscriptTail(b *testing.B) {
	const lines, size = 10_000, 20 << 20
	// a line as long as the file's average (2 KB), so the last 200 lines stay the same size as the file grows
	extra := []byte(`{"type":"assistant","message":{"content":[{"type":"text","text":"` + strings.Repeat("0123456789abcdef", 125) + `"}]}}` + "\n")
	oldRead := func(path string, n *atomic.Int64) {
		f, _, err := openTranscript(path)
		if err != nil {
			b.Fatal(err)
		}
		defer f.Close()
		if _, err := fullScanTranscriptTurns(byteCountReader{f, n}, 200, 0, false, 0, nil); err != nil {
			b.Fatal(err)
		}
	}
	setup := func(b *testing.B) (string, *os.File) {
		path := filepath.Join(b.TempDir(), "t.jsonl")
		benchTranscript(b, path, lines, size)
		w, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0)
		if err != nil {
			b.Fatal(err)
		}
		b.Cleanup(func() { w.Close() })
		return path, w
	}
	b.Run("old/cold", func(b *testing.B) {
		path, _ := setup(b)
		var n atomic.Int64
		b.ReportAllocs()
		b.ResetTimer()
		for i := 0; i < b.N; i++ {
			oldRead(path, &n)
		}
		b.ReportMetric(float64(n.Load())/float64(b.N), "readB/op")
	})
	b.Run("old/warm", func(b *testing.B) {
		path, w := setup(b)
		var n atomic.Int64
		oldRead(path, &n)
		n.Store(0)
		b.ReportAllocs()
		b.ResetTimer()
		for i := 0; i < b.N; i++ {
			w.Write(extra)
			oldRead(path, &n)
		}
		b.ReportMetric(float64(n.Load())/float64(b.N), "readB/op")
	})
	b.Run("new/cold", func(b *testing.B) {
		path, _ := setup(b)
		n := countTranscriptBytes(b)
		b.ReportAllocs()
		b.ResetTimer()
		for i := 0; i < b.N; i++ {
			c := newTranscriptIndexCache(2)
			if _, err := c.readTurns(path, 200, 0, false, 0, nil); err != nil {
				b.Fatal(err)
			}
		}
		b.ReportMetric(float64(n.Load())/float64(b.N), "readB/op")
	})
	b.Run("new/warm", func(b *testing.B) {
		path, w := setup(b)
		n := countTranscriptBytes(b)
		c := newTranscriptIndexCache(2)
		if _, err := c.readTurns(path, 200, 0, false, 0, nil); err != nil {
			b.Fatal(err)
		}
		n.Store(0)
		b.ReportAllocs()
		b.ResetTimer()
		for i := 0; i < b.N; i++ {
			w.Write(extra)
			if _, err := c.readTurns(path, 200, 0, false, 0, nil); err != nil {
				b.Fatal(err)
			}
		}
		b.ReportMetric(float64(n.Load())/float64(b.N), "readB/op")
	})
}
