// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package agentedits rebuilds the files one Claude Code agent changed itself. It replays the Edit, Write and
// MultiEdit calls of the agent's transcript over Claude Code's file-history backups (each file's pre-image) to
// get the post-image, then writes two synthetic commits, B (the files as the agent first found them) and H (as
// it left them), so the Diff surface can read the agent's own edits as an ordinary B..H range through
// GitAgentEditsCommand. Replay (agentedits.go) is pure Go over transcript lines and file contents; commits.go
// builds B and H with a private GIT_INDEX_FILE.
package agentedits

import (
	"bufio"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

type Flag string

const (
	Approximate Flag = "approximate" // no file-history record: the pre-image is the base content
	Outside     Flag = "outside"     // an edit could not apply: something else changed the file
)

const (
	transcriptExt = ".jsonl"
	subagentsDir  = "subagents"
	historyDir    = "file-history"

	toolEdit       = "Edit"
	toolWrite      = "Write"
	toolMultiEdit  = "MultiEdit"
	toolBash       = "Bash"
	toolPowerShell = "PowerShell"
)

// Log is one transcript plus its subagent transcripts.
type Log struct {
	SessionStart int64  // unix seconds of the first timestamped record; 0 = none
	SessionCwd   string // the cwd the transcript records
	EditCalls    int    // successful Edit/Write/MultiEdit calls
	BashCalls    int    // shell calls, Bash and PowerShell: what they changed is not in the transcript

	backupDir string            // <file-history>/<sessionId>
	calls     []editCall        // successful calls, in timestamp order
	pre       map[string]backup // earliest backup per absolute slash path (pathKey)
}

type File struct {
	Path       string // repo-relative, forward slashes
	Pre        []byte
	PreExists  bool
	Post       []byte
	PostExists bool
	Flag       Flag // "" when exact
}

// Reader returns a file's content by repo-relative path; ok=false means the file is absent there.
type Reader func(repoPath string) (content []byte, ok bool, err error)

type backup struct {
	path    string  // absolute, forward slashes
	name    *string // nil: the file did not exist
	version int
}

type editOp struct {
	OldString  string `json:"old_string"`
	NewString  string `json:"new_string"`
	ReplaceAll bool   `json:"replace_all"`
}

type editCall struct {
	path    string // absolute, forward slashes
	write   bool
	content string   // Write
	edits   []editOp // Edit (one) or MultiEdit
	ts      time.Time
}

type toolInput struct {
	FilePath string `json:"file_path"`
	Content  string `json:"content"`
	editOp
	Edits []editOp `json:"edits"`
}

type backupJSON struct {
	BackupFileName *string `json:"backupFileName"`
	Version        int     `json:"version"`
}

type record struct {
	Type         string      `json:"type"`
	Timestamp    string      `json:"timestamp"`
	Cwd          string      `json:"cwd"`
	TrackingPath string      `json:"trackingPath"`
	Backup       *backupJSON `json:"backup"`
	Snapshot     *struct {
		TrackedFileBackups map[string]backupJSON `json:"trackedFileBackups"`
	} `json:"snapshot"`
	Message *struct {
		Content json.RawMessage `json:"content"`
	} `json:"message"`
}

type block struct {
	Type      string          `json:"type"`
	ID        string          `json:"id"`
	Name      string          `json:"name"`
	Input     json.RawMessage `json:"input"`
	ToolUseID string          `json:"tool_use_id"`
	IsError   bool            `json:"is_error"`
}

// pending is a tool_use seen in one transcript, resolved once every transcript's results are read.
type pending struct {
	id   string
	name string
	in   *toolInput // Edit/Write/MultiEdit with a file_path; nil otherwise
	cwd  string
	ts   time.Time
}

// backupKey is one file-history record exactly, so a repeat of it is kept once.
type backupKey struct {
	path    string
	name    string
	null    bool
	version int
}

// FileHistoryDir is where Claude Code keeps the backups of the transcript's session: beside the transcript's
// own config dir when it sits at <config>/projects/<p>/<id>.jsonl, else under CLAUDE_CONFIG_DIR or ~/.claude.
func FileHistoryDir(transcriptPath string) string {
	projects := filepath.Dir(filepath.Dir(transcriptPath))
	if filepath.Base(projects) == "projects" {
		return filepath.Join(filepath.Dir(projects), historyDir)
	}
	if d := os.Getenv("CLAUDE_CONFIG_DIR"); d != "" {
		return filepath.Join(d, historyDir)
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return filepath.Join(".claude", historyDir)
	}
	return filepath.Join(home, ".claude", historyDir)
}

// SubagentTranscripts lists <transcript minus .jsonl>/subagents/*.jsonl, sorted.
func SubagentTranscripts(transcriptPath string) ([]string, error) {
	dir := filepath.Join(strings.TrimSuffix(transcriptPath, transcriptExt), subagentsDir)
	entries, err := os.ReadDir(dir)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("reading subagent transcripts: %w", err)
	}
	var out []string
	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(e.Name(), transcriptExt) {
			out = append(out, filepath.Join(dir, e.Name()))
		}
	}
	sort.Strings(out)
	return out, nil
}

