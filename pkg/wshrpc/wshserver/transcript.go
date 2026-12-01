// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/fsnotify/fsnotify"
	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const defaultTranscriptTailLines = 200

// noTranscriptFile starts the error of a read whose file is not there. A session's path is known before its file is:
// Claude Code creates the JSONL (and the project folder) at its first message, and a run's lead or worker has its path
// set at launch. The cockpit's Chat reads these words (chatempty.ts's NO_TRANSCRIPT_FILE) as "not written yet", the
// normal start of a conversation, rather than show the OS's "cannot find the path specified" as a failure.
const noTranscriptFile = "no transcript file yet at"

// statTranscript checks that path names a transcript file that exists and returns its size.
func statTranscript(path string) (int64, error) {
	if path == "" {
		return 0, fmt.Errorf("transcript path is required")
	}
	info, err := os.Stat(path)
	if errors.Is(err, fs.ErrNotExist) {
		return 0, fmt.Errorf("%s %s: %w", noTranscriptFile, path, fs.ErrNotExist)
	}
	if err != nil {
		return 0, fmt.Errorf("stat transcript: %w", err)
	}
	if info.IsDir() {
		return 0, fmt.Errorf("transcript path is a directory: %s", path)
	}
	return info.Size(), nil
}

// toolResultMark is in every transcript line that carries a tool's result.
const toolResultMark = `"type":"tool_result"`

// outgoingLine is a transcript line as wavesrv hands it on: a line with a tool result has its base64 images emptied
// (utilfn.StripBase64Data), since no reader shows a tool's screenshot, and they were 632 MB of 711 MB of image data in a
// Claude transcript corpus; a 2000-line tail of one session went out as 46 MB, mostly screenshots. A prompt's pasted
// image is kept, for Chat draws it under the prompt.
func outgoingLine(ln string) string {
	if slim, ok := slimUnreadRecord(ln); ok {
		return slim
	}
	if !strings.Contains(ln, toolResultMark) || !strings.Contains(ln, "base64") {
		return ln
	}
	return string(utilfn.StripBase64Data([]byte(ln)))
}

// slimFieldMax is the longest top-level value, as JSON, that a slimmed record keeps.
const slimFieldMax = 256

// slimUnreadRecord shrinks a Claude record no reader of a sent transcript uses to its short top-level fields (type,
// uuid, parentUuid, timestamp and the like) and, for an attachment, its type. Those are the copies of each API request
// Claude Code writes (api-request, api-request-blob, api-request-shape) and every attachment but a queued_command (a
// message or task notification taken in mid-turn, which Chat and the subagent tree read): prompt snapshots, skill and
// tool listings, instructions. They were about half of a 2000-line tail, 25 to 65% in five sessions on 2026-11-30, and
// a tail went out as 4.5 to 7.4 MB. The record stays a line of its own, so line numbers and the uuid chain hold.
func slimUnreadRecord(ln string) (string, bool) {
	if !strings.Contains(ln, `"type":"api-request`) && !strings.Contains(ln, `"type":"attachment"`) {
		return "", false
	}
	var rec map[string]json.RawMessage
	if json.Unmarshal([]byte(ln), &rec) != nil {
		return "", false
	}
	var typ string
	if json.Unmarshal(rec["type"], &typ) != nil {
		return "", false
	}
	var attachment struct {
		Type string `json:"type"`
	}
	switch {
	case strings.HasPrefix(typ, "api-request"):
	case typ == "attachment":
		if json.Unmarshal(rec["attachment"], &attachment) != nil || attachment.Type == "queued_command" {
			return "", false
		}
	default:
		return "", false
	}
	slim := make(map[string]any, len(rec))
	for k, v := range rec {
		if len(v) <= slimFieldMax {
			slim[k] = v
		}
	}
	if typ == "attachment" {
		slim["attachment"] = map[string]string{"type": attachment.Type}
	}
	out, err := json.Marshal(slim)
	if err != nil {
		return "", false
	}
	return string(out), true
}

// splitTranscriptData splits JSONL data into its non-empty newline-terminated lines and rest, the text after the
// last newline (empty when data ends with one): an unfinished line that has no newline yet.
func splitTranscriptData(data []byte) (lines []string, rest string) {
	parts := strings.Split(string(data), "\n")
	rest = parts[len(parts)-1]
	for _, ln := range parts[:len(parts)-1] {
		if strings.TrimSpace(ln) != "" {
			lines = append(lines, outgoingLine(ln))
		}
	}
	return lines, rest
}

// tailBlockSize is how far back each step of the bounded tail read goes.
const tailBlockSize = 64 * 1024

// openTranscript checks, as statTranscript does, that path names a transcript file that exists, and opens it for
// reading with the size it had at the check.
func openTranscript(path string) (*os.File, int64, error) {
	size, err := statTranscript(path)
	if err != nil {
		return nil, 0, err
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, 0, fmt.Errorf("read transcript: %w", err)
	}
	return f, size, nil
}

