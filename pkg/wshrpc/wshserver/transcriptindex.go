// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"bufio"
	"bytes"
	"container/list"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
	"sync"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// A line-indexed transcript read (readTranscriptTurns) numbers the file's non-empty lines from 0 and needs the start of
// the window it answers. It used to read the whole file line by line each time to find it, allocating every line's
// text: transcripts reach tens of MB and the cockpit reads each live one several times at launch (92 of the 133 reads of
// the 2026-12-09 22:49 launch were a file the window had already read). This index keeps, per path, where each non-empty
// line starts, so a read costs the bytes appended since the last one plus the window's own lines.
//
// The index assumes no more than the append read (readTranscriptFrom) does: a transcript only grows, and a file shorter
// than what was indexed was replaced or truncated. It adds two checks, so a file replaced by another, or rewritten in
// place with a different tail, is indexed again from 0 instead of answered from a stale index.

// transcriptIndexMaxFiles bounds how many transcripts' indexes are kept; the least recently read goes first, and an
// evicted file's index only costs a rebuild on its next read, never a stale answer. Sized by what a launch reads: the
// 12 launches in the installed app's waveapp.log on 2026-12-08 and 12-09 each read 28 to 41 distinct transcripts through
// this path (the launch ledger's non-"again" tail reads), 33 to 54 at most counting the head and earlier reads as files no
// tail read touched. 128 is 2.4 times the largest.
const transcriptIndexMaxFiles = 128

// transcriptFingerprintLen is how many bytes before the indexed offset an index keeps to tell the file it indexed from
// one rewritten in place.
const transcriptFingerprintLen = 64

// transcriptScanBlock is how much of a file one step of an index scan reads.
const transcriptScanBlock = 256 * 1024

// transcriptReaderAt is how a read reaches a file's bytes; a test swaps it for a reader that counts them.
var transcriptReaderAt = func(f *os.File) io.ReaderAt { return f }

// errTranscriptMoved is a read that found the file not as its index said: it shrank or was rewritten under the read.
var errTranscriptMoved = errors.New("transcript changed while it was read")

// transcriptIndexes is the index of every transcript readTranscriptTurns has read lately.
var transcriptIndexes = newTranscriptIndexCache(transcriptIndexMaxFiles)

// transcriptView is one read's view of an index: the lines of the file as it was when the read took it.
type transcriptView struct {
	starts  []int64 // start offset of each newline-terminated non-empty line; never written below its length
	indexed int64   // the offset past the last newline
	size    int64   // the file's size for this read; what follows indexed is the unterminated last line, if any
}

// transcriptIndex is the line index of one file.
type transcriptIndex struct {
	path  string
	elem  *list.Element
	users int // reads holding it, guarded by the cache's mu: an index in use is not evicted

	mu          sync.Mutex // one read at a time extends the index, so concurrent reads never index the same bytes twice
	info        os.FileInfo
	starts      []int64
	indexed     int64
	fingerprint []byte
}

// transcriptIndexCache keeps up to max indexes, the most recently read first.
type transcriptIndexCache struct {
	mu    sync.Mutex
	max   int
	byKey map[string]*transcriptIndex
	order *list.List // of *transcriptIndex
}

func newTranscriptIndexCache(max int) *transcriptIndexCache {
	return &transcriptIndexCache{max: max, byKey: map[string]*transcriptIndex{}, order: list.New()}
}

// acquire is the index of path for one read, made empty when there is none. Pair it with release.
func (c *transcriptIndexCache) acquire(path string) *transcriptIndex {
	c.mu.Lock()
	defer c.mu.Unlock()
	x := c.byKey[path]
	if x == nil {
		x = &transcriptIndex{path: path}
		x.elem = c.order.PushFront(x)
		c.byKey[path] = x
	} else {
		c.order.MoveToFront(x.elem)
	}
	x.users++
	c.evictLocked()
	return x
}

func (c *transcriptIndexCache) release(x *transcriptIndex) {
	c.mu.Lock()
	defer c.mu.Unlock()
	x.users--
	c.evictLocked()
}

