// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"regexp"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const editsSessionID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"

func editsGit(t *testing.T, dir string, args ...string) string {
	t.Helper()
	out, err := exec.Command("git", append([]string{"-c", "user.name=t", "-c", "user.email=t@t", "-C", dir}, args...)...).CombinedOutput()
	if err != nil {
		t.Fatalf("git %s: %v\n%s", strings.Join(args, " "), err, out)
	}
	return strings.TrimSpace(string(out))
}

// editsRepo commits files into a fresh repository and returns its root.
func editsRepo(t *testing.T, files map[string]string) string {
	t.Helper()
	// git reports the resolved top level (/private/var on a Mac, where the temp dir is under /var), and the
	// transcript paths below are built from this dir: resolve it so both spell the same root
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	editsGit(t, dir, "init", "-q", "-b", "main")
	for p, c := range files {
		abs := filepath.Join(dir, filepath.FromSlash(p))
		if err := os.MkdirAll(filepath.Dir(abs), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(abs, []byte(c), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	editsGit(t, dir, "add", "-A")
	editsGit(t, dir, "commit", "-q", "-m", "init")
	return dir
}

// editsTranscript is <tmp>/config/projects/p/<id>.jsonl, so its file history sits beside it, not under HOME.
func editsTranscript(t *testing.T) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "config", "projects", "p", editsSessionID+".jsonl")
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	return p
}

var transcriptSeq atomic.Int64

type transcriptCall struct {
	name  string
	input map[string]any
}

// transcriptLines renders the extra records, then each call as a tool_use plus its successful result,
// timestamped from a second after now so the session starts after the repository's commit.
func transcriptLines(t *testing.T, cwd string, calls []transcriptCall, extra ...map[string]any) []byte {
	t.Helper()
	var buf bytes.Buffer
	put := func(v map[string]any) {
		b, err := json.Marshal(v)
		if err != nil {
			t.Fatal(err)
		}
		buf.Write(b)
		buf.WriteByte('\n')
	}
	ts := time.Now().Add(time.Second)
	for _, e := range extra {
		e["timestamp"] = ts.Format(time.RFC3339Nano)
		put(e)
	}
	for i, c := range calls {
		ts = ts.Add(time.Second)
		// unique across calls: a transcript appended to twice must not repeat a tool_use id, which Parse takes once
		id := fmt.Sprintf("tu%d-%d", transcriptSeq.Add(1), i)
		put(map[string]any{"type": "assistant", "timestamp": ts.Format(time.RFC3339Nano), "cwd": cwd,
			"message": map[string]any{"content": []any{map[string]any{"type": "tool_use", "id": id, "name": c.name, "input": c.input}}}})
		put(map[string]any{"type": "user", "timestamp": ts.Format(time.RFC3339Nano), "cwd": cwd,
			"message": map[string]any{"content": []any{map[string]any{"type": "tool_result", "tool_use_id": id, "content": "ok"}}}})
	}
	return buf.Bytes()
}

func appendTranscript(t *testing.T, path string, b []byte) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	f, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if _, err := f.Write(b); err != nil {
		t.Fatal(err)
	}
}

// captureLog collects the std logger's output for the test, without its date prefix.
func captureLog(t *testing.T) *bytes.Buffer {
	var buf bytes.Buffer
	prevOut, prevFlags := log.Writer(), log.Flags()
	log.SetOutput(&buf)
	log.SetFlags(0)
	t.Cleanup(func() {
		log.SetOutput(prevOut)
		log.SetFlags(prevFlags)
	})
	return &buf
}

// editsLogLines returns the agentedits lines logged for one transcript.
func editsLogLines(buf *bytes.Buffer, transcript string) []string {
	var out []string
	prefix := fmt.Sprintf("agentedits: transcript=%q ", transcript)
	for _, ln := range strings.Split(buf.String(), "\n") {
		if strings.HasPrefix(ln, prefix) {
			out = append(out, ln)
		}
	}
	return out
}

