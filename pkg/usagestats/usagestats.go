// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package usagestats scans agent transcript JSONL on disk and aggregates per-message token
// usage into per-(provider, model, day) buckets for the Usage cockpit surface. Pure
// token-counting only — no pricing (the frontend prices via usagepricing.ts) and no
// presentation. Sibling to pkg/gitinfo.
package usagestats

import (
	"bufio"
	"bytes"
	"encoding/json"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentobserve"
	"github.com/wavetermdev/waveterm/pkg/pisession"
	"github.com/wavetermdev/waveterm/pkg/sessionarchive"
	"github.com/wavetermdev/waveterm/pkg/util/memutil"
	"github.com/wavetermdev/waveterm/pkg/util/utilfn"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// Record is one parsed usage event. Token fields mirror the four Claude classes; Codex maps
// its cumulative totals onto the same shape (CacheCreate stays 0).
type Record struct {
	ID              string // dedup key (claude "message.id:requestId", opencode message id, pi "pi:id:timestamp"); empty when absent
	TS              time.Time
	Harness         string
	Provider        string
	Model           string
	Input           int
	Output          int
	Reasoning       int
	CacheRead       int
	CacheCreate     int
	CacheCreate1h   int // subset of CacheCreate billed at the 1h extended-cache rate
	ReportedCostUsd *float64
	// the harness's own session id, read off the file's path (for a claude subagent file, the session
	// directory above its subagents dir; empty outside a scan); claude only: whether it came from a
	// subagent file, the assistant line's cwd, and the file's last ai-title ("" when none)
	Session string
	Sub     bool
	Cwd     string
	Title   string
}

// Bucket is one (harness, provider, model, local-day, session) aggregate. The frontend prices and
// rolls these up.
type Bucket struct {
	Harness         string
	Provider        string
	Model           string
	Day             string // "YYYY-MM-DD", server-local timezone
	Session         string
	Input           int
	Output          int
	Reasoning       int
	CacheRead       int
	CacheCreate     int
	CacheCreate1h   int
	ReportedCostUsd *float64
	Msgs            int
}

// extractClaude parses Claude Code transcript lines: one record per type:"assistant" line that
// carries message.usage + message.model + a parseable timestamp. Malformed/incomplete lines are
// skipped, as are print-mode records: those tokens are real, but they are Wave's own backend model
// calls rather than the user's agent activity, and several of them run inside a real project directory
// where the headless-directory prune in walkClaudeFiles cannot reach them. A board drawer's print-mode records are
// kept (agentobserve.CountsInUsage): its turns are the person's spend on the board's project.
func extractClaude(lines []string) []Record {
	var out []Record
	// a file repeats one model and one cwd on every line, and the parse cache keeps every record: one copy of each
	// string a file, not one a record
	same := map[string]string{}
	intern := func(s string) string {
		if v, ok := same[s]; ok {
			return v
		}
		same[s] = s
		return s
	}
	for _, line := range lines {
		var rec struct {
			Type       string `json:"type"`
			Timestamp  string `json:"timestamp"`
			RequestID  string `json:"requestId"`
			Entrypoint string `json:"entrypoint"`
			Cwd        string `json:"cwd"`
			Message    struct {
				ID    string `json:"id"`
				Model string `json:"model"`
				Usage *struct {
					InputTokens              int `json:"input_tokens"`
					OutputTokens             int `json:"output_tokens"`
					CacheReadInputTokens     int `json:"cache_read_input_tokens"`
					CacheCreationInputTokens int `json:"cache_creation_input_tokens"`
					CacheCreation            *struct {
						Ephemeral1h int `json:"ephemeral_1h_input_tokens"`
					} `json:"cache_creation"`
				} `json:"usage"`
			} `json:"message"`
		}
		if err := json.Unmarshal([]byte(line), &rec); err != nil {
			continue
		}
		if rec.Type != "assistant" || rec.Message.Usage == nil || rec.Message.Model == "" {
			continue
		}
		if agentobserve.IsHeadlessEntrypoint(rec.Entrypoint) && !agentobserve.CountsInUsage(rec.Entrypoint) {
			continue
		}
		ts, err := time.Parse(time.RFC3339, rec.Timestamp)
		if err != nil {
			continue
		}
		id := ""
		if rec.Message.ID != "" && rec.RequestID != "" {
			id = rec.Message.ID + ":" + rec.RequestID
		}
		c1h := 0
		if rec.Message.Usage.CacheCreation != nil {
			c1h = rec.Message.Usage.CacheCreation.Ephemeral1h
		}
		out = append(out, Record{
			ID: id, TS: ts, Harness: "claude", Provider: "anthropic", Model: intern(rec.Message.Model),
			Input: rec.Message.Usage.InputTokens, Output: rec.Message.Usage.OutputTokens,
			CacheRead: rec.Message.Usage.CacheReadInputTokens, CacheCreate: rec.Message.Usage.CacheCreationInputTokens,
			CacheCreate1h: c1h, Cwd: intern(rec.Cwd),
		})
	}
	return out
}

// extractCodex parses a Codex rollout file. Token usage is in event_msg/token_count lines as a
// CUMULATIVE total_token_usage; the model is on a preceding turn_context line. We take the MAX
// cumulative (Codex's own session total), and cached_input_tokens is a subset of input_tokens
// (so Input = input - cached). One record per file. Mirrors extractCodexUsage in usagestats.ts.
func extractCodex(lines []string) []Record {
	model := "codex"
	var best *Record
	bestTotal := 0
	for _, line := range lines {
		var rec struct {
			Type      string `json:"type"`
			Timestamp string `json:"timestamp"`
			Payload   struct {
				Type  string `json:"type"`
				Model string `json:"model"`
				Info  struct {
					TotalTokenUsage *struct {
						InputTokens       int `json:"input_tokens"`
						CachedInputTokens int `json:"cached_input_tokens"`
						OutputTokens      int `json:"output_tokens"`
						TotalTokens       int `json:"total_tokens"`
					} `json:"total_token_usage"`
				} `json:"info"`
			} `json:"payload"`
		}
		if err := json.Unmarshal([]byte(line), &rec); err != nil {
			continue
		}
		if rec.Type == "turn_context" {
			if rec.Payload.Model != "" {
				model = rec.Payload.Model
			}
			continue
		}
		if rec.Type != "event_msg" || rec.Payload.Type != "token_count" {
			continue
		}
		tu := rec.Payload.Info.TotalTokenUsage
		if tu == nil {
			continue
		}
		ts, err := time.Parse(time.RFC3339, rec.Timestamp)
		if err != nil {
			continue
		}
		total := tu.TotalTokens
		if total == 0 {
			total = tu.InputTokens + tu.OutputTokens
		}
		if best == nil || total > bestTotal {
			input := tu.InputTokens - tu.CachedInputTokens
			if input < 0 {
				input = 0
			}
			best = &Record{TS: ts, Harness: "codex", Provider: "openai", Model: model, Input: input, Output: tu.OutputTokens, CacheRead: tu.CachedInputTokens}
			bestTotal = total
		}
	}
	if best == nil {
		return nil
	}
	return []Record{*best}
}

// extractOpencode parses a current-format OpenCode assistant-message file. A record is accepted
// only when the message is an assistant turn with a valid creation epoch, non-empty provider and
// model IDs, and a token object. Reported cost uses a *float64 so an absent report differs from a
// reported zero. Assistant messages are final records rather than cumulative streaming snapshots,
// so no dedup key is needed here.
func extractOpencode(data []byte) (Record, bool) {
	var msg struct {
		Role       string   `json:"role"`
		ProviderID string   `json:"providerID"`
		ModelID    string   `json:"modelID"`
		Cost       *float64 `json:"cost"`
		Time       struct {
			Created int64 `json:"created"`
		} `json:"time"`
		Tokens *struct {
			Input     int `json:"input"`
			Output    int `json:"output"`
			Reasoning int `json:"reasoning"`
			Cache     struct {
				Read  int `json:"read"`
				Write int `json:"write"`
			} `json:"cache"`
		} `json:"tokens"`
	}
	if json.Unmarshal(data, &msg) != nil || msg.Role != "assistant" || msg.Time.Created <= 0 ||
		msg.ProviderID == "" || msg.ModelID == "" || msg.Tokens == nil {
		return Record{}, false
	}
	return Record{
		TS: time.UnixMilli(msg.Time.Created), Harness: "opencode", Provider: msg.ProviderID, Model: msg.ModelID,
		Input: msg.Tokens.Input, Output: msg.Tokens.Output, Reasoning: msg.Tokens.Reasoning,
		CacheRead: msg.Tokens.Cache.Read, CacheCreate: msg.Tokens.Cache.Write, ReportedCostUsd: msg.Cost,
	}, true
}

// extractOpencodeShadow parses the usage records the opencode status plugin appends to its shadow
// transcript. Each record is an assistant-message object (the plugin echoes the message.updated info,
// so extractOpencode's validation applies) plus a messageID. The plugin re-emits a message's
// accumulated usage on every step-finish, so the ID is the dedup key — dedupe keeps the largest
// output, i.e. the final snapshot. Records without a messageID are not dedupable and are skipped.
func extractOpencodeShadow(lines []string) []Record {
	var out []Record
	for _, line := range lines {
		var rec struct {
			MessageID string `json:"messageID"`
		}
		if json.Unmarshal([]byte(line), &rec) != nil || rec.MessageID == "" {
			continue
		}
		r, ok := extractOpencode([]byte(line))
		if !ok {
			continue
		}
		r.ID = rec.MessageID
		out = append(out, r)
	}
	return out
}

// isOpencodeShadowPath reports whether path is an opencode shadow transcript (the plugin's JSONL
// under <opencode root>/waveterm). The parent-dir name plus an opencode segment keeps the check
// specific without coupling to the machine's data-home layout.
func isOpencodeShadowPath(path string) bool {
	return strings.HasSuffix(path, ".jsonl") &&
		strings.EqualFold(filepath.Base(filepath.Dir(path)), "waveterm") &&
		strings.Contains(strings.ToLower(path), "opencode")
}

// dedupe collapses records sharing an ID to the one with the largest Output (the final
// streaming snapshot; input/cache are constant across snapshots). Keyless records pass through.
// A tie (a resumed session's file carrying its parent's messages again) keeps the earliest copy, then the lesser
// session, so the record kept and the order out do not depend on the order the files were read.
func dedupe(records []Record) []Record {
	refs := dedupedRefs([][]Record{records}, nil)
	out := make([]Record, len(refs))
	for i, r := range refs {
		out[i] = *r
	}
	return out
}

// dedupedRefs is dedupe over the records of each file that keep accepts (nil: all), as pointers into perFile: the
// same records in the same order, keyless first, with none copied. A warm all-time scan dedupes ~330k cached records
// of 200 B each minute Usage refreshes, and copying them (into one slice, then into the dedupe map, then out) was
// most of wavesrv's garbage while Usage is open.
func dedupedRefs(perFile [][]Record, keep func(file int, r *Record) bool) []*Record {
	n := 0
	for _, recs := range perFile {
		n += len(recs)
	}
	slotOf := make(map[string]int, n)
	var keyless, kept []*Record // kept: per ID in first-seen order, the copy kept
	for i, recs := range perFile {
		for j := range recs {
			r := &recs[j]
			if keep != nil && !keep(i, r) {
				continue
			}
			if r.ID == "" {
				keyless = append(keyless, r)
				continue
			}
			slot, ok := slotOf[r.ID]
			if !ok {
				slotOf[r.ID] = len(kept)
				kept = append(kept, r)
			} else if keepsOver(r, kept[slot]) {
				kept[slot] = r
			}
		}
	}
	return append(keyless, kept...)
}

// keepsOver reports whether r replaces cur as the copy of their ID dedupe keeps.
func keepsOver(r, cur *Record) bool {
	if r.Output != cur.Output {
		return r.Output > cur.Output
	}
	if !r.TS.Equal(cur.TS) {
		return r.TS.Before(cur.TS)
	}
	return r.Session < cur.Session
}

// bucket groups deduped records by (harness, provider, model, local day, session), summing token
// classes, reported cost (preserving presence), and a message count. Records with model "<synthetic>"
// (Claude's non-billable internal turns) are dropped here so they never reach the wire.
func bucket(records []Record) []Bucket {
	refs := make([]*Record, len(records))
	for i := range records {
		refs[i] = &records[i]
	}
	return bucketRefs(refs)
}

// bucketRefs is bucket over pointers to the records, so a scan buckets the parse cache's records without copying them.
func bucketRefs(records []*Record) []Bucket {
	// the day is keyed as numbers and formatted once a bucket: formatting it for each record was a string per record
	type key struct {
		harness, provider, model, session string
		year, day                         int
		month                             time.Month
	}
	m := map[key]*Bucket{}
	for _, r := range records {
		if r.Model == "<synthetic>" {
			continue
		}
		local := r.TS.Local()
		y, mo, d := local.Date()
		k := key{r.Harness, r.Provider, r.Model, r.Session, y, d, mo}
		b := m[k]
		if b == nil {
			b = &Bucket{Harness: r.Harness, Provider: r.Provider, Model: r.Model, Day: local.Format("2006-01-02"), Session: r.Session}
			m[k] = b
		}
		b.Input += r.Input
		b.Output += r.Output
		b.Reasoning += r.Reasoning
		b.CacheRead += r.CacheRead
		b.CacheCreate += r.CacheCreate
		b.CacheCreate1h += r.CacheCreate1h
		if r.ReportedCostUsd != nil {
			if b.ReportedCostUsd == nil {
				b.ReportedCostUsd = new(float64)
			}
			*b.ReportedCostUsd += *r.ReportedCostUsd
		}
		b.Msgs++
	}
	out := make([]Bucket, 0, len(m))
	for _, b := range m {
		out = append(out, *b)
	}
	return out
}

// maxLineBytes bounds one transcript line. A tool result can run to many megabytes; the scanner's
// buffer only grows to the longest line it meets.
const maxLineBytes = 1 << 30

// usageMarker is what a Claude line must contain to carry token usage.
var usageMarker = []byte(`"usage"`)

// onScanLines is a test seam: when set it is told each file scanLines opens, so a test counts the reads a call makes.
var onScanLines func(path string)

// scanLines returns the non-blank lines of path that keep accepts (nil keeps all). It streams: a scan
// reads transcripts in parallel, and holding each one whole made that burst, not the live heap, the
// size wavesrv stayed at.
func scanLines(path string, keep func(line []byte) bool) []string {
	if onScanLines != nil {
		onScanLines(path)
	}
	file, err := os.Open(path)
	if err != nil {
		return nil
	}
	defer file.Close()
	scanner := bufio.NewScanner(file)
	scanner.Buffer(nil, maxLineBytes)
	var lines []string
	for scanner.Scan() {
		ln := scanner.Bytes()
		if len(bytes.TrimSpace(ln)) == 0 || (keep != nil && !keep(ln)) {
			continue
		}
		// nothing here reads an image, and its base64 was most of a big transcript's bytes
		lines = append(lines, string(utilfn.StripBase64Data(ln)))
	}
	if err := scanner.Err(); err != nil {
		log.Printf("usagestats: reading %s stopped early: %v", path, err)
	}
	return lines
}

func readLines(path string) []string {
	return scanLines(path, nil)
}

// filterUsageLines returns the subset of lines that could carry Claude token usage — only assistant
// messages hold a "usage" object, so a line lacking that substring can never produce a record
// (extractClaude would skip it anyway). Dropping them avoids a full json.Unmarshal of every
// user/tool/summary line, the dominant per-file cost. Non-destructive: the input is left intact for
// callers that also try a Codex parse on the same lines. Output through extractClaude is identical
// to parsing every line (Codex-shaped lines never match: "total_token_usage" has no leading quote
// before "usage", and any stray match isn't type:"assistant" so it yields no record).
func filterUsageLines(lines []string) []string {
	var out []string
	for _, ln := range lines {
		if strings.Contains(ln, string(usageMarker)) {
			out = append(out, ln)
		}
	}
	return out
}

// aiTitleMarker is what a Claude ai-title line contains: the session's running name, read for the
// per-session view.
var aiTitleMarker = []byte(`"ai-title"`)

// readClaudeLines reads a Claude transcript, keeping only usage-bearing lines (see filterUsageLines)
// and ai-title lines as they stream past, so the rest of the file is never held.
func readClaudeLines(path string) []string {
	return scanLines(path, isClaudeLine)
}

// inWindow reports whether the file at path was modified at/after cutoff. A zero cutoff
// (windowDays <= 0) means all-time — always true. Unstatable files are excluded.
func inWindow(path string, cutoff time.Time) bool {
	if cutoff.IsZero() {
		return true
	}
	info, err := os.Stat(path)
	if err != nil {
		return false
	}
	return !info.ModTime().Before(cutoff)
}

// scanKind identifies which parser a scanFile needs.
type scanKind uint8

const (
	scanClaude scanKind = iota
	scanCodex
	scanOpencode
	scanPi
	scanAgy
	// an opencode storage/session info file: no usage, only the session's directory and title
	scanOpencodeInfo
)

func (k scanKind) harness() string {
	switch k {
	case scanCodex:
		return "codex"
	case scanOpencode, scanOpencodeInfo:
		return "opencode"
	case scanPi:
		return "pi"
	case scanAgy:
		return "agy"
	default:
		return "claude"
	}
}

// scanFile is one transcript to parse, tagged with the parser it needs. cutoff is the authoritative
// timestamp window for the file (used by the OpenCode walker, which cannot prune by modtime).
// session is the harness's session id, read off the path. metaPath is the file that holds that
// session's cwd and title: the session's own transcript, so a subagent file never names its parent.
type scanFile struct {
	path     string
	kind     scanKind
	cutoff   time.Time
	session  string
	metaPath string
}

// metaFile is the scanFile to parse for f's session cwd and title; its path is empty when the
// session has no such file.
func (f scanFile) metaFile() scanFile {
	kind := f.kind
	if kind == scanOpencode {
		kind = scanOpencodeInfo
	}
	return scanFile{path: f.metaPath, kind: kind, session: f.session, metaPath: f.metaPath}
}

// sessionTranscript returns the session transcript that the second path segment of path under root
// names. Claude and Pi both keep a session at <slug>/<stem>.jsonl and its subagents' files under
// <slug>/<stem>/, so every file of a session shares the stem.
func sessionTranscript(root, path string) string {
	rel, err := filepath.Rel(root, path)
	if err != nil {
		return path
	}
	segs := strings.Split(filepath.ToSlash(rel), "/")
	n := min(2, len(segs))
	stem := strings.TrimSuffix(segs[n-1], ".jsonl")
	return filepath.Join(root, filepath.Join(segs[:n-1]...), stem+".jsonl")
}

// SessionIdOf is the session id the scan gives the transcript at path: its file stem, and for Pi, whose
// session file is <timestamp>_<id>.jsonl, the part after the last "_".
func SessionIdOf(harness, path string) string {
	stem := strings.TrimSuffix(filepath.Base(path), ".jsonl")
	if harness == "pi" {
		stem = stem[strings.LastIndex(stem, "_")+1:]
	}
	return stem
}

// walkClaudeFiles collects in-window Claude transcript files (recursively, so subagent dirs are
// included), pruning by modtime against cutoff and skipping the backend's own headless passes —
// those tokens are real, but they are Wave's maintenance work rather than the user's agent activity. The real
// projects root brings its archive along (sessionarchive moves engine workers' and temp folders' sessions there).
func walkClaudeFiles(root string, cutoff time.Time) []scanFile {
	return walkClaudeFilesSince(root, cutoff, cutoff)
}

// walkClaudeFilesSince is walkClaudeFiles with a cutoff of its own for subagent files (those under a subagents dir)
func walkClaudeFilesSince(root string, cutoff, subagentCutoff time.Time) []scanFile {
	files := walkClaudeRoot(root, cutoff, subagentCutoff)
	if archive := sessionarchive.ArchiveOf(root); archive != "" {
		files = append(files, walkClaudeRoot(archive, cutoff, subagentCutoff)...)
	}
	return files
}

func walkClaudeRoot(root string, cutoff, subagentCutoff time.Time) []scanFile {
	var files []scanFile
	headlessSlug := agentobserve.HeadlessAgentSlug()
	_ = filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if d.IsDir() {
			if headlessSlug != "" && d.Name() == headlessSlug {
				return filepath.SkipDir
			}
			return nil
		}
		if !strings.HasSuffix(path, ".jsonl") {
			return nil
		}
		fileCutoff := cutoff
		if _, sub := claudeSessionOf(path); sub {
			fileCutoff = subagentCutoff
		}
		if inWindow(path, fileCutoff) {
			transcript := sessionTranscript(root, path)
			files = append(files, scanFile{path: path, kind: scanClaude, session: SessionIdOf(scanClaude.harness(), transcript), metaPath: transcript})
		}
		return nil
	})
	return files
}

