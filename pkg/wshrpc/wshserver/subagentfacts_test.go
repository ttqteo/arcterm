// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"fmt"
	"os"
	"os/user"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	tsPrompt = "2026-11-26T08:00:00.000Z"
	tsCall   = "2026-11-26T08:00:05.000Z"
	tsResult = "2026-11-26T08:00:09.000Z"
	tsEnd    = "2026-11-26T08:01:00.000Z"
)

func tsMs(t *testing.T, ts string) int64 {
	t.Helper()
	parsed, err := time.Parse(time.RFC3339Nano, ts)
	if err != nil {
		t.Fatal(err)
	}
	return parsed.UnixMilli()
}

func recPrompt(ts, prompt string) string {
	return `{"parentUuid":null,"isSidechain":true,"type":"user","message":{"role":"user","content":"` + prompt + `"},"timestamp":"` + ts + `"}`
}

func recToolUse(ts, id, name, input string) string {
	return `{"isSidechain":true,"message":{"type":"message","role":"assistant","content":[{"type":"tool_use","id":"` + id + `","name":"` + name + `","input":` + input + `}]},"type":"assistant","timestamp":"` + ts + `"}`
}

func recToolResult(ts, id string) string {
	return `{"isSidechain":true,"type":"user","message":{"role":"user","content":[{"tool_use_id":"` + id + `","type":"tool_result","content":"ok"}]},"timestamp":"` + ts + `"}`
}

func recFailedResult(ts, id string) string {
	return `{"isSidechain":true,"type":"user","message":{"role":"user","content":[{"tool_use_id":"` + id + `","type":"tool_result","is_error":true,"content":"no"}]},"timestamp":"` + ts + `"}`
}

func recText(ts, text string) string {
	return `{"isSidechain":true,"message":{"type":"message","role":"assistant","content":[{"type":"text","text":"` + text + `"}]},"type":"assistant","timestamp":"` + ts + `"}`
}

func recInterrupt(ts string) string {
	return `{"isSidechain":true,"type":"user","message":{"role":"user","content":[{"type":"text","text":"[Request interrupted by user for tool use]"}]},"timestamp":"` + ts + `"}`
}

// the interrupt marker as a bare-string user turn
func recInterruptString(ts string) string {
	return `{"isSidechain":true,"type":"user","message":{"role":"user","content":"[Request interrupted by user]"},"timestamp":"` + ts + `"}`
}

const recHook = `{"type":"attachment","attachment":{"type":"hook_success","hookName":"PostToolUse:Bash"}}`

// a replayed request, shaped as Claude Code writes it: its message holds tool_use blocks that are not the
// child's calls
const recBlob = `{"type":"api-request-blob","sessionId":"s","agentId":"a1","hash":"h","message":{"role":"assistant","content":[{"type":"tool_use","id":"toolu_blob","name":"Read","input":{}}]}}`

// recBigBlob is a recBlob padded to size bytes of a single line
func recBigBlob(size int) string {
	return strings.TrimSuffix(recBlob, "}") + `,"pad":"` + strings.Repeat("x", size) + `"}`
}