func agentEdits(t *testing.T, cwd, transcript string) *wshrpc.CommandGitAgentEditsRtnData {
	t.Helper()
	rtn, err := (&WshServer{}).GitAgentEditsCommand(context.Background(), wshrpc.CommandGitAgentEditsData{Cwd: cwd, TranscriptPath: transcript})
	if err != nil {
		t.Fatalf("GitAgentEditsCommand: %v", err)
	}
	return rtn
}

func TestGitAgentEditsNothingToShowHasAReason(t *testing.T) {
	repo := editsRepo(t, map[string]string{"a.txt": "a\n"})
	cases := map[string]struct{ cwd, transcript string }{
		"empty transcript path": {repo, ""},
		"not a repository":      {t.TempDir(), editsTranscript(t)},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			rtn := agentEdits(t, c.cwd, c.transcript)
			if rtn.Base != "" || rtn.End != "" {
				t.Errorf("base..end = %q..%q, want empty", rtn.Base, rtn.End)
			}
			if rtn.Reason == "" {
				t.Error("reason is empty, want the caption for an empty answer")
			}
			if rtn.Files == nil || len(rtn.Files) != 0 {
				t.Errorf("files = %#v, want an empty list", rtn.Files)
			}
		})
	}
}

func TestGitAgentEditsSubfolderCwdGetsCwdRelativePaths(t *testing.T) {
	repo := editsRepo(t, map[string]string{"sub/a.txt": "one\ntwo\n", "root.txt": "r\n"})
	cwd := filepath.Join(repo, "sub")
	transcript := editsTranscript(t)
	appendTranscript(t, transcript, transcriptLines(t, cwd, []transcriptCall{
		{"Write", map[string]any{"file_path": filepath.Join(cwd, "new.txt"), "content": "new\n"}},
		// no file-history record for a.txt: its pre-image is the session-start commit's
		{"Edit", map[string]any{"file_path": filepath.Join(cwd, "a.txt"), "old_string": "two", "new_string": "TWO"}},
		{"Edit", map[string]any{"file_path": filepath.Join(repo, "root.txt"), "old_string": "r", "new_string": "R"}},
		{"Bash", map[string]any{"command": "ls"}},
	}, map[string]any{"type": "file-history-delta", "trackingPath": filepath.Join(cwd, "new.txt"),
		"backup": map[string]any{"backupFileName": nil, "version": 1}}))

	rtn := agentEdits(t, cwd, transcript)
	if rtn.Base == "" {
		t.Fatalf("base is empty, reason %q", rtn.Reason)
	}
	want := []wshrpc.GitAgentEditFile{{Path: "a.txt", Flag: "approximate"}, {Path: "new.txt"}}
	if !reflect.DeepEqual(rtn.Files, want) {
		t.Errorf("files = %+v, want %+v", rtn.Files, want)
	}
	if rtn.BashCalls != 1 {
		t.Errorf("bashcalls = %d, want 1", rtn.BashCalls)
	}
	names := strings.Split(editsGit(t, repo, "diff", "--name-only", rtn.Base, rtn.End), "\n")
	sort.Strings(names)
	if wantNames := []string{"root.txt", "sub/a.txt", "sub/new.txt"}; !reflect.DeepEqual(names, wantNames) {
		t.Errorf("diff B H = %v, want %v", names, wantNames)
	}
	if got := editsGit(t, repo, "show", rtn.End+":sub/a.txt"); got != "one\nTWO" {
		t.Errorf("H:sub/a.txt = %q, want the edit applied", got)
	}
}

var editsLogLine = regexp.MustCompile(`^agentedits: transcript="[^"]*" calls=(\d+) files=(\d+) cache=(hit|reuse|miss) ms=\d+( err=".*")?$`)

// editsCaches is the cache= field of each agentedits line logged for one transcript.
func editsCaches(t *testing.T, buf *bytes.Buffer, transcript string) []string {
	t.Helper()
	var caches []string
	for _, ln := range editsLogLines(buf, transcript) {
		m := editsLogLine.FindStringSubmatch(ln)
		if m == nil {
			t.Fatalf("log line %q does not match the format", ln)
		}
		caches = append(caches, m[3])
	}
	return caches
}