// nonEmptyLines splits data on newlines and drops blank lines; an unterminated last line counts, as it does in
// readTranscriptSlice.
func nonEmptyLines(data []byte) []string {
	lines, rest := splitTranscriptData(data)
	if strings.TrimSpace(rest) != "" {
		lines = append(lines, outgoingLine(rest))
	}
	return lines
}

// countNonEmptyLines counts what nonEmptyLines would return, without building the strings.
func countNonEmptyLines(data []byte) int {
	count := 0
	for len(data) > 0 {
		end := bytes.IndexByte(data, '\n')
		if end < 0 {
			end = len(data)
		}
		if len(bytes.TrimSpace(data[:end])) > 0 {
			count++
		}
		data = data[min(end+1, len(data)):]
	}
	return count
}

// readTail reads back from the end of the first size bytes of f in doubling blocks until it holds n non-empty
// lines that start on a line boundary, or the whole file. It returns that boundary and the bytes from it on, so a
// tail read costs the tail, not the file: subagent transcripts reach tens of MB. An unterminated last line counts.
func readTail(f *os.File, size int64, n int) (int64, []byte, error) {
	var data []byte
	pos := size
	for block := int64(tailBlockSize); pos > 0; block *= 2 {
		step := min(block, pos)
		pos -= step
		chunk := make([]byte, step+int64(len(data)))
		if _, err := f.ReadAt(chunk[:step], pos); err != nil {
			return 0, nil, fmt.Errorf("read transcript: %w", err)
		}
		copy(chunk[step:], data)
		data = chunk
		if pos == 0 {
			break
		}
		if nl := bytes.IndexByte(data, '\n'); nl >= 0 && countNonEmptyLines(data[nl+1:]) >= n {
			return pos + int64(nl) + 1, data[nl+1:], nil
		}
	}
	return 0, data, nil
}

// transcriptTailOffset is the line boundary readTail finds for the transcript at path as it is now.
func transcriptTailOffset(path string, n int) (int64, error) {
	f, size, err := openTranscript(path)
	if err != nil {
		return 0, err
	}
	defer f.Close()
	off, _, err := readTail(f, size, n)
	return off, err
}

