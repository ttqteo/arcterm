// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// What a listing says about each subagent child (done, stopped, its model, the call it waits on, how many tools it
// used) is read from its transcript, which reaches 65 MB because api-request-blob records replay whole requests. One
// fold over its user and assistant records reads it, from two starting points:
//   - a tail entry, which every listed child gets: the fold runs over the last subagentTailLines records. The entry
//     keeps the file's size and mtime, so a child that did not change (every finished one) costs a stat and no read;
//   - a counted entry, which a listing that asks for counts gets: the fold runs from byte 0, and from then on over
//     only what was appended since the last listing. It also holds the ids of the calls it has seen, for ToolCount.
//
// Entries live in a module-level map under a mutex for wavesrv's life, as parentEndsCache does, and a sweep evicts them.

// subagentTailLines is how far back a tail entry reads: past the hook attachments claude appends after a child's last
// message, to the tool_use a final tool_result answers.
const subagentTailLines = 40

const (
	subagentScanBufSize = 64 * 1024
	subagentSweepEvery  = time.Minute
	subagentIdleDrop    = 30 * time.Minute // an entry no listing touched this long is dropped
	subagentCountsKeep  = 10 * time.Minute // a counted entry not asked for counts this long goes back to a tail entry
	subagentInputMax    = 300              // runes of each key a current call's input keeps
)

// handbackTool is the tool a background subagent delivers its report with; its result ends the child. It is
// bookkeeping, not one of the child's calls.
const handbackTool = "SubagentHandback"

// userInterruptMarker starts the text Claude Code writes as a user record when the user stops a turn.
const userInterruptMarker = "[Request interrupted by user"

// subagentInputKeys are the keys of a call's input that step naming reads (chatsteps.ts); a running Write must not
// ship its file body on every poll.
var subagentInputKeys = []string{"file_path", "notebook_path", "path", "pattern", "glob", "url", "query", "command",
	"description", "skill", "subagent_type"}

// subagentFactsClock is the time the cache reads; tests set it.
var subagentFactsClock = time.Now

// subagentBytesRead counts the transcript bytes the fold read, so tests can prove a listing reads only what changed.
var subagentBytesRead atomic.Int64

type subagentFactsCache struct {
	mu        sync.Mutex // guards entries, lastSweep and each entry's touched and countsAsked
	entries   map[string]*subagentEntry
	lastSweep time.Time
}

var subagentFacts = &subagentFactsCache{entries: map[string]*subagentEntry{}}

// subagentEntry is what one child's file showed, as of the listing that last read it.
type subagentEntry struct {
	dir string
	// bookkeeping the cache's mutex guards
	touched     time.Time // the last listing that included it
	countsAsked time.Time // the last listing that asked for counts; zero when none did

	mu          sync.Mutex // guards the rest
	ready       bool       // the first record was read whole, so firstPrompt and startedAtMs stand
	firstPrompt string
	startedAtMs int64 // the first record's time; 0 when it has none
	// size is the byte count the facts were folded to: the file's size at the read for a tail entry, the end of the last
	// complete line for a counted one. -1 before the first read.
	size    int64
	mtime   time.Time // a tail entry's file mtime at that read
	counted bool
	fold    subagentFold

	meta     subagentMeta
	metaSize int64
	metaMod  time.Time
}

func newSubagentEntry(dir string) *subagentEntry {
	return &subagentEntry{dir: dir, size: -1}
}

// subagentMeta is the agent-<id>.meta.json Claude Code writes beside a subagent transcript.
type subagentMeta struct {
	AgentType     string `json:"agentType"`
	Description   string `json:"description"`
	ToolUseId     string `json:"toolUseId"`
	RequestShape  string `json:"requestShape"`
	Background    bool   `json:"background"`
	Finished      bool   `json:"finished"`
	StoppedByUser bool   `json:"stoppedByUser"`
}

type openCall struct {
	id   string
	call wshrpc.SubagentLiveCall
}

// subagentFold is what a child's user and assistant records showed, folded in order.
type subagentFold struct {
	open        []openCall // tool_uses with no tool_result yet, in call order; never the handback
	toolIds     map[string]struct{}
	handbackId  string // the latest SubagentHandback call
	terminal    bool   // the last record is an assistant text turn with no tool_use: how a finished child ends
	handedBack  bool   // the last record holds the handback's result: a background child delivered its report
	interrupted bool   // the last record is the user's interrupt marker
	model       string
	lastAtMs    int64
}