// A transcript that grew without a new edit call (text, a read, a system record) keeps the B..H it had.
func TestGitAgentEditsCachesUntilATranscriptGrows(t *testing.T) {
	buf := captureLog(t)
	repo := editsRepo(t, map[string]string{"a.txt": "a\n"})
	transcript := editsTranscript(t)
	appendTranscript(t, transcript, transcriptLines(t, repo, []transcriptCall{
		{"Write", map[string]any{"file_path": filepath.Join(repo, "b.txt"), "content": "b\n"}},
	}))
	subagent := filepath.Join(strings.TrimSuffix(transcript, ".jsonl"), "subagents", "agent-1.jsonl")
	appendTranscript(t, subagent, transcriptLines(t, repo, nil, map[string]any{"type": "user", "cwd": repo}))

	first := agentEdits(t, repo, transcript)
	second := agentEdits(t, repo, transcript)
	if first.Base == "" || second.Base != first.Base || second.End != first.End {
		t.Errorf("second call = %s..%s, want the first's %s..%s", second.Base, second.End, first.Base, first.End)
	}
	appendTranscript(t, transcript, []byte(`{"type":"system"}`+"\n"))
	agentEdits(t, repo, transcript)
	agentEdits(t, repo, transcript)
	appendTranscript(t, subagent, []byte(`{"type":"system"}`+"\n"))
	agentEdits(t, repo, transcript)

	got := editsLogLines(buf, transcript)
	var caches []string
	for _, ln := range got {
		m := editsLogLine.FindStringSubmatch(ln)
		if m == nil {
			t.Fatalf("log line %q does not match the format", ln)
		}
		if m[1] != "1" || m[2] != "1" {
			t.Errorf("log line %q: want calls=1 files=1", ln)
		}
		caches = append(caches, m[3])
	}
	if want := []string{"miss", "hit", "reuse", "hit", "reuse"}; !reflect.DeepEqual(caches, want) {
		t.Errorf("cache per call = %v, want %v", caches, want)
	}
}

// What changes B or H builds again: a new edit call, HEAD moving. A Bash call keeps B..H and updates the count.
func TestGitAgentEditsRebuildsOnlyWhenTheBuildInputsChange(t *testing.T) {
	buf := captureLog(t)
	repo := editsRepo(t, map[string]string{"a.txt": "a\n"})
	transcript := editsTranscript(t)
	appendTranscript(t, transcript, transcriptLines(t, repo, []transcriptCall{
		{"Write", map[string]any{"file_path": filepath.Join(repo, "b.txt"), "content": "b\n"}},
	}))
	first := agentEdits(t, repo, transcript)

	appendTranscript(t, transcript, transcriptLines(t, repo, []transcriptCall{{"Bash", map[string]any{"command": "ls"}}}))
	bash := agentEdits(t, repo, transcript)
	if bash.Base != first.Base || bash.End != first.End {
		t.Errorf("after a Bash call = %s..%s, want the kept %s..%s", bash.Base, bash.End, first.Base, first.End)
	}
	if bash.BashCalls != 1 {
		t.Errorf("bashcalls after a Bash call = %d, want 1", bash.BashCalls)
	}

	appendTranscript(t, transcript, transcriptLines(t, repo, []transcriptCall{
		{"Write", map[string]any{"file_path": filepath.Join(repo, "c.txt"), "content": "c\n"}},
	}))
	edit := agentEdits(t, repo, transcript)
	if len(edit.Files) != 2 {
		t.Errorf("after a second Write the list has %d files, want 2", len(edit.Files))
	}

	editsGit(t, repo, "commit", "-q", "--allow-empty", "-m", "moves HEAD")
	appendTranscript(t, transcript, []byte(`{"type":"system"}`+"\n"))
	agentEdits(t, repo, transcript)

	if want := []string{"miss", "reuse", "miss", "miss"}; !reflect.DeepEqual(editsCaches(t, buf, transcript), want) {
		t.Errorf("cache per call (first, Bash, Write, HEAD moved) = %v, want %v", editsCaches(t, buf, transcript), want)
	}
}