func newSubagentsDir(t *testing.T) (parent, subdir string) {
	t.Helper()
	dir := t.TempDir()
	parent = filepath.Join(dir, "sess.jsonl")
	if err := os.WriteFile(parent, []byte(`{"type":"user"}`+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	subdir = filepath.Join(dir, "sess", "subagents")
	if err := os.MkdirAll(subdir, 0o755); err != nil {
		t.Fatal(err)
	}
	return parent, subdir
}

func writeSubagent(t *testing.T, subdir, id string, recs ...string) string {
	t.Helper()
	path := filepath.Join(subdir, "agent-"+id+".jsonl")
	if err := os.WriteFile(path, []byte(strings.Join(recs, "\n")+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

func writeSubagentMeta(t *testing.T, subdir, id, meta string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(subdir, "agent-"+id+".meta.json"), []byte(meta), 0o644); err != nil {
		t.Fatal(err)
	}
}

// appendRecord appends one record and returns the bytes it added
func appendRecord(t *testing.T, path, rec string) int64 {
	t.Helper()
	f, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if _, err := f.WriteString(rec + "\n"); err != nil {
		t.Fatal(err)
	}
	return int64(len(rec) + 1)
}

func listWith(t *testing.T, parent string, counts bool) []wshrpc.SubagentFileInfo {
	t.Helper()
	infos, err := listSubagents(parent, counts)
	if err != nil {
		t.Fatal(err)
	}
	return infos
}

func listOne(t *testing.T, parent string, counts bool) wshrpc.SubagentFileInfo {
	t.Helper()
	infos := listWith(t, parent, counts)
	if len(infos) != 1 {
		t.Fatalf("want 1 subagent, got %d", len(infos))
	}
	return infos[0]
}

func infosById(infos []wshrpc.SubagentFileInfo) map[string]wshrpc.SubagentFileInfo {
	byId := map[string]wshrpc.SubagentFileInfo{}
	for _, in := range infos {
		byId[in.AgentId] = in
	}
	return byId
}

// bytesReadBy is how many transcript bytes fn read through the facts cache
func bytesReadBy(fn func()) int64 {
	before := subagentBytesRead.Load()
	fn()
	return subagentBytesRead.Load() - before
}

// useSubagentClock replaces the facts cache's clock until the test ends; the returned time is the clock's reading. The
// last sweep a test on the real clock made would sit after this clock's times, so it is forgotten.
func useSubagentClock(t *testing.T, start time.Time) *time.Time {
	t.Helper()
	now := start
	old := subagentFactsClock
	subagentFactsClock = func() time.Time { return now }
	forgetSweep := func() {
		subagentFacts.mu.Lock()
		subagentFacts.lastSweep = time.Time{}
		subagentFacts.mu.Unlock()
	}
	forgetSweep()
	t.Cleanup(func() {
		subagentFactsClock = old
		forgetSweep()
	})
	return &now
}

// factEntries is how many cached entries sit under dir
func factEntries(dir string) int {
	subagentFacts.mu.Lock()
	defer subagentFacts.mu.Unlock()
	n := 0
	for _, e := range subagentFacts.entries {
		if e.dir == dir {
			n++
		}
	}
	return n
}

// reset empties the cache, so a measured pass starts cold
func (c *subagentFactsCache) reset() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.entries = map[string]*subagentEntry{}
	c.lastSweep = time.Time{}
}

func factEntry(path string) *subagentEntry {
	subagentFacts.mu.Lock()
	defer subagentFacts.mu.Unlock()
	return subagentFacts.entries[path]
}

// every fixture is read both ways: the tail read every child gets and the whole-file read of a counted one must agree
// on everything but the count
func TestSubagentFacts(t *testing.T) {
	longCmd := strings.Repeat("é", 400)
	cases := []struct {
		name      string
		recs      []string
		done      bool
		stopped   bool
		toolCount int
		endedAt   string // "" wants 0
		call      *wshrpc.SubagentLiveCall
	}{
		{
			name:      "running a call",
			recs:      []string{recPrompt(tsPrompt, "go"), recToolUse(tsCall, "toolu_1", "Grep", `{"pattern":"parsePlan("}`)},
			toolCount: 1,
			call:      &wshrpc.SubagentLiveCall{Name: "Grep", Input: map[string]string{"pattern": "parsePlan("}},
		},
		{
			name:      "between calls",
			recs:      []string{recPrompt(tsPrompt, "go"), recToolUse(tsCall, "toolu_1", "Read", `{}`), recToolResult(tsResult, "toolu_1")},
			toolCount: 1,
		},
		{
			name: "a result longer than the read buffer closes its call",
			recs: []string{recPrompt(tsPrompt, "go"), recToolUse(tsCall, "toolu_1", "Read", `{}`),
				strings.Replace(recToolResult(tsResult, "toolu_1"), `"content":"ok"`, `"content":"`+strings.Repeat("x", 3*subagentScanBufSize)+`"`, 1)},
			toolCount: 1,
		},
		{
			name: "a parallel call still runs after a later one returns",
			recs: []string{recPrompt(tsPrompt, "go"), recToolUse(tsCall, "toolu_1", "Bash", `{"command":"go test"}`),
				recToolUse(tsResult, "toolu_2", "Read", `{}`), recToolResult(tsResult, "toolu_2")},
			toolCount: 2,
			call:      &wshrpc.SubagentLiveCall{Name: "Bash", Input: map[string]string{"command": "go test"}},
		},
		{
			name: "the latest open call is the current one",
			recs: []string{recPrompt(tsPrompt, "go"), recToolUse(tsCall, "toolu_1", "Bash", `{"command":"go test"}`),
				recToolUse(tsCall, "toolu_2", "Read", `{"file_path":"a.go"}`)},
			toolCount: 2,
			call:      &wshrpc.SubagentLiveCall{Name: "Read", Input: map[string]string{"file_path": "a.go"}},
		},
		{
			name: "count is distinct ids, without the handback or a replayed request's calls",
			recs: []string{recPrompt(tsPrompt, "go"), recToolUse(tsCall, "toolu_1", "Read", `{}`), recBlob,
				recToolUse(tsCall, "toolu_1", "Read", `{}`), recToolResult(tsResult, "toolu_1"),
				recToolUse(tsResult, "toolu_2", "Edit", `{}`), recToolResult(tsResult, "toolu_2"),
				recToolUse(tsResult, "toolu_h", "SubagentHandback", `{"message":"done"}`)},
			toolCount: 2,
		},
		{
			name: "the call's input keeps only the keys step naming reads, each cut to 300 runes",
			recs: []string{recPrompt(tsPrompt, "go"),
				recToolUse(tsCall, "toolu_1", "Write", `{"file_path":"/a/b.go","content":"`+strings.Repeat("body ", 5000)+`","timeout":5,"command":"`+longCmd+`"}`)},
			toolCount: 1,
			call: &wshrpc.SubagentLiveCall{Name: "Write", Input: map[string]string{
				"file_path": "/a/b.go", "command": strings.Repeat("é", 300)}},
		},
		{
			name:      "a call whose input is no object is still a call",
			recs:      []string{recPrompt(tsPrompt, "go"), recToolUse(tsCall, "toolu_1", "Read", `"weird"`)},
			toolCount: 1,
			call:      &wshrpc.SubagentLiveCall{Name: "Read"},
		},
		{
			name:      "a text turn ends the child",
			recs:      []string{recPrompt(tsPrompt, "go"), recToolUse(tsCall, "toolu_1", "Read", `{}`), recToolResult(tsResult, "toolu_1"), recText(tsEnd, "report"), recBlob},
			done:      true,
			toolCount: 1,
			endedAt:   tsEnd,
		},
		{
			name:    "a text turn followed by hook attachments still ends it",
			recs:    []string{recPrompt(tsPrompt, "go"), recText(tsEnd, "report"), recHook, recHook},
			done:    true,
			endedAt: tsEnd,
		},
		{
			name: "a handback result ends the child, and its call is never the current one",
			recs: []string{recPrompt(tsPrompt, "go"), recToolUse(tsCall, "toolu_1", "Read", `{}`), recToolResult(tsResult, "toolu_1"),
				recToolUse(tsResult, "toolu_h", "SubagentHandback", `{"report":"done"}`), recHook, recToolResult(tsEnd, "toolu_h"), recHook},
			done:      true,
			toolCount: 1,
			endedAt:   tsEnd,
		},
		{
			name:      "a handback still waiting on its result is not a call and does not end the child",
			recs:      []string{recPrompt(tsPrompt, "go"), recToolUse(tsCall, "toolu_h", "SubagentHandback", `{"report":"done"}`)},
			toolCount: 0,
		},
		{
			name: "a handback that failed does not end the child",
			recs: []string{recPrompt(tsPrompt, "go"), recToolUse(tsCall, "toolu_h", "SubagentHandback", `{"report":"done"}`),
				recFailedResult(tsResult, "toolu_h")},
		},
		{
			name:      "interrupted mid-call",
			recs:      []string{recPrompt(tsPrompt, "go"), recToolUse(tsCall, "toolu_1", "Bash", `{}`), recInterrupt(tsEnd)},
			done:      true,
			stopped:   true,
			toolCount: 1,
			endedAt:   tsEnd,
		},
		{
			name:    "an interrupt written as a bare string",
			recs:    []string{recPrompt(tsPrompt, "go"), recInterruptString(tsEnd)},
			done:    true,
			stopped: true,
			endedAt: tsEnd,
		},
		{
			// the result came back and no turn followed: working between calls
			name:      "a result with hook attachments after it is still working",
			recs:      []string{recPrompt(tsPrompt, "go"), recToolUse(tsCall, "toolu_1", "Edit", `{"file_path":"a.go"}`), recToolResult(tsResult, "toolu_1"), recHook},
			toolCount: 1,
		},
	}
	for _, tc := range cases {
		for _, counts := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s/counts=%v", tc.name, counts), func(t *testing.T) {
				parent, subdir := newSubagentsDir(t)
				writeSubagent(t, subdir, "a1", tc.recs...)
				got := listOne(t, parent, counts)
				if got.FirstPrompt != "go" {
					t.Errorf("FirstPrompt = %q", got.FirstPrompt)
				}
				if got.StartedAtMs != tsMs(t, tsPrompt) {
					t.Errorf("StartedAtMs = %d, want the first record's %d", got.StartedAtMs, tsMs(t, tsPrompt))
				}
				if got.Done != tc.done || got.Stopped != tc.stopped {
					t.Errorf("Done, Stopped = %v, %v; want %v, %v", got.Done, got.Stopped, tc.done, tc.stopped)
				}
				switch {
				case counts && (got.ToolCount == nil || *got.ToolCount != tc.toolCount):
					t.Errorf("ToolCount = %v, want %d", got.ToolCount, tc.toolCount)
				case !counts && got.ToolCount != nil:
					t.Errorf("ToolCount = %d without counts, want nil", *got.ToolCount)
				}
				var wantEnded int64
				if tc.endedAt != "" {
					wantEnded = tsMs(t, tc.endedAt)
				}
				if got.EndedAtMs != wantEnded {
					t.Errorf("EndedAtMs = %d, want %d", got.EndedAtMs, wantEnded)
				}
				want := tc.call
				if want != nil {
					want.StartedAtMs = tsMs(t, tsCall)
				}
				if !reflect.DeepEqual(got.CurrentCall, want) {
					t.Errorf("CurrentCall = %+v, want %+v", got.CurrentCall, want)
				}
			})
		}
	}
}

