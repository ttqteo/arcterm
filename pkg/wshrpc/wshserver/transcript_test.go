// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestReadTranscriptTail(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "t.jsonl")
	// blank line in the middle must be skipped
	if err := os.WriteFile(path, []byte("a\n\nb\nc\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	all, err := readTranscriptTail(path, 0)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(all) != 3 {
		t.Fatalf("want 3 non-empty lines, got %d (%v)", len(all), all)
	}

	tail, err := readTranscriptTail(path, 2)
	if err != nil {
		t.Fatal(err)
	}
	if len(tail) != 2 || tail[0] != "b" || tail[1] != "c" {
		t.Fatalf("want [b c], got %v", tail)
	}

	if _, err := readTranscriptTail(filepath.Join(dir, "nope.jsonl"), 0); err == nil {
		t.Fatal("expected error for missing file")
	}
	if _, err := readTranscriptTail("", 0); err == nil {
		t.Fatal("expected error for empty path")
	}
	if _, err := readTranscriptTail(dir, 0); err == nil {
		t.Fatal("expected error when path is a directory")
	}
}

// A file the harness has not written yet (Claude Code creates it at its first message), or a missing folder above it,
// reads as an error whose words the cockpit knows (noTranscriptFile; chatempty.ts's NO_TRANSCRIPT_FILE), not the OS's.
func TestMissingTranscriptSaysNotWrittenYet(t *testing.T) {
	dir := t.TempDir()
	for _, path := range []string{filepath.Join(dir, "nope.jsonl"), filepath.Join(dir, "no-dir", "nope.jsonl")} {
		_, err := readAgentTranscript(wshrpc.CommandGetAgentTranscriptData{Path: path})
		if err == nil || !strings.HasPrefix(err.Error(), noTranscriptFile+" ") {
			t.Errorf("tail read of %s: want %q..., got %v", path, noTranscriptFile, err)
		}
		_, err = readAgentTranscript(wshrpc.CommandGetAgentTranscriptData{Path: path, FromByte: 5})
		if err == nil || !strings.HasPrefix(err.Error(), noTranscriptFile+" ") {
			t.Errorf("append read of %s: want %q..., got %v", path, noTranscriptFile, err)
		}
	}
}

// taillines/maxlines -1 requests complete history: every complete line comes back, while a positive
// limit still tails (the bounded behavior all other runtimes use). Pi alone requests the full read.
func TestReadTranscriptTailNegativeIsAllLines(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "t.jsonl")
	var b strings.Builder
	for i := 0; i < defaultTranscriptTailLines+25; i++ {
		b.WriteString(fmt.Sprintf("line-%d\n", i))
	}
	writeFile(t, path, b.String())

	all, err := readTranscriptTail(path, -1)
	if err != nil {
		t.Fatalf("readTranscriptTail(-1): %v", err)
	}
	if len(all) != defaultTranscriptTailLines+25 {
		t.Fatalf("want all %d lines, got %d", defaultTranscriptTailLines+25, len(all))
	}

	tail, err := readTranscriptTail(path, defaultTranscriptTailLines)
	if err != nil {
		t.Fatalf("readTranscriptTail(default): %v", err)
	}
	if len(tail) != defaultTranscriptTailLines {
		t.Fatalf("want default %d tail lines, got %d", defaultTranscriptTailLines, len(tail))
	}
}

// streamTranscript with tailLines -1 sends the whole backlog; a positive tailLines still truncates.
func TestStreamTranscriptNegativeTailSendsAllBacklog(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "s.jsonl")
	var b strings.Builder
	for i := 0; i < defaultTranscriptTailLines+10; i++ {
		b.WriteString(fmt.Sprintf("{\"type\":\"assistant\",\"message\":{\"content\":[{\"type\":\"text\",\"text\":\"l%d\"}]}}\n", i))
	}
	writeFile(t, path, b.String())

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	ch := make(chan wshrpc.RespOrErrorUnion[wshrpc.AgentTranscriptUpdate], 16)
	done := make(chan struct{})
	go func() {
		_ = streamTranscript(ctx, path, -1, ch)
		close(done)
	}()

	select {
	case msg := <-ch:
		if msg.Error != nil {
			t.Fatalf("backlog error: %v", msg.Error)
		}
		if len(msg.Response.Lines) != defaultTranscriptTailLines+10 {
			t.Fatalf("want all %d backlog lines, got %d", defaultTranscriptTailLines+10, len(msg.Response.Lines))
		}
	case <-time.After(2 * time.Second):
		t.Fatal("timeout waiting for backlog")
	}

	cancel()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("streamTranscript did not return after cancel")
	}
}

func TestReadTranscriptHead(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "t.jsonl")
	// blank line in the middle must be skipped
	if err := os.WriteFile(path, []byte("a\n\nb\nc\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	all, err := readTranscriptHead(path, 0)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(all) != 3 {
		t.Fatalf("want 3 non-empty lines, got %d (%v)", len(all), all)
	}

	head, err := readTranscriptHead(path, 2)
	if err != nil {
		t.Fatal(err)
	}
	if len(head) != 2 || head[0] != "a" || head[1] != "b" {
		t.Fatalf("want [a b], got %v", head)
	}

	if _, err := readTranscriptHead(filepath.Join(dir, "nope.jsonl"), 0); err == nil {
		t.Fatal("expected error for missing file")
	}
	if _, err := readTranscriptHead("", 0); err == nil {
		t.Fatal("expected error for empty path")
	}
	if _, err := readTranscriptHead(dir, 0); err == nil {
		t.Fatal("expected error when path is a directory")
	}
}

// numberedLines is n newline-terminated lines "l0" … "l<n-1>".
func numberedLines(n int) string {
	var b strings.Builder
	for i := range n {
		fmt.Fprintf(&b, "l%d\n", i)
	}
	return b.String()
}

func lineRange(from, to int) []string {
	var out []string
	for i := from; i < to; i++ {
		out = append(out, fmt.Sprintf("l%d", i))
	}
	return out
}

func readAgentTranscriptOK(t *testing.T, data wshrpc.CommandGetAgentTranscriptData) *wshrpc.CommandGetAgentTranscriptRtnData {
	t.Helper()
	rtn, err := readAgentTranscript(data)
	if err != nil {
		t.Fatalf("readAgentTranscript(%+v): %v", data, err)
	}
	return rtn
}

func TestTranscriptSliceLines(t *testing.T) {
	lines := lineRange(0, 10)
	cases := []struct {
		name      string
		maxLines  int
		before    int
		fromStart bool
		want      []string
		wantStart int
	}{
		{"tail", 3, 0, false, lineRange(7, 10), 7},
		{"tail longer than the file", 50, 0, false, lines, 0},
		{"tail negative is every line", -1, 0, false, lines, 0},
		{"head", 3, 0, true, lineRange(0, 3), 0},
		{"head 0 and negative keep the default", -5, 0, true, lines, 0},
		{"before in the middle", 3, 6, false, lineRange(3, 6), 3},
		{"before at 1", 5, 1, false, lineRange(0, 1), 0},
		{"before past the end clamps", 4, 99, false, lineRange(6, 10), 6},
		{"before with fewer lines than the chunk", 5, 2, false, lineRange(0, 2), 0},
		{"before negative maxlines is everything before it", -1, 4, false, lineRange(0, 4), 0},
	}
	for _, c := range cases {
		got, start := sliceTranscriptLines(lines, c.maxLines, c.before, c.fromStart)
		if !reflect.DeepEqual(got, c.want) || start != c.wantStart {
			t.Errorf("%s: got %v from %d, want %v from %d", c.name, got, start, c.want, c.wantStart)
		}
	}

	long := lineRange(0, defaultTranscriptTailLines+50)
	got, start := sliceTranscriptLines(long, 0, len(long)-10, false)
	if len(got) != defaultTranscriptTailLines || start != len(long)-10-defaultTranscriptTailLines {
		t.Errorf("before with maxlines 0: got %d lines from %d, want the default %d ending at %d",
			len(got), start, defaultTranscriptTailLines, len(long)-10)
	}
	if got, start := sliceTranscriptLines(nil, 5, 0, false); len(got) != 0 || start != 0 {
		t.Errorf("no lines: got %v from %d", got, start)
	}
}

func TestTranscriptTailReportsStartTotalEnd(t *testing.T) {
	path := filepath.Join(t.TempDir(), "t.jsonl")
	// a blank line is not numbered: the file holds four lines
	content := "l0\n\nl1\nl2\nl3\n"
	writeFile(t, path, content)

	rtn := readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{Path: path, MaxLines: 2})
	if !reflect.DeepEqual(rtn.Lines, []string{"l2", "l3"}) {
		t.Fatalf("lines = %v", rtn.Lines)
	}
	if rtn.Start != 2 || rtn.Total != 4 || rtn.End != int64(len(content)) || rtn.Partial || rtn.Reset {
		t.Fatalf("start/total/end/partial/reset = %d/%d/%d/%v/%v, want 2/4/%d/false/false",
			rtn.Start, rtn.Total, rtn.End, rtn.Partial, rtn.Reset, len(content))
	}

	// neither Before nor FromByte set: the same lines the tail and head reads give
	tail, err := readTranscriptTail(path, 2)
	if err != nil || !reflect.DeepEqual(tail, rtn.Lines) {
		t.Fatalf("readTranscriptTail = %v, %v", tail, err)
	}
	head := readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{Path: path, MaxLines: 2, FromStart: true})
	if !reflect.DeepEqual(head.Lines, []string{"l0", "l1"}) || head.Start != 0 || head.Total != 4 || head.End != int64(len(content)) {
		t.Fatalf("head = %+v", head)
	}
}