// Parse reads the transcript and its subagent transcripts. Only the parent's records give pre-images:
// subagent transcripts carry no file-history records.
func Parse(transcriptPath, fileHistoryDir string) (*Log, error) {
	return NewParser(transcriptPath, fileHistoryDir).Parse()
}

// Parser parses one transcript and its subagent transcripts again and again, each time reading only the lines a
// file gained since the last parse: a live agent's transcript grows every turn, and reparsing it from byte 0
// cost seconds per call on long sessions.
type Parser struct {
	mu         sync.Mutex
	transcript string
	backupDir  string
	files      map[string]*fileState
}

func NewParser(transcriptPath, fileHistoryDir string) *Parser {
	sessionID := strings.TrimSuffix(filepath.Base(transcriptPath), transcriptExt)
	return &Parser{transcript: transcriptPath, backupDir: filepath.Join(fileHistoryDir, sessionID), files: map[string]*fileState{}}
}

// Parse reads what each file gained since the last call and resolves every file's records into a fresh Log.
// A file that shrank or whose parsed bytes changed is read again from the start.
func (p *Parser) Parse() (*Log, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	subs, err := SubagentTranscripts(p.transcript)
	if err != nil {
		return nil, err
	}
	paths := append([]string{p.transcript}, subs...)
	states := make([]*fileState, len(paths))
	files := make(map[string]*fileState, len(paths))
	for i, f := range paths {
		s := p.files[f]
		if s == nil {
			s = newFileState()
		}
		if err := s.read(f, i == 0); err != nil {
			return nil, err
		}
		states[i], files[f] = s, s
	}
	p.files = files
	return resolve(p.backupDir, states), nil
}