// ended is whether the last record says the child has finished. A pending tool_use or any other tool_result is a live
// child. On 2026-10-06, 182 of 305 real subagent files ended with a handback and 33 with hook attachments after the
// text turn; reading only the last record read every one of them as live.
func (f *subagentFold) ended() bool {
	return f.terminal || f.handedBack || f.interrupted
}

type subagentBlock struct {
	Type      string          `json:"type"`
	Id        string          `json:"id"`
	Name      string          `json:"name"`
	Input     json.RawMessage `json:"input"` // read only for a call that opens: an input that is no object must not lose its record
	ToolUseId string          `json:"tool_use_id"`
	IsError   bool            `json:"is_error"`
	Text      string          `json:"text"`
}

// apply folds one record into the fold. Only user and assistant records count; the rest are skipped on their
// top-level type alone, so a multi-MB api-request-blob is never decoded.
func (f *subagentFold) apply(line []byte) {
	typ := topLevelType(line)
	if typ != "user" && typ != "assistant" {
		return
	}
	var rec struct {
		Timestamp string `json:"timestamp"`
		Message   struct {
			Model   string          `json:"model"`
			Content json.RawMessage `json:"content"`
		} `json:"message"`
	}
	if json.Unmarshal(line, &rec) != nil {
		return // a record being written, or not JSON: it says nothing
	}
	if ts, err := time.Parse(time.RFC3339Nano, rec.Timestamp); err == nil {
		f.lastAtMs = ts.UnixMilli()
	}
	var blocks []subagentBlock
	var text string
	if json.Unmarshal(rec.Message.Content, &blocks) != nil {
		blocks = nil
		_ = json.Unmarshal(rec.Message.Content, &text) // a content that is not blocks is a bare string, or nothing
	}
	f.terminal, f.handedBack, f.interrupted = false, false, false
	if typ == "user" {
		f.applyUser(blocks, text)
		return
	}
	f.applyAssistant(blocks, rec.Message.Model)
}

func (f *subagentFold) applyUser(blocks []subagentBlock, text string) {
	if strings.HasPrefix(text, userInterruptMarker) {
		f.interrupted = true
	}
	for _, b := range blocks {
		switch b.Type {
		case "tool_result":
			f.closeCall(b.ToolUseId)
			if !b.IsError && f.handbackId != "" && b.ToolUseId == f.handbackId {
				f.handedBack = true
			}
		case "text":
			if strings.HasPrefix(b.Text, userInterruptMarker) {
				f.interrupted = true
			}
		}
	}
}

func (f *subagentFold) applyAssistant(blocks []subagentBlock, model string) {
	// claude's "<synthetic>" turns (an interrupt, an API error) stand in for a model rather than name one
	if model != "" && model != "<synthetic>" {
		f.model = model
	}
	hasText, hasToolUse := false, false
	for _, b := range blocks {
		switch b.Type {
		case "text":
			hasText = true
		case "tool_use":
			hasToolUse = true
			switch {
			case b.Name == handbackTool:
				f.handbackId = b.Id
			case b.Id != "": // a call with no id can never be matched to its result
				f.addCall(b)
			}
		}
	}
	f.terminal = hasText && !hasToolUse
}

// addCall opens a call, once per id: a tail entry holds no tool set, so it can only tell a repeat of a call still open.
func (f *subagentFold) addCall(b subagentBlock) {
	if f.toolIds != nil {
		if _, seen := f.toolIds[b.Id]; seen {
			return
		}
		f.toolIds[b.Id] = struct{}{}
	} else {
		for _, c := range f.open {
			if c.id == b.Id {
				return
			}
		}
	}
	f.open = append(f.open, openCall{id: b.Id, call: wshrpc.SubagentLiveCall{
		Name: b.Name, Input: trimCallInput(b.Input), StartedAtMs: f.lastAtMs,
	}})
}

func (f *subagentFold) closeCall(id string) {
	for i, c := range f.open {
		if c.id == id {
			f.open = append(f.open[:i], f.open[i+1:]...)
			return
		}
	}
}