// An edit that could not apply takes its post-image from the working tree, which moves without the transcript:
// such a build is redone when that file changed on disk, and kept while it did not (a session with one such file
// built B and H again on every growth of its transcript, 6 to 13 s each on 2026-12-01).
func TestGitAgentEditsRebuildsAnOutsideFileWhenItChanges(t *testing.T) {
	buf := captureLog(t)
	repo := editsRepo(t, map[string]string{"a.txt": "one\n"})
	transcript := editsTranscript(t)
	appendTranscript(t, transcript, transcriptLines(t, repo, []transcriptCall{
		{"Edit", map[string]any{"file_path": filepath.Join(repo, "a.txt"), "old_string": "missing", "new_string": "x"}},
	}))
	file := filepath.Join(repo, "a.txt")
	// a file written while a build ran is not trusted to be the one the build read: age it past that window
	settle := func() {
		old := time.Now().Add(-time.Minute)
		if err := os.Chtimes(file, old, old); err != nil {
			t.Fatal(err)
		}
	}
	settle()
	agentEdits(t, repo, transcript)

	appendTranscript(t, transcript, []byte(`{"type":"system"}`+"\n"))
	agentEdits(t, repo, transcript)

	if err := os.WriteFile(file, []byte("two!\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	settle()
	appendTranscript(t, transcript, []byte(`{"type":"system"}`+"\n"))
	rtn := agentEdits(t, repo, transcript)
	if got := editsGit(t, repo, "show", rtn.End+":a.txt"); got != "two!" {
		t.Errorf("H:a.txt = %q, want the working tree's new content", got)
	}
	if want := []string{"miss", "reuse", "miss"}; !reflect.DeepEqual(editsCaches(t, buf, transcript), want) {
		t.Errorf("cache per call (first, grown, file changed) = %v, want %v", editsCaches(t, buf, transcript), want)
	}
}

// A file written during the build may be newer than what the build read: that answer is not kept across a growth.
func TestGitAgentEditsDoesNotKeepAnOutsideFileWrittenDuringTheBuild(t *testing.T) {
	buf := captureLog(t)
	repo := editsRepo(t, map[string]string{"a.txt": "one\n"})
	transcript := editsTranscript(t)
	appendTranscript(t, transcript, transcriptLines(t, repo, []transcriptCall{
		{"Edit", map[string]any{"file_path": filepath.Join(repo, "a.txt"), "old_string": "missing", "new_string": "x"}},
	}))
	later := time.Now().Add(time.Minute)
	if err := os.Chtimes(filepath.Join(repo, "a.txt"), later, later); err != nil {
		t.Fatal(err)
	}
	agentEdits(t, repo, transcript)
	appendTranscript(t, transcript, []byte(`{"type":"system"}`+"\n"))
	agentEdits(t, repo, transcript)
	if want := []string{"miss", "miss"}; !reflect.DeepEqual(editsCaches(t, buf, transcript), want) {
		t.Errorf("cache per call = %v, want %v", editsCaches(t, buf, transcript), want)
	}
}

// The card, the rail and the Cockpit ask for one transcript at page load: overlapping builds wrote the same loose
// objects, and on Windows one of them failed with "unable to write file .git/objects/..: Permission denied".
func TestGitAgentEditsConcurrentCallsBuildOnce(t *testing.T) {
	buf := captureLog(t)
	repo := editsRepo(t, map[string]string{"a.txt": "a\n"})
	transcript := editsTranscript(t)
	var calls []transcriptCall
	for i := range 6 {
		calls = append(calls, transcriptCall{"Write", map[string]any{"file_path": filepath.Join(repo, fmt.Sprintf("new%d.txt", i)), "content": fmt.Sprintf("new %d\n", i)}})
	}
	appendTranscript(t, transcript, transcriptLines(t, repo, calls))

	const n = 8
	type result struct {
		rtn *wshrpc.CommandGitAgentEditsRtnData
		err error
	}
	results := make([]result, n)
	start := make(chan struct{})
	var wg sync.WaitGroup
	for i := range results {
		wg.Add(1)
		go func() {
			defer wg.Done()
			<-start
			rtn, err := (&WshServer{}).GitAgentEditsCommand(context.Background(), wshrpc.CommandGitAgentEditsData{Cwd: repo, TranscriptPath: transcript})
			results[i] = result{rtn, err}
		}()
	}
	close(start)
	wg.Wait()

	first := results[0]
	for i, r := range results {
		if r.err != nil {
			t.Fatalf("call %d: %v", i, r.err)
		}
		if r.rtn.Base == "" || r.rtn.Base != first.rtn.Base || r.rtn.End != first.rtn.End {
			t.Errorf("call %d = %s..%s (reason %q), want the first's %s..%s", i, r.rtn.Base, r.rtn.End, r.rtn.Reason, first.rtn.Base, first.rtn.End)
		}
		if len(r.rtn.Files) != len(calls) {
			t.Errorf("call %d lists %d files, want %d", i, len(r.rtn.Files), len(calls))
		}
	}
	misses, hits := 0, 0
	for _, ln := range editsLogLines(buf, transcript) {
		switch {
		case strings.Contains(ln, " cache=miss "):
			misses++
		case strings.Contains(ln, " cache=hit "):
			hits++
		}
	}
	if misses != 1 || hits != n-1 {
		t.Errorf("builds = %d, cache hits = %d, want 1 build and %d hits", misses, hits, n-1)
	}
}

// The rail asks from the agent's cwd and another view from the repository root: each keeps its own cached answer
// instead of the two evicting each other's from one slot, and no build lock outlives its builds.
func TestGitAgentEditsTwoCwdsOnOneTranscriptKeepTheirCaches(t *testing.T) {
	buf := captureLog(t)
	repo := editsRepo(t, map[string]string{"sub/a.txt": "a\n"})
	sub := filepath.Join(repo, "sub")
	transcript := editsTranscript(t)
	appendTranscript(t, transcript, transcriptLines(t, sub, []transcriptCall{
		{"Write", map[string]any{"file_path": filepath.Join(sub, "b.txt"), "content": "b\n"}},
	}))

	for range 2 {
		agentEdits(t, repo, transcript)
		agentEdits(t, sub, transcript)
	}
	var caches []string
	for _, ln := range editsLogLines(buf, transcript) {
		if m := editsLogLine.FindStringSubmatch(ln); m != nil {
			caches = append(caches, m[3])
		}
	}
	if want := []string{"miss", "miss", "hit", "hit"}; !reflect.DeepEqual(caches, want) {
		t.Errorf("cache per call (root, sub, root, sub) = %v, want %v", caches, want)
	}
	agentEditsCache.Lock()
	held := len(agentEditsCache.building)
	agentEditsCache.Unlock()
	if held != 0 {
		t.Errorf("%d build locks left after every build ended, want 0", held)
	}
}

// the checkout and anchor are kept between reads, so each way HEAD can move must make the next read follow it
func TestGitAgentEditsFollowsAMovedHead(t *testing.T) {
	// commitA commits a.txt's content in dir, dated before the session so it becomes the anchor
	commitA := func(t *testing.T, dir, content string) {
		if err := os.WriteFile(filepath.Join(dir, "a.txt"), []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
		cmd := exec.Command("git", "-c", "user.name=t", "-c", "user.email=t@t", "-C", dir, "commit", "-q", "-am", "move")
		cmd.Env = append(os.Environ(), "GIT_COMMITTER_DATE="+time.Now().Add(-time.Hour).Format(time.RFC3339))
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git commit: %v\n%s", err, out)
		}
	}
	cases := map[string]struct {
		prepare func(t *testing.T, repo string) (cwd string)
		move    func(t *testing.T, cwd string)
	}{
		"commit on the branch": {
			move: func(t *testing.T, cwd string) { commitA(t, cwd, "one\nzwei\n") },
		},
		"switch to another branch": {
			prepare: func(t *testing.T, repo string) string {
				editsGit(t, repo, "switch", "-q", "-c", "other")
				commitA(t, repo, "one\nzwei\n")
				editsGit(t, repo, "switch", "-q", "main")
				return repo
			},
			move: func(t *testing.T, cwd string) { editsGit(t, cwd, "switch", "-q", "other") },
		},
		"commit with the refs packed": {
			prepare: func(t *testing.T, repo string) string {
				editsGit(t, repo, "pack-refs", "--all")
				return repo
			},
			move: func(t *testing.T, cwd string) {
				commitA(t, cwd, "one\nzwei\n")
				editsGit(t, cwd, "pack-refs", "--all")
			},
		},
		"commit in a linked worktree": {
			prepare: func(t *testing.T, repo string) string {
				wt := filepath.Join(t.TempDir(), "wt")
				editsGit(t, repo, "worktree", "add", "-q", "-b", "feature", wt)
				return wt
			},
			move: func(t *testing.T, cwd string) { commitA(t, cwd, "one\nzwei\n") },
		},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			repo := editsRepo(t, map[string]string{"a.txt": "one\ntwo\n"})
			cwd := repo
			if c.prepare != nil {
				cwd = c.prepare(t, repo)
			}
			transcript := editsTranscript(t)
			// no file-history record: a.txt's pre-image is read at the anchor
			appendTranscript(t, transcript, transcriptLines(t, cwd, []transcriptCall{
				{"Edit", map[string]any{"file_path": filepath.Join(cwd, "a.txt"), "old_string": "one", "new_string": "ONE"}},
			}))
			if got := editsGit(t, cwd, "show", agentEdits(t, cwd, transcript).Base+":a.txt"); got != "one\ntwo" {
				t.Fatalf("B:a.txt = %q before the move", got)
			}
			c.move(t, cwd)
			appendTranscript(t, transcript, []byte(`{"type":"system"}`+"\n"))
			if got := editsGit(t, cwd, "show", agentEdits(t, cwd, transcript).Base+":a.txt"); got != "one\nzwei" {
				t.Errorf("B:a.txt = %q after the move, want the moved HEAD's one\\nzwei", got)
			}
		})
	}
}