// the endings claude writes today (see TestSubagentDoneSignalReadsTodaysEndings), listed by the tail read and by the
// whole-file read of a counted listing, say the same thing about every child
func TestSubagentTailAndCountedAgree(t *testing.T) {
	parent, subdir := newSubagentsDir(t)
	writeSubagent(t, subdir, "handback",
		recPrompt(tsPrompt, "Map the rail"),
		recToolUse(tsCall, "h1", "SubagentHandback", `{"report":"done"}`), recHook,
		recToolResult(tsEnd, "h1"), recHook, recHook)
	writeSubagent(t, subdir, "texthooks", recPrompt(tsPrompt, "Explore"), recText(tsEnd, "result"), recHook, recHook)
	writeSubagent(t, subdir, "interrupted", recPrompt(tsPrompt, "Plan"), recToolUse(tsCall, "r1", "Read", `{"file_path":"a"}`), recInterrupt(tsEnd))
	writeSubagent(t, subdir, "midtool", recPrompt(tsPrompt, "Fix it"), recToolUse(tsCall, "e1", "Edit", `{"file_path":"b"}`), recToolResult(tsResult, "e1"), recHook)
	writeSubagent(t, subdir, "running", recPrompt(tsPrompt, "Plan"), recToolUse(tsCall, "g1", "Grep", `{"pattern":"x"}`))
	writeSubagent(t, subdir, "modelled", recPrompt(tsPrompt, "Explore"),
		`{"type":"assistant","timestamp":"`+tsCall+`","message":{"model":"claude-opus-5-5","content":[{"type":"tool_use","id":"m1","name":"Read","input":{}}]}}`,
		recToolResult(tsResult, "m1"),
		`{"type":"assistant","timestamp":"`+tsEnd+`","message":{"model":"<synthetic>","content":[{"type":"text","text":"API Error"}]}}`)

	tail := infosById(listWith(t, parent, false))
	counted := infosById(listWith(t, parent, true))
	if len(tail) != 6 || len(counted) != 6 {
		t.Fatalf("want 6 children both ways, got %d and %d", len(tail), len(counted))
	}
	for id, tl := range tail {
		cn := counted[id]
		if tl.Done != cn.Done || tl.Stopped != cn.Stopped || tl.Model != cn.Model || tl.EndedAtMs != cn.EndedAtMs ||
			!reflect.DeepEqual(tl.CurrentCall, cn.CurrentCall) || tl.FirstPrompt != cn.FirstPrompt || tl.StartedAtMs != cn.StartedAtMs {
			t.Errorf("%s: tail %+v\ncounted %+v", id, tl, cn)
		}
	}
	for id, want := range map[string]bool{"handback": true, "texthooks": true, "interrupted": true, "midtool": false, "running": false, "modelled": true} {
		if tail[id].Done != want {
			t.Errorf("%s: Done = %v, want %v", id, tail[id].Done, want)
		}
	}
	if tail["modelled"].Model != "claude-opus-5-5" {
		t.Errorf("Model = %q, want the last real one", tail["modelled"].Model)
	}
}