func TestTranscriptPartialLastLine(t *testing.T) {
	path := filepath.Join(t.TempDir(), "t.jsonl")
	writeFile(t, path, "l0\nl1\nl2")

	// the unfinished line comes back, flagged, and End stays before it
	rtn := readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{Path: path})
	if !reflect.DeepEqual(rtn.Lines, []string{"l0", "l1", "l2"}) || rtn.Total != 3 || !rtn.Partial || rtn.End != int64(len("l0\nl1\n")) {
		t.Fatalf("tail = %+v", rtn)
	}
	// a window that stops short of it has nothing partial
	head := readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{Path: path, MaxLines: 2, FromStart: true})
	if head.Partial || head.End != rtn.End || head.Total != 3 {
		t.Fatalf("head = %+v", head)
	}
	before := readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{Path: path, Before: 2})
	if before.Partial || !reflect.DeepEqual(before.Lines, []string{"l0", "l1"}) {
		t.Fatalf("before 2 = %+v", before)
	}
	// a Before past the end reaches it
	if past := readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{Path: path, Before: 99}); !past.Partial || past.Start != 0 || len(past.Lines) != 3 {
		t.Fatalf("before 99 = %+v", past)
	}

	// trailing whitespace with no newline is not a line
	writeFile(t, path, "l0\nl1\n  ")
	blank := readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{Path: path})
	if blank.Partial || blank.Total != 2 || blank.End != int64(len("l0\nl1\n")) {
		t.Fatalf("whitespace tail = %+v", blank)
	}
}

func TestTranscriptBefore(t *testing.T) {
	path := filepath.Join(t.TempDir(), "t.jsonl")
	writeFile(t, path, numberedLines(10))
	end := int64(len(numberedLines(10)))

	cases := []struct {
		name      string
		maxLines  int
		before    int
		want      []string
		wantStart int
	}{
		{"in the middle", 3, 6, lineRange(3, 6), 3},
		{"at 1", 5, 1, lineRange(0, 1), 0},
		{"past the end", 4, 99, lineRange(6, 10), 6},
	}
	for _, c := range cases {
		rtn := readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{Path: path, MaxLines: c.maxLines, Before: c.before})
		if !reflect.DeepEqual(rtn.Lines, c.want) || rtn.Start != c.wantStart || rtn.Total != 10 || rtn.End != end || rtn.Partial {
			t.Errorf("before %s: %+v, want %v from %d of 10", c.name, rtn, c.want, c.wantStart)
		}
	}

	// MaxLines 0 keeps the default chunk
	writeFile(t, path, numberedLines(defaultTranscriptTailLines+40))
	rtn := readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{Path: path, Before: defaultTranscriptTailLines + 30})
	if len(rtn.Lines) != defaultTranscriptTailLines || rtn.Start != 30 || rtn.Lines[0] != "l30" {
		t.Fatalf("before with maxlines 0: %d lines from %d", len(rtn.Lines), rtn.Start)
	}
}

// Pi asks for maxlines -1, the whole file, which starts at line 0.
func TestTranscriptPiNegativeMaxLinesStartsAtZero(t *testing.T) {
	path := filepath.Join(t.TempDir(), "t.jsonl")
	n := defaultTranscriptTailLines + 25
	writeFile(t, path, numberedLines(n))

	rtn := readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{Path: path, MaxLines: -1})
	if len(rtn.Lines) != n || rtn.Start != 0 || rtn.Total != n {
		t.Fatalf("got %d lines from %d of %d, want all %d from 0", len(rtn.Lines), rtn.Start, rtn.Total, n)
	}
}

func TestTranscriptFromByte(t *testing.T) {
	path := filepath.Join(t.TempDir(), "t.jsonl")
	writeFile(t, path, "l0\nl1\n")
	end := readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{Path: path}).End
	if end != int64(len("l0\nl1\n")) {
		t.Fatalf("tail end = %d", end)
	}

	// at End with nothing new: no lines (an empty list, not null), End unchanged
	rtn := readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{Path: path, FromByte: end})
	if rtn.Lines == nil || len(rtn.Lines) != 0 || rtn.End != end || rtn.Reset || rtn.Partial || rtn.Start != 0 || rtn.Total != 0 {
		t.Fatalf("nothing new = %+v", rtn)
	}

	// two new lines come back, and End moves past them
	appendFile(t, path, "l2\n\nl3\n")
	rtn = readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{Path: path, FromByte: end, MaxLines: 1})
	size := int64(len("l0\nl1\nl2\n\nl3\n"))
	if !reflect.DeepEqual(rtn.Lines, []string{"l2", "l3"}) || rtn.End != size || rtn.Start != 0 || rtn.Total != 0 {
		t.Fatalf("two new lines = %+v, want l2 l3 ending at %d", rtn, size)
	}
	end = rtn.End

	// a half-written line is left out and End stays before it
	appendFile(t, path, `{"half`)
	rtn = readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{Path: path, FromByte: end})
	if len(rtn.Lines) != 0 || rtn.End != end || rtn.Partial {
		t.Fatalf("half-written line = %+v, want no lines and End %d", rtn, end)
	}
	// finished, it comes back whole, with the line after it
	appendFile(t, path, "\"}\nl5\nl6")
	rtn = readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{Path: path, FromByte: end})
	if !reflect.DeepEqual(rtn.Lines, []string{`{"half"}`, "l5"}) || rtn.End != end+int64(len(`{"half"}`+"\nl5\n")) {
		t.Fatalf("finished line = %+v", rtn)
	}

	// a file shorter than FromByte was replaced: Reset, no lines
	writeFile(t, path, "x\n")
	rtn = readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{Path: path, FromByte: end})
	if !rtn.Reset || rtn.Lines == nil || len(rtn.Lines) != 0 {
		t.Fatalf("shorter file = %+v", rtn)
	}
}

// An append reads from the offset on: what lies before it is never looked at, even when it is not valid lines.
func TestTranscriptFromByteSkipsEarlierBytes(t *testing.T) {
	path := filepath.Join(t.TempDir(), "t.jsonl")
	writeFile(t, path, "not a whole line then\nl1\nl2\n")
	from := int64(len("not a whole line then\n"))

	rtn := readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{Path: path, FromByte: from})
	if !reflect.DeepEqual(rtn.Lines, []string{"l1", "l2"}) || rtn.End != int64(len("not a whole line then\nl1\nl2\n")) {
		t.Fatalf("from %d = %+v", from, rtn)
	}
}

func TestTranscriptFromByteErrors(t *testing.T) {
	dir := t.TempDir()
	if _, err := readAgentTranscript(wshrpc.CommandGetAgentTranscriptData{Path: filepath.Join(dir, "nope.jsonl"), FromByte: 5}); err == nil {
		t.Error("expected an error for a missing file")
	}
	if _, err := readAgentTranscript(wshrpc.CommandGetAgentTranscriptData{FromByte: 5}); err == nil {
		t.Error("expected an error for an empty path")
	}
	if _, err := readAgentTranscript(wshrpc.CommandGetAgentTranscriptData{Path: dir, FromByte: 5}); err == nil {
		t.Error("expected an error when the path is a directory")
	}
}

func TestTranscriptReadClashAndNegativeErrors(t *testing.T) {
	path := filepath.Join(t.TempDir(), "t.jsonl")
	writeFile(t, path, numberedLines(5))

	cases := []struct {
		name string
		data wshrpc.CommandGetAgentTranscriptData
		want []string // words the error names
	}{
		{"before and frombyte", wshrpc.CommandGetAgentTranscriptData{Path: path, Before: 2, FromByte: 3}, []string{"before", "frombyte"}},
		{"before and fromstart", wshrpc.CommandGetAgentTranscriptData{Path: path, Before: 2, FromStart: true}, []string{"before", "fromstart"}},
		{"frombyte and fromstart", wshrpc.CommandGetAgentTranscriptData{Path: path, FromByte: 3, FromStart: true}, []string{"frombyte", "fromstart"}},
		{"all three", wshrpc.CommandGetAgentTranscriptData{Path: path, Before: 2, FromByte: 3, FromStart: true}, []string{"before", "frombyte", "fromstart"}},
		{"negative before", wshrpc.CommandGetAgentTranscriptData{Path: path, Before: -1}, []string{"before", "negative"}},
		{"negative frombyte", wshrpc.CommandGetAgentTranscriptData{Path: path, FromByte: -1}, []string{"frombyte", "negative"}},
	}
	for _, c := range cases {
		_, err := readAgentTranscript(c.data)
		if err == nil {
			t.Errorf("%s: expected an error", c.name)
			continue
		}
		for _, w := range c.want {
			if !strings.Contains(err.Error(), w) {
				t.Errorf("%s: error %q does not name %q", c.name, err, w)
			}
		}
	}
}

func writeFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(content), 0644); err != nil {
		t.Fatalf("write: %v", err)
	}
}

func appendFile(t *testing.T, path, content string) {
	t.Helper()
	f, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0644)
	if err != nil {
		t.Fatalf("open append: %v", err)
	}
	defer f.Close()
	if _, err := f.WriteString(content); err != nil {
		t.Fatalf("append: %v", err)
	}
}

func TestTranscriptTailer(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "t.jsonl")
	writeFile(t, path, "a\nb\n")
	tl := &transcriptTailer{}

	got, err := tl.readNew(path)
	if err != nil {
		t.Fatalf("readNew: %v", err)
	}
	if !reflect.DeepEqual(got, []string{"a", "b"}) {
		t.Fatalf("initial: got %v", got)
	}

	// no change -> no lines
	got, _ = tl.readNew(path)
	if len(got) != 0 {
		t.Fatalf("no-change: got %v", got)
	}

	// partial line buffered until its newline arrives, then joined
	appendFile(t, path, "c")
	got, _ = tl.readNew(path)
	if len(got) != 0 {
		t.Fatalf("partial: expected none, got %v", got)
	}
	appendFile(t, path, "d\n")
	got, _ = tl.readNew(path)
	if !reflect.DeepEqual(got, []string{"cd"}) {
		t.Fatalf("join: got %v", got)
	}

	// truncation resets the offset
	writeFile(t, path, "x\n")
	got, _ = tl.readNew(path)
	if !reflect.DeepEqual(got, []string{"x"}) {
		t.Fatalf("truncate: got %v", got)
	}
}