func TestGitAgentEditsLogsTheErrorOnAFailure(t *testing.T) {
	buf := captureLog(t)
	repo := editsRepo(t, map[string]string{"a.txt": "a\n"})
	// a directory where the transcript should be cannot be read
	transcript := filepath.Join(t.TempDir(), editsSessionID+".jsonl")
	if err := os.Mkdir(transcript, 0o755); err != nil {
		t.Fatal(err)
	}
	_, err := (&WshServer{}).GitAgentEditsCommand(context.Background(), wshrpc.CommandGitAgentEditsData{Cwd: repo, TranscriptPath: transcript})
	if err == nil {
		t.Fatal("want an error for an unreadable transcript")
	}
	got := editsLogLines(buf, transcript)
	if len(got) != 1 || !strings.HasSuffix(got[0], fmt.Sprintf(" err=%q", err.Error())) {
		t.Errorf("log lines = %q, want one ending in err=%q", got, err.Error())
	}
}

// caseRepo is a repository holding src/Foo.txt with core.ignorecase set as given, plus a transcript whose
// Edit names it as SRC/foo.txt; withBackup adds the file-history-delta and its backup file.
func caseRepo(t *testing.T, ignorecase string, withBackup bool) (repo, transcript string) {
	t.Helper()
	repo = editsRepo(t, map[string]string{"src/Foo.txt": "one\ntwo\n"})
	editsGit(t, repo, "config", "core.ignorecase", ignorecase)
	transcript = editsTranscript(t)
	spelled := filepath.Join(repo, "SRC", "foo.txt")
	var extra []map[string]any
	if withBackup {
		dir := filepath.Join(filepath.Dir(filepath.Dir(filepath.Dir(transcript))), "file-history", editsSessionID)
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "foo@v1"), []byte("one\ntwo\n"), 0o644); err != nil {
			t.Fatal(err)
		}
		extra = append(extra, map[string]any{"type": "file-history-delta", "trackingPath": spelled,
			"backup": map[string]any{"backupFileName": "foo@v1", "version": 1}})
	}
	appendTranscript(t, transcript, transcriptLines(t, repo, []transcriptCall{
		{"Edit", map[string]any{"file_path": spelled, "old_string": "two", "new_string": "TWO"}},
	}, extra...))
	return repo, transcript
}