// readTranscriptLastLines returns the last n (> 0) non-empty lines of the transcript at path, reading only the tail.
func readTranscriptLastLines(path string, n int) ([]string, error) {
	f, size, err := openTranscript(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	_, data, err := readTail(f, size, n)
	if err != nil {
		return nil, err
	}
	lines := nonEmptyLines(data)
	return lines[max(0, len(lines)-n):], nil
}

// readTranscriptSlice answers a line-index read of the transcript at path, numbering its non-empty lines from 0:
//   - before > 0: the last maxLines lines before line before (all of them when the file has fewer);
//   - fromStart: the first maxLines lines;
//   - otherwise: the last maxLines lines.
//
// maxLines == 0 keeps the default size. A negative maxLines returns every line up to before (or the end) — the
// full-history read Pi alone requests, since its parent-linked active branch can't be reconstructed from a bounded
// tail — except for a head read, where it means the default as it always has.
// It returns the window, the index of its first line, how many lines the file holds, the offset past its last
// newline-terminated line, and whether the window's last line is an unterminated last line. The file is read once,
// line by line, and only the window is kept: reading it whole held a transcript of tens of MB to answer 20 lines,
// and the cockpit reads many at launch.
func readTranscriptSlice(path string, maxLines, before int, fromStart bool) (*wshrpc.CommandGetAgentTranscriptRtnData, error) {
	f, _, err := openTranscript(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	if maxLines == 0 || (fromStart && maxLines < 0) {
		maxLines = defaultTranscriptTailLines
	}
	// a Reader, not a Scanner: a transcript line can run to MBs, past any Scanner buffer
	r := bufio.NewReaderSize(f, tailBlockSize)
	var window []string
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
					window = append(window, outgoingLine(text))
				}
			case before > 0 && idx >= before:
				// past the window: counted, not kept
			default:
				upTo++
				window = append(window, outgoingLine(text))
				if maxLines > 0 && len(window) > maxLines {
					window = window[1:]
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
	return &wshrpc.CommandGetAgentTranscriptRtnData{
		Lines:   window,
		Start:   start,
		Total:   total,
		End:     end,
		Partial: partial && start+len(window) == total,
	}, nil
}

// readTranscriptFrom answers an append read: only the bytes of the transcript at path from fromByte on, never the ones
// before it. It returns their complete non-empty lines and the offset past the last newline; an unfinished last line
// is left for the next read. A file now shorter than fromByte (replaced or truncated) answers Reset with no lines.
func readTranscriptFrom(path string, fromByte int64) (*wshrpc.CommandGetAgentTranscriptRtnData, error) {
	size, err := statTranscript(path)
	if err != nil {
		return nil, err
	}
	if size < fromByte {
		return &wshrpc.CommandGetAgentTranscriptRtnData{Lines: []string{}, Reset: true}, nil
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, fmt.Errorf("open transcript: %w", err)
	}
	defer f.Close()
	if _, err := f.Seek(fromByte, io.SeekStart); err != nil {
		return nil, fmt.Errorf("seek transcript: %w", err)
	}
	data, err := io.ReadAll(f)
	if err != nil {
		return nil, fmt.Errorf("read transcript: %w", err)
	}
	lines, rest := splitTranscriptData(data)
	if lines == nil {
		lines = []string{}
	}
	return &wshrpc.CommandGetAgentTranscriptRtnData{Lines: lines, End: fromByte + int64(len(data)-len(rest))}, nil
}

// readAgentTranscript answers a getagenttranscript request: an append read (FromByte), an earlier-chunk read (Before),
// a head read (FromStart) or, with none of them set, a tail read.
func readAgentTranscript(data wshrpc.CommandGetAgentTranscriptData) (*wshrpc.CommandGetAgentTranscriptRtnData, error) {
	if data.Before < 0 {
		return nil, fmt.Errorf("before must not be negative: %d", data.Before)
	}
	if data.FromByte < 0 {
		return nil, fmt.Errorf("frombyte must not be negative: %d", data.FromByte)
	}
	var set []string
	if data.Before > 0 {
		set = append(set, "before")
	}
	if data.FromByte > 0 {
		set = append(set, "frombyte")
	}
	if data.FromStart {
		set = append(set, "fromstart")
	}
	if len(set) > 1 {
		return nil, fmt.Errorf("set only one of before, frombyte and fromstart, not %s", strings.Join(set, " and "))
	}
	var rtn *wshrpc.CommandGetAgentTranscriptRtnData
	var err error
	if data.FromByte > 0 {
		rtn, err = readTranscriptFrom(data.Path, data.FromByte)
	} else {
		rtn, err = readTranscriptSlice(data.Path, data.MaxLines, data.Before, data.FromStart)
	}
	if err == nil && data.Brief {
		for i, ln := range rtn.Lines {
			rtn.Lines[i] = briefLine(ln)
		}
	}
	return rtn, err
}

// briefStringMax is how much of a tool result's text a brief line keeps, in bytes.
const briefStringMax = 1024

// briefInputKeys are the tool_use input fields the Agent tree reads (transcriptprojection.ts extractSubagentSpawns
// and extractBackgroundTasks): a spawn's type and prompt, matched exactly against its subagent file's first prompt
// (subagentcorrelate.ts); a shell command or Monitor, its label and whether it ran in the background, which Stop
// matches against the running processes; the task a TaskStop or KillShell ended.
var briefInputKeys = []string{"subagent_type", "prompt", "command", "description", "run_in_background", "task_id", "shell_id"}

// briefResultKeys are the toolUseResult fields the Agent tree reads: an async spawn's launch, a background command's
// or Monitor's task id, a Monitor's timeout.
var briefResultKeys = []string{"isAsync", "status", "taskId", "backgroundTaskId", "timeoutMs", "persistent"}

// briefLine is a transcript line for the Agent tree's parent read (subagentsstore.ts), which looks only for subagent
// spawns, background tasks and compactions. A line with a <task-notification> or a compaction passes whole (the tree
// reads a notification's tags, the rail a compaction's summary). Any other record keeps its type and timestamp, its
// tool_use blocks (id, name and the briefInputKeys of their input), its tool_result blocks (the id, is_error and the
// start of their text, where a start result's "Command running in background with ID: …" and the async launch receipt
// sit, plus an output path or Monitor task id further on: briefResultText) and the briefResultKeys of its
// toolUseResult. The rest (thinking,
// replies, file contents, edits, usage, attachments, snapshots) is left out; the record stays a line of its own, so
// the window's line count and byte offsets hold. Whoever makes those extractors read another field adds it here.
func briefLine(ln string) string {
	if strings.Contains(ln, "<task-notification>") || strings.Contains(ln, "compact_boundary") ||
		strings.Contains(ln, "isCompactSummary") || strings.Contains(ln, `"compaction"`) {
		return ln
	}
	var rec map[string]json.RawMessage
	if json.Unmarshal([]byte(ln), &rec) != nil {
		return ln
	}
	out := make(map[string]any, 4)
	for _, k := range []string{"type", "timestamp"} {
		if v, ok := rec[k]; ok {
			out[k] = v
		}
	}
	if tur := briefPick(rec["toolUseResult"], briefResultKeys); len(tur) > 0 {
		out["toolUseResult"] = tur
	}
	if blocks := briefBlocks(rec["message"]); len(blocks) > 0 {
		out["message"] = map[string]any{"content": blocks}
	}
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	if enc.Encode(out) != nil || b.Len() > len(ln) {
		return ln
	}
	return strings.TrimSuffix(b.String(), "\n")
}

// briefPick is the fields of the JSON object raw named in keys, nil when raw is not an object.
func briefPick(raw json.RawMessage, keys []string) map[string]json.RawMessage {
	var obj map[string]json.RawMessage
	if len(raw) == 0 || json.Unmarshal(raw, &obj) != nil {
		return nil
	}
	out := make(map[string]json.RawMessage, len(keys))
	for _, k := range keys {
		if v, ok := obj[k]; ok {
			out[k] = v
		}
	}
	return out
}

// briefBlocks is a message's tool_use and tool_result blocks as briefLine keeps them; nil for a message whose content
// is a string or holds neither.
func briefBlocks(raw json.RawMessage) []map[string]any {
	var msg struct {
		Content json.RawMessage `json:"content"`
	}
	if len(raw) == 0 || json.Unmarshal(raw, &msg) != nil {
		return nil
	}
	var blocks []map[string]json.RawMessage
	if json.Unmarshal(msg.Content, &blocks) != nil {
		return nil
	}
	var out []map[string]any
	for _, blk := range blocks {
		var typ string
		json.Unmarshal(blk["type"], &typ)
		switch typ {
		case "tool_use":
			b := map[string]any{"type": typ}
			for _, k := range []string{"id", "name"} {
				if v, ok := blk[k]; ok {
					b[k] = v
				}
			}
			if in := briefPick(blk["input"], briefInputKeys); in != nil {
				b["input"] = in
			}
			out = append(out, b)
		case "tool_result":
			b := map[string]any{"type": typ, "content": briefResultText(blk["content"])}
			for _, k := range []string{"tool_use_id", "is_error"} {
				if v, ok := blk[k]; ok {
					b[k] = v
				}
			}
			out = append(out, b)
		}
	}
	return out
}

// briefResultMarks open the words the Agent tree reads that can sit anywhere in a tool result
// (transcriptprojection.ts BG_OUTPUT_TEXT, MONITOR_ID_TEXT): a command moved to the background at its timeout prints
// its output so far before "… Output is being written to: <path>".
var briefResultMarks = []string{"Output is being written to: ", "Monitor started (task "}

// briefMarkReach is how far past a mark its words run (the path or task id after it), in bytes.
const briefMarkReach = 600

// briefResultText is the start of a tool result's text, read as tooldetail.ts toolResultText reads it (the string, or
// its text blocks joined by newlines), and the stretch from the first briefResultMarks mark when that runs past it.
func briefResultText(raw json.RawMessage) string {
	var text string
	if json.Unmarshal(raw, &text) != nil {
		var parts []struct {
			Type string `json:"type"`
			Text string `json:"text"`
		}
		json.Unmarshal(raw, &parts)
		var texts []string
		for _, p := range parts {
			if p.Type == "text" {
				texts = append(texts, p.Text)
			}
		}
		text = strings.Join(texts, "\n")
	}
	if len(text) <= briefStringMax {
		return text
	}
	mark := -1
	for _, m := range briefResultMarks {
		if k := strings.Index(text, m); k >= 0 && k+len(m)+briefMarkReach > briefStringMax && (mark < 0 || k < mark) {
			mark = k
		}
	}
	switch {
	case mark < 0:
		return strings.ToValidUTF8(text[:briefStringMax], "")
	case mark < briefStringMax:
		// the mark starts in the start: keep the text whole up to its reach, so no cut copy of it reads first
		return strings.ToValidUTF8(text[:min(len(text), mark+briefStringMax)], "")
	default:
		return strings.ToValidUTF8(text[:briefStringMax], "") + "\n" +
			strings.ToValidUTF8(text[mark:min(len(text), mark+briefStringMax)], "")
	}
}

// readTranscriptTail returns the last maxLines non-empty lines of the transcript at path.
// maxLines == 0 keeps the default tail size; a negative maxLines returns every line (the
// full-history read Pi alone requests — its parent-linked active branch can't be reconstructed
// from a bounded tail). A bounded tail reads only the end of the file, not the whole of it (readTail); the line-indexed
// read of readTranscriptSlice, which numbers lines from the file's start, still reads it to the end.
func readTranscriptTail(path string, maxLines int) ([]string, error) {
	if maxLines < 0 {
		rtn, err := readTranscriptSlice(path, maxLines, 0, false)
		if err != nil {
			return nil, err
		}
		return rtn.Lines, nil
	}
	if maxLines == 0 {
		maxLines = defaultTranscriptTailLines
	}
	return readTranscriptLastLines(path, maxLines)
}

// readTranscriptHead returns the first maxLines non-empty lines of the transcript at path, stopping at the last one
// instead of reading the rest of the file. Codex's cwd lives only on the first-line session_meta record, so the head
// read resolves cwd for Codex sessions too long to fit the tail (see docs/deferred.md, Files surface).
func readTranscriptHead(path string, maxLines int) ([]string, error) {
	f, _, err := openTranscript(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	if maxLines <= 0 {
		maxLines = defaultTranscriptTailLines
	}
	// a Reader, not a Scanner: a transcript line can run to MBs, past any Scanner buffer
	r := bufio.NewReaderSize(f, tailBlockSize)
	var lines []string
	for len(lines) < maxLines {
		ln, err := r.ReadString('\n')
		if trimmed := strings.TrimSuffix(ln, "\n"); strings.TrimSpace(trimmed) != "" {
			lines = append(lines, outgoingLine(trimmed))
		}
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("read transcript: %w", err)
		}
	}
	return lines, nil
}

// transcriptTailer reads only the lines appended to a file since the last call.
// It buffers a partial (non-newline-terminated) trailing line until its newline
// arrives, and resets on truncation/rotation (size shrinks below the read offset).
// The transcript is append-only JSONL; the projection tolerates the rare malformed
// line, so this stays deliberately simple.
type transcriptTailer struct {
	offset  int64
	partial []byte
}

// transcriptLine is one non-empty, newline-terminated transcript line and the byte offset of the file it starts at.
type transcriptLine struct {
	text  string
	start int64
}

// splitTranscriptLines splits buf, whose first byte sits at byte offset base of the file, into its non-empty
// newline-terminated lines (a trailing "\r" dropped) and rest, the bytes after the last newline: an unfinished line.
func splitTranscriptLines(buf []byte, base int64) (lines []transcriptLine, rest []byte) {
	start := 0
	for i := 0; i < len(buf); i++ {
		if buf[i] != '\n' {
			continue
		}
		line := strings.TrimRight(string(buf[start:i]), "\r")
		if strings.TrimSpace(line) != "" {
			lines = append(lines, transcriptLine{text: outgoingLine(line), start: base + int64(start)})
		}
		start = i + 1
	}
	return lines, buf[start:]
}

// transcriptLineTexts is the text of each line, nil for none.
func transcriptLineTexts(lines []transcriptLine) []string {
	var texts []string
	for _, ln := range lines {
		texts = append(texts, ln.text)
	}
	return texts
}

// end is the byte offset past the last complete line read: where the next line starts, since a held-back partial
// line is before offset but not before end.
func (t *transcriptTailer) end() int64 {
	return t.offset - int64(len(t.partial))
}

func (t *transcriptTailer) readNew(path string) ([]string, error) {
	lines, err := t.readNewLines(path)
	if err != nil {
		return nil, err
	}
	return transcriptLineTexts(lines), nil
}

// readNewLines is readNew with the byte offset each line starts at.
func (t *transcriptTailer) readNewLines(path string) ([]transcriptLine, error) {
	info, err := os.Stat(path)
	if err != nil {
		return nil, err
	}
	size := info.Size()
	if size < t.offset {
		t.offset = 0
		t.partial = nil
	}
	if size == t.offset {
		return nil, nil
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	if _, err := f.Seek(t.offset, io.SeekStart); err != nil {
		return nil, err
	}
	data, err := io.ReadAll(f)
	if err != nil {
		return nil, err
	}
	base := t.end() // where buf starts: the held-back partial line comes first
	// advance by what was read, not by size: ReadAll runs to the current end, past bytes appended since Stat
	t.offset += int64(len(data))
	buf := append(t.partial, data...)
	lines, rest := splitTranscriptLines(buf, base)
	t.partial = append([]byte(nil), rest...)
	return lines, nil
}

// transcriptWaitInterval is how often a stream looks for a transcript file that is not there (yet).
const transcriptWaitInterval = 250 * time.Millisecond

// watchTranscriptFile watches the transcript file itself, and reports false with no error while the
// file does not exist.
//
// The stream never watches the file's directory: on macOS fsnotify's kqueue backend opens one
// descriptor per entry of a watched directory, and Claude Code keeps every session of a project in one
// directory (~480 files for arcterm on 2026-11-08). One directory watch per visible agent ran wavesrv
// out of descriptors, and new terminals then failed to start with "too many open files".
func watchTranscriptFile(watcher *fsnotify.Watcher, path string) (bool, error) {
	if _, err := os.Stat(path); errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	if err := watcher.Add(path); err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return false, nil
		}
		return false, fmt.Errorf("watching transcript: %w", err)
	}
	return true, nil
}

// streamTranscript emits the transcript backlog (last tailLines, or the whole file for a negative
// tailLines — Pi's full-history stream) then watches the file (see watchTranscriptFile) and pushes
// newly-appended lines as they arrive. While the file does not exist (a freshly spawned worker
// reports its path before Claude creates the JSONL) or after it was removed, the stream looks for it
// every transcriptWaitInterval. Returns when ctx is cancelled or on a fatal error (the caller
// forwards the error onto the channel).
func streamTranscript(ctx context.Context, path string, tailLines int, ch chan wshrpc.RespOrErrorUnion[wshrpc.AgentTranscriptUpdate]) error {
	return watchTranscript(ctx, path, tailLines, -1, func(b transcriptBatch) error {
		ch <- wshrpc.RespOrErrorUnion[wshrpc.AgentTranscriptUpdate]{Response: wshrpc.AgentTranscriptUpdate{Lines: b.lines}}
		return nil
	})
}

// transcriptBatch is what watchTranscript emits at a time: complete lines, the byte offset of the file the first
// starts at (cursor; where the read began when there is no line) and the offset just past the last (end), where a
// stream resumes without a gap or a duplicate. backlog marks the first batch, which is sent even with no line in it.
type transcriptBatch struct {
	lines   []string
	cursor  int64
	end     int64
	backlog bool
}

// transcriptResumeOffset reports whether a stream may continue from byte offset from: it is 0, or the file has that
// many bytes and a newline just before. A stale or forged offset (the file shrank, or the offset is inside a line)
// fails, and the stream starts over with its tail rather than replay the file from the top or open on half a line.
func transcriptResumeOffset(path string, from int64) bool {
	if from < 0 {
		return false
	}
	if from == 0 {
		return true
	}
	f, size, err := openTranscript(path)
	if err != nil {
		return false
	}
	defer f.Close()
	if from > size {
		return false
	}
	var prev [1]byte
	if _, err := f.ReadAt(prev[:], from-1); err != nil {
		return false
	}
	return prev[0] == '\n'
}

// watchTranscript is streamTranscript's loop with offsets, for any consumer of batches. from < 0 starts as
// streamTranscript always has, with the backlog the last tailLines lines (the whole file for a negative
// tailLines); from >= 0 that is a line boundary of the file (transcriptResumeOffset) makes the backlog every line
// from there on, so a reader that kept the end of its last batch picks up exactly where it left off. It returns
// emit's first error at once, nil once ctx is done.
func watchTranscript(ctx context.Context, path string, tailLines int, from int64, emit func(transcriptBatch) error) error {
	if path == "" {
		return fmt.Errorf("transcript path is required")
	}
	if tailLines == 0 {
		tailLines = defaultTranscriptTailLines
	}

	// Establish the watch before snapshotting the backlog so no append between the two
	// is lost: a write during setup is captured by the backlog read (the queued event then
	// yields a no-op readNew), and every write after it is guaranteed to fire an event.
	watcher, err := fsnotify.NewWatcher()
	if err != nil {
		return fmt.Errorf("creating watcher: %w", err)
	}
	defer watcher.Close()
	watching, err := watchTranscriptFile(watcher, path)
	if err != nil {
		return err
	}

	tailer := &transcriptTailer{}
	resumed := transcriptResumeOffset(path, from)
	if resumed {
		tailer.offset = from
	} else if tailLines > 0 {
		// start at the tail's line boundary instead of the file's start. One extra line: readTail counts an
		// unterminated last line, which readNew holds back. A file not there (yet) or unreadable leaves the offset at
		// 0, and readNew reports it as it always did
		if off, err := transcriptTailOffset(path, tailLines+1); err == nil {
			tailer.offset = off
		}
	}
	readFrom := tailer.offset
	backlog, err := tailer.readNewLines(path)
	// a not-yet-existing file is expected: stay open with an empty backlog and pick the file up when it
	// appears — don't abort, or the stream dies permanently until the panel remounts.
	if err != nil && !os.IsNotExist(err) {
		return fmt.Errorf("reading transcript: %w", err)
	}
	if tailLines > 0 && len(backlog) > tailLines && !resumed {
		backlog = backlog[len(backlog)-tailLines:]
	}
	first := transcriptBatch{lines: transcriptLineTexts(backlog), cursor: readFrom, end: tailer.end(), backlog: true}
	if len(backlog) > 0 {
		first.cursor = backlog[0].start
	}
	if err := emit(first); err != nil {
		return err
	}

	sendNew := func() error {
		lines, err := tailer.readNewLines(path)
		if err != nil {
			if !os.IsNotExist(err) {
				log.Printf("transcript tail read: %v\n", err)
			}
			return nil
		}
		if len(lines) == 0 {
			return nil
		}
		return emit(transcriptBatch{lines: transcriptLineTexts(lines), cursor: lines[0].start, end: tailer.end()})
	}

	target := filepath.Clean(path)
	for {
		var wait <-chan time.Time
		if !watching {
			wait = time.After(transcriptWaitInterval)
		}
		select {
		case <-ctx.Done():
			return nil
		case <-wait:
			if watching, err = watchTranscriptFile(watcher, path); err != nil {
				return err
			}
			if watching {
				if err := sendNew(); err != nil {
					return err
				}
			}
		case event, ok := <-watcher.Events:
			if !ok {
				return nil
			}
			if filepath.Clean(event.Name) != target {
				continue
			}
			if event.Op&(fsnotify.Remove|fsnotify.Rename) != 0 {
				// the watch was on the old file: drop it (kqueue and inotify already did on a remove, so
				// the error is ignored) and look for the path to come back
				_ = watcher.Remove(path)
				watching = false
				continue
			}
			if event.Op&(fsnotify.Write|fsnotify.Create) == 0 {
				continue
			}
			if err := sendNew(); err != nil {
				return err
			}
		case werr, ok := <-watcher.Errors:
			if !ok {
				return nil
			}
			log.Printf("transcript watcher error: %v\n", werr)
		}
	}
}

// subagentsDir derives the Claude Code subagents directory for a parent transcript path:
// <dir>/<basename without .jsonl>/subagents.
func subagentsDir(parentPath string) string {
	base := strings.TrimSuffix(filepath.Base(parentPath), ".jsonl")
	return filepath.Join(filepath.Dir(parentPath), base, "subagents")
}

// firstPromptOf extracts the human prompt from a subagent transcript's first record. That record is a
// user turn whose message.content is either a bare string or an array of {type,text} blocks.
func firstPromptOf(line string) string {
	var rec struct {
		Message struct {
			Content json.RawMessage `json:"content"`
		} `json:"message"`
	}
	if json.Unmarshal([]byte(line), &rec) != nil {
		return ""
	}
	var s string
	if json.Unmarshal(rec.Message.Content, &s) == nil {
		return strings.TrimSpace(s)
	}
	var blocks []struct {
		Type string `json:"type"`
		Text string `json:"text"`
	}
	if json.Unmarshal(rec.Message.Content, &blocks) == nil {
		for _, b := range blocks {
			if b.Type == "text" && strings.TrimSpace(b.Text) != "" {
				return strings.TrimSpace(b.Text)
			}
		}
	}
	return ""
}

// recordTimeMs is a transcript record's own timestamp in UnixMilli, or 0 when it has none that parses.
func recordTimeMs(line string) int64 {
	var rec struct {
		Timestamp string `json:"timestamp"`
	}
	if json.Unmarshal([]byte(line), &rec) != nil || rec.Timestamp == "" {
		return 0
	}
	t, err := time.Parse(time.RFC3339Nano, rec.Timestamp)
	if err != nil {
		return 0
	}
	return t.UnixMilli()
}

// terminalTailLines is how far back subagentTail reads: past the hook attachments claude appends after a
// child's last message, to the tool_use a final tool_result answers.
const terminalTailLines = 40

// handbackTool is the tool a background subagent delivers its report with; its result ends the child.
const handbackTool = "SubagentHandback"

type transcriptBlock struct {
	Type      string `json:"type"`
	Name      string `json:"name"`
	ID        string `json:"id"`
	ToolUseID string `json:"tool_use_id"`
	IsError   bool   `json:"is_error"`
	Text      string `json:"text"`
}

type transcriptMessage struct {
	Type   string
	Model  string // the model an assistant turn names
	Blocks []transcriptBlock
	Text   string // a message whose content is a bare string
}

// subagentTail returns the user/assistant messages among the last terminalTailLines records of a subagent's
// transcript; records of any other type, such as hook attachments, are skipped. An unreadable file has none.
func subagentTail(path string) []transcriptMessage {
	return transcriptTailMessages(path, terminalTailLines)
}

// fallbackTailLines is how many records from a transcript's end safeguardFallbackModel reads for the latest model
const fallbackTailLines = 200

// safeguardFallbackModel is the model a Claude session runs on since Claude's safeguards flagged it, "" when they never
// did (no model_refusal_fallback record) or no assistant turn in the tail names one. Read whole: the record stays where
// the flag came, however far back.
func safeguardFallbackModel(path string) string {
	data, err := os.ReadFile(path)
	if err != nil || !bytes.Contains(data, []byte(`"subtype":"model_refusal_fallback"`)) {
		return ""
	}
	return latestModel(transcriptTailMessages(path, fallbackTailLines))
}

// transcriptTailMessages returns the user/assistant messages among the last n records of a transcript; an
// unreadable file has none.
func transcriptTailMessages(path string, n int) []transcriptMessage {
	tail, err := readTranscriptTail(path, n)
	if err != nil {
		return nil
	}
	var msgs []transcriptMessage
	for _, line := range tail {
		var rec struct {
			Type    string `json:"type"`
			Message struct {
				Model   string          `json:"model"`
				Content json.RawMessage `json:"content"`
			} `json:"message"`
		}
		if json.Unmarshal([]byte(line), &rec) != nil || (rec.Type != "user" && rec.Type != "assistant") {
			continue
		}
		m := transcriptMessage{Type: rec.Type, Model: rec.Message.Model}
		if json.Unmarshal(rec.Message.Content, &m.Blocks) != nil {
			_ = json.Unmarshal(rec.Message.Content, &m.Text) // content is either blocks or a string
		}
		msgs = append(msgs, m)
	}
	return msgs
}

// latestModel names the model of the latest assistant turn in msgs. claude's "<synthetic>" turns (an interrupt, an
// API error) stand in for a model rather than name one, so they are passed over.
func latestModel(msgs []transcriptMessage) string {
	for i := len(msgs) - 1; i >= 0; i-- {
		if msgs[i].Type == "assistant" && msgs[i].Model != "" && msgs[i].Model != "<synthetic>" {
			return msgs[i].Model
		}
	}
	return ""
}

// lastRecordTerminal reports whether a subagent's transcript says the child has finished, from its last
// user/assistant message in msgs (subagentTail). A child has finished when that message is:
//   - an assistant turn with text and no tool_use (end_turn);
//   - the result of its SubagentHandback (a background child delivered its report);
//   - the user's interrupt, which stops the child for good.
//
// A pending tool_use or any other tool_result is a live child. On 2026-10-06, 182 of 305 real subagent files
// ended with a handback and 33 with hook attachments after the text turn; reading only the last record read
// every one of them as live.
func lastRecordTerminal(msgs []transcriptMessage) bool {
	if len(msgs) == 0 {
		return false
	}
	last := msgs[len(msgs)-1]
	if last.Type == "assistant" {
		hasText := false
		for _, b := range last.Blocks {
			if b.Type == "tool_use" {
				return false // a tool call awaits its result: still working
			}
			if b.Type == "text" {
				hasText = true
			}
		}
		return hasText
	}
	if strings.HasPrefix(last.Text, "[Request interrupted by user") {
		return true
	}
	for _, b := range last.Blocks {
		if b.Type == "text" && strings.HasPrefix(b.Text, "[Request interrupted by user") {
			return true
		}
		if b.Type == "tool_result" && !b.IsError && toolNameFor(msgs[:len(msgs)-1], b.ToolUseID) == handbackTool {
			return true
		}
	}
	return false
}

// toolNameFor names the tool_use with id in msgs, latest first, or "" when it is not among them.
func toolNameFor(msgs []transcriptMessage, id string) string {
	for i := len(msgs) - 1; i >= 0; i-- {
		for _, b := range msgs[i].Blocks {
			if b.Type == "tool_use" && b.ID == id {
				return b.Name
			}
		}
	}
	return ""
}

// listSubagents returns one SubagentFileInfo per agent-*.jsonl in the parent's subagents dir, sorted by
// StartedAtMs ascending. A missing dir yields an empty slice (not an error) — a parent that never
// spawned a subagent has no dir.
func listSubagents(parentPath string) ([]wshrpc.SubagentFileInfo, error) {
	if parentPath == "" {
		return nil, fmt.Errorf("parent transcript path is required")
	}
	matches, err := filepath.Glob(filepath.Join(subagentsDir(parentPath), "agent-*.jsonl"))
	if err != nil {
		return nil, fmt.Errorf("globbing subagents: %w", err)
	}
	infos := make([]wshrpc.SubagentFileInfo, 0, len(matches))
	for _, path := range matches {
		head, err := readTranscriptHead(path, 1)
		if err != nil || len(head) == 0 {
			continue
		}
		tail := subagentTail(path)
		info := wshrpc.SubagentFileInfo{
			AgentId:        strings.TrimSuffix(strings.TrimPrefix(filepath.Base(path), "agent-"), ".jsonl"),
			TranscriptPath: path,
			FirstPrompt:    firstPromptOf(head[0]),
			Done:           lastRecordTerminal(tail),
			Model:          latestModel(tail),
		}
		if st, statErr := os.Stat(path); statErr == nil {
			info.LastWriteMs = st.ModTime().UnixMilli()
		}
		info.StartedAtMs = recordTimeMs(head[0])
		if info.StartedAtMs == 0 {
			info.StartedAtMs = info.LastWriteMs
		}
		infos = append(infos, info)
	}
	// a child cut off mid-tool never writes its own ending: its parent's notification is the only one it gets
	var ends map[string]subagentEnd
	for i := range infos {
		if infos[i].Done {
			continue
		}
		if ends == nil {
			if ends = parentSubagentEnds(parentPath); ends == nil {
				break
			}
		}
		if status := endedByParent(ends, infos[i].AgentId, infos[i].LastWriteMs); status != "" {
			infos[i].Done = true
			infos[i].EndStatus = status
		}
	}
	sort.Slice(infos, func(i, j int) bool { return infos[i].StartedAtMs < infos[j].StartedAtMs })
	return infos, nil
}