func TestSubagentMeta(t *testing.T) {
	cases := []struct {
		name string
		meta string // "" writes no meta file
		want wshrpc.SubagentFileInfo
	}{
		{
			name: "background spawn",
			meta: `{"agentType":"general-purpose","isBuiltIn":true,"description":"Explore the repo","toolUseId":"toolu_spawn","spawnDepth":1,"requestShape":"background","model":"sonnet"}`,
			want: wshrpc.SubagentFileInfo{ToolUseId: "toolu_spawn", AgentType: "general-purpose", Description: "Explore the repo", Background: true},
		},
		{
			name: "background by its own field",
			meta: `{"agentType":"Explore","toolUseId":"toolu_bg","background":true}`,
			want: wshrpc.SubagentFileInfo{ToolUseId: "toolu_bg", AgentType: "Explore", Background: true},
		},
		{
			name: "finished foreground spawn",
			meta: `{"agentType":"Explore","description":"Find it","toolUseId":"toolu_fg","requestShape":"foreground","finished":true}`,
			want: wshrpc.SubagentFileInfo{ToolUseId: "toolu_fg", AgentType: "Explore", Description: "Find it", Done: true},
		},
		{
			name: "stopped by user",
			meta: `{"agentType":"Plan","toolUseId":"toolu_stop","requestShape":"background","stoppedByUser":true}`,
			want: wshrpc.SubagentFileInfo{ToolUseId: "toolu_stop", AgentType: "Plan", Background: true, Done: true, Stopped: true},
		},
		{name: "no meta"},
		{name: "malformed meta", meta: `{"agentType":`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			parent, subdir := newSubagentsDir(t)
			writeSubagent(t, subdir, "a1", recPrompt(tsPrompt, "go"), recToolUse(tsCall, "toolu_1", "Read", `{"file_path":"x"}`))
			if tc.meta != "" {
				writeSubagentMeta(t, subdir, "a1", tc.meta)
			}
			got := listOne(t, parent, false)
			if got.AgentId != "a1" {
				t.Errorf("AgentId = %q", got.AgentId)
			}
			gotMeta := wshrpc.SubagentFileInfo{ToolUseId: got.ToolUseId, AgentType: got.AgentType, Description: got.Description,
				Background: got.Background, Done: got.Done, Stopped: got.Stopped}
			if gotMeta != tc.want {
				t.Errorf("meta facts = %+v, want %+v", gotMeta, tc.want)
			}
			if tc.want.Done && got.CurrentCall != nil {
				t.Errorf("a child that is Done by its meta still has a current call: %+v", got.CurrentCall)
			}
		})
	}
}

// a meta read is cached by its size and mtime, and a change to it (the child finishing) shows on the next listing
func TestSubagentMetaChangesShow(t *testing.T) {
	parent, subdir := newSubagentsDir(t)
	writeSubagent(t, subdir, "a1", recPrompt(tsPrompt, "go"), recToolUse(tsEnd, "toolu_1", "Read", `{}`))
	writeSubagentMeta(t, subdir, "a1", `{"agentType":"Explore","toolUseId":"toolu_spawn"}`)
	if got := listOne(t, parent, false); got.Done || got.AgentType != "Explore" || got.CurrentCall == nil {
		t.Fatalf("before: %+v", got)
	}
	writeSubagentMeta(t, subdir, "a1", `{"agentType":"Explore","toolUseId":"toolu_spawn","finished":true}`)
	got := listOne(t, parent, false)
	if !got.Done || got.CurrentCall != nil || got.EndedAtMs != tsMs(t, tsEnd) {
		t.Errorf("a meta-finished child: Done = %v, CurrentCall = %+v, EndedAtMs = %d; want true, none, %d", got.Done, got.CurrentCall, got.EndedAtMs, tsMs(t, tsEnd))
	}
}