func TestGitAgentEditsMapsAnotherCaseOntoTheTreeSpelling(t *testing.T) {
	cases := map[string]struct {
		backup bool
		flag   string
	}{
		"with a backup":    {true, ""},
		"without a backup": {false, "approximate"},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			repo, transcript := caseRepo(t, "true", c.backup)
			rtn := agentEdits(t, repo, transcript)
			if rtn.Base == "" {
				t.Fatalf("base is empty, reason %q", rtn.Reason)
			}
			if want := []wshrpc.GitAgentEditFile{{Path: "src/Foo.txt", Flag: c.flag}}; !reflect.DeepEqual(rtn.Files, want) {
				t.Errorf("files = %+v, want %+v", rtn.Files, want)
			}
			if got := editsGit(t, repo, "diff", "--name-status", rtn.Base, rtn.End); got != "M\tsrc/Foo.txt" {
				t.Errorf("diff --name-status B H = %q, want one M line for src/Foo.txt", got)
			}
		})
	}
}

func TestGitAgentEditsKeepsTheSpellingWithoutIgnorecase(t *testing.T) {
	repo, transcript := caseRepo(t, "false", true)
	rtn := agentEdits(t, repo, transcript)
	if want := []wshrpc.GitAgentEditFile{{Path: "SRC/foo.txt"}}; !reflect.DeepEqual(rtn.Files, want) {
		t.Errorf("files = %+v, want %+v", rtn.Files, want)
	}
}