// forget drops the index of a file that is gone, unless a read holds it.
func (c *transcriptIndexCache) forget(path string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if x := c.byKey[path]; x != nil && x.users == 0 {
		c.order.Remove(x.elem)
		delete(c.byKey, path)
	}
}

// evictLocked drops the least recently read indexes past max that no read holds, so a read in flight and one that
// starts on the same path always share one index.
func (c *transcriptIndexCache) evictLocked() {
	for el := c.order.Back(); el != nil && c.order.Len() > c.max; {
		prev := el.Prev()
		if x := el.Value.(*transcriptIndex); x.users == 0 {
			c.order.Remove(el)
			delete(c.byKey, x.path)
		}
		el = prev
	}
}

// len is how many indexes the cache holds.
func (c *transcriptIndexCache) len() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.order.Len()
}

// invalidate empties the index, so the next sync indexes the file from 0.
func (x *transcriptIndex) invalidate() {
	x.mu.Lock()
	defer x.mu.Unlock()
	x.info, x.starts, x.indexed, x.fingerprint = nil, nil, 0, nil
}

// sync brings the index up to the end of f as it is now and returns the view the read answers from. The file's identity
// and size come from the open handle (on Windows os.Stat reads the file id lazily). The index is extended from where it
// stopped only when it is the same file, at least as long as it was, and the bytes just before the indexed offset are the
// ones it saw; any other file is indexed from 0. It takes the stat under the lock, so a read that waited for another's
// extension sees that size or a later one and never mistakes the longer index for a truncation.
func (x *transcriptIndex) sync(f *os.File, ra io.ReaderAt) (transcriptView, error) {
	x.mu.Lock()
	defer x.mu.Unlock()
	info, err := f.Stat()
	if err != nil {
		return transcriptView{}, fmt.Errorf("stat transcript: %w", err)
	}
	size := info.Size()
	if !x.extendable(info, size, ra) {
		x.info, x.starts, x.indexed, x.fingerprint = info, nil, 0, nil
	}
	if size > x.indexed {
		starts, indexed, err := scanTranscriptLines(ra, x.indexed, size, x.starts)
		if err != nil {
			return transcriptView{}, err
		}
		if indexed != x.indexed {
			// the bytes just before the new offset, which the next read checks before it extends from there
			fingerprint := make([]byte, min(int64(transcriptFingerprintLen), indexed))
			if err := readTranscriptAt(ra, fingerprint, indexed-int64(len(fingerprint))); err != nil {
				return transcriptView{}, err
			}
			x.fingerprint = fingerprint
		}
		x.starts, x.indexed = starts, indexed
	}
	return transcriptView{starts: x.starts, indexed: x.indexed, size: size}, nil
}

// extendable reports whether the index describes the first x.indexed bytes of the file info names, now size long.
func (x *transcriptIndex) extendable(info os.FileInfo, size int64, ra io.ReaderAt) bool {
	if x.info == nil || !os.SameFile(x.info, info) || size < x.indexed {
		return false
	}
	if len(x.fingerprint) == 0 {
		return true
	}
	got := make([]byte, len(x.fingerprint))
	return readTranscriptAt(ra, got, x.indexed-int64(len(got))) == nil && bytes.Equal(got, x.fingerprint)
}

// readTranscriptAt fills buf from offset off; a file that ends before it did (it shrank under the read) is
// errTranscriptMoved.
func readTranscriptAt(ra io.ReaderAt, buf []byte, off int64) error {
	_, err := ra.ReadAt(buf, off)
	switch {
	case err == nil:
		return nil
	case errors.Is(err, io.EOF), errors.Is(err, io.ErrUnexpectedEOF):
		return errTranscriptMoved
	}
	return fmt.Errorf("read transcript: %w", err)
}

// what a line's bytes have told so far, while scanning it
const (
	lineBlank      = iota // only ASCII white space, or nothing yet
	lineText              // a byte that is no white space: the line is not blank
	lineMaybeBlank        // a byte of a multi-byte rune, which may be a Unicode space: decided from the whole line
)