// a child cut off mid-tool that its parent's notification ends is Done: it has no current call, and its end is its last record
func TestSubagentEndedByParentHasNoCurrentCall(t *testing.T) {
	parent, subdir := newSubagentsDir(t)
	note := `{"type":"user","timestamp":"2026-11-26T09:00:00.000Z","message":{"content":"<task-notification>\n<task-id>a1</task-id>\n<status>killed</status>\n</task-notification>"}}`
	if err := os.WriteFile(parent, []byte(note+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	path := writeSubagent(t, subdir, "a1", recPrompt(tsPrompt, "go"), recToolUse(tsCall, "toolu_1", "Bash", `{"command":"sleep 100"}`))
	if err := os.Chtimes(path, time.UnixMilli(tsMs(t, tsCall)), time.UnixMilli(tsMs(t, tsCall))); err != nil {
		t.Fatal(err)
	}
	got := listOne(t, parent, false)
	if !got.Done || got.EndStatus != "killed" || got.Stopped {
		t.Fatalf("Done = %v, EndStatus = %q, Stopped = %v; want the notification's end and no interrupt", got.Done, got.EndStatus, got.Stopped)
	}
	if got.CurrentCall != nil || got.EndedAtMs != tsMs(t, tsCall) {
		t.Errorf("CurrentCall = %+v, EndedAtMs = %d; want none and the last record's %d", got.CurrentCall, got.EndedAtMs, tsMs(t, tsCall))
	}
}

func TestSubagentToolCountNeedsCounts(t *testing.T) {
	parent, subdir := newSubagentsDir(t)
	writeSubagent(t, subdir, "a1", recPrompt(tsPrompt, "go"), recToolUse(tsCall, "toolu_1", "Read", `{}`), recToolResult(tsResult, "toolu_1"), recText(tsEnd, "done"))
	if got := listOne(t, parent, false); got.ToolCount != nil {
		t.Errorf("ToolCount = %d without counts, want nil", *got.ToolCount)
	}
	if got := listOne(t, parent, true); got.ToolCount == nil || *got.ToolCount != 1 {
		t.Errorf("ToolCount = %v with counts, want 1", got.ToolCount)
	}
	// a child with no calls at all counts 0, not nil
	writeSubagent(t, subdir, "a2", recPrompt(tsPrompt, "go"), recText(tsEnd, "nothing to do"))
	if got := infosById(listWith(t, parent, true))["a2"]; got.ToolCount == nil || *got.ToolCount != 0 {
		t.Errorf("ToolCount = %v, want 0", got.ToolCount)
	}
	// and the next listing that does not ask for counts leaves it out again
	got, ok := infosById(listWith(t, parent, false))["a1"]
	if !ok {
		t.Fatal("a1 is not listed")
	}
	if got.ToolCount != nil {
		t.Errorf("ToolCount = %d after a listing without counts, want nil", *got.ToolCount)
	}
}

// an unchanged child, in either entry kind, costs a stat and no read
func TestSubagentRepeatListingReadsNothing(t *testing.T) {
	for _, counts := range []bool{false, true} {
		t.Run(fmt.Sprintf("counts=%v", counts), func(t *testing.T) {
			parent, subdir := newSubagentsDir(t)
			writeSubagent(t, subdir, "a1", recPrompt(tsPrompt, "go"), recBlob, recToolUse(tsCall, "toolu_1", "Read", `{}`))
			writeSubagent(t, subdir, "a2", recPrompt(tsPrompt, "go"), recText(tsEnd, "done"))
			writeSubagentMeta(t, subdir, "a2", `{"agentType":"Explore","finished":true}`)
			var first []wshrpc.SubagentFileInfo
			if read := bytesReadBy(func() { first = listWith(t, parent, counts) }); read == 0 {
				t.Fatal("the first listing read nothing")
			}
			var again []wshrpc.SubagentFileInfo
			if read := bytesReadBy(func() { again = listWith(t, parent, counts) }); read != 0 {
				t.Errorf("a repeat listing of unchanged files read %d bytes, want 0", read)
			}
			if !reflect.DeepEqual(first, again) {
				t.Errorf("a repeat listing differs:\nfirst %+v\nagain %+v", first, again)
			}
		})
	}
}

// a tail entry reads again when its file changes, and a counted one reads only what was appended
func TestSubagentAppendReadsOnlyWhatChanged(t *testing.T) {
	t.Run("counted: only the appended bytes", func(t *testing.T) {
		parent, subdir := newSubagentsDir(t)
		path := writeSubagent(t, subdir, "a1", recPrompt(tsPrompt, "go"), recBlob, recToolUse(tsCall, "toolu_1", "Read", `{}`))
		if got := listOne(t, parent, true); got.ToolCount == nil || *got.ToolCount != 1 || got.CurrentCall == nil || got.CurrentCall.Name != "Read" {
			t.Fatalf("first listing: %+v", got)
		}
		var appended int64
		appended += appendRecord(t, path, recToolResult(tsResult, "toolu_1"))
		appended += appendRecord(t, path, recToolUse(tsResult, "toolu_2", "Grep", `{"pattern":"x"}`))
		var got wshrpc.SubagentFileInfo
		if read := bytesReadBy(func() { got = listOne(t, parent, true) }); read != appended {
			t.Errorf("listing after an append read %d bytes, want only the %d appended", read, appended)
		}
		if *got.ToolCount != 2 || got.CurrentCall == nil || got.CurrentCall.Name != "Grep" || got.FirstPrompt != "go" {
			t.Errorf("after the append: %+v", got)
		}
	})
	t.Run("a non-counting listing still advances a counted entry by the appended bytes", func(t *testing.T) {
		parent, subdir := newSubagentsDir(t)
		path := writeSubagent(t, subdir, "a1", recPrompt(tsPrompt, "go"), recToolUse(tsCall, "toolu_1", "Read", `{}`))
		listOne(t, parent, true)
		appended := appendRecord(t, path, recText(tsEnd, "done"))
		var got wshrpc.SubagentFileInfo
		if read := bytesReadBy(func() { got = listOne(t, parent, false) }); read != appended {
			t.Errorf("read %d bytes, want the %d appended", read, appended)
		}
		if !got.Done || got.ToolCount != nil {
			t.Errorf("Done = %v, ToolCount = %v; want done and no count (none asked)", got.Done, got.ToolCount)
		}
	})
	t.Run("tail: a change shows", func(t *testing.T) {
		parent, subdir := newSubagentsDir(t)
		path := writeSubagent(t, subdir, "a1", recPrompt(tsPrompt, "go"), recToolUse(tsCall, "toolu_1", "Read", `{}`))
		if got := listOne(t, parent, false); got.Done || got.CurrentCall == nil {
			t.Fatalf("before: %+v", got)
		}
		appendRecord(t, path, recToolResult(tsResult, "toolu_1"))
		appendRecord(t, path, recText(tsEnd, "report"))
		var got wshrpc.SubagentFileInfo
		if read := bytesReadBy(func() { got = listOne(t, parent, false) }); read == 0 {
			t.Error("a changed file was not read again")
		}
		if !got.Done || got.CurrentCall != nil || got.EndedAtMs != tsMs(t, tsEnd) {
			t.Errorf("after: %+v", got)
		}
	})
}

// a last line still being written is left for the listing after its newline arrives
func TestSubagentUnfinishedLineIsReadOnceFinished(t *testing.T) {
	parent, subdir := newSubagentsDir(t)
	path := writeSubagent(t, subdir, "a1", recPrompt(tsPrompt, "go"))
	rec := recToolUse(tsCall, "toolu_1", "Read", `{}`)
	f, err := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if _, err := f.WriteString(rec[:len(rec)/2]); err != nil {
		t.Fatal(err)
	}
	if got := listOne(t, parent, true); *got.ToolCount != 0 || got.CurrentCall != nil {
		t.Fatalf("with half a record: %+v", got)
	}
	if _, err := f.WriteString(rec[len(rec)/2:] + "\n"); err != nil {
		t.Fatal(err)
	}
	if got := listOne(t, parent, true); *got.ToolCount != 1 || got.CurrentCall == nil || got.CurrentCall.Name != "Read" {
		t.Errorf("with the whole record: %+v", got)
	}
}

// a first record seen half-written is read again, not cached as it was
func TestSubagentFirstPromptHealsWhenItsRecordIsFinished(t *testing.T) {
	parent, subdir := newSubagentsDir(t)
	rec := recPrompt(tsPrompt, "audit the auth flow")
	path := filepath.Join(subdir, "agent-a1.jsonl")
	if err := os.WriteFile(path, []byte(rec[:len(rec)/2]), 0o644); err != nil {
		t.Fatal(err)
	}
	listWith(t, parent, false)
	if err := os.WriteFile(path, []byte(rec+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := listOne(t, parent, false); got.FirstPrompt != "audit the auth flow" || got.StartedAtMs != tsMs(t, tsPrompt) {
		t.Errorf("FirstPrompt = %q, StartedAtMs = %d; want the finished record's", got.FirstPrompt, got.StartedAtMs)
	}
}

func TestSubagentRescan(t *testing.T) {
	for _, counts := range []bool{false, true} {
		cases := []struct {
			name    string
			replace func(t *testing.T, parent, subdir string)
		}{
			{
				name: "rewritten shorter",
				replace: func(t *testing.T, parent, subdir string) {
					writeSubagent(t, subdir, "a1", recPrompt(tsPrompt, "new"))
				},
			},
			{
				name: "deleted, then written again longer",
				replace: func(t *testing.T, parent, subdir string) {
					if err := os.Remove(filepath.Join(subdir, "agent-a1.jsonl")); err != nil {
						t.Fatal(err)
					}
					if infos := listWith(t, parent, counts); len(infos) != 0 {
						t.Fatalf("after the delete: %v", infos)
					}
					writeSubagent(t, subdir, "a1", recPrompt(tsPrompt, "new"), recToolUse(tsCall, "toolu_1", "Read", `{}`),
						recToolResult(tsResult, "toolu_1"), recText(tsEnd, "a much longer report than before"))
				},
			},
		}
		for _, tc := range cases {
			t.Run(fmt.Sprintf("%s/counts=%v", tc.name, counts), func(t *testing.T) {
				parent, subdir := newSubagentsDir(t)
				writeSubagent(t, subdir, "a1", recPrompt(tsPrompt, "old"), recToolUse(tsCall, "toolu_1", "Read", `{}`), recToolUse(tsCall, "toolu_2", "Read", `{}`))
				listOne(t, parent, counts)
				tc.replace(t, parent, subdir)
				got := listOne(t, parent, counts)
				if got.FirstPrompt != "new" {
					t.Errorf("FirstPrompt = %q, want the new file's", got.FirstPrompt)
				}
				if counts && *got.ToolCount > 1 {
					t.Errorf("ToolCount = %d carries the old file's calls", *got.ToolCount)
				}
				if got.CurrentCall != nil && got.CurrentCall.Name == "Read" && got.Done {
					t.Errorf("a Done child still shows the old file's call %+v", got.CurrentCall)
				}
			})
		}
	}
}

func TestSubagentDeletedFilesArePruned(t *testing.T) {
	parent, subdir := newSubagentsDir(t)
	writeSubagent(t, subdir, "a1", recPrompt(tsPrompt, "one"))
	writeSubagent(t, subdir, "a2", recPrompt(tsPrompt, "two"))
	listWith(t, parent, true)
	if n := factEntries(subdir); n != 2 {
		t.Fatalf("%d entries after the first listing, want 2", n)
	}
	if err := os.Remove(filepath.Join(subdir, "agent-a1.jsonl")); err != nil {
		t.Fatal(err)
	}
	listWith(t, parent, true)
	if n := factEntries(subdir); n != 1 {
		t.Errorf("%d entries after a file was deleted, want 1", n)
	}
	// a dir that is gone altogether leaves nothing behind
	if err := os.RemoveAll(subdir); err != nil {
		t.Fatal(err)
	}
	listWith(t, parent, true)
	if n := factEntries(subdir); n != 0 {
		t.Errorf("%d entries after the whole dir was deleted, want 0", n)
	}
}

func TestSubagentSweepRunsOnceAMinute(t *testing.T) {
	now := time.Date(2026, 12, 6, 9, 0, 0, 0, time.UTC)
	c := &subagentFactsCache{entries: map[string]*subagentEntry{}}
	if !c.sweep(now) {
		t.Fatal("the first sweep did not run")
	}
	if c.sweep(now.Add(59 * time.Second)) {
		t.Error("a sweep ran 59 s after the last")
	}
	if !c.sweep(now.Add(time.Minute)) {
		t.Error("no sweep a minute after the last")
	}
}

func TestSubagentIdleEntriesAreDropped(t *testing.T) {
	now := useSubagentClock(t, time.Date(2026, 12, 6, 9, 0, 0, 0, time.UTC))
	parentA, subA := newSubagentsDir(t)
	parentB, subB := newSubagentsDir(t)
	// a child cut off mid-tool makes the listing read its parent's notifications, which sit in the ends cache
	writeSubagent(t, subA, "a1", recPrompt(tsPrompt, "go"), recToolUse(tsCall, "toolu_1", "Read", `{}`))
	writeSubagent(t, subB, "b1", recPrompt(tsPrompt, "go"), recToolUse(tsCall, "toolu_1", "Read", `{}`))
	listWith(t, parentA, false)
	listWith(t, parentB, false)
	parentEndsMu.Lock()
	_, cachedA := parentEndsCache[parentA]
	parentEndsMu.Unlock()
	if !cachedA {
		t.Fatal("the parent's notifications were not cached")
	}

	*now = now.Add(29 * time.Minute)
	listWith(t, parentB, false) // B is touched; A has been quiet for 29 min
	if factEntries(subA) != 1 {
		t.Errorf("A's entry went after 29 quiet minutes")
	}
	*now = now.Add(2 * time.Minute) // A has been quiet for 31 min
	listWith(t, parentB, false)
	if n := factEntries(subA); n != 0 {
		t.Errorf("%d of A's entries are left after 31 quiet minutes, want 0", n)
	}
	if n := factEntries(subB); n != 1 {
		t.Errorf("B's entry (listed just now) is %d, want kept", n)
	}
	parentEndsMu.Lock()
	_, cachedA = parentEndsCache[parentA]
	parentEndsMu.Unlock()
	if cachedA {
		t.Error("the quiet parent's notifications are still cached after 31 min")
	}
	// the dropped child is read again from its file as if new
	if got := listOne(t, parentA, true); got.FirstPrompt != "go" || got.ToolCount == nil || *got.ToolCount != 1 {
		t.Errorf("after the drop: %+v", got)
	}
}

func TestSubagentCountsFallBackToATailEntry(t *testing.T) {
	now := useSubagentClock(t, time.Date(2026, 12, 6, 9, 0, 0, 0, time.UTC))
	parent, subdir := newSubagentsDir(t)
	path := writeSubagent(t, subdir, "a1", recPrompt(tsPrompt, "go"), recToolUse(tsCall, "toolu_1", "Read", `{}`), recToolResult(tsResult, "toolu_1"), recText(tsEnd, "done"))
	size := fileSize(t, path)
	listOne(t, parent, true)
	if e := factEntry(path); e == nil || !e.counted {
		t.Fatal("a counting listing left no counted entry")
	}

	// counts asked again at 6 min: the 10 minutes run from the latest ask
	*now = now.Add(6 * time.Minute)
	listOne(t, parent, true)
	*now = now.Add(6 * time.Minute) // 12 min since the first ask, 6 since the latest
	listOne(t, parent, false)
	if e := factEntry(path); e == nil || !e.counted {
		t.Fatal("the counted entry fell back 6 min after counts were last asked")
	}
	if read := bytesReadBy(func() { listOne(t, parent, true) }); read != 0 {
		t.Errorf("the kept counted entry read %d bytes, want 0", read)
	}

	*now = now.Add(11 * time.Minute) // 11 min since the latest ask
	var got wshrpc.SubagentFileInfo
	bytesReadBy(func() { got = listOne(t, parent, false) })
	if e := factEntry(path); e == nil || e.counted || e.fold.toolIds != nil {
		t.Fatal("the counted entry kept its tool set 11 min after counts were last asked")
	}
	if got.ToolCount != nil || !got.Done || got.FirstPrompt != "go" {
		t.Errorf("after the fall back: %+v", got)
	}
	// asking again rebuilds it from the start of the file
	if read := bytesReadBy(func() { got = listOne(t, parent, true) }); read != size {
		t.Errorf("rebuilding the counts read %d bytes, want the file's %d", read, size)
	}
	if got.ToolCount == nil || *got.ToolCount != 1 {
		t.Errorf("ToolCount = %v after the rebuild, want 1", got.ToolCount)
	}
}

func fileSize(t *testing.T, path string) int64 {
	t.Helper()
	st, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	return st.Size()
}

// a 10 MB request replay between the records is read past and never held: the line is named by its first 64 KB
func TestSubagentBlobLineIsSkippedUnjoined(t *testing.T) {
	parent, subdir := newSubagentsDir(t)
	path := writeSubagent(t, subdir, "a1",
		recPrompt(tsPrompt, "go"),
		recToolUse(tsCall, "toolu_1", "Read", `{}`),
		recBigBlob(10<<20),
		recToolResult(tsResult, "toolu_1"),
		recToolUse(tsResult, "toolu_2", "Grep", `{"pattern":"x"}`))
	size := fileSize(t, path)

	var got wshrpc.SubagentFileInfo
	var before, after runtime.MemStats
	runtime.ReadMemStats(&before)
	read := bytesReadBy(func() { got = listOne(t, parent, true) })
	runtime.ReadMemStats(&after)

	if read != size {
		t.Errorf("read %d bytes of a %d-byte file", read, size)
	}
	if got.ToolCount == nil || *got.ToolCount != 2 || got.CurrentCall == nil || got.CurrentCall.Name != "Grep" {
		t.Errorf("the records around the blob: %+v", got)
	}
	// joining the line would allocate its 10 MB, and more as the join grows; the 64 KB buffer and the decodes do not
	if alloc := after.TotalAlloc - before.TotalAlloc; alloc > 3<<20 {
		t.Errorf("listing allocated %.1f MB past a 10 MB blob line, want the line skipped unjoined", float64(alloc)/(1<<20))
	}
}

func TestTopLevelType(t *testing.T) {
	for _, tc := range []struct{ line, want string }{
		{`{"type":"user","message":{}}`, "user"},
		{`{"message":{"type":"message","content":[{"type":"text"}]},"type":"assistant"}`, "assistant"},
		{`{"a":[{"type":"nested"}],"b":"x \"type\":\"fake\"","type":"attachment"}`, "attachment"},
		{`{"type" : "api-request-blob"}`, "api-request-blob"},
		{`{"message":{"type":"inner"}}`, ""},
		{`{"type":null}`, ""},
		{`{"type":"user`, ""},
		{`{"type":"a\"b"}`, ""},
		{``, ""},
	} {
		if got := topLevelType([]byte(tc.line)); got != tc.want {
			t.Errorf("topLevelType(%.60s) = %q, want %q", tc.line, got, tc.want)
		}
	}
}

// runningWork names only the children that have not finished, and never reads their counts
func TestRunningWorkListsOnlyUnfinishedSubagents(t *testing.T) {
	parent, subdir := newSubagentsDir(t)
	writeSubagent(t, subdir, "done", recPrompt(tsPrompt, "finished work"), recText(tsEnd, "report"))
	writeSubagent(t, subdir, "stopped", recPrompt(tsPrompt, "stopped work"), recToolUse(tsCall, "toolu_1", "Bash", `{}`), recInterrupt(tsEnd))
	writeSubagent(t, subdir, "metadone", recPrompt(tsPrompt, "meta finished work"), recToolUse(tsCall, "toolu_1", "Bash", `{}`))
	writeSubagentMeta(t, subdir, "metadone", `{"finished":true}`)
	writeSubagent(t, subdir, "live", recPrompt(tsPrompt, "audit auth"), recToolUse(tsCall, "toolu_1", "Read", `{}`))

	_, subagents := runningWork(parent)
	if len(subagents) != 1 || !strings.Contains(subagents[0], "audit auth") {
		t.Fatalf("running subagents = %q, want only the one still working", subagents)
	}
	// it asked for no counts, so it read no whole file: the counted entries a listing builds would show in the cache
	for _, id := range []string{"done", "stopped", "metadone", "live"} {
		if e := factEntry(filepath.Join(subdir, "agent-"+id+".jsonl")); e == nil || e.counted {
			t.Errorf("%s: entry %+v, want a tail entry", id, e)
		}
	}
}

// ARC_SUBAGENT_MEASURE=1 go test ./pkg/wshrpc/wshserver -run '^TestMeasureSubagentFacts$' -v -count=1
//
// Lists every parent that has a subagents dir under the owner's ~/.claude/projects twice, tail only and then with
// counts, and logs what each pass cost: files and bytes read, first and repeat listing time, peak heap and the heap
// still held once the pass ends, for the RAM watch row in docs/open-issues.md. A second line covers one synthetic
// 60 MB child full of request replays (Kael's largest).
func TestMeasureSubagentFacts(t *testing.T) {
	if os.Getenv("ARC_SUBAGENT_MEASURE") != "1" {
		t.Skip("set ARC_SUBAGENT_MEASURE=1 to measure on the real ~/.claude/projects")
	}
	// TestMain points HOME at a throwaway dir, so the real one is the OS account's (ARC_MEASURE_HOME names another)
	home := os.Getenv("ARC_MEASURE_HOME")
	if home == "" {
		account, err := user.Current()
		if err != nil {
			t.Fatal(err)
		}
		home = account.HomeDir
	}
	dirs, err := filepath.Glob(filepath.Join(home, ".claude", "projects", "*", "*", "subagents"))
	if err != nil {
		t.Fatal(err)
	}
	var parents []string
	var files int
	var fileBytes, largest int64
	for _, dir := range dirs {
		session := filepath.Dir(dir)
		matches, _ := filepath.Glob(filepath.Join(dir, "agent-*.jsonl"))
		if len(matches) == 0 {
			continue
		}
		parents = append(parents, session+".jsonl")
		for _, m := range matches {
			files++
			if st, err := os.Stat(m); err == nil {
				fileBytes += st.Size()
				largest = max(largest, st.Size())
			}
		}
	}
	mb := func(b int64) float64 { return float64(b) / (1 << 20) }
	if len(parents) == 0 {
		t.Logf("real: no subagent dirs under %s", filepath.Join(home, ".claude", "projects"))
	} else {
		t.Logf("real: %d parents, %d children, %.1f MB, the largest %.1f MB", len(parents), files, mb(fileBytes), mb(largest))
		for _, counts := range []bool{false, true} {
			measureSubagentPass(t, fmt.Sprintf("real counts=%v", counts), parents, counts)
		}
	}

	parent, subdir := newSubagentsDir(t)
	synth := syntheticSubagent(t, subdir)
	t.Logf("synthetic: one child of %.1f MB", mb(fileSize(t, synth)))
	for _, counts := range []bool{false, true} {
		measureSubagentPass(t, fmt.Sprintf("synthetic counts=%v", counts), []string{parent}, counts)
	}
}

// syntheticSubagent writes a 60 MB child: 14 request replays of 4.3 MB among 600 calls with their results
func syntheticSubagent(t *testing.T, subdir string) string {
	t.Helper()
	path := filepath.Join(subdir, "agent-big.jsonl")
	f, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	blob := recBigBlob(4_300_000)
	write := func(rec string) {
		if _, err := f.WriteString(rec + "\n"); err != nil {
			t.Fatal(err)
		}
	}
	write(recPrompt(tsPrompt, "go"))
	for i := 0; i < 600; i++ {
		id := fmt.Sprintf("toolu_%d", i)
		write(recToolUse(tsCall, id, "Read", `{"file_path":"/a/b.go"}`))
		write(recToolResult(tsResult, id))
		if i%43 == 0 {
			write(blob)
		}
	}
	return path
}

// measureSubagentPass lists parents twice with the cache emptied before the pass, and logs the pass's cost
func measureSubagentPass(t *testing.T, name string, parents []string, counts bool) {
	t.Helper()
	subagentFacts.reset()
	runtime.GC()
	var ms runtime.MemStats
	runtime.ReadMemStats(&ms)
	base := ms.HeapAlloc

	var peak atomic.Uint64
	stop := make(chan struct{})
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		var s runtime.MemStats
		for {
			runtime.ReadMemStats(&s)
			if s.HeapAlloc > peak.Load() {
				peak.Store(s.HeapAlloc)
			}
			select {
			case <-stop:
				return
			case <-time.After(10 * time.Millisecond):
			}
		}
	}()

	pass := func() (children int, took time.Duration, read int64) {
		before := subagentBytesRead.Load()
		started := time.Now()
		for _, p := range parents {
			infos, err := listSubagents(p, counts)
			if err != nil {
				t.Fatalf("%s: %v", p, err)
			}
			children += len(infos)
		}
		return children, time.Since(started), subagentBytesRead.Load() - before
	}
	children, first, firstRead := pass()
	_, again, againRead := pass()
	close(stop)
	wg.Wait()

	runtime.GC()
	runtime.GC()
	runtime.ReadMemStats(&ms)
	retained := int64(ms.HeapAlloc) - int64(base)
	mb := func(b int64) float64 { return float64(b) / (1 << 20) }
	t.Logf("%s: %d children; first listing %v read %.1f MB; repeat %v read %.1f MB; peak heap %.1f MB (garbage included, sampled every 10 ms); retained %.2f MB",
		name, children, first.Round(time.Millisecond), mb(firstRead), again.Round(time.Millisecond), mb(againRead),
		mb(int64(peak.Load())-int64(base)), mb(retained))
	if againRead != 0 {
		t.Logf("%s: the repeat read %d bytes: a child was written meanwhile, or a repeat is not free", name, againRead)
	}
}
