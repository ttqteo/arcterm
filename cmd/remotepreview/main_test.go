// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"net"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/remotemode"
)

func TestFixtureMain(t *testing.T) {
	list, err := fixtureList(fixtureMain, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if len(list.Questions) != 3 {
		t.Fatalf("want 3 questions, got %d", len(list.Questions))
	}

	first := list.Questions[0].Questions
	if len(first) != 1 || first[0].MultiSelect {
		t.Fatalf("first ask: want one single-select question, got %+v", first)
	}
	var recommended, preview bool
	for _, o := range first[0].Options {
		recommended = recommended || strings.HasSuffix(o.Label, "(Recommended)")
		preview = preview || o.Preview != ""
	}
	if !recommended || !preview {
		t.Fatalf("first ask: want a (Recommended) option and a preview, got %+v", first[0].Options)
	}

	second := list.Questions[1].Questions
	if len(second) != 2 || second[0].MultiSelect || !second[1].MultiSelect {
		t.Fatalf("second ask: want two questions, only the second multi-select, got %+v", second)
	}

	if list.Questions[2].ORef != withdrawnORef {
		t.Fatalf("third ask: want the withdrawn one, got %q", list.Questions[2].ORef)
	}
	if len(list.Shown) != 2 {
		t.Fatalf("want 2 held runs, got %d", len(list.Shown))
	}
	for _, s := range list.Shown {
		if s.Kind != jarvis.AttentionRunLandHeld || strings.Count(s.Reason, "\n") < 3 {
			t.Fatalf("held run: want kind %s with a multi-line git message, got %+v", jarvis.AttentionRunLandHeld, s)
		}
	}

	empty, err := fixtureList(fixtureEmpty, time.Now())
	if err != nil || len(empty.Questions) != 0 || len(empty.Shown) != 0 {
		t.Fatalf("empty fixture: got %+v, %v", empty, err)
	}
	if _, err := fixtureList("nope", time.Now()); err == nil {
		t.Fatal("an unknown fixture must fail")
	}
}

func TestFixtureMainAnswer(t *testing.T) {
	list, _ := fixtureList(fixtureMain, time.Now())
	var out bytes.Buffer
	p := &preview{list: list, out: &out}
	ctx := context.Background()
	answers := []baseds.AgentAnswerItem{{SelectedIndexes: []int{0}}}

	withdrawn := list.Questions[2]
	if err := p.answer(ctx, withdrawn.ORef, withdrawn.AskId, answers); !errors.Is(err, remotemode.ErrAskGone) {
		t.Fatalf("withdrawn ask: want ErrAskGone, got %v", err)
	}
	first := list.Questions[0]
	if err := p.answer(ctx, first.ORef, first.AskId, answers); err != nil {
		t.Fatal(err)
	}
	if err := p.answer(ctx, first.ORef, first.AskId, answers); !errors.Is(err, remotemode.ErrAskGone) {
		t.Fatalf("a second answer to the same ask: want ErrAskGone, got %v", err)
	}
	got, _ := p.waiting(ctx)
	if len(got.Questions) != 2 || got.Questions[0].ORef == first.ORef {
		t.Fatalf("the answered question must leave the list, got %+v", got.Questions)
	}
	want := `REMOTEPREVIEW answer {"answers":[{"selectedindexes":[0]}],"askid":"` + first.AskId + `","oref":"` + first.ORef + `"}` + "\n"
	if out.String() != want {
		t.Fatalf("recorded:\n%s\nwant:\n%s", out.String(), want)
	}
}

func TestFixtureInput(t *testing.T) {
	now := time.Now()
	agents := fixtureAgents(fixtureInput, now)
	if len(agents) != 1 || agents[0].Name != "docs-worker" || agents[0].Runtime != "claude" || agents[0].State != remotemode.PhoneInput || !agents[0].Openable {
		t.Fatalf("input fixture: want the one docs-worker needing input, got %+v", agents)
	}
	if list, err := fixtureList(fixtureInput, now); err != nil || len(list.Questions) != 0 || len(list.Shown) != 0 {
		t.Fatalf("input fixture: want an empty waiting list, got %+v, %v", list, err)
	}
}

// previewSink records what a stream sent.
type previewSink struct {
	mu     sync.Mutex
	agents []remotemode.ChatAgent
	lines  []string
	chunks []remotemode.TranscriptChunk
}

func (s *previewSink) Agent(a remotemode.ChatAgent) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.agents = append(s.agents, a)
	return nil
}

func (s *previewSink) Lines(c remotemode.TranscriptChunk) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.lines = append(s.lines, c.Lines...)
	s.chunks = append(s.chunks, c)
	return nil
}

func TestPreviewStreamProjectsBoards(t *testing.T) {
	files, err := fs.Glob(testdata, "testdata/*.jsonl")
	if err != nil || len(files) != 6 {
		t.Fatalf("want 6 embedded transcripts, got %v, %v", files, err)
	}
	for _, f := range files {
		lines := previewLines(t, f)
		for i, line := range lines {
			var rec map[string]any
			if err := json.Unmarshal([]byte(line), &rec); err != nil {
				t.Fatalf("%s line %d: %v", f, i+1, err)
			}
		}
	}

	// siem-deploy waits on its permission menu: its last record is a Bash call nothing answered
	siem := previewLines(t, "testdata/siem-deploy.jsonl")
	var last struct {
		Message struct {
			Content []struct{ Type, Id, Name string }
		}
	}
	if err := json.Unmarshal([]byte(siem[len(siem)-1]), &last); err != nil {
		t.Fatal(err)
	}
	if c := last.Message.Content; len(c) != 1 || c[0].Type != "tool_use" || c[0].Name != "Bash" {
		t.Fatalf("siem-deploy: want a closing Bash tool_use, got %+v", last.Message.Content)
	}
	for _, line := range siem {
		if strings.Contains(line, `"tool_use_id":"`+last.Message.Content[0].Id+`"`) {
			t.Fatal("siem-deploy: the closing Bash call must have no tool_result")
		}
	}

	// a stream sends the agent, then its whole transcript; a cancelled ctx ends it without a reason
	for _, fixture := range []string{fixtureMain, fixtureInput} {
		p, err := newPreview(fixture, time.Now(), io.Discard)
		if err != nil {
			t.Fatal(err)
		}
		ctx, cancel := context.WithCancel(context.Background())
		cancel()
		for _, a := range p.agents {
			if _, recorded := p.transcripts[a.Tab]; !recorded || !a.Openable {
				continue
			}
			chat, err := p.lookup(a.Tab)
			if err != nil {
				t.Fatal(err)
			}
			var sink previewSink
			if err := p.stream(ctx, a.Tab, -1, &sink); err != nil {
				t.Fatalf("stream %s: %v", a.Tab, err)
			}
			if len(sink.agents) != 1 || sink.agents[0] != chat {
				t.Fatalf("stream %s: want the agent once, got %+v", a.Tab, sink.agents)
			}
			want := previewLines(t, "testdata/"+a.Name+".jsonl")
			if want = want[max(0, len(want)-previewBacklogLines):]; !slices.Equal(sink.lines, want) {
				t.Fatalf("stream %s: want the %d transcript lines, got %d", a.Tab, len(want), len(sink.lines))
			}
		}
	}
}

func TestPreviewRecordsInputAndManage(t *testing.T) {
	p, out := newTestPreview(t, fixtureMain)
	p.createDelay = 0
	ctx := context.Background()
	const chat, push = "fx-phone-chat", "fx-push-notes"
	act := func(tab, kind, text string) error {
		return p.act(ctx, tab, remotemode.AgentAction{Kind: kind, Text: text})
	}
	manage := func(tab string, req remotemode.ManageRequest) remotemode.ManageResult {
		t.Helper()
		res, err := p.manage(ctx, tab, req)
		if err != nil {
			t.Fatalf("%s %s: %v", req.Act, tab, err)
		}
		return res
	}
	if err := errors.Join(act(tabSiem, remotemode.ActionDeny, "restart it after 18:00"), act(chat, remotemode.ActionStop, ""), act(push, remotemode.ActionSend, "again")); err != nil {
		t.Fatal(err)
	}
	if row := listedRow(t, p, push); row.State != remotemode.PhoneWorking {
		t.Fatalf("a message must wake a sleeping agent, got %+v", row)
	}
	// work in the background: the first sleep asks and changes nothing
	if res := manage(tabBench, remotemode.ManageRequest{Act: remotemode.ManageSleep}); len(res.Background) != 1 || listedRow(t, p, tabBench).State != remotemode.PhoneWorking {
		t.Fatalf("a first sleep of an agent with background work must ask, got %+v", res)
	}
	manage(tabBench, remotemode.ManageRequest{Act: remotemode.ManageSleep, Force: true})
	manage(chat, remotemode.ManageRequest{Act: remotemode.ManageRename, Name: "chat"})
	if listedRow(t, p, tabBench).State != remotemode.PhoneAsleep || listedRow(t, p, chat).Name != "chat" {
		t.Fatal("the sleep or the rename did not show")
	}
	manage(chat, remotemode.ManageRequest{Act: remotemode.ManageClose})
	want := `REMOTEPREVIEW input {"tab":"fx-siem-deploy","action":"deny","text":"restart it after 18:00"}` + "\n" +
		`REMOTEPREVIEW input {"tab":"fx-phone-chat","action":"stop","text":""}` + "\n" +
		`REMOTEPREVIEW input {"tab":"fx-push-notes","action":"send","text":"again"}` + "\n" +
		`REMOTEPREVIEW manage {"tab":"fx-bench-runner","act":"sleep","name":"","force":true}` + "\n" +
		`REMOTEPREVIEW manage {"tab":"fx-phone-chat","act":"rename","name":"chat","force":false}` + "\n" +
		`REMOTEPREVIEW manage {"tab":"fx-phone-chat","act":"close","name":"","force":false}` + "\n"
	if out.String() != want {
		t.Fatalf("recorded:\n%s\nwant:\n%s", out.String(), want)
	}

	// a refusal records nothing
	out.Reset()
	if err := act(tabRefused, remotemode.ActionSend, "hi"); !errors.Is(err, remotemode.ErrWrongState) {
		t.Fatalf("a message to the agent that never wakes: %v", err)
	}
	if _, err := p.manage(ctx, tabRefused, remotemode.ManageRequest{Act: remotemode.ManageWake}); !errors.Is(err, remotemode.ErrWrongState) {
		t.Fatalf("waking the agent that never wakes: %v", err)
	}
	for _, tab := range []string{chat, exitedTab, tabCodex, "fx-nope"} {
		var gone *remotemode.GoneError
		if err := act(tab, remotemode.ActionStop, ""); !errors.As(err, &gone) {
			t.Fatalf("act on %s: want gone, got %v", tab, err)
		}
		if err := p.stream(ctx, tab, -1, &previewSink{}); !errors.As(err, &gone) {
			t.Fatalf("stream of %s: want gone, got %v", tab, err)
		}
	}
	if out.Len() != 0 {
		t.Fatalf("a refused act must record nothing, got:\n%s", out.String())
	}
}