// Fingerprint hashes everything Replay and BuildCommits read from the log: the session start, the backup folder,
// each pre-image record and every edit call in order. Two parses of a transcript that only gained records other than
// successful edits (text, reads, Bash calls, results) share it, so the caller can keep the B..H it already built.
// BashCalls is left out: it rides on the answer, not on B or H.
func (l *Log) Fingerprint() string {
	h := sha256.New()
	put := func(s string) {
		fmt.Fprintf(h, "%d:%s", len(s), s)
	}
	put(strconv.FormatInt(l.SessionStart, 10))
	put(l.backupDir)
	keys := make([]string, 0, len(l.pre))
	for k := range l.pre {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, k := range keys {
		b := l.pre[k]
		put(k)
		put(b.path)
		if b.name == nil {
			put("\x00none")
		} else {
			put(*b.name)
		}
		put(strconv.Itoa(b.version))
	}
	for _, c := range l.calls {
		put(c.path)
		put(strconv.FormatBool(c.write))
		put(c.content)
		put(strconv.Itoa(len(c.edits)))
		for _, e := range c.edits {
			put(e.OldString)
			put(e.NewString)
			put(strconv.FormatBool(e.ReplaceAll))
		}
	}
	return hex.EncodeToString(h.Sum(nil))
}

// tailLen is how many bytes before a file's parsed end are kept to tell a rewritten file from a grown one.
const tailLen = 64

// fileState is one transcript file's records parsed so far. Each file keeps its own, merged in file order by
// resolve, so a grown file or a newly listed subagent transcript is read on its own and the result still matches
// one pass over every file in order.
type fileState struct {
	off  int64  // bytes parsed: always the end of a complete line
	tail []byte // the last bytes before off
	cwd  string
	last time.Time

	start      int64  // unix seconds of the first timestamped record; 0 = none
	sessionCwd string // the first cwd recorded
	rawPre     []backup
	preSeen    map[backupKey]bool
	uses       []pending
	seen       map[string]bool // tool_use ids already taken
	results    map[string]bool // tool_use_id -> is_error
}

func newFileState() *fileState {
	return &fileState{preSeen: map[backupKey]bool{}, seen: map[string]bool{}, results: map[string]bool{}}
}

func (s *fileState) read(file string, parent bool) error {
	f, err := os.Open(file)
	if err != nil {
		return fmt.Errorf("reading transcript: %w", err)
	}
	defer f.Close()
	if s.off > 0 && !s.intact(f) {
		*s = *newFileState()
	}
	if _, err := f.Seek(s.off, io.SeekStart); err != nil {
		return fmt.Errorf("reading transcript %s: %w", file, err)
	}
	r := bufio.NewReaderSize(f, 64*1024)
	for {
		ln, err := r.ReadBytes('\n')
		if err == io.EOF {
			// an unterminated last line may still be being written: it is read whole once it ends
			return nil
		}
		if err != nil {
			return fmt.Errorf("reading transcript %s: %w", file, err)
		}
		s.off += int64(len(ln))
		s.keepTail(ln)
		s.line(ln, parent)
	}
}

// intact reports whether the file still holds the bytes parsed so far: no shorter, and the same bytes before off.
func (s *fileState) intact(f *os.File) bool {
	fi, err := f.Stat()
	if err != nil || fi.Size() < s.off {
		return false
	}
	buf := make([]byte, len(s.tail))
	_, err = f.ReadAt(buf, s.off-int64(len(buf)))
	return err == nil && bytes.Equal(buf, s.tail)
}

func (s *fileState) keepTail(ln []byte) {
	if len(ln) >= tailLen {
		s.tail = append(s.tail[:0], ln[len(ln)-tailLen:]...)
		return
	}
	s.tail = append(s.tail, ln...)
	if over := len(s.tail) - tailLen; over > 0 {
		s.tail = append(s.tail[:0], s.tail[over:]...)
	}
}

func (s *fileState) line(ln []byte, parent bool) {
	if len(bytes.TrimSpace(ln)) == 0 {
		return
	}
	var rec record
	if json.Unmarshal(ln, &rec) != nil {
		return
	}
	if rec.Cwd != "" {
		s.cwd = rec.Cwd
		if s.sessionCwd == "" {
			s.sessionCwd = rec.Cwd
		}
	}
	if ts, err := time.Parse(time.RFC3339Nano, rec.Timestamp); err == nil {
		s.last = ts
		if s.start == 0 {
			s.start = ts.Unix()
		}
	}
	s.take(&rec, parent)
}

func (s *fileState) take(rec *record, parent bool) {
	switch rec.Type {
	case "file-history-delta":
		if parent && rec.Backup != nil && rec.TrackingPath != "" {
			s.addPre(rec.TrackingPath, *rec.Backup)
		}
	case "file-history-snapshot":
		if parent && rec.Snapshot != nil {
			for tp, b := range rec.Snapshot.TrackedFileBackups {
				s.addPre(tp, b)
			}
		}
	case "assistant", "user":
		// other record types (api-request-blob) echo tool_use blocks that are not the agent's calls
		for _, b := range contentBlocks(rec) {
			switch {
			case rec.Type == "assistant" && b.Type == "tool_use" && !s.seen[b.ID]:
				s.seen[b.ID] = true
				s.uses = append(s.uses, pending{id: b.ID, name: b.Name, in: editInput(b), cwd: s.cwd, ts: s.last})
			case rec.Type == "user" && b.Type == "tool_result":
				s.results[b.ToolUseID] = b.IsError
			}
		}
	}
}

// addPre keeps a backup record as recorded. Snapshots repeat every tracked file each turn, and an exact repeat
// never changes which backup is earliest, so it is kept once: the state lives as long as its parser.
func (s *fileState) addPre(trackingPath string, b backupJSON) {
	k := backupKey{path: trackingPath, null: b.BackupFileName == nil, version: b.Version}
	if b.BackupFileName != nil {
		k.name = *b.BackupFileName
	}
	if s.preSeen[k] {
		return
	}
	s.preSeen[k] = true
	s.rawPre = append(s.rawPre, backup{path: trackingPath, name: b.BackupFileName, version: b.Version})
}

// editInput decodes an Edit/Write/MultiEdit input when its line is read, so a resumed parse never decodes it
// again and other tools' inputs are not kept.
func editInput(b block) *toolInput {
	if b.Name != toolEdit && b.Name != toolWrite && b.Name != toolMultiEdit {
		return nil
	}
	var in toolInput
	if json.Unmarshal(b.Input, &in) != nil || in.FilePath == "" {
		return nil
	}
	return &in
}

func contentBlocks(rec *record) []block {
	if rec.Message == nil || len(rec.Message.Content) == 0 || rec.Message.Content[0] != '[' {
		return nil
	}
	var blocks []block
	if json.Unmarshal(rec.Message.Content, &blocks) != nil {
		return nil
	}
	return blocks
}

// resolve merges the files' records, parent first, into a fresh Log. It only reads the states, so the next
// Parse continues from them.
func resolve(backupDir string, files []*fileState) *Log {
	parent := files[0]
	l := &Log{SessionStart: parent.start, SessionCwd: parent.sessionCwd, backupDir: backupDir, pre: map[string]backup{}}
	for _, b := range parent.rawPre {
		b.path = absPath(b.path, l.SessionCwd)
		k := pathKey(b.path)
		if cur, ok := l.pre[k]; !ok || b.version < cur.version {
			l.pre[k] = b
		}
	}
	// the first file to record a tool_use id owns it, and file order breaks timestamp ties
	seen := map[string]bool{}
	var uses []pending
	for _, f := range files {
		for _, u := range f.uses {
			if !seen[u.id] {
				seen[u.id] = true
				uses = append(uses, u)
			}
		}
	}
	// a shell call counts even when it failed or is still running: either may have changed files
	for _, u := range uses {
		if u.name == toolBash || u.name == toolPowerShell {
			l.BashCalls++
		}
	}
	sort.SliceStable(uses, func(i, j int) bool { return uses[i].ts.Before(uses[j].ts) })
	for _, u := range uses {
		if u.in == nil {
			continue
		}
		if isErr, done := result(files, u.id); !done || isErr {
			continue
		}
		cwd := u.cwd
		if cwd == "" {
			cwd = l.SessionCwd
		}
		c := editCall{path: absPath(u.in.FilePath, cwd), ts: u.ts}
		switch u.name {
		case toolWrite:
			c.write, c.content = true, u.in.Content
		case toolEdit:
			c.edits = []editOp{u.in.editOp}
		case toolMultiEdit:
			c.edits = u.in.Edits
		}
		l.EditCalls++
		l.calls = append(l.calls, c)
	}
	return l
}

// result is a tool_use's outcome as the last file to record it says, as one pass over the files in order leaves it.
func result(files []*fileState, id string) (isErr, done bool) {
	for i := len(files) - 1; i >= 0; i-- {
		if isErr, ok := files[i].results[id]; ok {
			return isErr, true
		}
	}
	return false, false
}

// absPath makes a recorded path absolute against cwd, with forward slashes.
func absPath(p, cwd string) string {
	p = strings.ReplaceAll(p, `\`, "/")
	if !filepath.IsAbs(filepath.FromSlash(p)) && cwd != "" {
		p = strings.ReplaceAll(cwd, `\`, "/") + "/" + p
	}
	return path.Clean(p)
}

// pathKey compares paths the way the filesystem does: case-insensitively on Windows.
func pathKey(p string) string {
	if runtime.GOOS == "windows" {
		return strings.ToLower(p)
	}
	return p
}

// repoRel returns abs relative to root with forward slashes, or ok=false when it is outside root.
func repoRel(abs, root string) (string, bool) {
	root = strings.TrimSuffix(absPath(root, ""), "/")
	if len(abs) <= len(root)+1 || abs[len(root)] != '/' || pathKey(abs[:len(root)]) != pathKey(root) {
		return "", false
	}
	return abs[len(root)+1:], true
}

// Replay rebuilds each file the agent changed inside repoRoot. spell maps a repo-relative path onto the
// spelling every read and the result use (nil keeps it as recorded); base reads the file at the session start
// (for paths with no file-history record), worktree reads it now (for files changed outside the agent).
func Replay(l *Log, repoRoot string, spell func(string) string, base, worktree Reader) ([]File, error) {
	type group struct {
		rel   string
		key   string
		calls []editCall
	}
	groups := map[string]*group{}
	var order []*group
	for _, c := range l.calls {
		rel, ok := repoRel(c.path, repoRoot)
		if !ok {
			continue
		}
		if spell != nil {
			rel = spell(rel)
		}
		k := pathKey(rel)
		g := groups[k]
		if g == nil {
			g = &group{rel: rel, key: pathKey(c.path)}
			groups[k] = g
			order = append(order, g)
		}
		g.calls = append(g.calls, c)
	}
	sort.Slice(order, func(i, j int) bool { return order[i].rel < order[j].rel })
	var out []File
	for _, g := range order {
		f, err := l.replayFile(g.rel, g.key, g.calls, base, worktree)
		if err != nil {
			return nil, err
		}
		if f.PreExists || f.PostExists {
			out = append(out, f)
		}
	}
	return out, nil
}

func (l *Log) replayFile(rel, key string, calls []editCall, base, worktree Reader) (File, error) {
	f := File{Path: rel}
	if err := l.preImage(&f, key, base); err != nil {
		return f, err
	}
	cur, exists := f.Pre, f.PreExists
	for _, c := range calls {
		var ok bool
		if c.write {
			cur, exists, ok = []byte(c.content), true, true
		} else {
			cur, ok = applyEdits(cur, exists, c.edits)
			exists = exists || ok
		}
		if !ok {
			content, present, err := worktree(rel)
			if err != nil {
				return f, fmt.Errorf("reading %s from the working tree: %w", rel, err)
			}
			f.Post, f.PostExists, f.Flag = content, present, Outside
			return f, nil
		}
	}
	f.Post, f.PostExists = cur, exists
	return f, nil
}

func (l *Log) preImage(f *File, key string, base Reader) error {
	if b, ok := l.pre[key]; ok {
		if b.name == nil {
			return nil
		}
		content, err := os.ReadFile(filepath.Join(l.backupDir, *b.name))
		if err == nil {
			f.Pre, f.PreExists = content, true
			return nil
		}
		if !errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("reading backup of %s: %w", f.Path, err)
		}
	}
	content, ok, err := base(f.Path)
	if err != nil {
		return fmt.Errorf("reading %s at session start: %w", f.Path, err)
	}
	f.Pre, f.PreExists, f.Flag = content, ok, Approximate
	return nil
}

// applyEdits replays Edit/MultiEdit the way Claude Code does: old_string matches LF-normalized content
// and the result keeps the file's line endings. ok=false when an edit cannot apply.
func applyEdits(content []byte, exists bool, edits []editOp) ([]byte, bool) {
	crlf := bytes.Contains(content, []byte("\r\n"))
	s := strings.ReplaceAll(string(content), "\r\n", "\n")
	for _, e := range edits {
		old := strings.ReplaceAll(e.OldString, "\r\n", "\n")
		repl := strings.ReplaceAll(e.NewString, "\r\n", "\n")
		if old == "" {
			// an empty old_string creates the file, and only an absent or empty one
			if exists && s != "" {
				return nil, false
			}
			s, exists = repl, true
			continue
		}
		if !exists {
			return nil, false
		}
		n := strings.Count(s, old)
		if n == 0 || (n > 1 && !e.ReplaceAll) {
			return nil, false
		}
		s = strings.ReplaceAll(s, old, repl)
	}
	if crlf {
		s = strings.ReplaceAll(s, "\n", "\r\n")
	}
	return []byte(s), true
}