// readNewLines gives each line with the byte offset it starts at, and end() is the offset past the last complete line,
// so a partial line is neither in end() nor lost: the append that finishes it starts where end() stopped
func TestTranscriptTailerReportsLineOffsets(t *testing.T) {
	path := filepath.Join(t.TempDir(), "t.jsonl")
	writeFile(t, path, "aa\n\r\nbbb\ncc")
	tl := &transcriptTailer{}

	got, err := tl.readNewLines(path)
	if err != nil {
		t.Fatalf("readNewLines: %v", err)
	}
	want := []transcriptLine{{"aa", 0}, {"bbb", 5}}
	if !reflect.DeepEqual(got, want) || tl.end() != 9 {
		t.Fatalf("first read = %v end %d, want %v end 9 (cc is partial)", got, tl.end(), want)
	}

	appendFile(t, path, "\nd\n")
	got, err = tl.readNewLines(path)
	if err != nil {
		t.Fatalf("readNewLines: %v", err)
	}
	want = []transcriptLine{{"cc", 9}, {"d", 12}}
	if !reflect.DeepEqual(got, want) || tl.end() != 14 {
		t.Fatalf("second read = %v end %d, want %v end 14", got, tl.end(), want)
	}

	// a tailer started at an offset reports offsets in the file, not in what it read
	tl = &transcriptTailer{offset: 5}
	got, err = tl.readNewLines(path)
	if err != nil {
		t.Fatalf("readNewLines: %v", err)
	}
	want = []transcriptLine{{"bbb", 5}, {"cc", 9}, {"d", 12}}
	if !reflect.DeepEqual(got, want) || tl.end() != 14 {
		t.Fatalf("read from 5 = %v end %d, want %v end 14", got, tl.end(), want)
	}
}

// bytes appended between the size check and the read must be counted once: offsetting by the stat size
// re-read them on the next call, duplicating lines, and a re-read that ended mid-line glued the saved
// partial onto repeated bytes, a malformed line in place of the real one
func TestTranscriptTailerConcurrentAppends(t *testing.T) {
	path := filepath.Join(t.TempDir(), "t.jsonl")
	writeFile(t, path, "")
	const total = 3000
	go func() {
		f, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o644)
		if err != nil {
			return
		}
		defer f.Close()
		for i := 0; i < total; i++ {
			line := fmt.Sprintf("{\"n\":%d}\n", i)
			// two writes, so a read can end mid-line
			f.WriteString(line[:4])
			f.WriteString(line[4:])
		}
	}()

	tl := &transcriptTailer{}
	var got []string
	deadline := time.Now().Add(10 * time.Second)
	for len(got) < total && time.Now().Before(deadline) {
		lines, err := tl.readNew(path)
		if err != nil {
			t.Fatalf("readNew: %v", err)
		}
		got = append(got, lines...)
	}
	if len(got) != total {
		t.Fatalf("read %d lines, want %d", len(got), total)
	}
	for i, line := range got {
		if want := fmt.Sprintf("{\"n\":%d}", i); line != want {
			t.Fatalf("line %d = %q, want %q", i, line, want)
		}
	}
}

func TestStreamTranscript(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "s.jsonl")
	writeFile(t, path, `{"type":"assistant","message":{"content":[{"type":"text","text":"hello"}]}}`+"\n")

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	ch := make(chan wshrpc.RespOrErrorUnion[wshrpc.AgentTranscriptUpdate], 16)
	done := make(chan struct{})
	go func() {
		_ = streamTranscript(ctx, path, 100, ch)
		close(done)
	}()

	// backlog chunk
	select {
	case msg := <-ch:
		if msg.Error != nil || len(msg.Response.Lines) != 1 {
			t.Fatalf("backlog: %+v", msg)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("timeout waiting for backlog")
	}

	// append -> incremental chunk
	appendFile(t, path, `{"type":"assistant","message":{"content":[{"type":"text","text":"world"}]}}`+"\n")
	select {
	case msg := <-ch:
		if msg.Error != nil || len(msg.Response.Lines) != 1 {
			t.Fatalf("increment: %+v", msg)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("timeout waiting for increment")
	}

	// cancel -> loop returns
	cancel()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("streamTranscript did not return after cancel")
	}
}

// A freshly-spawned worker reports its transcript path (SessionStart hook) before Claude has created
// the JSONL file on disk. The stream must not die on the absent file — it must watch the dir and pick
// up the file once it appears. Regression guard for the "run shows no transcript until you tab away
// and back" bug (the tab switch remounted RunBody, which re-attempted the by-then-existing file).
func TestStreamTranscriptFileCreatedLater(t *testing.T) {
	dir := t.TempDir() // dir exists; the file does not yet
	path := filepath.Join(dir, "later.jsonl")

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	ch := make(chan wshrpc.RespOrErrorUnion[wshrpc.AgentTranscriptUpdate], 16)
	done := make(chan struct{})
	var streamErr error
	go func() {
		streamErr = streamTranscript(ctx, path, 100, ch)
		close(done)
	}()

	// empty backlog for the not-yet-existing file — the stream must stay open, not error out
	select {
	case msg := <-ch:
		if msg.Error != nil {
			t.Fatalf("initial backlog errored on missing file: %v", msg.Error)
		}
		if len(msg.Response.Lines) != 0 {
			t.Fatalf("want empty backlog, got %v", msg.Response.Lines)
		}
	case <-done:
		t.Fatalf("streamTranscript returned before the file was created: %v", streamErr)
	case <-time.After(2 * time.Second):
		t.Fatal("timeout waiting for empty backlog")
	}

	// the file appears after the stream started -> its lines must be delivered
	writeFile(t, path, `{"type":"assistant","message":{"content":[{"type":"text","text":"hi"}]}}`+"\n")
	select {
	case msg := <-ch:
		if msg.Error != nil || len(msg.Response.Lines) != 1 {
			t.Fatalf("increment after create: %+v", msg)
		}
	case <-done:
		t.Fatalf("streamTranscript returned before delivering created lines: %v", streamErr)
	case <-time.After(3 * time.Second):
		t.Fatal("timeout waiting for created-file lines")
	}

	cancel()
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("streamTranscript did not return after cancel")
	}
}

// runTranscriptStream starts streamTranscript on path and returns its channel and a channel that yields
// its return value.
func runTranscriptStream(ctx context.Context, path string) (chan wshrpc.RespOrErrorUnion[wshrpc.AgentTranscriptUpdate], chan error) {
	ch := make(chan wshrpc.RespOrErrorUnion[wshrpc.AgentTranscriptUpdate], 16)
	done := make(chan error, 1)
	go func() { done <- streamTranscript(ctx, path, 100, ch) }()
	return ch, done
}

// collectTranscriptLines reads chunks until want lines arrived, failing on an error, an early return or
// the timeout.
func collectTranscriptLines(t *testing.T, ch chan wshrpc.RespOrErrorUnion[wshrpc.AgentTranscriptUpdate], done chan error, want int, timeout time.Duration) []string {
	t.Helper()
	var got []string
	deadline := time.After(timeout)
	for len(got) < want {
		select {
		case msg := <-ch:
			if msg.Error != nil {
				t.Fatalf("stream error: %v", msg.Error)
			}
			got = append(got, msg.Response.Lines...)
		case err := <-done:
			t.Fatalf("streamTranscript returned early after %v: %v", got, err)
		case <-deadline:
			t.Fatalf("timeout: want %d lines, got %v", want, got)
		}
	}
	return got
}

// A run member reports its transcript path before Claude creates ~/.claude/projects/<slug>/, so the
// stream must wait for the missing folders (here two levels) rather than fail: ported from the fork's
// 828356a12, whose fix watches the nearest existing ancestor. Ours polls for the file instead (see
// watchTranscriptFile), which covers a missing folder the same way.
func TestStreamTranscriptWaitsForMissingDir(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "a", "b")
	path := filepath.Join(dir, "s.jsonl")

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	ch, done := runTranscriptStream(ctx, path)

	select {
	case msg := <-ch:
		if msg.Error != nil || len(msg.Response.Lines) != 0 {
			t.Fatalf("want one empty backlog, got %+v", msg)
		}
	case err := <-done:
		t.Fatalf("streamTranscript returned on a missing folder: %v", err)
	case <-time.After(2 * time.Second):
		t.Fatal("timeout waiting for empty backlog")
	}

	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	writeFile(t, path, `{"type":"user","n":1}`+"\n"+`{"type":"user","n":2}`+"\n")
	got := collectTranscriptLines(t, ch, done, 2, 5*time.Second)
	if len(got) != 2 {
		t.Fatalf("want exactly 2 lines, got %v", got)
	}

	cancel()
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("cancel: want nil, got %v", err)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("streamTranscript did not return after cancel")
	}
}

// the folder and a line can both land before the stream finds the file: the first read after it appears
// must pick the line up.
func TestStreamTranscriptReadsLinesWrittenBeforeWatch(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "a")
	path := filepath.Join(dir, "s.jsonl")

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	ch, done := runTranscriptStream(ctx, path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	writeFile(t, path, `{"type":"user","n":1}`+"\n")

	got := collectTranscriptLines(t, ch, done, 1, 5*time.Second)
	if len(got) != 1 {
		t.Fatalf("want exactly 1 line, got %v", got)
	}
}

// openFDCount counts this process's open descriptors through /dev/fd (macOS and Linux both have it).
func openFDCount(t *testing.T) int {
	t.Helper()
	entries, err := os.ReadDir("/dev/fd")
	if err != nil {
		t.Skipf("no /dev/fd: %v", err)
	}
	return len(entries)
}