// walkCodexFiles collects in-window Codex rollout files (rollout-*.jsonl), pruning by modtime.
func walkCodexFiles(root string, cutoff time.Time) []scanFile {
	var files []scanFile
	_ = filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return nil
		}
		name := d.Name()
		if !strings.HasPrefix(name, "rollout-") || !strings.HasSuffix(name, ".jsonl") {
			return nil
		}
		if inWindow(path, cutoff) {
			files = append(files, scanFile{path: path, kind: scanCodex, session: strings.TrimSuffix(name, ".jsonl"), metaPath: path})
		}
		return nil
	})
	return files
}

// walkOpencodeFiles collects OpenCode assistant-message JSON files under the message root. Message
// timestamps are the authoritative window (a file may be written long after the message it holds),
// so every file is walked without inWindow pruning and the exact timestamp cutoff is stored on each
// scanFile for the parser to apply. A message sits at <root>/<sessionID>/<messageID>.json; its
// session's directory and title are in the sibling storage/session/<projectID>/<sessionID>.json.
func walkOpencodeFiles(root string, cutoff time.Time) []scanFile {
	infoBySession := map[string]string{}
	_ = filepath.WalkDir(filepath.Join(filepath.Dir(root), "session"), func(path string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() && strings.HasSuffix(path, ".json") {
			infoBySession[strings.TrimSuffix(d.Name(), ".json")] = path
		}
		return nil
	})
	var files []scanFile
	_ = filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".json") {
			return nil
		}
		session := filepath.Base(filepath.Dir(path))
		files = append(files, scanFile{path: path, kind: scanOpencode, cutoff: cutoff, session: session, metaPath: infoBySession[session]})
		return nil
	})
	return files
}