func TestGitAgentEditsCreatedFileKeepsTheAgentSpelling(t *testing.T) {
	repo := editsRepo(t, map[string]string{"src/Foo.txt": "one\n"})
	editsGit(t, repo, "config", "core.ignorecase", "true")
	transcript := editsTranscript(t)
	appendTranscript(t, transcript, transcriptLines(t, repo, []transcriptCall{
		{"Write", map[string]any{"file_path": filepath.Join(repo, "SRC", "New.txt"), "content": "new\n"}},
	}))
	rtn := agentEdits(t, repo, transcript)
	if want := []wshrpc.GitAgentEditFile{{Path: "SRC/New.txt", Flag: "approximate"}}; !reflect.DeepEqual(rtn.Files, want) {
		t.Errorf("files = %+v, want %+v", rtn.Files, want)
	}
}

func TestGitAgentEditsCacheDropsTheLeastRecentlyAskedTranscript(t *testing.T) {
	agentEditsCache.Lock()
	prev := agentEditsCache.m
	agentEditsCache.m = map[string]agentEditsEntry{}
	agentEditsCache.Unlock()
	t.Cleanup(func() {
		agentEditsCache.Lock()
		agentEditsCache.m = prev
		agentEditsCache.Unlock()
	})
	now := time.Now()
	for i := range maxAgentEdits {
		storeAgentEdits(fmt.Sprintf("t%d", i), agentEditsEntry{used: now.Add(time.Duration(i) * time.Second)})
	}
	storeAgentEdits("t0", agentEditsEntry{used: now.Add(time.Hour)})
	storeAgentEdits("new", agentEditsEntry{used: now.Add(2 * time.Hour)})
	m := agentEditsCache.m
	_, kept := m["t0"]
	_, dropped := m["t1"]
	if len(m) != maxAgentEdits || !kept || dropped {
		t.Errorf("cache = %d entries, t0 kept %v, t1 kept %v; want %d, t0 kept, t1 (least recent) dropped", len(m), kept, dropped, maxAgentEdits)
	}
}