// trimCallInput keeps the string values of the keys step naming reads, each cut to subagentInputMax runes. An input
// that is not an object has none.
func trimCallInput(raw json.RawMessage) map[string]string {
	var input map[string]json.RawMessage
	if json.Unmarshal(raw, &input) != nil {
		return nil
	}
	var out map[string]string
	for _, key := range subagentInputKeys {
		raw, ok := input[key]
		if !ok {
			continue
		}
		var s string
		if json.Unmarshal(raw, &s) != nil {
			continue
		}
		if out == nil {
			out = map[string]string{}
		}
		out[key] = cutRunes(s, subagentInputMax)
	}
	return out
}

// cutRunes is the first n runes of s.
func cutRunes(s string, n int) string {
	for i := range s {
		if n == 0 {
			return s[:i]
		}
		n--
	}
	return s
}

// foldLines folds the complete lines r reads, and returns how many bytes they were. A trailing partial line (a write in
// progress) is left unread for the next listing. A line is held whole only when it may be a user or assistant record: a
// line longer than the read buffer whose first chunk names another type (a replayed request can run to 10 MB) is
// discarded to its newline without being joined.
func (f *subagentFold) foldLines(r io.Reader) (consumed int64, err error) {
	br := bufio.NewReaderSize(r, subagentScanBufSize)
	var long []byte // the line so far, when it is longer than the read buffer and is to be kept
	var skipped int64
	joining, discarding := false, false
	for {
		chunk, err := br.ReadSlice('\n')
		switch {
		case errors.Is(err, bufio.ErrBufferFull):
			switch {
			case discarding:
				skipped += int64(len(chunk))
			case joining:
				long = append(long, chunk...)
			case namesAnotherType(chunk):
				discarding, skipped = true, int64(len(chunk))
			default:
				joining, long = true, append(long[:0], chunk...)
			}
			continue
		case errors.Is(err, io.EOF):
			return consumed, nil
		case err != nil:
			return consumed, fmt.Errorf("read subagent transcript: %w", err)
		}
		switch {
		case discarding:
			consumed += skipped + int64(len(chunk))
		case joining:
			long = append(long, chunk...)
			consumed += int64(len(long))
			f.apply(long)
		default:
			consumed += int64(len(chunk))
			f.apply(chunk)
		}
		joining, discarding, skipped = false, false, 0
	}
}

// namesAnotherType is whether the start of a record names a top-level type that is neither user nor assistant.
func namesAnotherType(chunk []byte) bool {
	typ := topLevelType(chunk)
	return typ != "" && typ != "user" && typ != "assistant"
}

// topLevelType returns the string value of a JSON object's top-level "type" key, walking only its top-level keys and
// skipping nested values without decoding them. "" when there is none, or the text ends first.
func topLevelType(line []byte) string {
	depth, inStr, expectKey, keyStart := 0, false, false, -1
	for i := 0; i < len(line); i++ {
		c := line[i]
		if inStr {
			if c == '\\' {
				i++
			} else if c == '"' {
				inStr = false
				if keyStart >= 0 {
					if string(line[keyStart:i]) == "type" {
						return stringValueAfter(line[i+1:])
					}
					keyStart = -1
				}
			}
			continue
		}
		switch c {
		case '"':
			inStr = true
			if depth == 1 && expectKey {
				keyStart, expectKey = i+1, false
			}
		case '{', '[':
			depth++
			expectKey = depth == 1 && c == '{'
		case '}', ']':
			depth--
		case ',':
			expectKey = depth == 1
		}
	}
	return ""
}