// parseEach reads + parses each transcript concurrently (through parseCache, so an unchanged file is not read
// again), bounded to NumCPU workers, and returns each file's records at its index in files: uncut, and shared with
// the cache, so not to be modified.
func parseEach(files []scanFile) [][]Record {
	return parseEachWith(files, 0)
}

func parseEachWith(files []scanFile, workers int) [][]Record {
	parses := parseEachFileWith(files, workers)
	results := make([][]Record, len(parses))
	for i, p := range parses {
		results[i] = p.records
	}
	return results
}

// parseEachFile is parseEach with each file's whole parse: its records and, for a Claude file, its oversized tool
// results.
func parseEachFile(files []scanFile) []fileParse {
	return parseEachFileWith(files, 0)
}

// parseEachFileWith is parseEachFile on at most workers files at once (<= 0: one per core, fewer when memory is short).
func parseEachFileWith(files []scanFile, workers int) []fileParse {
	if workers <= 0 {
		// one per core, cut to what the memory available right now holds: each worker holds a whole transcript
		workers = memutil.Workers(runtime.NumCPU())
	}
	if workers < 1 {
		workers = 1
	}
	results := make([]fileParse, len(files))
	sem := make(chan struct{}, workers)
	var wg sync.WaitGroup
	for i, f := range files {
		wg.Add(1)
		sem <- struct{}{}
		go func(i int, f scanFile) {
			defer wg.Done()
			defer func() { <-sem }()
			results[i] = cachedFileParse(f)
		}(i, f)
	}
	wg.Wait()
	return results
}