func TestPreviewSessions(t *testing.T) {
	p, out := newTestPreview(t, fixtureMain)
	p.createDelay = 0
	ctx := context.Background()
	first, _ := p.sessions(ctx, "", "")
	rest, _ := p.sessions(ctx, "", first.Next)
	if len(first.Sessions) != previewSessionsPage || first.Next == "" || len(rest.Sessions) != 1 || rest.Next != "" {
		t.Fatalf("want two pages, got %+v then %+v", first, rest)
	}
	if found, _ := p.sessions(ctx, "PUSH", ""); len(found.Sessions) != 1 {
		t.Fatalf("a search finds by title, got %+v", found)
	}
	if page, err := p.sessionLines(ctx, sessionId(2), -1); err != nil || len(page.Lines) == 0 {
		t.Fatalf("a conversation's lines: %d, %v", len(page.Lines), err)
	}
	// one an agent has open opens that agent; another becomes a new one
	for id, tab := range map[string]string{sessionId(1): tabLabNotes, sessionId(2): "fx-resumed-2"} {
		res, err := p.sessionResume(ctx, id, "go on")
		if err != nil || res.Tab != tab || !listedRow(t, p, tab).Openable {
			t.Fatalf("resume %s: %+v, %v", id, res, err)
		}
	}
	var gone *remotemode.GoneError
	if _, err := p.sessionResume(ctx, "nope", ""); !errors.As(err, &gone) || strings.Count(out.String(), " resume ") != 2 {
		t.Fatalf("an unknown conversation: %v, recorded:\n%s", err, out.String())
	}
}

const (
	tabLabNotes  = "fx-lab-notes"
	tabBench     = "fx-bench-runner"
	tabCodex     = "fx-codex-scan"
	tabRefused   = "fx-refused"
	tabSiem      = "fx-siem-deploy"
	labNotesLine = "Rewrote the related-work paragraph and added the two missing citations."
)

func newTestPreview(t *testing.T, fixture string) (*preview, *bytes.Buffer) {
	t.Helper()
	var out bytes.Buffer
	p, err := newPreview(fixture, time.Now(), &out)
	if err != nil {
		t.Fatal(err)
	}
	return p, &out
}