// scanTranscriptLines appends to starts the start offset of each newline-terminated non-empty line in [from, size) of
// the file behind ra, from a line boundary from, and returns it with the offset past the last newline. A line is non-empty
// as the whole-file read counted it: strings.TrimSpace of its text is not "". The bytes after the last newline, the
// unterminated last line, are not indexed. starts is only appended to: a caller that errs keeps the slice it passed.
func scanTranscriptLines(ra io.ReaderAt, from, size int64, starts []int64) ([]int64, int64, error) {
	buf := make([]byte, min(int64(transcriptScanBlock), size-from))
	lineStart := from
	state := lineBlank
	for off := from; off < size; {
		n := int(min(int64(len(buf)), size-off))
		if err := readTranscriptAt(ra, buf[:n], off); err != nil {
			return nil, 0, err
		}
		chunk := buf[:n]
		for i := 0; i < n; {
			if state == lineBlank {
				switch c := chunk[i]; {
				case c == '\n':
					lineStart = off + int64(i) + 1
					i++
					continue
				case c == ' ' || c == '\t' || c == '\r' || c == '\v' || c == '\f':
					i++
					continue
				case c < utf8.RuneSelf:
					state = lineText
				default:
					state = lineMaybeBlank
				}
			}
			nl := bytes.IndexByte(chunk[i:], '\n')
			if nl < 0 {
				break // the line goes on in the next block
			}
			end := off + int64(i+nl)
			keep := state == lineText
			if state == lineMaybeBlank {
				line := make([]byte, end-lineStart)
				if err := readTranscriptAt(ra, line, lineStart); err != nil {
					return nil, 0, err
				}
				keep = len(bytes.TrimSpace(line)) > 0
			}
			if keep {
				starts = append(starts, lineStart)
			}
			lineStart = end + 1
			state = lineBlank
			i += nl + 1
		}
		off += int64(n)
	}
	return starts, lineStart, nil
}

// readTranscriptWindow returns the text of lines [a, b) of the view, numbered from 0 over its non-empty lines, an
// unterminated last line (rest, whose text is non-empty) being line len(l.starts). Only the byte range of those lines is
// read. A range that does not hold the lines the index counted means the file changed under the read.
func readTranscriptWindow(ra io.ReaderAt, l transcriptView, rest []byte, a, b int) ([]string, error) {
	n := len(l.starts)
	end := min(b, n)
	var out []string
	if a < end {
		from, to := l.starts[a], l.indexed
		if end < n {
			to = l.starts[end]
		}
		// a Reader, not a Scanner: a transcript line can run to MBs, past any Scanner buffer
		r := bufio.NewReaderSize(io.NewSectionReader(ra, from, to-from), tailBlockSize)
		out = make([]string, 0, end-a)
		for {
			ln, err := r.ReadString('\n')
			if text, terminated := strings.CutSuffix(ln, "\n"); terminated {
				if strings.TrimSpace(text) != "" {
					out = append(out, text)
				}
			} else if ln != "" {
				return nil, errTranscriptMoved // the range ended inside a line
			}
			if err == io.EOF {
				break
			}
			if err != nil {
				return nil, fmt.Errorf("read transcript: %w", err)
			}
		}
		if len(out) != end-a {
			return nil, errTranscriptMoved
		}
	}
	if b > n {
		out = append(out, string(rest))
	}
	return out, nil
}