// stringValueAfter reads the string after a key's closing quote (`: "value"`), or "" when the value is not a string
// without escapes that ends within 64 bytes.
func stringValueAfter(rest []byte) string {
	i := 0
	for i < len(rest) && (rest[i] == ' ' || rest[i] == '\t' || rest[i] == ':') {
		i++
	}
	if i >= len(rest) || rest[i] != '"' {
		return ""
	}
	value := rest[i+1 : min(len(rest), i+1+64)]
	end := bytes.IndexAny(value, `"\`)
	if end < 0 || value[end] != '"' {
		return ""
	}
	return string(value[:end])
}

// lastLines is the last n non-blank lines of data.
func lastLines(data []byte, n int) [][]byte {
	var lines [][]byte
	for len(data) > 0 {
		line := data
		if end := bytes.IndexByte(data, '\n'); end >= 0 {
			line, data = data[:end], data[end+1:]
		} else {
			data = nil
		}
		if len(bytes.TrimSpace(line)) > 0 {
			lines = append(lines, line)
		}
	}
	return lines[max(0, len(lines)-n):]
}

// countingReader and countingReaderAt add what they read to subagentBytesRead.
type countingReader struct{ r io.Reader }

func (c countingReader) Read(p []byte) (int, error) {
	n, err := c.r.Read(p)
	subagentBytesRead.Add(int64(n))
	return n, err
}

type countingReaderAt struct{ r io.ReaderAt }

func (c countingReaderAt) ReadAt(p []byte, off int64) (int, error) {
	n, err := c.r.ReadAt(p, off)
	subagentBytesRead.Add(int64(n))
	return n, err
}

// forget returns the entry to what a new one holds, but for its meta (read apart) and bookkeeping.
func (e *subagentEntry) forget() {
	e.ready, e.firstPrompt, e.startedAtMs = false, "", 0
	e.size, e.mtime, e.counted, e.fold = -1, time.Time{}, false, subagentFold{}
}

// demote drops a counted entry's tool set and makes it read its tail again at the next listing.
func (e *subagentEntry) demote() {
	if e.counted {
		e.counted, e.fold, e.size = false, subagentFold{}, -1
	}
}

// refresh brings the entry up to date with the file st describes. A counted entry advances by what was appended,
// whether or not this listing asks for counts; a tail entry reads its tail again when its size or mtime changed.
func (e *subagentEntry) refresh(path string, st os.FileInfo, counts bool) error {
	size := st.Size()
	if size < e.size {
		e.forget() // the file shrank: it was rewritten
	}
	if !e.ready {
		if err := e.readHead(path, size); err != nil {
			return err
		}
	}
	switch {
	case e.counted:
		if size > e.size {
			return e.foldAppended(path, size)
		}
	case counts:
		e.fold, e.counted, e.size = subagentFold{toolIds: map[string]struct{}{}}, true, 0
		return e.foldAppended(path, size)
	case size != e.size || !st.ModTime().Equal(e.mtime):
		return e.foldTail(path, size, st.ModTime())
	}
	return nil
}

// readHead reads the first record: its prompt and time. A record that is still being written (the file holds nothing
// past it) is read again at the next listing, not kept.
func (e *subagentEntry) readHead(path string, size int64) error {
	head, err := readTranscriptHead(path, 1)
	if err != nil {
		return err
	}
	if len(head) == 0 {
		return errNoSubagentRecords
	}
	e.firstPrompt = firstPromptOf(head[0])
	e.startedAtMs = recordTimeMs(head[0])
	e.ready = size > int64(len(head[0]))
	return nil
}

// errNoSubagentRecords is a child file with no record yet: Claude Code creates the file ahead of its first message.
var errNoSubagentRecords = errors.New("subagent transcript has no record yet")

func (e *subagentEntry) foldTail(path string, size int64, mtime time.Time) error {
	f, err := os.Open(path)
	if err != nil {
		return fmt.Errorf("read subagent transcript: %w", err)
	}
	defer f.Close()
	_, data, err := readTail(countingReaderAt{f}, size, subagentTailLines)
	if err != nil {
		return err
	}
	e.fold = subagentFold{}
	for _, line := range lastLines(data, subagentTailLines) {
		e.fold.apply(line)
	}
	e.size, e.mtime = size, mtime
	return nil
}

// foldAppended folds the complete lines between the entry's offset and size.
func (e *subagentEntry) foldAppended(path string, size int64) error {
	f, err := os.Open(path)
	if err != nil {
		return fmt.Errorf("read subagent transcript: %w", err)
	}
	defer f.Close()
	consumed, err := e.fold.foldLines(countingReader{io.NewSectionReader(f, e.size, size-e.size)})
	e.size += consumed
	return err
}

// refreshMeta re-reads the meta file only when its size or mtime changed, so a malformed one is logged once per change
// rather than on every poll. A missing or malformed meta leaves the meta facts empty.
func (e *subagentEntry) refreshMeta(metaPath string) {
	st, err := os.Stat(metaPath)
	if err != nil {
		if !errors.Is(err, fs.ErrNotExist) {
			log.Printf("subagent meta: stat %s: %v\n", metaPath, err)
		}
		e.meta, e.metaSize, e.metaMod = subagentMeta{}, 0, time.Time{}
		return
	}
	if st.Size() == e.metaSize && st.ModTime().Equal(e.metaMod) {
		return
	}
	e.meta, e.metaSize, e.metaMod = subagentMeta{}, st.Size(), st.ModTime()
	data, err := os.ReadFile(metaPath)
	if err != nil {
		log.Printf("subagent meta: reading %s: %v\n", metaPath, err)
		return
	}
	if err := json.Unmarshal(data, &e.meta); err != nil {
		log.Printf("subagent meta: parsing %s: %v\n", metaPath, err)
		e.meta = subagentMeta{}
	}
}

// subagentRead is a child's listing, before its parent's notification has had its say.
type subagentRead struct {
	info    wshrpc.SubagentFileInfo
	call    *wshrpc.SubagentLiveCall // the call it waits on a result for
	endedAt int64                    // the time of its last record
}

func (e *subagentEntry) result(path string, st os.FileInfo, counts bool) subagentRead {
	lastWrite := st.ModTime().UnixMilli()
	info := wshrpc.SubagentFileInfo{
		AgentId:        strings.TrimSuffix(strings.TrimPrefix(filepath.Base(path), "agent-"), ".jsonl"),
		TranscriptPath: path,
		FirstPrompt:    e.firstPrompt,
		StartedAtMs:    e.startedAtMs,
		LastWriteMs:    lastWrite,
		Model:          e.fold.model,
		Done:           e.fold.ended() || e.meta.Finished || e.meta.StoppedByUser,
		Stopped:        e.fold.interrupted || e.meta.StoppedByUser,
		ToolUseId:      e.meta.ToolUseId,
		AgentType:      e.meta.AgentType,
		Description:    e.meta.Description,
		Background:     e.meta.RequestShape == "background" || e.meta.Background,
	}
	if info.StartedAtMs == 0 {
		info.StartedAtMs = lastWrite
	}
	if counts {
		n := len(e.fold.toolIds)
		info.ToolCount = &n
	}
	read := subagentRead{info: info, endedAt: e.fold.lastAtMs}
	if n := len(e.fold.open); n > 0 {
		call := e.fold.open[n-1].call
		read.call = &call
	}
	return read
}

// entry is the entry for path, made if there is none, marked as touched by a listing at now.
func (c *subagentFactsCache) entry(path string, counts bool, now time.Time) *subagentEntry {
	c.mu.Lock()
	defer c.mu.Unlock()
	e := c.entries[path]
	if e == nil {
		e = newSubagentEntry(filepath.Dir(path))
		c.entries[path] = e
	}
	e.touched = now
	if counts {
		e.countsAsked = now
	}
	return e
}

// read lists the child at path: its entry brought up to date with its file, and its meta.
func (c *subagentFactsCache) read(path string, counts bool, now time.Time) (subagentRead, error) {
	e := c.entry(path, counts, now)
	e.mu.Lock()
	defer e.mu.Unlock()
	st, err := os.Stat(path)
	if err != nil {
		return subagentRead{}, err
	}
	if err := e.refresh(path, st, counts); err != nil {
		e.forget()
		return subagentRead{}, err
	}
	e.refreshMeta(strings.TrimSuffix(path, ".jsonl") + ".meta.json")
	return e.result(path, st, counts), nil
}

// prune drops the entries of dir's files that are no longer on disk.
func (c *subagentFactsCache) prune(dir string, onDisk []string) {
	keep := make(map[string]struct{}, len(onDisk))
	for _, p := range onDisk {
		keep[p] = struct{}{}
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	for p, e := range c.entries {
		if _, ok := keep[p]; !ok && e.dir == dir {
			delete(c.entries, p)
		}
	}
}

// sweep evicts, at most once a minute: an entry no listing touched for 30 min is dropped, a counted entry not asked for
// counts for 10 min goes back to a tail entry (so focus moving away frees its tool set), and so does the parent
// transcripts' notification cache. It reports whether it ran.
func (c *subagentFactsCache) sweep(now time.Time) bool {
	c.mu.Lock()
	if now.Sub(c.lastSweep) < subagentSweepEvery {
		c.mu.Unlock()
		return false
	}
	c.lastSweep = now
	for path, e := range c.entries {
		switch {
		case now.Sub(e.touched) > subagentIdleDrop:
			delete(c.entries, path)
		case !e.countsAsked.IsZero() && now.Sub(e.countsAsked) > subagentCountsKeep && e.mu.TryLock():
			// an entry a listing holds is being read now: the next sweep gets it
			e.demote()
			e.countsAsked = time.Time{}
			e.mu.Unlock()
		}
	}
	c.mu.Unlock()
	sweepParentEnds(now, subagentIdleDrop)
	return true
}