// A stream must cost a few descriptors, not one per file beside the transcript. Claude Code keeps every
// session of a project in one directory (~480 for arcterm on 2026-11-08), and on macOS fsnotify's kqueue
// backend opens a descriptor for each entry of a watched directory: one stream per visible agent then
// ran wavesrv out of descriptors, and new terminals failed with "too many open files".
func TestStreamTranscriptDoesNotOpenTheSiblingFiles(t *testing.T) {
	dir := t.TempDir()
	for i := 0; i < 300; i++ {
		writeFile(t, filepath.Join(dir, fmt.Sprintf("other-%03d.jsonl", i)), "{}\n")
	}
	path := filepath.Join(dir, "s.jsonl")
	writeFile(t, path, `{"type":"assistant","message":{"content":[{"type":"text","text":"hello"}]}}`+"\n")

	before := openFDCount(t)
	ctx, cancel := context.WithCancel(context.Background())
	const streams = 3
	var wg sync.WaitGroup
	for i := 0; i < streams; i++ {
		ch := make(chan wshrpc.RespOrErrorUnion[wshrpc.AgentTranscriptUpdate], 16)
		wg.Add(1)
		go func() {
			defer wg.Done()
			_ = streamTranscript(ctx, path, 100, ch)
		}()
		select {
		case msg := <-ch:
			if msg.Error != nil {
				t.Fatalf("backlog: %v", msg.Error)
			}
		case <-time.After(2 * time.Second):
			t.Fatal("timeout waiting for backlog")
		}
	}
	opened := openFDCount(t) - before
	cancel()
	wg.Wait()
	if opened > streams*10 {
		t.Fatalf("%d streams opened %d descriptors, want at most %d", streams, opened, streams*10)
	}
}

// The watch is on the file, so a file replaced under the stream (removed, then written again) must
// still deliver: the stream waits for the path to come back and watches the new file.
func TestStreamTranscriptFollowsAReplacedFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "s.jsonl")
	writeFile(t, path, `{"n":1}`+"\n")

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	ch := make(chan wshrpc.RespOrErrorUnion[wshrpc.AgentTranscriptUpdate], 16)
	done := make(chan struct{})
	go func() {
		_ = streamTranscript(ctx, path, 100, ch)
		close(done)
	}()
	select {
	case <-ch:
	case <-time.After(2 * time.Second):
		t.Fatal("timeout waiting for backlog")
	}

	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	time.Sleep(200 * time.Millisecond)
	writeFile(t, path, `{"n":2}`+"\n")
	time.Sleep(200 * time.Millisecond)
	appendFile(t, path, `{"n":3}`+"\n")

	var got []string
	deadline := time.After(4 * time.Second)
	for len(got) == 0 || got[len(got)-1] != `{"n":3}` {
		select {
		case msg := <-ch:
			if msg.Error != nil {
				t.Fatalf("after replace: %v", msg.Error)
			}
			got = append(got, msg.Response.Lines...)
		case <-done:
			t.Fatalf("stream returned after the file was replaced; got %v", got)
		case <-deadline:
			t.Fatalf("timeout after replace; got %v", got)
		}
	}
	cancel()
	<-done
}