// parseFiles reads + parses each transcript concurrently (through parseCache, so an unchanged file
// is not read again), bounded to NumCPU workers, and returns the concatenated records, each file's
// cut to its scanFile cutoff and not deduped across files. The all-time corpus is GBs across thousands of files, and
// a single-threaded json.Unmarshal per line dominated load time; fanning the per-file parse across
// cores is the bulk of the speedup. Result order is unspecified — callers dedupe + bucket, both
// order-independent. Codex files are read whole (the model lives on a turn_context line, so they
// can't be pre-filtered); Claude files skip lines that can't carry usage (readClaudeLines). OpenCode
// files are whole-file JSON with the message timestamp as the window, and Pi files are whole
// v3 sessions read via pisession with the entry timestamp as the window.
func parseFiles(files []scanFile) []Record {
	return parseFilesWith(files, 0)
}

// parseFilesWith is parseFiles on at most workers files at once (<= 0: one per core).
// The records are counted first and copied once into a slice of that size: growing it by appends made several
// copies of every record.
func parseFilesWith(files []scanFile, workers int) []Record {
	perFile := parseEachWith(files, workers)
	keeps := func(r *Record, cutoff time.Time) bool {
		return cutoff.IsZero() || !r.TS.Before(cutoff)
	}
	n := 0
	for i, recs := range perFile {
		for j := range recs {
			if keeps(&recs[j], files[i].cutoff) {
				n++
			}
		}
	}
	records := make([]Record, 0, n)
	for i, recs := range perFile {
		for j := range recs {
			if keeps(&recs[j], files[i].cutoff) {
				records = append(records, recs[j])
			}
		}
	}
	return records
}