// listedRow is the roster row for tab as the Agents list serves it now.
func listedRow(t *testing.T, p *preview, tab string) remotemode.ListedAgent {
	t.Helper()
	agents, _, err := p.agentsList(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	i := slices.IndexFunc(agents, func(a remotemode.ListedAgent) bool { return a.Tab == tab })
	if i < 0 {
		t.Fatalf("no roster row for %s in %+v", tab, agents)
	}
	return agents[i]
}

func TestFixtureAgents(t *testing.T) {
	now := time.Now()
	type row struct {
		Tab, Name, Project, Runtime, State string
		Openable                           bool
	}
	var got []row
	for _, a := range fixtureAgents(fixtureMain, now) {
		if a.Since < 0 || a.Since > now.UnixMilli() || (a.State == remotemode.PhoneWorking) != (a.Since == 0) {
			t.Fatalf("%s: want a past since, 0 only while working, got %+v", a.Tab, a)
		}
		got = append(got, row{a.Tab, a.Name, a.Project, a.Runtime, a.State, a.Openable})
	}
	want := []row{
		{"fx-siem-deploy", "siem-deploy", "siem", "claude", remotemode.PhonePermission, true},
		{"fx-bench-runner", "bench-runner", "waveterm", "pi", remotemode.PhoneWorking, true},
		{"fx-phone-chat", "phone-chat", "waveterm", "claude", remotemode.PhoneWorking, true},
		{"fx-lab-notes", "lab-notes", "lab-report", "claude", remotemode.PhoneIdle, true},
		{"fx-codex-scan", "codex-scan", "waveterm", "codex", remotemode.PhoneIdle, false},
		{"fx-refused", "refused", "waveterm", "claude", remotemode.PhoneAsleep, true},
		{"fx-push-notes", "push-notes", "waveterm", "claude", remotemode.PhoneAsleep, true},
		{"fx-vault-sync", "vault-sync", "arc_vault", "pi", remotemode.PhoneIdle, true},
	}
	if !slices.Equal(got, want) {
		t.Fatalf("main roster:\n%+v\nwant:\n%+v", got, want)
	}
	// every listed agent carries its terminal block's oref, so a question asked on it can be
	// joined to its row
	for _, fixture := range []string{fixtureMain, fixtureJoined, fixtureChat} {
		for _, a := range fixtureAgents(fixture, now) {
			if a.ORef != "block:"+a.Tab {
				t.Fatalf("%s: %s has oref %q, want block:%s", fixture, a.Tab, a.ORef, a.Tab)
			}
		}
	}
	if a := fixtureAgents(fixtureEmpty, now); len(a) != 0 {
		t.Fatalf("empty: want no roster, got %+v", a)
	}
	for _, fixture := range []string{fixtureEmpty, fixtureInput} {
		if r := fixtureRuns(fixture, now); len(r) != 0 {
			t.Fatalf("%s: want no runs, got %+v", fixture, r)
		}
	}
}

func TestFixtureRuns(t *testing.T) {
	runs := fixtureRuns(fixtureMain, time.Now())
	if len(runs) != 1 {
		t.Fatalf("want one run, got %+v", runs)
	}
	run := runs[0]
	if run.Key != "dag-fx1" || run.Name != "Phone agent list" || !run.NeedsYou || len(run.Workers) != 3 {
		t.Fatalf("run: want dag-fx1 \"Phone agent list\" needing you with 3 workers, got %+v", run)
	}
	states := map[string]int{}
	for _, w := range run.Workers {
		if w.Tab == "" || w.Label == "" || w.Line == "" {
			t.Fatalf("worker: want a tab, a label and a line, got %+v", w)
		}
		states[w.State]++
	}
	if states[remotemode.PhoneWorking] != 2 || states[remotemode.PhonePermission] != 1 || len(states) != 2 {
		t.Fatalf("workers: want two working and one permission, got %v", states)
	}
}

// the idle row's line is the first sentence of the transcript's last reply, as the real list reads it
func TestFixtureLabNotesLine(t *testing.T) {
	lines := previewLines(t, "testdata/lab-notes.jsonl")
	var last string
	for _, line := range lines {
		var rec struct {
			Type    string
			Message struct{ Content json.RawMessage }
		}
		if err := json.Unmarshal([]byte(line), &rec); err != nil {
			t.Fatal(err)
		}
		var blocks []struct{ Type, Text string }
		if rec.Type == "assistant" && json.Unmarshal(rec.Message.Content, &blocks) == nil {
			for _, b := range blocks {
				if b.Type == "text" {
					last = b.Text
				}
			}
		}
	}
	if !strings.HasPrefix(last, labNotesLine+" ") {
		t.Fatalf("the last reply %q must open with the row's line %q and go on", last, labNotesLine)
	}
	if row := listedRow(t, mustPreview(t, fixtureMain), tabLabNotes); row.Line != labNotesLine {
		t.Fatalf("lab-notes line: want %q, got %q", labNotesLine, row.Line)
	}
	if len(lines) <= 200 {
		t.Fatalf("lab-notes must outrun the 200-line backlog, got %d lines", len(lines))
	}
}

func mustPreview(t *testing.T, fixture string) *preview {
	t.Helper()
	p, _ := newTestPreview(t, fixture)
	return p
}

// offsetAt is the byte offset of line n when lines are joined by newlines, each ending in one.
func offsetAt(lines []string, n int) int64 {
	var off int64
	for _, l := range lines[:n] {
		off += int64(len(l)) + 1
	}
	return off
}

func TestPreviewTranscriptPaging(t *testing.T) {
	p, out := newTestPreview(t, fixtureMain)
	ctx := context.Background()
	all := p.transcripts[tabLabNotes]
	if len(all) != 260 {
		t.Fatalf("want the 260-line lab-notes transcript, got %d lines", len(all))
	}
	streamFrom := func(from int64) []remotemode.TranscriptChunk {
		t.Helper()
		var sink previewSink
		cctx, cancel := context.WithCancel(ctx)
		cancel()
		if err := p.stream(cctx, tabLabNotes, from, &sink); err != nil {
			t.Fatal(err)
		}
		if len(sink.agents) != 1 || len(sink.chunks) != 1 {
			t.Fatalf("stream from %d: want the agent and one backlog chunk, got %d and %d", from, len(sink.agents), len(sink.chunks))
		}
		return sink.chunks
	}

	// the first connection's backlog is the last 200 lines: the first messages are out of it
	first := streamFrom(-1)[0]
	if !first.Backlog || len(first.Lines) != 200 || !slices.Equal(first.Lines, all[60:]) {
		t.Fatalf("backlog: want the last 200 lines, got %d (backlog %v)", len(first.Lines), first.Backlog)
	}
	if first.Cursor != offsetAt(all, 60) || first.End != offsetAt(all, 260) {
		t.Fatalf("backlog offsets: cursor %d end %d, want %d and %d", first.Cursor, first.End, offsetAt(all, 60), offsetAt(all, 260))
	}
	if slices.Contains(first.Lines, all[0]) {
		t.Fatal("the transcript's first message must be outside the backlog")
	}

	// the page before the backlog's cursor holds the rest and reaches cursor 0
	page, err := p.transcript(ctx, tabLabNotes, first.Cursor)
	if err != nil {
		t.Fatal(err)
	}
	if page.Cursor != 0 || !slices.Equal(page.Lines, all[:60]) {
		t.Fatalf("page before the backlog: cursor %d with %d lines, want cursor 0 and the first 60", page.Cursor, len(page.Lines))
	}
	// a page is at most 200 lines, ending at the offset asked for, and a mid-file one has a cursor past 0
	page, err = p.transcript(ctx, tabLabNotes, first.End)
	if err != nil {
		t.Fatal(err)
	}
	if len(page.Lines) != 200 || page.Cursor != first.Cursor {
		t.Fatalf("page before the end: %d lines, cursor %d, want 200 and %d", len(page.Lines), page.Cursor, first.Cursor)
	}
	page, err = p.transcript(ctx, tabLabNotes, offsetAt(all, 10))
	if err != nil || page.Cursor != 0 || len(page.Lines) != 10 {
		t.Fatalf("page before line 10: %+v, %v", page, err)
	}
	// nothing is before the start
	page, err = p.transcript(ctx, tabLabNotes, 0)
	if err != nil || page.Cursor != 0 || len(page.Lines) != 0 {
		t.Fatalf("page before 0: %+v, %v", page, err)
	}

	// a reconnect resumes at its last id: the lines from there on, none twice
	resumed := streamFrom(offsetAt(all, 255))[0]
	if !resumed.Backlog || !slices.Equal(resumed.Lines, all[255:]) || resumed.Cursor != offsetAt(all, 255) || resumed.End != first.End {
		t.Fatalf("resumed backlog: %+v", resumed)
	}
	caughtUp := streamFrom(first.End)[0]
	if len(caughtUp.Lines) != 0 || caughtUp.End != first.End || !caughtUp.Backlog {
		t.Fatalf("a reconnect with nothing new: want an empty backlog ending at %d, got %+v", first.End, caughtUp)
	}

	// the stream's fixtures that fit the backlog are sent whole, with their offsets
	short := mustPreview(t, fixtureMain)
	var sink previewSink
	cctx, cancel := context.WithCancel(ctx)
	cancel()
	if err := short.stream(cctx, "fx-phone-chat", -1, &sink); err != nil {
		t.Fatal(err)
	}
	chat := short.transcripts["fx-phone-chat"]
	if c := sink.chunks[0]; c.Cursor != 0 || c.End != offsetAt(chat, len(chat)) || len(c.Lines) != len(chat) {
		t.Fatalf("a short transcript: cursor %d end %d with %d lines, want 0, %d and %d", c.Cursor, c.End, len(c.Lines), offsetAt(chat, len(chat)), len(chat))
	}

	wantOut := `REMOTEPREVIEW transcript {"tab":"` + tabLabNotes + `","before":` + strconv.FormatInt(first.Cursor, 10) + `}` + "\n" +
		`REMOTEPREVIEW transcript {"tab":"` + tabLabNotes + `","before":` + strconv.FormatInt(first.End, 10) + `}` + "\n" +
		`REMOTEPREVIEW transcript {"tab":"` + tabLabNotes + `","before":` + strconv.FormatInt(offsetAt(all, 10), 10) + `}` + "\n" +
		`REMOTEPREVIEW transcript {"tab":"` + tabLabNotes + `","before":0}` + "\n"
	if out.String() != wantOut {
		t.Fatalf("recorded:\n%s\nwant:\n%s", out.String(), wantOut)
	}
}

func TestPreviewPCControls(t *testing.T) {
	p, out := newTestPreview(t, fixtureEmpty)
	ctx := context.Background()
	if err := p.pcLock(ctx); err != nil {
		t.Fatal(err)
	}
	for _, step := range []string{"down", "up"} {
		if err := p.pcVolume(ctx, step); err != nil {
			t.Fatalf("volume %s: %v", step, err)
		}
	}
	if err := p.pcVolume(ctx, "mute"); err == nil || err.Error() == "" {
		t.Fatalf("mute must be refused with a reason, got %v", err)
	}
	want := `REMOTEPREVIEW pclock {}` + "\n" +
		`REMOTEPREVIEW pcvolume {"step":"down"}` + "\n" +
		`REMOTEPREVIEW pcvolume {"step":"up"}` + "\n"
	if out.String() != want {
		t.Fatalf("recorded:\n%s\nwant:\n%s", out.String(), want)
	}
}

// servePreview serves a fixture on loopback and gives its base url.
func servePreview(t *testing.T, fixture string) (string, *preview, *bytes.Buffer) {
	t.Helper()
	vapid, err := vapidPublic()
	if err != nil {
		t.Fatal(err)
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	base := "http://" + ln.Addr().String()
	p, out := newTestPreview(t, fixture)
	srv := &http.Server{Handler: p.handler(base, vapid)}
	go srv.Serve(ln)
	t.Cleanup(func() { srv.Close() })
	return base, p, out
}

func previewPost(t *testing.T, base, path, body string) (int, string) {
	t.Helper()
	req, err := http.NewRequest(http.MethodPost, base+path, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Origin", base)
	req.Header.Set("Content-Type", "application/json")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	data, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	return res.StatusCode, string(data)
}

func previewWaiting(t *testing.T, base string) remotemode.WaitingList {
	t.Helper()
	var list remotemode.WaitingList
	if err := json.Unmarshal([]byte(previewGet(t, base+"/api/waiting")), &list); err != nil {
		t.Fatal(err)
	}
	return list
}

func TestPreviewRoutes(t *testing.T) {
	// every fixture reaches the computer controls, so pc is true on the empty page too
	for _, fixture := range []string{fixtureMain, fixtureEmpty, fixtureInput} {
		base, _, _ := servePreview(t, fixture)
		list := previewWaiting(t, base)
		if !list.PC {
			t.Fatalf("%s: pc must be true", fixture)
		}
		if fixture == fixtureEmpty && (len(list.Agents) != 0 || len(list.Runs) != 0) {
			t.Fatalf("%s: want no agents and no runs, got %+v, %+v", fixture, list.Agents, list.Runs)
		}
	}

	base, _, out := servePreview(t, fixtureMain)
	list := previewWaiting(t, base)
	if len(list.Agents) != 8 || len(list.Runs) != 1 {
		t.Fatalf("main: want 8 agents and 1 run, got %d, %d", len(list.Agents), len(list.Runs))
	}
	if list.Runs[0].Name != "Phone agent list" || len(list.Runs[0].Workers) != 3 {
		t.Fatalf("main run: %+v", list.Runs[0])
	}
	var asleep int
	for _, g := range list.Projects {
		asleep += len(g.Asleep)
	}
	if asleep != 2 {
		t.Fatalf("main: want its two sleeping agents apart from the rows, got %d", asleep)
	}

	if code, body := previewPost(t, base, "/api/agents/"+tabLabNotes+"/rename", `{"name":"notes"}`); code != http.StatusOK {
		t.Fatalf("rename: %d %s", code, body)
	}
	// a refused wake is a 409 with the reason
	code, body := previewPost(t, base, "/api/agents/"+tabRefused+"/wake", "{}")
	var refusal struct{ Reason string }
	if err := json.Unmarshal([]byte(body), &refusal); err != nil || code != http.StatusConflict || refusal.Reason != refusedReason {
		t.Fatalf("refused wake: %d %s", code, body)
	}

	// a page of older lines, from the backlog's cursor
	all := mustPreview(t, fixtureMain).transcripts[tabLabNotes]
	var page struct {
		Lines  []string
		Cursor int64
	}
	if err := json.Unmarshal([]byte(previewGet(t, base+"/api/agents/"+tabLabNotes+"/transcript?before="+strconv.FormatInt(offsetAt(all, 60), 10))), &page); err != nil {
		t.Fatal(err)
	}
	if page.Cursor != 0 || len(page.Lines) != 60 {
		t.Fatalf("transcript page: cursor %d with %d lines", page.Cursor, len(page.Lines))
	}

	// the computer controls: mute is refused with a reason the page can show
	if code, body := previewPost(t, base, "/api/pc/lock", "{}"); code != http.StatusOK {
		t.Fatalf("lock: %d %s", code, body)
	}
	if code, body := previewPost(t, base, "/api/pc/volume", `{"step":"up"}`); code != http.StatusOK {
		t.Fatalf("volume up: %d %s", code, body)
	}
	code, body = previewPost(t, base, "/api/pc/volume", `{"step":"mute"}`)
	var failure struct{ Error string }
	if err := json.Unmarshal([]byte(body), &failure); err != nil || code != http.StatusInternalServerError || failure.Error == "" {
		t.Fatalf("mute: %d %s", code, body)
	}
	for _, what := range []string{"manage", "transcript", "pclock", "pcvolume"} {
		if !strings.Contains(out.String(), linePrefix+" "+what+" ") {
			t.Fatalf("no %s record in:\n%s", what, out.String())
		}
	}
}

func previewLines(t *testing.T, name string) []string {
	t.Helper()
	data, err := testdata.ReadFile(name)
	if err != nil {
		t.Fatal(err)
	}
	lines := transcriptLines(data)
	if len(lines) == 0 {
		t.Fatalf("%s is empty", name)
	}
	return lines
}

func TestPreviewServes(t *testing.T) {
	vapid, err := vapidPublic()
	if err != nil {
		t.Fatal(err)
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	if ip := ln.Addr().(*net.TCPAddr).IP; !ip.IsLoopback() {
		t.Fatalf("want a loopback listener, got %s", ip)
	}
	base := "http://" + ln.Addr().String()
	p, err := newPreview(fixtureMain, time.Now(), io.Discard)
	if err != nil {
		t.Fatal(err)
	}
	srv := &http.Server{Handler: p.handler(base, vapid)}
	go srv.Serve(ln)
	t.Cleanup(func() { srv.Close() })

	page := previewGet(t, base+"/")
	if !strings.Contains(page, "phone.js") {
		t.Fatalf("GET /: want the phone page, got %q", page)
	}
	var got remotemode.WaitingList
	if err := json.Unmarshal([]byte(previewGet(t, base+"/api/waiting")), &got); err != nil {
		t.Fatal(err)
	}
	if got.VapidPublic != vapid || len(got.Questions) != 3 || len(got.Shown) != 2 {
		t.Fatalf("GET /api/waiting: got vapid %q, %d questions, %d shown", got.VapidPublic, len(got.Questions), len(got.Shown))
	}
}

func previewGet(t *testing.T, url string) string {
	t.Helper()
	res, err := http.Get(url)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	body, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	if res.StatusCode != http.StatusOK {
		t.Fatalf("GET %s: %d %s", url, res.StatusCode, body)
	}
	return string(body)
}

func TestFixtureProjects(t *testing.T) {
	wantNames := []string{
		"arcterm", "cuscofi-app", "template", "oki_backend_public", "arcterm-vault",
		"api-gateway", "docs-site", "mobile-app", "notes", "infra", "billing", "design-kit", "scratch",
	}
	// the dates the boards show hold on any day: a week or more back for Nov 2 and Nov 6, in the year that keeps
	// the list newest first
	for _, now := range []time.Time{
		time.Now(),
		time.Date(2026, time.November, 29, 15, 0, 0, 0, time.Local),
		time.Date(2026, time.November, 8, 9, 30, 0, 0, time.Local),
		time.Date(2026, time.November, 5, 9, 30, 0, 0, time.Local),
		time.Date(2027, time.January, 15, 23, 59, 0, 0, time.Local),
	} {
		projects := fixtureProjects(now)
		var names []string
		for i, c := range projects {
			names = append(names, c.Name)
			if c.Path == "" || c.LastActive <= 0 || c.LastActive > now.UnixMilli() {
				t.Fatalf("%v: %s: want a path and a past lastactive, got %+v", now, c.Name, c)
			}
			if i > 0 && c.LastActive >= projects[i-1].LastActive {
				t.Fatalf("%v: %s is not older than %s: the list must be newest first", now, c.Name, projects[i-1].Name)
			}
		}
		if !slices.Equal(names, wantNames) {
			t.Fatalf("%v: projects %v, want %v", now, names, wantNames)
		}
		ago := func(i int) time.Duration {
			return time.Duration(now.UnixMilli()-projects[i].LastActive) * time.Millisecond
		}
		if ago(0) != 2*time.Minute || ago(1) != 24*time.Hour || ago(2) != 72*time.Hour {
			t.Fatalf("%v: arcterm, cuscofi-app and template are %v, %v and %v old, want 2m, 24h and 72h", now, ago(0), ago(1), ago(2))
		}
		for i, month := range map[int]time.Month{3: time.November, 4: time.November} {
			if at := time.UnixMilli(projects[i].LastActive).In(now.Location()); at.Month() != month || ago(i) < 7*24*time.Hour {
				t.Fatalf("%v: %s is dated %v, want a Nov day a week or more back", now, projects[i].Name, at)
			}
		}
		if at := time.UnixMilli(projects[3].LastActive).In(now.Location()); at.Day() != 2 {
			t.Fatalf("%v: oki_backend_public is dated %v, want Nov 2", now, at)
		}
		if at := time.UnixMilli(projects[4].LastActive).In(now.Location()); at.Day() != 6 {
			t.Fatalf("%v: arcterm-vault is dated %v, want Nov 6", now, at)
		}
	}

	projects := fixtureProjects(time.Now())
	paths := map[string]bool{}
	for _, c := range projects {
		wantModel := map[string]string{"arcterm": "opus", "cuscofi-app": "sonnet"}[c.Name]
		if c.Model != wantModel {
			t.Fatalf("%s: model %q, want %q", c.Name, c.Model, wantModel)
		}
		if strings.Contains(c.Name, "arc") != (c.Name == "arcterm" || c.Name == "arcterm-vault") {
			t.Fatalf("only arcterm and arcterm-vault contain \"arc\", got %s", c.Name)
		}
		if paths[c.Path] {
			t.Fatalf("two projects share the path %s", c.Path)
		}
		paths[c.Path] = true
	}
	var models []string
	for _, m := range fixtureModels {
		models = append(models, m.Id+"="+m.Label)
	}
	if want := []string{"opus=Opus", "sonnet=Sonnet", "haiku=Haiku"}; !slices.Equal(models, want) {
		t.Fatalf("models %v, want %v", models, want)
	}
}

// the quota fixture's line is the one remotemode words
func TestFixtureQuotaLine(t *testing.T) {
	loc := time.FixedZone("test", 0)
	now := time.Date(2026, time.November, 29, 15, 0, 0, 0, loc)
	reset := time.Date(2026, time.November, 29, 18, 40, 0, 0, loc).Unix()
	pct := 72.0
	if got := remotemode.NewAgentQuotaLine(&pct, &reset, now, loc); got != quotaLine {
		t.Fatalf("quotaLine %q is not what remotemode says: %q", quotaLine, got)
	}
}

func TestPreviewProjects(t *testing.T) {
	ctx := context.Background()
	for _, fixture := range []string{fixtureMain, fixtureEmpty, fixtureInput, fixtureQuota, fixtureChat} {
		p := mustPreview(t, fixture)
		start := time.Now()
		opts, err := p.projects(ctx)
		if err != nil {
			t.Fatalf("%s: %v", fixture, err)
		}
		if time.Since(start) >= previewProjectsDelay/2 {
			t.Fatalf("%s: a project list that is neither empty nor failing answers at once", fixture)
		}
		if len(opts.Projects) != 13 || len(opts.Models) != 3 || opts.Projects[0].Name != "arcterm" {
			t.Fatalf("%s: want 13 projects and 3 models, got %+v", fixture, opts)
		}
		wantQuota := ""
		if fixture == fixtureQuota {
			wantQuota = "5-hour window 72% used, resets at 18:40. This agent starts anyway."
		}
		if opts.Quota != wantQuota {
			t.Fatalf("%s: quota %q, want %q", fixture, opts.Quota, wantQuota)
		}
	}

	// an empty list and a failing one answer after a wait, so the sheet's Loading projects… can be seen
	const wait = 40 * time.Millisecond
	empty := mustPreview(t, fixtureNoProjects)
	empty.projectsDelay = wait
	start := time.Now()
	opts, err := empty.projects(ctx)
	if err != nil || time.Since(start) < wait {
		t.Fatalf("noprojects: want an answer after %v, got %v after %v", wait, err, time.Since(start))
	}
	data, _ := json.Marshal(opts)
	if opts.Projects == nil || len(opts.Projects) != 0 || !strings.Contains(string(data), `"projects":[]`) || len(opts.Models) != 3 {
		t.Fatalf("noprojects: want an empty array of projects, got %s", data)
	}

	down := mustPreview(t, fixtureProjectsDown)
	down.projectsDelay = wait
	start = time.Now()
	if _, err := down.projects(ctx); err == nil || err.Error() != "arcterm is not reachable." || time.Since(start) < wait {
		t.Fatalf("projectsdown: want %q after %v, got %v after %v", "arcterm is not reachable.", wait, err, time.Since(start))
	}
	// the page leaving ends the wait
	cancelled, cancel := context.WithCancel(ctx)
	cancel()
	if _, err := empty.projects(cancelled); !errors.Is(err, context.Canceled) {
		t.Fatalf("a cancelled read: want context.Canceled, got %v", err)
	}
	// every fixture's chat answers the same list, in the order the sheet draws it
	if a, b := mustPreview(t, fixtureMain).options(), mustPreview(t, fixtureChat).options(); len(a.Projects) != len(b.Projects) {
		t.Fatalf("main and chat list different projects: %d and %d", len(a.Projects), len(b.Projects))
	}
}

// projectNamed is the path of a fixture project.
func projectNamed(t *testing.T, p *preview, name string) remotemode.ProjectChoice {
	t.Helper()
	for _, c := range p.options().Projects {
		if c.Name == name {
			return c
		}
	}
	t.Fatalf("no project %s", name)
	return remotemode.ProjectChoice{}
}

func TestPreviewNewAgent(t *testing.T) {
	p, out := newTestPreview(t, fixtureMain)
	p.createDelay = 30 * time.Millisecond
	ctx := context.Background()
	request := func(project, goal, model string) remotemode.NewAgentRequest {
		return remotemode.NewAgentRequest{Path: projectNamed(t, p, project).Path, Goal: goal, Model: model}
	}
	record := func(r remotemode.NewAgentRequest) string {
		data, err := json.Marshal(r)
		if err != nil {
			t.Fatal(err)
		}
		return linePrefix + " newagent " + string(data) + "\n"
	}

	// cuscofi-app fails with the text of a create that finds no window; the request is recorded, nothing is made
	failing := request("cuscofi-app", "fix the build", "sonnet")
	start := time.Now()
	res, err := p.newAgent(ctx, failing)
	if err == nil || err.Error() != "arcterm has no window open on the PC. Open a window there, then press Start agent again." {
		t.Fatalf("cuscofi-app: want the no-window text, got %v (%+v)", err, res)
	}
	if time.Since(start) < p.createDelay {
		t.Fatalf("a create answers only after %v, got an answer after %v", p.createDelay, time.Since(start))
	}
	if out.String() != record(failing) || len(p.agents) != 8 {
		t.Fatalf("a failed create records the request and makes nothing:\n%s\n%d agents", out.String(), len(p.agents))
	}

	// template makes fx-new-late, which the phone cannot open yet
	late := request("template", "add a changelog", "")
	res, err = p.newAgent(ctx, late)
	if err != nil || res != (remotemode.NewAgentResult{Tab: "fx-new-late", Reason: "it is still starting"}) {
		t.Fatalf("template: want fx-new-late not ready with a reason, got %+v, %v", res, err)
	}
	row := listedRow(t, p, "fx-new-late")
	if !row.Openable || row.Runtime != "claude" || row.Name != "template" || row.Project != "template" || row.State != remotemode.PhoneWorking || row.Since != 0 {
		t.Fatalf("fx-new-late's roster row: %+v", row)
	}
	data, _ := json.Marshal(res)
	if string(data) != `{"tab":"fx-new-late","ready":false,"reason":"it is still starting"}` {
		t.Fatalf("the late answer on the wire: %s", data)
	}

	// any other project makes fx-new-<n>, ready to open: the failed and the late creates used no number
	first := request("arcterm", "start the new sheet", "sonnet")
	res, err = p.newAgent(ctx, first)
	if err != nil || res != (remotemode.NewAgentResult{Tab: "fx-new-1", Ready: true}) {
		t.Fatalf("arcterm: want fx-new-1 ready, got %+v, %v", res, err)
	}
	data, _ = json.Marshal(res)
	if string(data) != `{"tab":"fx-new-1","ready":true}` {
		t.Fatalf("the ready answer on the wire (no reason): %s", data)
	}
	if row := listedRow(t, p, "fx-new-1"); row.Name != "arcterm" || row.Project != "arcterm" || row.Runtime != "claude" ||
		row.State != remotemode.PhoneWorking || row.ORef != "block:fx-new-1" || !row.Openable || row.Since != 0 {
		t.Fatalf("fx-new-1's roster row: %+v", row)
	}
	// its transcript is phone-chat's
	var sink previewSink
	cctx, cancel := context.WithCancel(ctx)
	cancel()
	if err := p.stream(cctx, "fx-new-1", -1, &sink); err != nil {
		t.Fatal(err)
	}
	if want := previewLines(t, "testdata/phone-chat.jsonl"); !slices.Equal(sink.lines, want) {
		t.Fatalf("fx-new-1 streams %d lines, want phone-chat's %d", len(sink.lines), len(want))
	}
	if len(sink.agents) != 1 || sink.agents[0].ORef != "block:fx-new-1" {
		t.Fatalf("the stream's agent event: %+v", sink.agents)
	}
	// the next create is fx-new-2
	if res, err := p.newAgent(ctx, request("docs-site", "write the guide", "")); err != nil || res.Tab != "fx-new-2" || !res.Ready {
		t.Fatalf("a second create: want fx-new-2 ready, got %+v, %v", res, err)
	}

	// Open this agent: fx-new-late has the same transcript
	sink = previewSink{}
	if err := p.stream(cctx, "fx-new-late", -1, &sink); err != nil || len(sink.lines) != len(previewLines(t, "testdata/phone-chat.jsonl")) {
		t.Fatalf("fx-new-late streams %d lines, %v", len(sink.lines), err)
	}

	want := record(failing) + record(late) + record(first) +
		record(request("docs-site", "write the guide", ""))
	if out.String() != want {
		t.Fatalf("recorded:\n%s\nwant:\n%s", out.String(), want)
	}
	if !strings.Contains(record(first), `{"path":"C:\\Users\\arc\\IdeaProjects\\arcterm","goal":"start the new sheet","model":"sonnet"}`) {
		t.Fatalf("the record carries path, goal and model, in that order: %s", record(first))
	}
}

func TestPreviewNewAgentRefusals(t *testing.T) {
	p, out := newTestPreview(t, fixtureMain)
	p.createDelay = 0
	ctx := context.Background()
	arcterm := projectNamed(t, p, "arcterm").Path
	for _, c := range []struct {
		what string
		req  remotemode.NewAgentRequest
	}{
		{"a path the sheet did not list", remotemode.NewAgentRequest{Path: `C:\Windows`, Goal: "x"}},
		{"a blank path", remotemode.NewAgentRequest{Goal: "x"}},
		{"a model the sheet did not list", remotemode.NewAgentRequest{Path: arcterm, Goal: "x", Model: "gpt"}},
	} {
		if _, err := p.newAgent(ctx, c.req); !errors.Is(err, remotemode.ErrNewAgentInput) {
			t.Fatalf("%s: want ErrNewAgentInput, got %v", c.what, err)
		}
	}
	// a refused request records nothing and makes nothing
	if out.Len() != 0 || len(p.agents) != 8 {
		t.Fatalf("a refused create must change nothing, recorded:\n%s", out.String())
	}
	// the project's own model ("") is fine
	if res, err := p.newAgent(ctx, remotemode.NewAgentRequest{Path: arcterm, Goal: "x"}); err != nil || res.Tab != "fx-new-1" {
		t.Fatalf("a create with no model: %+v, %v", res, err)
	}

	// the page leaving ends the wait before anything is recorded or made
	slow, slowOut := newTestPreview(t, fixtureMain)
	cancelled, cancel := context.WithCancel(ctx)
	cancel()
	if _, err := slow.newAgent(cancelled, remotemode.NewAgentRequest{Path: arcterm, Goal: "x"}); !errors.Is(err, context.Canceled) {
		t.Fatalf("a cancelled create: want context.Canceled, got %v", err)
	}
	if slowOut.Len() != 0 || len(slow.agents) != 8 {
		t.Fatalf("a cancelled create must record and make nothing, got:\n%s", slowOut.String())
	}

	// with no project list there is nothing to start an agent in
	for _, fixture := range []string{fixtureNoProjects, fixtureProjectsDown} {
		q, _ := newTestPreview(t, fixture)
		q.createDelay = 0
		if _, err := q.newAgent(ctx, remotemode.NewAgentRequest{Path: arcterm, Goal: "x"}); err == nil {
			t.Fatalf("%s: a create must fail", fixture)
		}
	}
}

func TestFixtureFlags(t *testing.T) {
	_, err := fixtureList("nope", time.Now())
	if err == nil {
		t.Fatal("an unknown fixture must fail")
	}
	for _, name := range []string{fixtureMain, fixtureEmpty, fixtureInput, fixtureQuota, fixtureNoProjects, fixtureProjectsDown, fixtureJoined, fixtureChat, fixtureMachines} {
		if !strings.Contains(err.Error(), name) {
			t.Fatalf("the error for an unknown fixture must name %s: %v", name, err)
		}
		if _, err := newPreview(name, time.Now(), io.Discard); err != nil {
			t.Fatalf("fixture %s: %v", name, err)
		}
	}
	// the sheet fixtures are main underneath: its waiting list, agents and run
	now := time.Now()
	mainList, _ := fixtureList(fixtureMain, now)
	for _, name := range []string{fixtureQuota, fixtureNoProjects, fixtureProjectsDown} {
		list, err := fixtureList(name, now)
		if err != nil || len(list.Questions) != len(mainList.Questions) || len(list.Shown) != len(mainList.Shown) {
			t.Fatalf("%s: want main's waiting list, got %+v, %v", name, list, err)
		}
		if len(fixtureAgents(name, now)) != 8 || len(fixtureRuns(name, now)) != 1 {
			t.Fatalf("%s: want main's 8 agents and a run", name)
		}
	}
	// joined is main underneath too: its runs and held runs are main's, with three agents and one
	// question more (TestFixtureJoined reads them)
	joinedList, err := fixtureList(fixtureJoined, now)
	if err != nil || len(joinedList.Shown) != len(mainList.Shown) || len(joinedList.Questions) != len(mainList.Questions)+1 {
		t.Fatalf("joined: want main's held runs and one question more, got %+v, %v", joinedList, err)
	}
	if len(fixtureAgents(fixtureJoined, now)) != 11 || len(fixtureRuns(fixtureJoined, now)) != 1 {
		t.Fatal("joined: want main's run, and 11 agents")
	}
}

func TestFixtureChat(t *testing.T) {
	now := time.Now()
	list, err := fixtureList(fixtureChat, now)
	if err != nil {
		t.Fatal(err)
	}
	if len(list.Questions) != 2 || len(list.Shown) != 0 {
		t.Fatalf("want two questions and nothing held, got %+v", list)
	}
	agents := fixtureAgents(fixtureChat, now)
	if len(agents) != 4 || agents[0].Tab != "fx-asking" || agents[1].Tab != "fx-asking-gone" {
		t.Fatalf("want the two asking agents first of 4, got %+v", agents)
	}
	for _, a := range agents[:2] {
		if !a.Openable || a.State != remotemode.PhoneAsking || a.Runtime != "claude" || a.ORef != "block:"+a.Tab {
			t.Fatalf("%s: want an asking claude with its block's oref, got %+v", a.Tab, a)
		}
		var ask *remotemode.WaitingQuestion
		for i := range list.Questions {
			if list.Questions[i].ORef == a.ORef {
				ask = &list.Questions[i]
			}
		}
		if ask == nil {
			t.Fatalf("%s: no waiting question on %s in %+v", a.Tab, a.ORef, list.Questions)
		}
		if ask.AskId == "" || ask.Prose || len(ask.Questions) != 1 || ask.Questions[0].MultiSelect {
			t.Fatalf("%s: want one single-select question, got %+v", a.Tab, ask)
		}
		// the card the gate asks, with its four options in the order the choice indexes name
		q := ask.Questions[0]
		var labels []string
		for _, o := range q.Options {
			labels = append(labels, o.Label)
		}
		if q.Header != "Token burn" || !slices.Equal(labels, []string{"Allow", "Allow this turn", "Allow this session", "Don't spawn"}) {
			t.Fatalf("%s: want the Token burn card, got header %q and options %v", a.Tab, q.Header, labels)
		}
		if !strings.HasPrefix(q.Question, "An agent wants to start 3 subagents:\n") || strings.Count(q.Question, "\n\n") < 2 {
			t.Fatalf("%s: want the card's three paragraphs, got %q", a.Tab, q.Question)
		}
	}
	if list.Questions[0].AskId == list.Questions[1].AskId || list.Questions[0].ORef == list.Questions[1].ORef {
		t.Fatalf("the two questions must differ: %+v", list.Questions)
	}

	// then fx-stream and fx-kinds, which have lab-notes' and transcript-kinds' transcripts
	stream, kinds := agents[2], agents[3]
	if stream.Tab != "fx-stream" || stream.Runtime != "claude" || stream.State != remotemode.PhoneIdle || !stream.Openable {
		t.Fatalf("fx-stream: %+v", stream)
	}
	if kinds.Tab != "fx-kinds" || kinds.Runtime != "claude" || kinds.State != remotemode.PhoneIdle || !kinds.Openable {
		t.Fatalf("fx-kinds: %+v", kinds)
	}
	if kinds.ORef != "block:fx-kinds" || kinds.Name == "" || kinds.Project == "" || kinds.Line == "" || kinds.Since <= 0 {
		t.Fatalf("fx-kinds must read as a listed idle agent with its block's oref: %+v", kinds)
	}
	if len(fixtureRuns(fixtureChat, now)) != 0 {
		t.Fatal("the chat fixture has no runs")
	}

	p := mustPreview(t, fixtureChat)
	if got := len(p.transcripts["fx-stream"]); got != 260 {
		t.Fatalf("fx-stream must have lab-notes' 260 lines, got %d", got)
	}
	phoneChat := previewLines(t, "testdata/phone-chat.jsonl")
	for _, tab := range []string{"fx-asking", "fx-asking-gone"} {
		if !slices.Equal(p.transcripts[tab], phoneChat) {
			t.Fatalf("%s must have phone-chat's transcript, got %d lines", tab, len(p.transcripts[tab]))
		}
	}
	// fx-kinds shows transcript-kinds' lines; its last five are held back, so the scenario that opens its fold has
	// 4 s (five steps of 800 ms) before the last of them lands
	kindsLines := previewLines(t, "testdata/transcript-kinds.jsonl")
	if !slices.Equal(p.transcripts["fx-kinds"], kindsLines) {
		t.Fatalf("fx-kinds must have transcript-kinds' %d lines, got %d lines", len(kindsLines), len(p.transcripts["fx-kinds"]))
	}
	if p.held["fx-stream"] != 12 || p.held["fx-kinds"] != 5 || len(p.held) != 2 || len(mustPreview(t, fixtureMain).held) != 0 {
		t.Fatalf("only the chat fixture holds lines back, fx-stream's 12 and fx-kinds' 5: chat %v", p.held)
	}
	// the held lines are everything after the folding turn: the compaction, the interrupt, Arc's message and the
	// last reply, so the fold is in the backlog and the rest lands on the open chat
	tail := kindsLines[len(kindsLines)-p.held["fx-kinds"]:]
	for i, want := range []string{`"subtype":"compact_boundary"`, `"isCompactSummary":true`, "[Request interrupted by user]", "[Message from agent", `"type":"assistant"`} {
		if !strings.Contains(tail[i], want) {
			t.Fatalf("fx-kinds held line %d: want %s, got %s", i, want, tail[i])
		}
	}
}

// TestTranscriptKinds checks that transcript-kinds.jsonl holds, in order, every kind the phone's chat draws: the
// records Claude Code writes for each, every one with a uuid of its own, and a working turn of more than twelve calls.
func TestTranscriptKinds(t *testing.T) {
	lines := previewLines(t, "testdata/transcript-kinds.jsonl")
	seen := map[string]bool{}
	calls := map[string]int{}
	for i, line := range lines {
		var rec struct {
			Uuid    string
			Type    string
			Message struct{ Content json.RawMessage }
		}
		if err := json.Unmarshal([]byte(line), &rec); err != nil {
			t.Fatalf("line %d: %v", i+1, err)
		}
		if rec.Uuid == "" || seen[rec.Uuid] {
			t.Fatalf("line %d: want a uuid of its own, got %q", i+1, rec.Uuid)
		}
		seen[rec.Uuid] = true
		var blocks []struct{ Type, Name string }
		if json.Unmarshal(rec.Message.Content, &blocks) == nil {
			for _, b := range blocks {
				if b.Type == "tool_use" {
					calls[b.Name]++
				}
			}
		}
	}
	if n := calls["Read"] + calls["Grep"] + calls["Glob"] + calls["Edit"]; n < 12 {
		t.Fatalf("want a working turn of at least 12 reads, searches and edits, got %d (%v)", n, calls)
	}
	if calls["Bash"] != 1 || calls["Agent"] != 1 || calls["Edit"] < 2 {
		t.Fatalf("want one Bash call, one Agent spawn and edits, got %v", calls)
	}

	// each kind's marker, in the order the plan lists them
	kinds := []struct{ what, marker string }{
		{"a prompt", `"content":"the phone chat shows every tool call`},
		{"a slash command with args", "<command-name>/add-dir</command-name>\\n<command-args>../mit-obsidian</command-args>"},
		{"a skill", "<command-name>/arc:ux-check</command-name>"},
		{"a ! command", "<bash-input>git log --oneline -5</bash-input>"},
		{"its output", "<bash-stdout>15584bf97 "},
		{"a read", `"name":"Read"`},
		{"an edit", `"name":"Edit"`},
		{"a Bash call", `"name":"Bash"`},
		{"an Agent spawn", `"subagent_type":"Explore"`},
		{"its finish", "<task-notification>"},
		{"a reply", `"type":"text","text":"The desk folds a stretch`},
		{"a ! command run while the agent slept, riding the message that woke it", `<arc-asleep-bash exit=\"0\">\n<command>git status --short</command>`},
		{"the reply to that message", `"type":"text","text":"Committed the three files.`},
		{"a compaction", `"subtype":"compact_boundary"`},
		{"its summary", `"isCompactSummary":true`},
		{"an interrupt", "[Request interrupted by user]"},
		{"a message Arc typed", `[Message from agent \"lead\" (tab fx-lead), sent with wsh agents send.`},
		{"a last reply", `"type":"text","text":"Understood.`},
	}
	at := -1
	for _, k := range kinds {
		next := -1
		for i := at + 1; i < len(lines); i++ {
			if strings.Contains(lines[i], k.marker) {
				next = i
				break
			}
		}
		if next < 0 {
			t.Fatalf("%s: no line after line %d holds %s", k.what, at+1, k.marker)
		}
		at = next
	}
	if at != len(lines)-1 {
		t.Fatalf("the last reply must be the last line, it is line %d of %d", at+1, len(lines))
	}
}

// joinedRow is the row of tab in a served waiting list, and the name of the project group it is in.
func joinedRow(t *testing.T, list remotemode.WaitingList, tab string) (remotemode.ListRow, string) {
	t.Helper()
	for _, g := range list.Projects {
		for _, r := range g.Rows {
			if r.Agent.Tab == tab {
				return r, g.Project
			}
		}
	}
	t.Fatalf("no row for %s in %+v", tab, list.Projects)
	return remotemode.ListRow{}, ""
}

func TestFixtureJoined(t *testing.T) {
	now := time.Now()
	list, err := fixtureList(fixtureJoined, now)
	if err != nil {
		t.Fatal(err)
	}
	mainList, _ := fixtureList(fixtureMain, now)
	byORef := map[string]remotemode.WaitingQuestion{}
	for _, q := range list.Questions {
		byORef[q.ORef] = q
	}
	for _, q := range mainList.Questions {
		if got, ok := byORef[q.ORef]; !ok || got.AskId != q.AskId {
			t.Fatalf("joined must keep main's question %s, got %+v", q.ORef, got)
		}
	}
	const orphanORef = "block:fx-run-worker-ask"
	orphan, ok := byORef[orphanORef]
	if !ok || len(list.Questions) != 4 {
		t.Fatalf("want main's three questions and one on %s, got %+v", orphanORef, list.Questions)
	}
	if orphan.Source != "run worker" || orphan.Project != "waveterm" || orphan.Key != "ask:"+orphanORef || orphan.AskId == "" ||
		len(orphan.Questions) != 1 || orphan.Questions[0].MultiSelect || len(orphan.Questions[0].Options) < 2 {
		t.Fatalf("the orphan: want a run worker's single-select question on waveterm, got %+v", orphan)
	}
	for i := 1; i < len(list.Questions); i++ {
		if list.Questions[i-1].WaitingSince > list.Questions[i].WaitingSince {
			t.Fatalf("the questions are ordered by their wait, the longest first: %+v", list.Questions)
		}
	}

	// the three agents that own main's questions: asking, openable, claude, asking for as long as the question waits
	type owner struct {
		tab, project string
		questions    int
		single       bool
	}
	owners := []owner{
		{"fx-remote-port", "waveterm", 1, true},
		{"fx-remote-checks", "waveterm", 2, false},
		{"fx-remote-withdrawn", "arc_vault", 1, true},
	}
	agents := fixtureAgents(fixtureJoined, now)
	for _, w := range owners {
		i := slices.IndexFunc(agents, func(a remotemode.ListedAgent) bool { return a.Tab == w.tab })
		if i < 0 {
			t.Fatalf("no listed agent %s in %+v", w.tab, agents)
		}
		a := agents[i]
		q, ok := byORef[a.ORef]
		if !ok || a.ORef != "block:"+w.tab {
			t.Fatalf("%s: want an oref that a question carries, got %q", w.tab, a.ORef)
		}
		if a.State != remotemode.PhoneAsking || a.Runtime != "claude" || !a.Openable || a.Project != w.project ||
			a.Since != q.WaitingSince || a.Line == "" {
			t.Fatalf("%s: want an asking, openable claude agent of %s since %d, got %+v", w.tab, w.project, q.WaitingSince, a)
		}
		if len(q.Questions) != w.questions || (w.single && q.Questions[0].MultiSelect) {
			t.Fatalf("%s: want %d questions, single-select %v, got %+v", w.tab, w.questions, w.single, q.Questions)
		}
	}
	for _, a := range agents {
		if a.ORef == orphanORef {
			t.Fatalf("%s: no agent may own the orphan's block", a.Tab)
		}
	}
	// main's eight agents stay as they are
	for _, m := range fixtureAgents(fixtureMain, now) {
		if i := slices.IndexFunc(agents, func(a remotemode.ListedAgent) bool { return a.Tab == m.Tab }); i < 0 || agents[i] != m {
			t.Fatalf("%s: joined must list main's agent as it is, got %+v", m.Tab, agents)
		}
	}

	// served, the three questions are in their agents' rows with the agent's project, and the orphan is left
	base, _, _ := servePreview(t, fixtureJoined)
	got := previewWaiting(t, base)
	if len(got.Questions) != 4 {
		t.Fatalf("questions must keep all four, got %+v", got.Questions)
	}
	for _, w := range owners {
		row, project := joinedRow(t, got, w.tab)
		if row.Question == nil || row.Question.ORef != "block:"+w.tab {
			t.Fatalf("%s: want a row holding its question, got %+v", w.tab, row)
		}
		if project != w.project || row.Question.Project != w.project {
			t.Fatalf("%s: want the group and the question in %s, got %q and %q", w.tab, w.project, project, row.Question.Project)
		}
	}
	if len(got.Orphans) != 1 || got.Orphans[0].ORef != orphanORef {
		t.Fatalf("want the one orphan on %s, got %+v", orphanORef, got.Orphans)
	}
	siem, _ := joinedRow(t, got, tabSiem)
	if siem.Agent.State != remotemode.PhonePermission || siem.Question != nil {
		t.Fatalf("fx-siem-deploy: want a row in the permission state with no question, got %+v", siem)
	}

	// main keeps its three questions as orphans: no listed agent owns one
	mainBase, _, _ := servePreview(t, fixtureMain)
	mainGot := previewWaiting(t, mainBase)
	if len(mainGot.Orphans) != 3 || len(mainGot.Questions) != 3 {
		t.Fatalf("main: want its three questions as orphans, got %+v", mainGot.Orphans)
	}
	for _, g := range mainGot.Projects {
		for _, r := range g.Rows {
			if r.Question != nil {
				t.Fatalf("main: no row may hold a question, got %+v", r)
			}
		}
	}
}

func TestPreviewJoinedAnswer(t *testing.T) {
	base, p, out := servePreview(t, fixtureJoined)
	answer := func(oref, askID string) (int, string) {
		return previewPost(t, base, "/api/answer", `{"oref":"`+oref+`","askid":"`+askID+`","answers":[{"selectedindexes":[0]}]}`)
	}
	list, _ := p.waiting(context.Background())
	ask := map[string]remotemode.WaitingQuestion{}
	for _, q := range list.Questions {
		ask[q.ORef] = q
	}
	port, checks, withdrawn, orphan := ask["block:fx-remote-port"], ask["block:fx-remote-checks"], ask[withdrawnORef], ask["block:fx-run-worker-ask"]

	// a refused answer leaves its agent asking, with its question in its row
	if code, body := answer(withdrawn.ORef, withdrawn.AskId); code != http.StatusConflict {
		t.Fatalf("withdrawn: want 409, got %d %s", code, body)
	}
	row, _ := joinedRow(t, previewWaiting(t, base), "fx-remote-withdrawn")
	if row.Agent.State != remotemode.PhoneAsking || row.Question == nil || out.Len() != 0 {
		t.Fatalf("a refused answer changes nothing, got %+v, recorded %q", row, out.String())
	}

	// an answered question leaves its agent's row, and the agent works on: no question, no asking chip, no wait
	if code, body := answer(port.ORef, port.AskId); code != http.StatusOK {
		t.Fatalf("port: want 200, got %d %s", code, body)
	}
	got := previewWaiting(t, base)
	row, project := joinedRow(t, got, "fx-remote-port")
	if row.Question != nil || row.Agent.State != remotemode.PhoneWorking || row.Agent.Since != 0 || row.Agent.Line == "" || project != "waveterm" {
		t.Fatalf("an answered row: want a working agent with no since and no question, got %+v in %q", row, project)
	}
	if len(got.Questions) != 3 || len(got.Orphans) != 1 {
		t.Fatalf("want the answered question gone and the orphan kept, got %+v", got)
	}
	// the other asking agents are untouched
	for _, tab := range []string{"fx-remote-checks", "fx-remote-withdrawn"} {
		if r, _ := joinedRow(t, got, tab); r.Question == nil || r.Agent.State != remotemode.PhoneAsking {
			t.Fatalf("%s: want it still asking, got %+v", tab, r)
		}
	}
	want := `REMOTEPREVIEW answer {"answers":[{"selectedindexes":[0]}],"askid":"fx-ask-port","oref":"block:fx-remote-port"}` + "\n"
	if out.String() != want {
		t.Fatalf("recorded:\n%s\nwant:\n%s", out.String(), want)
	}

	// an orphan has no agent to move; answering it only drops it
	if code, body := answer(orphan.ORef, orphan.AskId); code != http.StatusOK {
		t.Fatalf("orphan: want 200, got %d %s", code, body)
	}
	got = previewWaiting(t, base)
	if len(got.Orphans) != 0 || len(got.Questions) != 2 {
		t.Fatalf("want the orphan gone, got %+v", got)
	}
	if r, _ := joinedRow(t, got, "fx-remote-checks"); r.Question == nil || r.Agent.State != remotemode.PhoneAsking {
		t.Fatalf("the orphan's answer must not move another agent, got %+v", r)
	}

	// the multi-select pair's agent works on once its two-part question is answered
	if code, body := previewPost(t, base, "/api/answer", `{"oref":"`+checks.ORef+`","askid":"`+checks.AskId+
		`","answers":[{"selectedindexes":[0]},{"selectedindexes":[0,1]}]}`); code != http.StatusOK {
		t.Fatalf("checks: want 200, got %d %s", code, body)
	}
	if r, _ := joinedRow(t, previewWaiting(t, base), "fx-remote-checks"); r.Question != nil || r.Agent.State != remotemode.PhoneWorking {
		t.Fatalf("checks: want a working agent with no question, got %+v", r)
	}
}

func TestPreviewChatAnswers(t *testing.T) {
	base, p, out := servePreview(t, fixtureChat)
	answer := func(oref, askID string) (int, string) {
		return previewPost(t, base, "/api/answer", `{"oref":"`+oref+`","askid":"`+askID+`","answers":[{"selectedindexes":[0]}]}`)
	}
	asks := func() []string {
		var orefs []string
		for _, q := range previewWaiting(t, base).Questions {
			orefs = append(orefs, q.ORef)
		}
		return orefs
	}
	if got := asks(); len(got) != 2 {
		t.Fatalf("want both questions waiting, got %v", got)
	}
	var gone, asking remotemode.WaitingQuestion
	list, _ := p.waiting(context.Background())
	for _, q := range list.Questions {
		if q.ORef == "block:fx-asking-gone" {
			gone = q
		} else {
			asking = q
		}
	}

	// the gone one is refused with 409 however often it is tried, and stays listed, as a withdrawn ask does
	for range 2 {
		if code, body := answer(gone.ORef, gone.AskId); code != http.StatusConflict {
			t.Fatalf("fx-asking-gone: want 409, got %d %s", code, body)
		}
	}
	if out.Len() != 0 || len(asks()) != 2 {
		t.Fatalf("a refused answer records nothing and leaves the list, recorded:\n%s", out.String())
	}
	if err := p.answer(context.Background(), gone.ORef, gone.AskId, []baseds.AgentAnswerItem{{SelectedIndexes: []int{0}}}); !errors.Is(err, remotemode.ErrAskGone) {
		t.Fatalf("fx-asking-gone: want ErrAskGone, got %v", err)
	}

	// the other is answered once: Allow is index 0
	if code, body := answer(asking.ORef, asking.AskId); code != http.StatusOK {
		t.Fatalf("fx-asking: want 200, got %d %s", code, body)
	}
	want := `REMOTEPREVIEW answer {"answers":[{"selectedindexes":[0]}],"askid":"fx-ask-burn","oref":"block:fx-asking"}` + "\n"
	if out.String() != want {
		t.Fatalf("recorded:\n%s\nwant:\n%s", out.String(), want)
	}
	if got := asks(); !slices.Equal(got, []string{"block:fx-asking-gone"}) {
		t.Fatalf("the answered question must leave the list, got %v", got)
	}
	if code, _ := answer(asking.ORef, asking.AskId); code != http.StatusConflict {
		t.Fatalf("a second answer: want 409, got %d", code)
	}
}

// waitStreamEnd waits until the chunks sink holds reach byte offset end, and gives them.
func waitStreamEnd(t *testing.T, sink *previewSink, end int64) []remotemode.TranscriptChunk {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for {
		sink.mu.Lock()
		got := slices.Clone(sink.chunks)
		sink.mu.Unlock()
		if n := len(got); n > 0 && got[n-1].End >= end {
			return got
		}
		if time.Now().After(deadline) {
			var reached int64
			if n := len(got); n > 0 {
				reached = got[n-1].End
			}
			t.Fatalf("want the stream to reach byte %d, it reached %d in %d chunks", end, reached, len(got))
		}
		time.Sleep(2 * time.Millisecond)
	}
}

// timedSink is a previewSink that notes when each chunk arrived: at[i] is when chunks[i] did. Read at only once the
// stream has returned.
type timedSink struct {
	previewSink
	at []time.Time
}

func (s *timedSink) Lines(c remotemode.TranscriptChunk) error {
	s.mu.Lock()
	s.at = append(s.at, time.Now())
	s.mu.Unlock()
	return s.previewSink.Lines(c)
}

// gatedSink keeps the stream in its backlog's Lines call from closing in until open is closed: a sink that takes
// its time is how a test makes the stream wake late, whatever else the machine is doing.
type gatedSink struct {
	timedSink
	in   chan struct{}
	open chan struct{}
}

func (g *gatedSink) Lines(c remotemode.TranscriptChunk) error {
	if c.Backlog {
		close(g.in)
		<-g.open
	}
	return g.timedSink.Lines(c)
}

// checkHeldChunks fails unless held, the chunks after a backlog that ended at line from, carry the lines all[from:]
// once each and in order: every chunk is whole lines that start where the last one ended, with the cursor and the
// end the stream's event ids are, and the last ends at the transcript's end. How the lines divide into chunks is
// not checked: a stream that wakes late sends together the lines that came due meanwhile, as the real tail sends a
// chunk per batch, and the page appends whatever chunk arrives.
func checkHeldChunks(t *testing.T, held []remotemode.TranscriptChunk, all []string, offs []int64, from int) {
	t.Helper()
	n := from
	for i, c := range held {
		end := n + len(c.Lines)
		if c.Backlog || len(c.Lines) == 0 || end > len(all) || !slices.Equal(c.Lines, all[n:end]) || c.Cursor != offs[n] || c.End != offs[end] {
			t.Fatalf("held chunk %d: backlog %v, %d lines, cursor %d end %d; want whole lines from line %d, cursor %d, none beyond line %d",
				i, c.Backlog, len(c.Lines), c.Cursor, c.End, n, offs[n], len(all))
		}
		n = end
	}
	if n != len(all) {
		t.Fatalf("the held chunks stop after line %d, want the transcript's %d", n, len(all))
	}
}

// the held lines come after the backlog, in order and once each, and none before its time
func TestPreviewStreamSendsHeldLinesAfterBacklog(t *testing.T) {
	p, _ := newTestPreview(t, fixtureChat)
	p.holdStep = 15 * time.Millisecond
	ctx := context.Background()
	all := p.transcripts["fx-stream"]
	offs := lineOffsets(all)

	sctx, cancel := context.WithCancel(ctx)
	defer cancel()
	sink := &timedSink{}
	done := make(chan error, 1)
	go func() { done <- p.stream(sctx, "fx-stream", -1, sink) }()
	chunks := waitStreamEnd(t, &sink.previewSink, offs[len(all)])
	cancel()
	if err := <-done; err != nil {
		t.Fatalf("a stream ends nil when the page leaves, got %v", err)
	}

	// the backlog is the last 200 of the 248 lines that exist at first, and says so
	first := chunks[0]
	if !first.Backlog || !slices.Equal(first.Lines, all[48:248]) || first.Cursor != offs[48] || first.End != offs[248] {
		t.Fatalf("backlog: %d lines (backlog %v), cursor %d end %d; want lines 48..248 from %d to %d",
			len(first.Lines), first.Backlog, first.Cursor, first.End, offs[48], offs[248])
	}
	// then lines 248 to 260 once each and in order, each chunk starting where the last ended, the last at the end
	checkHeldChunks(t, chunks[1:], all, offs, 248)
	// a line comes no earlier than its turn: the k-th held line is due k steps after the stream's clock started, so a
	// chunk is due when its last line is. A late wake only moves a chunk later, so this holds however busy the machine is.
	p.mu.Lock()
	clock, stamped := p.heldStart["fx-stream"]
	p.mu.Unlock()
	if !stamped {
		t.Fatal("the stream must stamp the held lines' clock")
	}
	end := 248
	for i, c := range chunks[1:] {
		end += len(c.Lines)
		if due := time.Duration(end-248) * p.holdStep; sink.at[i+1].Sub(clock) < due {
			t.Fatalf("held chunk %d, up to line %d, came %v after the clock started, before its last line's turn at %v",
				i, end-1, sink.at[i+1].Sub(clock), due)
		}
	}
	// the older page before the backlog is there as ever
	page, err := p.transcript(ctx, "fx-stream", first.Cursor)
	if err != nil || page.Cursor != 0 || !slices.Equal(page.Lines, all[:48]) {
		t.Fatalf("page before the backlog: cursor %d with %d lines, %v", page.Cursor, len(page.Lines), err)
	}
}

// a stream that wakes late sends the lines that came due meanwhile in one chunk, whole and in order, and loses none:
// the sink holds the stream for 4 steps, so lines 248 to 251 are due when it goes on
func TestPreviewStreamLateWakeSendsDueLinesTogether(t *testing.T) {
	p, _ := newTestPreview(t, fixtureChat)
	const step = 15 * time.Millisecond
	p.holdStep = step
	ctx := context.Background()
	all := p.transcripts["fx-stream"]
	offs := lineOffsets(all)

	sctx, cancel := context.WithCancel(ctx)
	defer cancel()
	sink := &gatedSink{in: make(chan struct{}), open: make(chan struct{})}
	done := make(chan error, 1)
	go func() { done <- p.stream(sctx, "fx-stream", -1, sink) }()
	// the stream stamped its clock before it reached the sink, so a sleep of 4 steps from here is 4 steps on its clock
	<-sink.in
	time.Sleep(4 * step)
	close(sink.open)
	chunks := waitStreamEnd(t, &sink.previewSink, offs[len(all)])
	cancel()
	if err := <-done; err != nil {
		t.Fatalf("a stream ends nil when the page leaves, got %v", err)
	}

	if first := chunks[0]; !first.Backlog || first.End != offs[248] {
		t.Fatalf("backlog: %d lines (backlog %v), end %d; want it to end at %d", len(first.Lines), first.Backlog, first.End, offs[248])
	}
	if len(chunks) < 2 || len(chunks[1].Lines) < 4 {
		var sizes []int
		for _, c := range chunks {
			sizes = append(sizes, len(c.Lines))
		}
		t.Fatalf("the 4 lines due while the stream waited on its sink must come in one chunk, got chunks of %v lines", sizes)
	}
	checkHeldChunks(t, chunks[1:], all, offs, 248)
}

// a reconnect resumes at its last id with the lines that exist by then
func TestPreviewStreamHeldLinesReconnect(t *testing.T) {
	p, _ := newTestPreview(t, fixtureChat)
	ctx := context.Background()
	all := p.transcripts["fx-stream"]
	offs := lineOffsets(all)
	// a step an hour long: how many lines exist is then set by when the clock started, and nothing arrives meanwhile
	p.holdStep = time.Hour
	ended, cancel := context.WithCancel(ctx)
	cancel()
	streamFrom := func(from int64) remotemode.TranscriptChunk {
		t.Helper()
		var sink previewSink
		if err := p.stream(ended, "fx-stream", from, &sink); err != nil {
			t.Fatal(err)
		}
		if len(sink.chunks) != 1 {
			t.Fatalf("stream from %d: want the backlog alone, got %d chunks", from, len(sink.chunks))
		}
		return sink.chunks[0]
	}

	// the first connection stamps the clock: 248 lines exist
	if c := streamFrom(-1); c.End != offs[248] || len(c.Lines) != 200 {
		t.Fatalf("first connection: %d lines ending at %d, want 200 ending at %d", len(c.Lines), c.End, offs[248])
	}
	if _, ok := p.heldStart["fx-stream"]; !ok {
		t.Fatal("the first connection must stamp the held lines' clock")
	}
	// a reconnect before the next line is due has nothing new, and one from an earlier id gets the lines after it
	if c := streamFrom(offs[248]); len(c.Lines) != 0 || c.End != offs[248] || !c.Backlog {
		t.Fatalf("reconnect with nothing new: %+v", c)
	}
	if c := streamFrom(offs[240]); !slices.Equal(c.Lines, all[240:248]) || c.Cursor != offs[240] {
		t.Fatalf("reconnect from line 240: %d lines from %d", len(c.Lines), c.Cursor)
	}
	// three hours on, three lines more exist; the reconnect from the old end brings them, none twice
	p.heldStart["fx-stream"] = time.Now().Add(-3*time.Hour - time.Minute)
	if c := streamFrom(offs[248]); !slices.Equal(c.Lines, all[248:251]) || c.Cursor != offs[248] || c.End != offs[251] {
		t.Fatalf("reconnect after 3 more lines: %+v", c)
	}
	// and after 12, the whole transcript is there
	p.heldStart["fx-stream"] = time.Now().Add(-13 * time.Hour)
	if c := streamFrom(offs[250]); !slices.Equal(c.Lines, all[250:]) || c.End != offs[260] {
		t.Fatalf("reconnect after all 12: %d lines ending at %d", len(c.Lines), c.End)
	}
	if c := streamFrom(-1); c.End != offs[260] || !slices.Equal(c.Lines, all[60:]) {
		t.Fatalf("a first connection after all 12: %d lines ending at %d", len(c.Lines), c.End)
	}
}

func TestPreviewShown(t *testing.T) {
	p := mustPreview(t, fixtureChat)
	p.holdStep = 800 * time.Millisecond
	t0 := time.Now()
	check := func(at time.Duration, wantShown int, wantNext time.Duration) {
		t.Helper()
		got, next := p.shown("fx-stream", 260, t0.Add(at))
		var nextAfter time.Duration
		if !next.IsZero() {
			nextAfter = next.Sub(t0)
		}
		if got != wantShown || nextAfter != wantNext {
			t.Fatalf("at +%v: %d lines, next at +%v; want %d lines, next at +%v", at, got, nextAfter, wantShown, wantNext)
		}
	}
	const step = 800 * time.Millisecond
	check(0, 248, step)      // the first connection stamps the clock: 12 held
	check(step-1, 248, step) // not yet
	check(step, 249, 2*step) // one per 800 ms
	check(3*step+time.Millisecond, 251, 4*step)
	check(12*step, 260, 0) // all there, nothing to come
	check(time.Hour, 260, 0)
	// a tab that holds nothing shows everything at once, and a transcript shorter than the hold shows nothing yet
	if got, next := p.shown("fx-lab-notes", 260, t0); got != 260 || !next.IsZero() {
		t.Fatalf("a tab with nothing held: %d lines, next %v", got, next)
	}
	if got, next := p.shown("fx-stream", 5, t0); got != 0 || next.IsZero() {
		t.Fatalf("5 lines, all held: %d lines, next %v", got, next)
	}
}