func TestListSubagents(t *testing.T) {
	dir := t.TempDir()
	parent := filepath.Join(dir, "sess.jsonl")
	if err := os.WriteFile(parent, []byte(`{"type":"user"}`+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	subdir := filepath.Join(dir, "sess", "subagents")
	if err := os.MkdirAll(subdir, 0o755); err != nil {
		t.Fatal(err)
	}
	write := func(id, prompt string) {
		rec := `{"agentId":"` + id + `","type":"user","message":{"content":"` + prompt + `"}}` + "\n"
		if err := os.WriteFile(filepath.Join(subdir, "agent-"+id+".jsonl"), []byte(rec), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write("aaa", "Explore the repo")
	write("bbb", "Plan the work")

	infos, err := listSubagents(parent, false)
	if err != nil {
		t.Fatal(err)
	}
	if len(infos) != 2 {
		t.Fatalf("want 2 infos, got %d", len(infos))
	}
	byId := map[string]wshrpc.SubagentFileInfo{}
	for _, in := range infos {
		byId[in.AgentId] = in
	}
	if byId["aaa"].FirstPrompt != "Explore the repo" {
		t.Errorf("firstPrompt aaa = %q", byId["aaa"].FirstPrompt)
	}
	if byId["bbb"].TranscriptPath != filepath.Join(subdir, "agent-bbb.jsonl") {
		t.Errorf("transcriptPath bbb = %q", byId["bbb"].TranscriptPath)
	}
}

func TestListSubagentsMissingDir(t *testing.T) {
	dir := t.TempDir()
	parent := filepath.Join(dir, "none.jsonl")
	if err := os.WriteFile(parent, []byte("{}\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	infos, err := listSubagents(parent, false)
	if err != nil {
		t.Fatalf("missing subagents dir must not error: %v", err)
	}
	if len(infos) != 0 {
		t.Fatalf("want 0 infos, got %d", len(infos))
	}
}

// A child's start is its first record's time, not its file's last write; with no timestamp there, the last write
// stands in. The last write is reported apart, as about when a finished child ended.
func TestListSubagentsStartAndLastWrite(t *testing.T) {
	dir := t.TempDir()
	parent := filepath.Join(dir, "sess.jsonl")
	if err := os.WriteFile(parent, []byte(`{"type":"user"}`+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	subdir := filepath.Join(dir, "sess", "subagents")
	if err := os.MkdirAll(subdir, 0o755); err != nil {
		t.Fatal(err)
	}
	written := time.Date(2026, 11, 24, 18, 40, 0, 0, time.UTC)
	write := func(id, rec string) {
		path := filepath.Join(subdir, "agent-"+id+".jsonl")
		if err := os.WriteFile(path, []byte(rec+"\n"), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(path, written, written); err != nil {
			t.Fatal(err)
		}
	}
	write("stamped", `{"type":"user","timestamp":"2026-11-24T18:34:36.123Z","message":{"content":"Implement"}}`)
	write("bare", `{"type":"user","message":{"content":"Plan"}}`)

	infos, err := listSubagents(parent, false)
	if err != nil {
		t.Fatal(err)
	}
	byId := map[string]wshrpc.SubagentFileInfo{}
	for _, in := range infos {
		byId[in.AgentId] = in
	}
	start := time.Date(2026, 11, 24, 18, 34, 36, 123_000_000, time.UTC).UnixMilli()
	if got := byId["stamped"]; got.StartedAtMs != start || got.LastWriteMs != written.UnixMilli() {
		t.Errorf("stamped: start %d last write %d, want %d and %d", got.StartedAtMs, got.LastWriteMs, start, written.UnixMilli())
	}
	if got := byId["bare"]; got.StartedAtMs != written.UnixMilli() || got.LastWriteMs != written.UnixMilli() {
		t.Errorf("bare: start %d last write %d, want both %d", got.StartedAtMs, got.LastWriteMs, written.UnixMilli())
	}
}

func TestSubagentDoneSignal(t *testing.T) {
	dir := t.TempDir()
	parent := filepath.Join(dir, "sess.jsonl")
	if err := os.WriteFile(parent, []byte(`{"type":"user"}`+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	subdir := filepath.Join(dir, "sess", "subagents")
	if err := os.MkdirAll(subdir, 0o755); err != nil {
		t.Fatal(err)
	}
	writeRecs := func(id string, recs ...string) {
		if err := os.WriteFile(filepath.Join(subdir, "agent-"+id+".jsonl"), []byte(strings.Join(recs, "\n")+"\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	// terminated: last record is an assistant text turn
	writeRecs("done1",
		`{"agentId":"done1","type":"user","message":{"content":"Explore"}}`,
		`{"type":"assistant","message":{"stop_reason":"end_turn","content":[{"type":"text","text":"result"}]}}`)
	// live: last record is a pending tool_use
	writeRecs("live1",
		`{"agentId":"live1","type":"user","message":{"content":"Plan"}}`,
		`{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Read"}]}}`)

	infos, err := listSubagents(parent, false)
	if err != nil {
		t.Fatal(err)
	}
	byId := map[string]wshrpc.SubagentFileInfo{}
	for _, in := range infos {
		byId[in.AgentId] = in
	}
	if !byId["done1"].Done {
		t.Errorf("done1: want Done=true")
	}
	if byId["live1"].Done {
		t.Errorf("live1: want Done=false (pending tool_use)")
	}
}

// The endings claude writes today, tallied over 305 real subagent files on 2026-10-06: a hand-back (182), a text
// turn followed by hook attachments (33), a user interrupt (11). Each finished; one cut off mid-tool did not.
func TestSubagentDoneSignalReadsTodaysEndings(t *testing.T) {
	dir := t.TempDir()
	parent := filepath.Join(dir, "sess.jsonl")
	if err := os.WriteFile(parent, []byte(`{"type":"user"}`+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	subdir := filepath.Join(dir, "sess", "subagents")
	if err := os.MkdirAll(subdir, 0o755); err != nil {
		t.Fatal(err)
	}
	writeRecs := func(id string, recs ...string) {
		if err := os.WriteFile(filepath.Join(subdir, "agent-"+id+".jsonl"), []byte(strings.Join(recs, "\n")+"\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	hook := `{"type":"attachment","attachment":{"type":"hook_success","hookName":"PostToolUse:Bash"}}`
	writeRecs("handback",
		`{"agentId":"handback","type":"user","message":{"content":"Map the rail"}}`,
		`{"type":"assistant","message":{"content":[{"type":"tool_use","id":"h1","name":"SubagentHandback","input":{"report":"done"}}]}}`,
		hook,
		`{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"h1","content":[{"type":"text","text":"{\"success\":true,\"message\":\"Report delivered to your caller.\"}"}]}]}}`,
		hook,
		hook)
	writeRecs("texthooks",
		`{"agentId":"texthooks","type":"user","message":{"content":"Explore"}}`,
		`{"type":"assistant","message":{"stop_reason":"end_turn","content":[{"type":"text","text":"result"}]}}`,
		hook,
		hook)
	writeRecs("interrupted",
		`{"agentId":"interrupted","type":"user","message":{"content":"Plan"}}`,
		`{"type":"assistant","message":{"content":[{"type":"tool_use","id":"r1","name":"Read"}]}}`,
		`{"type":"user","message":{"content":[{"type":"text","text":"[Request interrupted by user for tool use]"}]}}`)
	writeRecs("midtool",
		`{"agentId":"midtool","type":"user","message":{"content":"Fix it"}}`,
		`{"type":"assistant","message":{"content":[{"type":"tool_use","id":"e1","name":"Edit"}]}}`,
		`{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"e1","content":"ok"}]}}`,
		hook)

	infos, err := listSubagents(parent, false)
	if err != nil {
		t.Fatal(err)
	}
	byId := map[string]wshrpc.SubagentFileInfo{}
	for _, in := range infos {
		byId[in.AgentId] = in
	}
	for id, want := range map[string]bool{"handback": true, "texthooks": true, "interrupted": true, "midtool": false} {
		if byId[id].Done != want {
			t.Errorf("%s: Done = %v, want %v", id, byId[id].Done, want)
		}
	}
}

// A background child cut off mid-tool, whose parent then wrote a <task-notification> ending it, has finished: the
// notification says how, whether it carries a tool-use-id or, like a resumed session's "didn't finish before the
// previous session ended" notice, only the child's id as its task id. It is read from the whole parent transcript
// (the 2026-11-25 orphan's spawn sat at line 821 of 5059). A child that wrote after its notification was resumed and
// is live again, and a notification quoted in an assistant turn ends nothing.
func TestSubagentEndedByParentNotification(t *testing.T) {
	dir := t.TempDir()
	parent := filepath.Join(dir, "sess.jsonl")
	subdir := filepath.Join(dir, "sess", "subagents")
	if err := os.MkdirAll(subdir, 0o755); err != nil {
		t.Fatal(err)
	}
	notice := func(typ, ts, body string) string {
		b, _ := json.Marshal(body)
		if typ == "queue-operation" {
			return `{"type":"queue-operation","operation":"enqueue","timestamp":"` + ts + `","content":` + string(b) + `}`
		}
		if typ == "assistant" {
			return `{"type":"assistant","timestamp":"` + ts + `","message":{"content":[{"type":"text","text":` + string(b) + `}]}}`
		}
		return `{"type":"user","timestamp":"` + ts + `","message":{"content":` + string(b) + `}}`
	}
	stopped := "<task-notification>\n<task-id>orphan</task-id>\n<status>stopped</status>\n" +
		"<summary>Background agent \"x\" didn't finish before the previous session ended</summary>\n</task-notification>"
	resumed := "<task-notification>\n<task-id>resumed</task-id>\n<status>stopped</status>\n</task-notification>"
	completed := "<task-notification>\n<task-id>finished</task-id>\n<tool-use-id>toolu_1</tool-use-id>\n" +
		"<status>completed</status>\n</task-notification>"
	quoted := "<task-notification>\n<task-id>quoted</task-id>\n<status>killed</status>\n</task-notification>"
	recs := []string{notice("queue-operation", "2026-11-24T18:37:26.000Z", stopped), notice("user", "2026-11-24T18:37:32.944Z", stopped)}
	for range 2500 {
		recs = append(recs, `{"type":"user","message":{"content":"padding"}}`)
	}
	recs = append(recs,
		notice("user", "2026-11-24T18:37:40.000Z", resumed),
		notice("user", "2026-11-24T19:00:00.000Z", completed),
		notice("assistant", "2026-11-24T19:00:00.000Z", quoted))
	if err := os.WriteFile(parent, []byte(strings.Join(recs, "\n")+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	midTool := func(id string, mtime time.Time) {
		path := filepath.Join(subdir, "agent-"+id+".jsonl")
		body := `{"agentId":"` + id + `","type":"user","message":{"content":"Task"}}` + "\n" +
			`{"type":"assistant","message":{"content":[{"type":"tool_use","id":"b1","name":"Bash"}]}}` + "\n" +
			`{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"b1","content":"ok"}]}}` + "\n"
		if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(path, mtime, mtime); err != nil {
			t.Fatal(err)
		}
	}
	at := func(s string) time.Time {
		tm, err := time.Parse(time.RFC3339, s)
		if err != nil {
			t.Fatal(err)
		}
		return tm
	}
	midTool("orphan", at("2026-11-24T18:36:59Z"))
	midTool("resumed", at("2026-11-24T18:45:00Z"))
	midTool("finished", at("2026-11-24T18:59:00Z"))
	midTool("quoted", at("2026-11-24T18:59:00Z"))
	midTool("live", at("2026-11-24T18:59:00Z"))

	read := func() map[string]wshrpc.SubagentFileInfo {
		infos, err := listSubagents(parent, false)
		if err != nil {
			t.Fatal(err)
		}
		byId := map[string]wshrpc.SubagentFileInfo{}
		for _, in := range infos {
			byId[in.AgentId] = in
		}
		return byId
	}
	byId := read()
	want := map[string]struct {
		done bool
		end  string
	}{
		"orphan":   {true, "stopped"},
		"resumed":  {false, ""},
		"finished": {true, "completed"},
		"quoted":   {false, ""},
		"live":     {false, ""},
	}
	for id, w := range want {
		if byId[id].Done != w.done || byId[id].EndStatus != w.end {
			t.Errorf("%s: Done = %v, EndStatus = %q; want %v, %q", id, byId[id].Done, byId[id].EndStatus, w.done, w.end)
		}
	}

	// a notification the parent appends later is read on the next listing
	f, err := os.OpenFile(parent, os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		t.Fatal(err)
	}
	_, err = f.WriteString(notice("user", "2026-11-24T19:10:00.000Z",
		"<task-notification>\n<task-id>live</task-id>\n<status>failed</status>\n</task-notification>") + "\n")
	f.Close()
	if err != nil {
		t.Fatal(err)
	}
	if got := read()["live"]; !got.Done || got.EndStatus != "failed" {
		t.Errorf("live after the appended notification: Done = %v, EndStatus = %q; want true, \"failed\"", got.Done, got.EndStatus)
	}
}

// A subagent's model is the one its latest assistant turn names; claude's "<synthetic>" stand-in turns (an
// interrupt, an API error) name none, and a child that has not answered yet has no model.
func TestSubagentModel(t *testing.T) {
	dir := t.TempDir()
	parent := filepath.Join(dir, "sess.jsonl")
	if err := os.WriteFile(parent, []byte(`{"type":"user"}`+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	subdir := filepath.Join(dir, "sess", "subagents")
	if err := os.MkdirAll(subdir, 0o755); err != nil {
		t.Fatal(err)
	}
	writeRecs := func(id string, recs ...string) {
		if err := os.WriteFile(filepath.Join(subdir, "agent-"+id+".jsonl"), []byte(strings.Join(recs, "\n")+"\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	writeRecs("answered",
		`{"agentId":"answered","type":"user","message":{"content":"Explore"}}`,
		`{"type":"assistant","message":{"model":"claude-haiku-4-5","content":[{"type":"tool_use","id":"r1","name":"Read"}]}}`,
		`{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"r1","content":"ok"}]}}`,
		`{"type":"assistant","message":{"model":"claude-opus-5-5","content":[{"type":"text","text":"result"}]}}`,
		`{"type":"attachment","attachment":{"type":"hook_success"}}`)
	writeRecs("synthetic",
		`{"agentId":"synthetic","type":"user","message":{"content":"Plan"}}`,
		`{"type":"assistant","message":{"model":"claude-sonnet-5-5","content":[{"type":"tool_use","id":"r1","name":"Read"}]}}`,
		`{"type":"assistant","message":{"model":"<synthetic>","content":[{"type":"text","text":"API Error"}]}}`)
	writeRecs("fresh",
		`{"agentId":"fresh","type":"user","message":{"content":"Fix it"}}`)

	infos, err := listSubagents(parent, false)
	if err != nil {
		t.Fatal(err)
	}
	byId := map[string]wshrpc.SubagentFileInfo{}
	for _, in := range infos {
		byId[in.AgentId] = in
	}
	for id, want := range map[string]string{"answered": "claude-opus-5-5", "synthetic": "claude-sonnet-5-5", "fresh": ""} {
		if byId[id].Model != want {
			t.Errorf("%s: Model = %q, want %q", id, byId[id].Model, want)
		}
	}
}

// boundedTranscript is a transcript that exercises the bounded readers' edges: a 2 MB line (past any
// block and bufio size), blank and whitespace-only lines, CRLF endings and an unterminated last line.
func boundedTranscript() string {
	var b strings.Builder
	for i := 0; i < 300; i++ {
		fmt.Fprintf(&b, "{\"n\":%d,\"pad\":\"%s\"}\n", i, strings.Repeat("x", i*37%900))
		switch i {
		case 7:
			b.WriteString("\n   \n")
		case 120:
			b.WriteString("{\"big\":\"" + strings.Repeat("y", 2<<20) + "\"}\n")
		case 200:
			b.WriteString("{\"crlf\":1}\r\n\r\n")
		}
	}
	b.WriteString("{\"partial\":true")
	return b.String()
}

// the bounded tail and head reads return exactly what the whole-file read does, sliced
func TestTranscriptBoundedReadsMatchWholeFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "t.jsonl")
	writeFile(t, path, boundedTranscript())
	all, _, partial, err := readTranscriptFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !partial {
		t.Fatal("the fixture must end in an unterminated line")
	}
	for _, n := range []int{1, 2, 3, 50, 99, 100, 101, 180, 181, 182, len(all) - 1, len(all), len(all) + 5} {
		tail, err := readTranscriptTail(path, n)
		if err != nil {
			t.Fatal(err)
		}
		want := all[max(0, len(all)-n):]
		if !reflect.DeepEqual(tail, want) {
			t.Fatalf("tail %d: got %d lines, want %d (first got %.40q, want %.40q)", n, len(tail), len(want), tail[0], want[0])
		}
		head, err := readTranscriptHead(path, n)
		if err != nil {
			t.Fatal(err)
		}
		if want := all[:min(n, len(all))]; !reflect.DeepEqual(head, want) {
			t.Fatalf("head %d: got %d lines, want %d", n, len(head), len(want))
		}
	}
	// the line-indexed read the RPC answers is the whole-file read and keeps its numbering
	rtn, err := readTranscriptSlice(path, 5, 0, false)
	if err != nil {
		t.Fatal(err)
	}
	if rtn.Total != len(all) || rtn.Start != len(all)-5 || !reflect.DeepEqual(rtn.Lines, all[len(all)-5:]) {
		t.Fatalf("slice read: start %d total %d, want %d and %d", rtn.Start, rtn.Total, len(all)-5, len(all))
	}
}

// a bounded read of a file that is not there, or an empty or directory path, errs as the whole-file read did,
// in the words the cockpit knows
func TestTranscriptBoundedReadsMissingFile(t *testing.T) {
	dir := t.TempDir()
	missing := filepath.Join(dir, "nope.jsonl")
	if _, err := readTranscriptTail(missing, 3); err == nil || !strings.HasPrefix(err.Error(), noTranscriptFile+" ") {
		t.Errorf("tail of a missing file: want %q..., got %v", noTranscriptFile, err)
	}
	if _, err := readTranscriptHead(missing, 3); err == nil || !strings.HasPrefix(err.Error(), noTranscriptFile+" ") {
		t.Errorf("head of a missing file: want %q..., got %v", noTranscriptFile, err)
	}
	for _, path := range []string{"", dir} {
		if _, err := readTranscriptTail(path, 3); err == nil {
			t.Errorf("tail of %q: want an error", path)
		}
		if _, err := readTranscriptHead(path, 3); err == nil {
			t.Errorf("head of %q: want an error", path)
		}
	}
	empty := filepath.Join(dir, "empty.jsonl")
	writeFile(t, empty, "")
	if tail, err := readTranscriptTail(empty, 3); err != nil || len(tail) != 0 {
		t.Errorf("tail of an empty file = %v, %v; want none", tail, err)
	}
	if head, err := readTranscriptHead(empty, 3); err != nil || len(head) != 0 {
		t.Errorf("head of an empty file = %v, %v; want none", head, err)
	}
}

// the tail read stops at a line boundary once it holds n lines, so it reads the tail, not the file
func TestReadTailReadsTheTail(t *testing.T) {
	path := filepath.Join(t.TempDir(), "t.jsonl")
	content := boundedTranscript()
	writeFile(t, path, content)
	f, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	size := int64(len(content))
	for _, n := range []int{1, 2, 50} {
		off, data, err := readTail(f, size, n)
		if err != nil {
			t.Fatal(err)
		}
		if off == 0 || content[off-1] != '\n' || string(data) != content[off:] {
			t.Fatalf("n=%d: off %d is not a line boundary holding the rest of the file", n, off)
		}
		// the last 50 lines are under 64 KB, so one or two blocks hold them
		if len(data) > 2*tailBlockSize {
			t.Errorf("n=%d: read %d bytes of a %d-byte file", n, len(data), size)
		}
	}
	if off, data, err := readTail(f, size, 100000); err != nil || off != 0 || string(data) != content {
		t.Errorf("more lines than the file: off %d, %d bytes, err %v; want the whole file", off, len(data), err)
	}
}

// a stream backlog with a line limit starts at the tail and then follows appends as before
func TestStreamTranscriptBacklogStartsAtTail(t *testing.T) {
	path := filepath.Join(t.TempDir(), "t.jsonl")
	writeFile(t, path, "a\nb\n\nc\n")
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	ch := make(chan wshrpc.RespOrErrorUnion[wshrpc.AgentTranscriptUpdate], 8)
	go func() { _ = streamTranscript(ctx, path, 2, ch) }()
	first := <-ch
	if !reflect.DeepEqual(first.Response.Lines, []string{"b", "c"}) {
		t.Fatalf("backlog = %v, want [b c]", first.Response.Lines)
	}
	appendFile(t, path, "d\n")
	select {
	case next := <-ch:
		if !reflect.DeepEqual(next.Response.Lines, []string{"d"}) {
			t.Fatalf("append = %v, want [d]", next.Response.Lines)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("no update after append")
	}
}

// an unfinished last line is held back from the backlog, so the tail offset must reach one line further back
// to still deliver tailLines complete lines, and the line arrives whole once its newline does. The lines are
// ~100 KB, longer than the tail read's first block: with short ones a block holds hundreds of lines and the
// stream trims them, so the off-by-one never shows. Here the first two blocks end one line short of the count.
func TestStreamTranscriptBacklogHoldsBackAnUnfinishedLine(t *testing.T) {
	pad := strings.Repeat("x", 100_000)
	line := func(n int) string { return fmt.Sprintf(`{"n":%d,"pad":"%s"}`, n, pad) }
	var b strings.Builder
	for i := 0; i < 12; i++ {
		b.WriteString(line(i) + "\n")
	}
	path := filepath.Join(t.TempDir(), "t.jsonl")
	writeFile(t, path, b.String()+`{"n":12`)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	ch := make(chan wshrpc.RespOrErrorUnion[wshrpc.AgentTranscriptUpdate], 8)
	go func() { _ = streamTranscript(ctx, path, 2, ch) }()
	select {
	case first := <-ch:
		if want := []string{line(10), line(11)}; !reflect.DeepEqual(first.Response.Lines, want) {
			t.Fatalf("backlog = %d lines, want the last two complete ones (n 10 and 11)", len(first.Response.Lines))
		}
	case <-time.After(5 * time.Second):
		t.Fatal("no backlog")
	}
	appendFile(t, path, "}\n")
	select {
	case next := <-ch:
		if !reflect.DeepEqual(next.Response.Lines, []string{`{"n":12}`}) {
			t.Fatalf("append = %.60q, want the finished line", next.Response.Lines)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("no update after the line's newline")
	}
}

// readTranscriptFile is the whole-file read readTranscriptSlice used before it streamed, kept as the reference the
// streamed read must match: all non-empty lines of the transcript at path, numbered from 0 by their position, with the
// byte offset past the last newline-terminated line and whether the last line has no newline yet (it is included in
// lines).
func readTranscriptFile(path string) (lines []string, end int64, partial bool, err error) {
	if _, err := statTranscript(path); err != nil {
		return nil, 0, false, err
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, 0, false, fmt.Errorf("read transcript: %w", err)
	}
	lines, rest := splitTranscriptData(data)
	end = int64(len(data) - len(rest))
	if strings.TrimSpace(rest) != "" {
		lines = append(lines, rest)
		partial = true
	}
	return lines, end, partial, nil
}

// sliceTranscriptLines is the reference window of the old readTranscriptSlice: the lines a read asks for and the file index of its first line:
//   - before > 0: the last maxLines lines of lines[:before], before clamped to len(lines);
//   - fromStart: the first maxLines lines;
//   - otherwise: the last maxLines lines.
//
// maxLines == 0 keeps the default size. A negative maxLines returns every line up to before (or the end) — the
// full-history read Pi alone requests, since its parent-linked active branch can't be reconstructed from a bounded
// tail — except for a head read, where it means the default as it always has.
func sliceTranscriptLines(lines []string, maxLines, before int, fromStart bool) ([]string, int) {
	if fromStart {
		if maxLines <= 0 {
			maxLines = defaultTranscriptTailLines
		}
		if len(lines) > maxLines {
			lines = lines[:maxLines]
		}
		return lines, 0
	}
	if before > 0 && before < len(lines) {
		lines = lines[:before]
	}
	if maxLines == 0 {
		maxLines = defaultTranscriptTailLines
	}
	start := 0
	if maxLines > 0 && len(lines) > maxLines {
		start = len(lines) - maxLines
	}
	return lines[start:], start
}

// wholeFileSlice is the old readTranscriptSlice, built from the two reference functions above.
func wholeFileSlice(path string, maxLines, before int, fromStart bool) (*wshrpc.CommandGetAgentTranscriptRtnData, error) {
	all, end, partial, err := readTranscriptFile(path)
	if err != nil {
		return nil, err
	}
	lines, start := sliceTranscriptLines(all, maxLines, before, fromStart)
	return &wshrpc.CommandGetAgentTranscriptRtnData{
		Lines: lines, Start: start, Total: len(all), End: end, Partial: partial && start+len(lines) == len(all),
	}, nil
}

// the streamed line-index read answers every window exactly as the whole-file read did
func TestTranscriptSliceStreamedMatchesWholeFile(t *testing.T) {
	dir := t.TempDir()
	fixtures := map[string]string{
		"bounded":          boundedTranscript(),
		"empty":            "",
		"blank lines only": "\n  \n\n",
		"terminated":       "a\n\nb\nc\n",
		"unterminated":     "a\nb\n{\"partial\":",
		"blank rest":       "a\nb\n   ",
		"crlf":             "a\r\n\r\nb\r\n",
		"one line":         "only",
	}
	for name, body := range fixtures {
		path := filepath.Join(dir, strings.ReplaceAll(name, " ", "-")+".jsonl")
		writeFile(t, path, body)
		all, _, _, err := readTranscriptFile(path)
		if err != nil {
			t.Fatal(err)
		}
		n := len(all)
		sizes := []int{-1, 0, 1, 2, 5, n - 1, n, n + 5}
		befores := []int{0, 1, 2, 5, n - 1, n, n + 3}
		for _, maxLines := range sizes {
			for _, before := range befores {
				for _, fromStart := range []bool{false, true} {
					if before < 0 {
						continue
					}
					got, err := readTranscriptSlice(path, maxLines, before, fromStart)
					if err != nil {
						t.Fatal(err)
					}
					want, _ := wholeFileSlice(path, maxLines, before, fromStart)
					if len(got.Lines) == 0 && len(want.Lines) == 0 {
						got.Lines, want.Lines = nil, nil
					}
					if !reflect.DeepEqual(got, want) {
						t.Fatalf("%s maxLines=%d before=%d fromStart=%v:\n got %+v\nwant %+v", name, maxLines, before, fromStart, got, want)
					}
				}
			}
		}
	}
}

// the request copies and every attachment but a queued command go out as their short top-level fields, one line each
func TestOutgoingLineSlimsRecordsNoReaderUses(t *testing.T) {
	big := strings.Repeat("x", 4000)
	for _, tc := range []struct{ name, in, want string }{
		{
			"request copy",
			`{"type":"api-request-blob","uuid":"u1","parentUuid":"u0","message":{"content":"` + big + `"}}`,
			`{"parentUuid":"u0","type":"api-request-blob","uuid":"u1"}`,
		},
		{
			"request shape",
			`{"type":"api-request-shape","timestamp":"2026-11-30T10:00:00Z","shape":"` + big + `"}`,
			`{"timestamp":"2026-11-30T10:00:00Z","type":"api-request-shape"}`,
		},
		{
			"prompt snapshot",
			`{"type":"attachment","uuid":"u2","attachment":{"type":"prompt_snapshot","text":"` + big + `"}}`,
			`{"attachment":{"type":"prompt_snapshot"},"type":"attachment","uuid":"u2"}`,
		},
		{
			"small attachment keeps only its type",
			`{"type":"attachment","uuid":"u3","attachment":{"type":"date","date":"2026-11-30"}}`,
			`{"attachment":{"type":"date"},"type":"attachment","uuid":"u3"}`,
		},
	} {
		if got := outgoingLine(tc.in); got != tc.want {
			t.Errorf("%s: %s", tc.name, got)
		}
	}
	for _, keep := range []string{
		`{"type":"attachment","uuid":"u4","attachment":{"type":"queued_command","commandMode":"prompt","prompt":"` + big + `"}}`,
		`{"type":"user","message":{"content":"the text \"type\":\"api-request-blob\" said in a prompt"}}`,
		`{"type":"assistant","message":{"content":[{"type":"text","text":"\"type\":\"attachment\""}]}}`,
		`not json "type":"attachment"`,
	} {
		if got := outgoingLine(keep); got != keep {
			t.Errorf("changed a line it should keep: %s", got)
		}
	}
}

// every read a transcript goes out through drops a tool result's screenshot and keeps a prompt's pasted image, which
// Chat draws
func TestTranscriptReadsDropToolResultImages(t *testing.T) {
	prompt := `{"type":"user","message":{"content":[{"type":"text","text":"look"},{"type":"image","source":{"type":"base64","media_type":"image/png","data":"UFJPTVBU"}}]}}`
	shot := `{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":[{"type":"image","source":{"type":"base64","data":"U0hPVA==","media_type":"image/png"}}]}]},"toolUseResult":{"type":"image","file":{"base64":"U0hPVA==","type":"image/png"}}}`
	stripped := `{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":[{"type":"image","source":{"type":"base64","data":"","media_type":"image/png"}}]}]},"toolUseResult":{"type":"image","file":{"base64":"","type":"image/png"}}}`
	path := filepath.Join(t.TempDir(), "t.jsonl")
	writeFile(t, path, prompt+"\n"+shot+"\n")
	want := []string{prompt, stripped}

	slice := readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{Path: path})
	if !reflect.DeepEqual(slice.Lines, want) {
		t.Errorf("tail read: %q", slice.Lines)
	}
	head := readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{Path: path, FromStart: true})
	if !reflect.DeepEqual(head.Lines, want) {
		t.Errorf("head read: %q", head.Lines)
	}
	if tail, err := readTranscriptTail(path, 2); err != nil || !reflect.DeepEqual(tail, want) {
		t.Errorf("bounded tail: %q %v", tail, err)
	}
	from := readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{Path: path, FromByte: int64(len(prompt) + 1)})
	if !reflect.DeepEqual(from.Lines, want[1:]) {
		t.Errorf("append read: %q", from.Lines)
	}
	streamed, _ := splitTranscriptLines([]byte(prompt+"\n"+shot+"\n"), 0)
	if got := []string{streamed[0].text, streamed[1].text}; !reflect.DeepEqual(got, want) {
		t.Errorf("stream: %q", got)
	}
}

func TestTranscriptReadName(t *testing.T) {
	cases := []struct {
		data  wshrpc.CommandGetAgentTranscriptData
		again bool
		want  string
	}{
		{wshrpc.CommandGetAgentTranscriptData{MaxLines: 2000, TasksDir: true}, false, "tail 2000 tasksdir"},
		{wshrpc.CommandGetAgentTranscriptData{MaxLines: 2000}, true, "tail 2000 again"},
		{wshrpc.CommandGetAgentTranscriptData{MaxLines: -1}, false, "whole"},
		{wshrpc.CommandGetAgentTranscriptData{}, false, "tail default"},
		{wshrpc.CommandGetAgentTranscriptData{FromByte: 10, TasksDir: true}, false, "append tasksdir"},
		{wshrpc.CommandGetAgentTranscriptData{MaxLines: 2000, TasksDir: true, Brief: true}, true, "tail 2000 tasksdir brief again"},
		{wshrpc.CommandGetAgentTranscriptData{MaxLines: 2000, Before: 40}, false, "earlier"},
		{wshrpc.CommandGetAgentTranscriptData{MaxLines: 5, FromStart: true}, false, "head 5"},
	}
	for _, c := range cases {
		if got := transcriptReadName(c.data, c.again); got != c.want {
			t.Errorf("transcriptReadName(%+v, %v) = %q, want %q", c.data, c.again, got, c.want)
		}
	}
}

func TestBriefLine(t *testing.T) {
	long := strings.Repeat("x", 3*briefStringMax)
	prompt := strings.Repeat("do the thing ", 400)
	command := "cat <<'EOF'\n" + strings.Repeat("y", 2*briefStringMax) + "\nEOF"
	rec := map[string]any{
		"type":      "assistant",
		"timestamp": "2026-12-02T01:02:03.000Z",
		"cwd":       "/somewhere",
		"message": map[string]any{"model": "m", "usage": map[string]any{"input_tokens": 5}, "content": []any{
			map[string]any{"type": "thinking", "thinking": long, "signature": long},
			map[string]any{"type": "text", "text": long},
			map[string]any{"type": "tool_use", "id": "toolu_1", "name": "Agent",
				"input": map[string]any{"subagent_type": "Explore", "prompt": prompt, "model": "haiku"}},
			map[string]any{"type": "tool_use", "id": "toolu_2", "name": "Bash",
				"input": map[string]any{"command": command, "description": "build", "run_in_background": true, "timeout": 5}},
			map[string]any{"type": "tool_use", "id": "toolu_3", "name": "Edit",
				"input": map[string]any{"file_path": "/a", "old_string": long, "new_string": long}},
			map[string]any{"type": "tool_result", "tool_use_id": "toolu_2", "is_error": false,
				"content": []any{map[string]any{"type": "text", "text": "Command running in background with ID: b1. Output is being written to: /t/b1.output. " + long}}},
			map[string]any{"type": "tool_result", "tool_use_id": "toolu_4", "content": "é" + strings.Repeat("é", briefStringMax)},
		}},
		"toolUseResult": map[string]any{"backgroundTaskId": "b1", "isAsync": true, "timeoutMs": 60000, "stdout": long},
	}
	raw, err := json.Marshal(rec)
	if err != nil {
		t.Fatal(err)
	}
	ln := string(raw)
	got := briefLine(ln)
	if len(got) > len(ln)/3 {
		t.Fatalf("brief line %d bytes of %d", len(got), len(ln))
	}
	var back struct {
		Type          string         `json:"type"`
		Timestamp     string         `json:"timestamp"`
		Cwd           *string        `json:"cwd"`
		ToolUseResult map[string]any `json:"toolUseResult"`
		Message       struct {
			Model   *string          `json:"model"`
			Content []map[string]any `json:"content"`
		} `json:"message"`
	}
	if err := json.Unmarshal([]byte(got), &back); err != nil {
		t.Fatalf("brief line does not parse: %v", err)
	}
	if back.Type != "assistant" || back.Timestamp != "2026-12-02T01:02:03.000Z" || back.Cwd != nil || back.Message.Model != nil {
		t.Errorf("record fields: %+v", back)
	}
	c := back.Message.Content
	if len(c) != 5 {
		t.Fatalf("want the 3 tool_use and 2 tool_result blocks, got %d: %v", len(c), c)
	}
	spawn := c[0]["input"].(map[string]any)
	if c[0]["id"] != "toolu_1" || c[0]["name"] != "Agent" || spawn["prompt"] != prompt || spawn["subagent_type"] != "Explore" || spawn["model"] != nil {
		t.Errorf("spawn: %v", c[0])
	}
	shell := c[1]["input"].(map[string]any)
	if shell["command"] != command || shell["description"] != "build" || shell["run_in_background"] != true || shell["timeout"] != nil {
		t.Errorf("shell call: %v", c[1])
	}
	if c[2]["name"] != "Edit" || len(c[2]["input"].(map[string]any)) != 0 {
		t.Errorf("edit call keeps its input: %v", c[2])
	}
	res := c[3]["content"].(string)
	if c[3]["tool_use_id"] != "toolu_2" || c[3]["is_error"] != false || len(res) != briefStringMax ||
		!strings.HasPrefix(res, "Command running in background with ID: b1. Output is being written to: /t/b1.output.") {
		t.Errorf("tool result: id %v, %d bytes", c[3]["tool_use_id"], len(res))
	}
	if r := c[4]["content"].(string); !utf8.ValidString(r) || len(r) > briefStringMax {
		t.Errorf("cut left a broken rune or too much: %d bytes", len(r))
	}
	tur := back.ToolUseResult
	if tur["backgroundTaskId"] != "b1" || tur["isAsync"] != true || tur["timeoutMs"] != float64(60000) || tur["stdout"] != nil {
		t.Errorf("toolUseResult: %v", tur)
	}
}

func TestBriefLinePassesWhole(t *testing.T) {
	long := strings.Repeat("z", 3*briefStringMax)
	for name, ln := range map[string]string{
		"notification": `{"type":"user","message":{"content":"<task-notification><tool-use-id>t</tool-use-id></task-notification>` + long + `"}}`,
		"queued":       `{"type":"queue-operation","content":"<task-notification><task-id>b1</task-id><event>` + long + `</event></task-notification>"}`,
		"boundary":     `{"type":"system","subtype":"compact_boundary","x":"` + long + `"}`,
		"summary":      `{"type":"user","isCompactSummary":true,"message":{"content":"` + long + `"}}`,
		"pi":           `{"type":"compaction","summary":"` + long + `"}`,
		"not json":     long,
		"short":        `{"type":"user"}`,
	} {
		if got := briefLine(ln); got != ln {
			t.Errorf("%s: changed to %q", name, got)
		}
	}
}

func TestReadAgentTranscriptBrief(t *testing.T) {
	path := filepath.Join(t.TempDir(), "s.jsonl")
	long := `{"type":"assistant","message":{"content":[{"type":"text","text":"` + strings.Repeat("w", 3*briefStringMax) + `"}]}}`
	if err := os.WriteFile(path, []byte(long+"\n"+long+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	whole := readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{Path: path, MaxLines: 10})
	brief := readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{Path: path, MaxLines: 10, Brief: true})
	if len(brief.Lines) != 2 || whole.Lines[0] != long || brief.Lines[0] != `{"type":"assistant"}` {
		t.Errorf("tail: whole %d bytes, brief %q", len(whole.Lines[0]), brief.Lines)
	}
	if brief.End != whole.End || brief.Total != whole.Total || brief.Start != whole.Start {
		t.Errorf("brief moved the window: %+v vs %+v", brief, whole)
	}
	appended := readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{Path: path, FromByte: int64(len(long) + 1), Brief: true})
	if len(appended.Lines) != 1 || appended.Lines[0] != `{"type":"assistant"}` {
		t.Errorf("append: %q", appended.Lines)
	}
}

func TestBriefResultTextKeepsAMarkPastTheStart(t *testing.T) {
	notice := "Command did not complete within its 120s timeout and was moved to the background (ID: b2). " +
		"Output is being written to: C:\tmp\tasks\b2.output. You will be notified when it completes."
	quote := func(s string) json.RawMessage {
		b, _ := json.Marshal(s)
		return b
	}
	far := strings.Repeat("o", 3*briefStringMax) + "\n" + notice
	got := briefResultText(quote(far))
	if !strings.HasPrefix(got, strings.Repeat("o", briefStringMax)) || !strings.HasSuffix(got, "\n"+notice[strings.Index(notice, "Output"):]) {
		t.Errorf("far mark: %q", got[max(0, len(got)-200):])
	}
	near := strings.Repeat("o", briefStringMax-300) + notice + strings.Repeat("p", 2*briefStringMax)
	got = briefResultText(quote(near))
	if !strings.HasPrefix(got, near[:briefStringMax-300]+notice) || strings.Count(got, "Output is being written to") != 1 {
		t.Errorf("near mark not kept whole: %d bytes", len(got))
	}
	none := strings.Repeat("q", 3*briefStringMax)
	if got = briefResultText(quote(none)); got != none[:briefStringMax] {
		t.Errorf("no mark: %d bytes", len(got))
	}
}

func TestReadAgentTranscriptBeforeTurns(t *testing.T) {
	prompt := func(s string) string { return `{"type":"user","message":{"content":"` + s + `"}}` }
	result := `{"type":"user","message":{"content":[{"type":"tool_result","content":"ok"}]}}`
	reply := `{"type":"assistant","message":{"content":[{"type":"text","text":"done"}]}}`
	// 0 p1, 1 reply, 2 p2, 3 reply, 4 result, 5 reply, 6 p3, 7 reply, 8 p4, 9 reply
	lines := []string{prompt("p1"), reply, prompt("p2"), reply, result, reply, prompt("p3"), reply, prompt("p4"), reply}
	path := filepath.Join(t.TempDir(), "s.jsonl")
	if err := os.WriteFile(path, []byte(strings.Join(lines, "\n")+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	read := func(before, turns, maxLines int, runtime string) *wshrpc.CommandGetAgentTranscriptRtnData {
		return readAgentTranscriptOK(t, wshrpc.CommandGetAgentTranscriptData{
			Path: path, Before: before, BeforeTurns: turns, MaxLines: maxLines, Runtime: runtime,
		})
	}
	// the two turns before line 8 start at p2 (line 2); a tool result is no prompt
	if rtn := read(8, 2, 100, "claude"); rtn.Start != 2 || len(rtn.Lines) != 6 || rtn.Lines[0] != prompt("p2") || rtn.Total != 10 {
		t.Errorf("two turns: start %d, %d lines, total %d", rtn.Start, len(rtn.Lines), rtn.Total)
	}
	// fewer turns left than asked: the window reaches the file's start
	if rtn := read(8, 5, 100, "claude"); rtn.Start != 0 || len(rtn.Lines) != 8 {
		t.Errorf("past the start: start %d, %d lines", rtn.Start, len(rtn.Lines))
	}
	// MaxLines still bounds it
	if rtn := read(8, 2, 3, "claude"); rtn.Start != 5 || len(rtn.Lines) != 3 {
		t.Errorf("capped: start %d, %d lines", rtn.Start, len(rtn.Lines))
	}
	// a runtime whose prompts are not known reads MaxLines lines
	if rtn := read(8, 2, 3, "codex"); rtn.Start != 5 || len(rtn.Lines) != 3 {
		t.Errorf("other runtime: start %d, %d lines", rtn.Start, len(rtn.Lines))
	}
	if rtn := read(8, 1, 100, ""); rtn.Start != 0 {
		t.Errorf("no runtime: start %d, want the MaxLines read", rtn.Start)
	}
}

// A tail or earlier read keeps the raw text of its sliding window and formats (outgoingLine) only the lines it returns:
// formatting every line it passed was 4 GB of the 7.3 GB tail reads allocated, almost all of it on lines the window then
// dropped. The lines, start, total and end are the same as when every line was formatted.
func TestReadTranscriptTurnsFormatsOnlyReturnedLines(t *testing.T) {
	const total, maxLines = 2000, 50
	// a prompt, except every fourth line, a tool result with a screenshot (outgoingLine empties its base64)
	raw := make([]string, total)
	for i := range raw {
		if i%4 == 3 {
			raw[i] = fmt.Sprintf(`{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t%d","content":[{"type":"image","source":{"type":"base64","data":"U0hPVA==","media_type":"image/png"}}]}]}}`, i)
		} else {
			raw[i] = fmt.Sprintf(`{"type":"user","message":{"content":"p%d"}}`, i)
		}
	}
	path := filepath.Join(t.TempDir(), "s.jsonl")
	content := strings.Join(raw, "\n") + "\n"
	writeFile(t, path, content)

	formatted := 0
	orig := formatOutgoing
	formatOutgoing = func(ln string) string {
		formatted++
		return outgoingLine(ln)
	}
	t.Cleanup(func() { formatOutgoing = orig })

	check := func(name string, data wshrpc.CommandGetAgentTranscriptData, start, count int) {
		t.Helper()
		data.Path = path
		formatted = 0
		rtn := readAgentTranscriptOK(t, data)
		if rtn.Start != start || len(rtn.Lines) != count || rtn.Total != total || rtn.End != int64(len(content)) || rtn.Partial {
			t.Fatalf("%s: start %d, %d lines, total %d, end %d, partial %v; want start %d, %d lines, total %d, end %d",
				name, rtn.Start, len(rtn.Lines), rtn.Total, rtn.End, rtn.Partial, start, count, total, len(content))
		}
		changed := 0
		for i, ln := range rtn.Lines {
			if want := outgoingLine(raw[start+i]); ln != want {
				t.Fatalf("%s: line %d is %q, want %q", name, start+i, ln, want)
			}
			if ln != raw[start+i] {
				changed++
			}
		}
		if count >= 4 && changed == 0 {
			t.Errorf("%s: no returned line was formatted, so the comparison shows nothing", name)
		}
		if formatted > len(rtn.Lines) {
			t.Errorf("%s: formatted %d lines to return %d", name, formatted, len(rtn.Lines))
		}
	}

	check("tail", wshrpc.CommandGetAgentTranscriptData{MaxLines: maxLines}, total-maxLines, maxLines)
	check("before", wshrpc.CommandGetAgentTranscriptData{MaxLines: maxLines, Before: 1000}, 1000-maxLines, maxLines)
	check("fromstart", wshrpc.CommandGetAgentTranscriptData{MaxLines: maxLines, FromStart: true}, 0, maxLines)
	// the three turns before line 1000 start at line 996 (997 and 998 are prompts, 999 a tool result)
	check("beforeturns", wshrpc.CommandGetAgentTranscriptData{MaxLines: maxLines, Before: 1000, BeforeTurns: 3, Runtime: "claude"}, 996, 4)
	// every line, as Pi's full-history read asks: all of them are returned, so all are formatted
	check("whole", wshrpc.CommandGetAgentTranscriptData{MaxLines: -1}, 0, total)
}