// parseFile reads one transcript into its records, whatever their age: the window is applied by the
// caller, so one parse serves every window. Records are deduped within the file, which a later
// corpus-wide dedupe leaves unchanged (it keeps the largest output per ID either way) and which
// keeps the streaming snapshots out of the cache. The same read takes the cwd and title the file
// holds, so the session directory costs no second pass. A Claude file also gives its oversized tool results.
func parseFile(f scanFile) fileParse {
	var p fileParse
	switch f.kind {
	case scanCodex:
		lines := readLines(f.path)
		p.records = extractCodex(lines)
		p.cwd = codexCwd(lines)
	case scanOpencode:
		if data, err := os.ReadFile(f.path); err == nil {
			if rec, ok := extractOpencode(data); ok {
				p.records = []Record{rec}
			}
		}
	case scanOpencodeInfo:
		var info struct {
			Directory string `json:"directory"`
			Title     string `json:"title"`
		}
		if data, err := os.ReadFile(f.path); err == nil && json.Unmarshal(data, &info) == nil {
			p.cwd, p.title = info.Directory, info.Title
		}
	case scanPi:
		file, err := pisession.Read(f.path)
		if err != nil {
			return p
		}
		p.records = extractPi(file, time.Time{})
		p.cwd = file.Header.Cwd
		if branch, err := file.ActiveBranch(); err == nil {
			name, firstUser := pisession.BranchMeta(branch)
			p.title = name
			if p.title == "" {
				p.title = firstUser
			}
		}
	case scanAgy:
		p.records = extractAgy(readAgyLines(f.path))
	default:
		lines, big := readClaudeFile(f.path)
		recs := dedupe(extractClaude(lines))
		session, sub := claudeSessionOf(f.path)
		title := lastAiTitle(lines)
		for i := range recs {
			recs[i].Session, recs[i].Sub, recs[i].Title = session, sub, title
			if p.cwd == "" {
				p.cwd = recs[i].Cwd
			}
		}
		nameTools(lines, big)
		for i := range big {
			big[i].Session, big[i].Sub = session, sub
		}
		p.records, p.big, p.title = recs, big, title
	}
	if f.session != "" {
		for i := range p.records {
			p.records[i].Session = f.session
		}
	}
	p.title = clipTitle(p.title)
	// the parse cache keeps these for wavesrv's life: no spare room left over from the appends that built them
	p.records, p.big = trimmed(p.records), trimmed(p.big)
	return p
}

// trimmed is s in a backing array of its own length, s itself when it has no spare room.
func trimmed[T any](s []T) []T {
	if cap(s) == len(s) {
		return s
	}
	if len(s) == 0 {
		return nil
	}
	return append([]T(nil), s...)
}

// codexCwd returns the cwd on a rollout's session_meta line.
func codexCwd(lines []string) string {
	for _, line := range lines {
		if !strings.Contains(line, `"session_meta"`) {
			continue
		}
		var rec struct {
			Type    string `json:"type"`
			Payload struct {
				Cwd string `json:"cwd"`
			} `json:"payload"`
		}
		if json.Unmarshal([]byte(line), &rec) == nil && rec.Type == "session_meta" && rec.Payload.Cwd != "" {
			return rec.Payload.Cwd
		}
	}
	return ""
}

// maxTitleRunes bounds a session title: a pi title can be a whole first prompt, and every title is
// held in the parse cache and sent with each usage reply.
const maxTitleRunes = 200

// clipTitle cuts a title to its first line and to maxTitleRunes.
func clipTitle(title string) string {
	title, _, _ = strings.Cut(strings.TrimSpace(title), "\n")
	title = strings.TrimSpace(title)
	if r := []rune(title); len(r) > maxTitleRunes {
		return string(r[:maxTitleRunes])
	}
	return title
}

// fileParse is one file's parsed records and oversized tool results, and the cwd and title it holds.
type fileParse struct {
	records []Record
	big     []BigToolResult
	cwd     string
	title   string
}