// turnWindow is the window of a tail or earlier read that asks for turns: lines, the last of the lines it reads, are
// kept in a sliding window of at most maxLines (any number when maxLines < 0), which also starts no earlier than the
// turns-th last line startsTurn picks once it holds more than turns of them. It is the loop the whole-file read ran over
// every line of the file; only the window it ends with, and so the last lines, matter. The window's start depends on the
// starts within the last 2*maxLines lines before the read's end, so a read passes no more than that.
func turnWindow(lines []string, maxLines, turns int, startsTurn func(string) bool) []string {
	var window []string
	var starts []int // where in window the turns it holds start, oldest first
	for _, text := range lines {
		window = append(window, text)
		drop := 0
		if maxLines > 0 && len(window) > maxLines {
			drop = 1
		}
		if startsTurn(text) {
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
	return window
}

// readTranscriptTurns is readTranscriptSlice whose window, when turns > 0 and startsTurn is given (a tail or earlier
// read), also starts no earlier than the turns-th last line startsTurn picks, so it holds that many turns at most:
// fewer when they run past maxLines lines or the file starts first.
func readTranscriptTurns(path string, maxLines, before int, fromStart bool, turns int, startsTurn func(string) bool) (*wshrpc.CommandGetAgentTranscriptRtnData, error) {
	return transcriptIndexes.readTurns(path, maxLines, before, fromStart, turns, startsTurn)
}

// readTurns is readTranscriptTurns answered from the cache's index of path.
func (c *transcriptIndexCache) readTurns(path string, maxLines, before int, fromStart bool, turns int, startsTurn func(string) bool) (*wshrpc.CommandGetAgentTranscriptRtnData, error) {
	f, _, err := openTranscript(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			c.forget(path)
		}
		return nil, err
	}
	defer f.Close()
	if maxLines == 0 || (fromStart && maxLines < 0) {
		maxLines = defaultTranscriptTailLines
	}
	x := c.acquire(path)
	defer c.release(x)
	ra := transcriptReaderAt(f)
	for attempt := 0; ; attempt++ {
		rtn, err := readIndexedWindow(x, f, ra, maxLines, before, fromStart, turns, startsTurn)
		if errors.Is(err, errTranscriptMoved) && attempt == 0 {
			// the file moved under the read: index it afresh and read once more
			x.invalidate()
			continue
		}
		return rtn, err
	}
}

// readIndexedWindow answers a line-indexed read from x, synced to f. maxLines is as readTranscriptSlice documents it,
// after the default for 0 is applied.
func readIndexedWindow(x *transcriptIndex, f *os.File, ra io.ReaderAt, maxLines, before int, fromStart bool, turns int, startsTurn func(string) bool) (*wshrpc.CommandGetAgentTranscriptRtnData, error) {
	l, err := x.sync(f, ra)
	if err != nil {
		return nil, err
	}
	// the unterminated last line is never indexed: read it afresh
	var rest []byte
	if l.size > l.indexed {
		rest = make([]byte, l.size-l.indexed)
		if err := readTranscriptAt(ra, rest, l.indexed); err != nil {
			return nil, err
		}
		if bytes.IndexByte(rest, '\n') >= 0 {
			return nil, errTranscriptMoved
		}
	}
	partial := len(bytes.TrimSpace(rest)) > 0
	if !partial {
		rest = nil
	}
	total := len(l.starts)
	if partial {
		total++
	}

	var window []string
	start := 0
	if fromStart {
		window, err = readTranscriptWindow(ra, l, rest, 0, min(maxLines, total))
	} else {
		upTo := total // the lines the window is taken from: those before before
		if before > 0 && before < total {
			upTo = before
		}
		from := 0
		if maxLines > 0 {
			from = max(0, upTo-maxLines)
		}
		if turns > 0 && startsTurn != nil {
			from = max(0, from-max(maxLines, 0)) // see turnWindow
			var lines []string
			if lines, err = readTranscriptWindow(ra, l, rest, from, upTo); err == nil {
				window = turnWindow(lines, maxLines, turns, startsTurn)
			}
		} else {
			window, err = readTranscriptWindow(ra, l, rest, from, upTo)
		}
		start = upTo - len(window)
	}
	if err != nil {
		return nil, err
	}
	// the window holds raw lines, so only the ones it returns are formatted, each once
	for i, ln := range window {
		window[i] = formatOutgoing(ln)
	}
	return &wshrpc.CommandGetAgentTranscriptRtnData{
		Lines:   window,
		Start:   start,
		Total:   total,
		End:     l.indexed,
		Partial: partial && start+len(window) == total,
	}, nil
}