// statEntry is one file's parse and the modtime and size it was read at.
type statEntry[V any] struct {
	mod  time.Time
	size int64
	v    V
}

// inflightRead is a read under way: its waiters block on done, then take v.
type inflightRead[V any] struct {
	done chan struct{}
	v    V
}

// statCache holds one parse of each file by key, read again only when the file's modtime or size differs from the
// one the cached parse was read at, and reads a file at most once at a time: a caller that finds the read under way
// waits on it. K says which parse a key names, so two parses of one file never read each other's entries. The values
// are shared with the cache and must not be modified.
// ponytail: unbounded, an entry stays until its file is found missing or wavesrv exits; evict entries no recent
// call read if its memory matters.
type statCache[K comparable, V any] struct {
	entries  sync.Map // K -> statEntry[V]
	mu       sync.Mutex
	inflight map[K]*inflightRead[V]
}

func newStatCache[K comparable, V any]() *statCache[K, V] {
	return &statCache[K, V]{inflight: map[K]*inflightRead[V]{}}
}

// Delete drops key's entry.
func (c *statCache[K, V]) Delete(key K) { c.entries.Delete(key) }

func (c *statCache[K, V]) inflightCount() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return len(c.inflight)
}

// get returns key's parse of the file at path: the cached one while the file's modtime and size are those it was
// read at, else what read returns, which it then caches. A file that cannot be stat'd drops its entry and gives V's
// zero value.
func (c *statCache[K, V]) get(key K, path string, read func() V) V {
	info, err := os.Stat(path)
	if err != nil {
		c.entries.Delete(key)
		var zero V
		return zero
	}
	fresh := func() (V, bool) {
		if v, ok := c.entries.Load(key); ok {
			if e := v.(statEntry[V]); e.size == info.Size() && e.mod.Equal(info.ModTime()) {
				return e.v, true
			}
		}
		var zero V
		return zero, false
	}
	if v, ok := fresh(); ok {
		return v
	}
	c.mu.Lock()
	// a read that finished since the check above stored its parse before leaving inflight
	if v, ok := fresh(); ok {
		c.mu.Unlock()
		return v
	}
	if r, ok := c.inflight[key]; ok {
		c.mu.Unlock()
		<-r.done
		return r.v
	}
	r := &inflightRead[V]{done: make(chan struct{})}
	c.inflight[key] = r
	c.mu.Unlock()
	defer func() {
		c.mu.Lock()
		delete(c.inflight, key)
		c.mu.Unlock()
		close(r.done)
	}()
	r.v = read()
	c.entries.Store(key, statEntry[V]{mod: info.ModTime(), size: info.Size(), v: r.v})
	return r.v
}

// parseCache holds each scanned file's records by path. Reading and parsing the transcripts is nearly
// all of a scan and most of them are finished sessions that never change, so a repeat scan re-reads
// only the files written since the last one. The Usage surface fires several scans at once, and on a cold cache
// each would otherwise parse the same transcripts beside the others.
var parseCache = newStatCache[string, fileParse]()

// readFileParse is parseFile, a seam for the inflight test
var readFileParse = parseFile

func inflightCount() int { return parseCache.inflightCount() }

// cachedFileParse returns f's parse, reading the file only when its modtime or size differs from the
// cached one. A file another scan is reading is waited on, not read again. The returned slices are shared with
// the cache and must not be modified.
func cachedFileParse(f scanFile) fileParse {
	return parseCache.get(f.path, f.path, func() fileParse { return readFileParse(f) })
}

// SessionMeta is what a session's own transcript says about it. Cwd and Title are empty when the
// harness records none.
type SessionMeta struct {
	Harness string
	Session string
	Cwd     string
	Title   string
}

// sessionMetas returns one SessionMeta per (harness, session) among buckets, read from the session's
// own transcript. That file is parsed even when the walk pruned it, so a session whose only usage in
// the window is a subagent's still gets its cwd and title.
func sessionMetas(buckets []Bucket, files []scanFile) []SessionMeta {
	type sessionKey struct{ harness, session string }
	metaFiles := map[sessionKey]scanFile{}
	for _, f := range files {
		metaFiles[sessionKey{f.kind.harness(), f.session}] = f.metaFile()
	}
	seen := map[sessionKey]bool{}
	var metas []SessionMeta
	for _, b := range buckets {
		k := sessionKey{b.Harness, b.Session}
		if seen[k] {
			continue
		}
		seen[k] = true
		p := cachedFileParse(metaFiles[k])
		metas = append(metas, SessionMeta{Harness: b.Harness, Session: b.Session, Cwd: p.cwd, Title: p.title})
	}
	return metas
}

// scanRoots walks the Claude, Codex, OpenCode, Pi, and agy transcript roots, prunes Claude/Codex files by
// modtime to the window (with a 1-day margin), parses + dedups the records, keeps those inside the
// window, and returns buckets and the directory of the sessions they name. Missing roots yield nothing.
func scanRoots(claudeRoot, codexRoot, opencodeRoot, piRoot, agyRoot string, windowDays int) ([]Bucket, []SessionMeta) {
	return scanRootsWith(claudeRoot, codexRoot, opencodeRoot, piRoot, agyRoot, windowDays, 0)
}

// scanRootsWith is scanRoots parsing on at most workers files at once (<= 0: one per core).
func scanRootsWith(claudeRoot, codexRoot, opencodeRoot, piRoot, agyRoot string, windowDays, workers int) ([]Bucket, []SessionMeta) {
	var cutoff, since time.Time
	if windowDays > 0 {
		cutoff = time.Now().AddDate(0, 0, -windowDays-1)
		since = windowStart(time.Now(), windowDays)
	}
	files := append(walkClaudeFiles(claudeRoot, cutoff), walkCodexFiles(codexRoot, cutoff)...)
	files = append(files, walkOpencodeFiles(opencodeRoot, since)...)
	files = append(files, walkPiFiles(piRoot, since)...)
	files = append(files, walkAgyFiles(agyRoot, since)...)
	// a transcript modified inside the window still holds every earlier turn of its session, so the
	// modtime prune alone let a long-running session pull days from before the window into it
	perFile := parseEachWith(files, workers)
	buckets := bucketRefs(dedupedRefs(perFile, func(i int, r *Record) bool {
		cutoff := files[i].cutoff
		return (cutoff.IsZero() || !r.TS.Before(cutoff)) && (since.IsZero() || !r.TS.Before(since))
	}))
	return buckets, sessionMetas(buckets, files)
}

// windowStart is local midnight windowDays-1 days before now: the window is whole local days with
// today included, the same days the frontend's per-week totals count.
func windowStart(now time.Time, windowDays int) time.Time {
	y, m, d := now.AddDate(0, 0, -(windowDays - 1)).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, now.Location())
}

// WindowStartDay is the first local day ("YYYY-MM-DD") of the last windowDays, the Kept argument for that window;
// "" for all-time (0).
func WindowStartDay(windowDays int) string {
	if windowDays <= 0 {
		return ""
	}
	return windowStart(time.Now(), windowDays).Format("2006-01-02")
}

// ScanUsage aggregates usage from the user's Claude, Codex, OpenCode, Pi, and agy transcripts within
// the last windowDays (0 = all-time), with one SessionMeta per (harness, session) that has a bucket.
func ScanUsage(windowDays int) ([]Bucket, []SessionMeta, error) {
	return ScanUsageWith(windowDays, 0)
}

// ScanUsageWith is ScanUsage parsing on at most workers files at once (<= 0: one per core), for a background scan
// that should leave the machine room.
func ScanUsageWith(windowDays, workers int) ([]Bucket, []SessionMeta, error) {
	home := wavebase.GetHomeDir()
	buckets, sessions := scanRootsWith(
		filepath.Join(wavebase.ClaudeDir(home), "projects"),
		filepath.Join(home, ".codex", "sessions"),
		filepath.Join(home, ".local", "share", "opencode", "storage", "message"),
		filepath.Join(home, ".pi", "agent", "sessions"),
		filepath.Join(home, ".gemini", "antigravity-cli", "brain"),
		windowDays,
		workers,
	)
	return buckets, sessions, nil
}

// subagentsDir derives the Claude Code subagents directory for a parent transcript path:
// <dir>/<basename without .jsonl>/subagents. Mirrors the unexported helper in
// pkg/wshrpc/wshserver; kept local rather than shared to avoid a cross-package dependency for a
// two-line path join.
func subagentsDir(parentPath string) string {
	base := strings.TrimSuffix(filepath.Base(parentPath), ".jsonl")
	return filepath.Join(filepath.Dir(parentPath), base, "subagents")
}

// piSubagentRecords walks the pi-subagents child-session root for a parent session file:
// <parent-without-.jsonl>/<runId>/run-<idx>/session.jsonl, recursively so a nested subagent (its
// own children live under its run-0/session dir) is included too. A parent that spawned none has
// no such dir and yields nothing. Only files that parse as Pi v3 sessions are kept — a run dir can
// hold other jsonl (status/events logs) that must never bill.
func piSubagentRecords(parentPath string) []Record {
	var recs []Record
	root := strings.TrimSuffix(parentPath, ".jsonl")
	_ = filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".jsonl") {
			return nil
		}
		recs = append(recs, cachedTranscript(transcriptPiChild, path).own...)
		return nil
	})
	return recs
}

// Subagents are separate Claude Code transcript files under the parent's subagents dir, walked
// recursively so a nested subagent (one that itself spawned children) is included too. A parent
// that spawned none has no such dir and yields nothing. Subagents are a Claude-only concept, so
// only the Claude parser runs here.
func subagentRecords(parentPath string) []Record {
	var recs []Record
	_ = filepath.WalkDir(subagentsDir(parentPath), func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".jsonl") {
			return nil
		}
		recs = append(recs, cachedTranscript(transcriptSubagent, path).own...)
		return nil
	})
	return recs
}

// transcriptKind says how a transcript file is parsed. One file has a parse of each kind it is asked as, and no kind
// reads another's entry: a subagent file is read through readClaudeLines and its claude records alone count, while the
// same path asked as a parent is read whole and parsed as whatever shape it is.
type transcriptKind uint8

const (
	// a transcript TranscriptUsage or LastCacheWrite is asked about, parsed as its shape
	transcriptParent transcriptKind = iota
	// a Claude subagent file under a parent's subagents dir
	transcriptSubagent
	// a pi-subagents child session under a pi parent's file stem
	transcriptPiChild
)

type transcriptKey struct {
	kind transcriptKind
	path string
}

// transcriptFold says which other files a parent's own records are composed with.
type transcriptFold uint8

const (
	foldNone transcriptFold = iota
	// a Claude parent with claude records of its own: its subagents dir (a codex parent never counts one)
	foldClaudeSubagents
	// a pi parent: its child sessions
	foldPiChildren
)

// transcriptParse is what one transcript file gives TranscriptUsage and LastCacheWrite, read once per change of the
// file. A subagent or child entry holds its records in own alone.
type transcriptParse struct {
	// the file's claude records, extractClaude(filterUsageLines(lines)): all LastCacheWrite reads. Empty for an agy
	// transcript, whose lines are never read whole: its steps are agy's own types and none is a claude "assistant"
	// line, so extractClaude would find nothing there either.
	claude []Record
	// the file's own records, as its shape parses them, with no subagent or child session folded in
	own  []Record
	fold transcriptFold
}

// transcriptCache holds the parse of each transcript by (kind, path), under the same stat-key and in-flight rules as
// parseCache. It is a cache of its own because parseCache holds ScanUsage's parse of the same Claude files, which
// differs (deduped within the file, with cwd, title and big tool results): neither reads the other's entries.
var transcriptCache = newStatCache[transcriptKey, transcriptParse]()

func cachedTranscript(kind transcriptKind, path string) transcriptParse {
	return transcriptCache.get(transcriptKey{kind, path}, path, func() transcriptParse { return parseTranscript(kind, path) })
}

// parseTranscript reads one transcript file as kind. Claude parser first; Codex fallback when the Claude parse is
// empty.
func parseTranscript(kind transcriptKind, path string) transcriptParse {
	switch kind {
	case transcriptSubagent:
		return transcriptParse{own: extractClaude(readClaudeLines(path))}
	case transcriptPiChild:
		// only a file that parses as a Pi v3 session counts: a run dir can hold other jsonl (status/events logs)
		// that must never bill
		file, err := pisession.Read(path)
		if err != nil {
			return transcriptParse{}
		}
		return transcriptParse{own: extractPi(file, time.Time{})}
	}
	// an agy transcript is read through its planner-response filter: its other steps are never
	// usage and a tool result can run past a megabyte.
	if isAgyTranscriptPath(path) {
		return transcriptParse{own: extractAgy(readAgyLines(path))}
	}
	lines := readLines(path)
	if len(lines) == 0 {
		return transcriptParse{}
	}
	// Claude parse runs on the usage-filtered subset; the Codex fallback needs the full lines (its
	// model + token counts live on non-usage lines), so filterUsageLines must not mutate `lines`.
	p := transcriptParse{claude: extractClaude(filterUsageLines(lines))}
	switch {
	// opencode shadows are the plugin's usage records, none of which the claude/codex parsers
	// understand — route them to the opencode parser before the claude/codex attempts run.
	case isOpencodeShadowPath(path):
		p.own = extractOpencodeShadow(lines)
	// native Pi sessions are their own versioned JSONL shape that neither the claude nor codex
	// heuristics can parse — route them to the Pi parser before those fallbacks run. Like Claude,
	// the parent's total folds in its subagent sessions (pi-subagents writes them under the parent's
	// own file stem) so a fan-out session does not under-report.
	case isPiTranscriptPath(path):
		if file, err := pisession.Read(path); err == nil {
			p.own, p.fold = extractPi(file, time.Time{}), foldPiChildren
		}
	// Codex rollouts have no subagent dir, so the fallback path keeps the parent's records alone.
	case len(p.claude) == 0:
		p.own = extractCodex(lines)
	default:
		p.own, p.fold = p.claude, foldClaudeSubagents
	}
	return p
}

// transcriptRecords returns one transcript file's records — plus any subagent transcripts a Claude parent
// spawned — as raw (un-deduped) records. A subagent's tokens bill to the account exactly like the parent's, so a
// per-session total that omitted them would under-report any session that fanned out to subagents. The result is a
// slice of the caller's own: the parent's parse is shared with the cache, so appending to it would write into its
// backing array beside every other caller.
func transcriptRecords(path string) []Record {
	p := cachedTranscript(transcriptParent, path)
	switch p.fold {
	case foldClaudeSubagents:
		return slices.Concat(p.own, subagentRecords(path))
	case foldPiChildren:
		return slices.Concat(p.own, piSubagentRecords(path))
	}
	return slices.Clone(p.own)
}

// TranscriptUsage parses one transcript file — and the subagent transcripts it spawned — into
// per-(provider, model, day) buckets, reusing the same dedup + bucket accounting as the Usage
// surface. The per-session analogue of ScanUsage. Empty/unreadable/unknown-shape files return nil.
// Each file is read again only when its size or modtime changed.
func TranscriptUsage(path string) ([]Bucket, error) {
	recs := transcriptRecords(path)
	if len(recs) == 0 {
		return nil, nil
	}
	return bucket(dedupe(recs)), nil
}

// CacheWrite is the most recent prompt-cache-writing message in a transcript.
type CacheWrite struct {
	TS      time.Time
	OneHour bool // true if this write used the extended 1h TTL bucket (else the default 5m bucket)
}

// LastCacheWrite finds the most recent assistant record with cache-write activity in the
// transcript at path, and reports which TTL bucket it used. Only Claude transcripts carry this
// concept (extractClaude yields nothing for a Codex-shaped file, so this returns nil for those).
// Returns nil (no error) when the transcript has no cache-write activity, is empty, or is missing.
func LastCacheWrite(path string) (*CacheWrite, error) {
	// the parent's claude records alone: no subagent's, and none of the codex, agy or pi records TranscriptUsage counts
	var last *Record
	for _, r := range cachedTranscript(transcriptParent, path).claude {
		if r.CacheCreate <= 0 {
			continue
		}
		if last == nil || r.TS.After(last.TS) {
			rc := r
			last = &rc
		}
	}
	if last == nil {
		return nil, nil
	}
	return &CacheWrite{TS: last.TS, OneHour: last.CacheCreate1h > 0}, nil
}

// sumRecordsSinceCutoffs returns, per cutoff (positionally), the summed token total of
// records at/after that cutoff. A zero cutoff means all-time (every record counts).
func sumRecordsSinceCutoffs(records []Record, cutoffs []time.Time) []int {
	out := make([]int, len(cutoffs))
	for _, r := range records {
		tokens := r.Input + r.Output + r.Reasoning + r.CacheRead + r.CacheCreate
		for i, c := range cutoffs {
			if c.IsZero() || !r.TS.Before(c) {
				out[i] += tokens
			}
		}
	}
	return out
}

// WindowTokens sums Claude-only deduped token totals for records at/after each cutoff,
// across the Claude transcript root. Codex is excluded — rate-limit windows are
// Claude.ai-specific. Returns one total per cutoff, positionally.
func WindowTokens(cutoffs []time.Time) ([]int, error) {
	home := wavebase.GetHomeDir()
	claudeRoot := filepath.Join(wavebase.ClaudeDir(home), "projects")

	var earliest time.Time
	for _, c := range cutoffs {
		if !c.IsZero() && (earliest.IsZero() || c.Before(earliest)) {
			earliest = c
		}
	}
	// prune files by modtime against the earliest cutoff (with the existing 1-day margin)
	var prune time.Time
	if !earliest.IsZero() {
		prune = earliest.AddDate(0, 0, -1)
	}

	records := parseFiles(walkClaudeFiles(claudeRoot, prune))
	return sumRecordsSinceCutoffs(dedupe(records), cutoffs), nil
}
