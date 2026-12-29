// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Command remotepreview serves the phone page on loopback with a fixture waiting list and an Access check
// that lets everything through, for the remote-phone CDP scenarios and for looking at the page by hand.
// A dev tool only: neither wavesrv nor build:backend builds it.
//
// -fixture picks what the page finds:
//   - main: the waiting list, agents (two asleep) and a run (remote-phone);
//   - empty: nothing waiting; input: one agent that needs input at the desk;
//   - quota: main, and the New agent sheet says the 5-hour window is 72% used;
//   - noprojects: main, and the sheet's project list is empty after a short wait;
//   - projectsdown: main, and the sheet's project list fails after a short wait;
//   - joined: main, with three asking agents that own main's questions (so the phone draws each in its agent's row,
//     one of them a question whose answer is always gone) and one run worker's question no agent owns;
//   - chat: the streaming chat (a listed agent whose last 12 lines arrive one per 800 ms after its backlog) and two
//     agents asking a Token burn question, one of them answered at the desk meanwhile (remote-phone-stream);
//   - machines: input on this computer and main on another one, which answers from the second ask on (machines.go,
//     remote-phone-machines).
//
// Every fixture lists the same 13 projects and 3 models for the New agent sheet. A create waits 600 ms, then
// records what was asked: cuscofi-app fails (no window), template makes fx-new-late but cannot open it yet, and any
// other project makes fx-new-<n>.
//
// It prints "REMOTEPREVIEW <url>" once it listens, then one "REMOTEPREVIEW <what> <json>" line for each
// answer, subscribe, off, agent input, menu act, resume, transcript page, folder read, new agent, lock and volume
// press the page sends, so a driver can check what reached it. A request the preview refuses records nothing. Reading the project list records nothing.
package main

import (
	"bytes"
	"context"
	"crypto/ecdh"
	"crypto/rand"
	"embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/remotemode"
	"github.com/wavetermdev/waveterm/pkg/remotemode/web"
	"github.com/wavetermdev/waveterm/pkg/tokengate"
)

const (
	linePrefix   = "REMOTEPREVIEW"
	fixtureMain  = "main"
	fixtureEmpty = "empty"
	// one agent that needs input at the desk, and nothing else
	fixtureInput = "input"
	// main, with the quota line on the New agent sheet
	fixtureQuota = "quota"
	// main, with no projects on the sheet, and with a project list that cannot be read
	fixtureNoProjects   = "noprojects"
	fixtureProjectsDown = "projectsdown"
	// main, with agents that own its questions
	fixtureJoined = "joined"
	// the streaming chat and the asks answered in it
	fixtureChat = "chat"
	// the question whose Answer always reports gone, as if answered at the desk meanwhile
	withdrawnORef = "block:fx-remote-withdrawn"
	// the line of an agent whose question was just answered, now working again
	answeredLine = "Continuing with your answer"
	// the tab whose stream always reports the agent exited, so the page's exited case can be opened directly
	exitedTab = "fx-exited"
	// the sleeping agent that never wakes, and why
	refusedTab    = "fx-refused"
	refusedReason = "its session did not come back within 60 s"
	// the agent with work in the background
	busyTab = "fx-bench-runner"
	// the volume button the fake PCVolume refuses, so the page's error line can be shown
	muteRefusal = "This computer has no mute key"
	// what a transcript's first connection sends as its backlog, and the most a page of older lines holds:
	// the real stream and page are the same size (pkg/wshrpc/wshserver, pkg/remotemode)
	previewBacklogLines = 200
	previewPageLines    = 200
)

// the New agent sheet's fixtures
const (
	// a create takes this long, and so does a project list that is empty or fails, so the sheet's Starting… and
	// Loading projects… states can be seen
	previewCreateDelay   = 600 * time.Millisecond
	previewProjectsDelay = 600 * time.Millisecond
	// the project whose create fails as if no window were open on the PC (the text is the real create's)
	failingProject = "cuscofi-app"
	noWindowText   = "arcterm has no window open on the PC. Open a window there, then press Start agent again."
	// the project whose create makes its tab but cannot open it before the wait ends
	lateProject = "template"
	lateTab     = "fx-new-late"
	// why it could not be opened in time, as the real create words it
	lateReason = "it is still starting"
	// what a project list that cannot be read answers with
	projectsDownReason = "arcterm is not reachable."
	// the quota line the quota fixture shows (remotemode.NewAgentQuotaLine's wording)
	quotaLine = "5-hour window 72% used, resets at 18:40. This agent starts anyway."
)

// the chat fixture's tabs: two listed agents whose last lines arrive while the page watches (fx-stream and fx-kinds),
// and two agents asking a Token burn question
const (
	streamTab      = "fx-stream"
	kindsTab       = "fx-kinds"
	askingTab      = "fx-asking"
	askingGoneTab  = "fx-asking-gone"
	streamHeld     = 12
	streamHoldStep = 800 * time.Millisecond
	// fx-kinds holds back the lines after its folding turn (the compaction, the interrupt, Arc's message and the last
	// reply), so five steps of streamHoldStep, 4 s, pass before the last of them lands: time to open its fold first
	kindsHeld = 5
)

// the transcript a tab shows when it is not the one named after its agent
var tabTranscripts = map[string]string{
	askingTab:     "phone-chat",
	askingGoneTab: "phone-chat",
	kindsTab:      "transcript-kinds",
}

// each agent's recorded transcript, testdata/<agent name>.jsonl
//
//go:embed testdata/*.jsonl
var testdata embed.FS

func main() {
	fixture := flag.String("fixture", fixtureMain,
		"fixture to serve: main, empty, input, quota, noprojects, projectsdown, joined, chat or machines")
	// a restart must keep the port: the page's origin, its service worker and its last-reached time hang on it
	port := flag.Int("port", 0, "loopback port to listen on; 0 picks a free one")
	build := flag.String("build", "preview", "build the waiting list names; an open page reloads when it changes")
	flag.Parse()
	p, err := newPreview(*fixture, time.Now(), os.Stdout)
	if err != nil {
		log.Fatal(err)
	}
	p.build = *build
	vapid, err := vapidPublic()
	if err != nil {
		log.Fatal(err)
	}
	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", *port))
	if err != nil {
		log.Fatal(err)
	}
	origin := "http://" + ln.Addr().String()
	fmt.Printf("%s %s/\n", linePrefix, origin)
	log.Fatal(http.Serve(ln, p.handler(origin, vapid)))
}

// preview is the fixture state behind the handler: the list shrinks as questions are answered, and the menu's acts
// change the agents.
type preview struct {
	mu   sync.Mutex
	list remotemode.WaitingList
	// agents is the roster the list serves and the chats open
	agents []remotemode.ListedAgent
	runs   []remotemode.ListedRun
	// transcripts holds each recorded tab's lines: an agent's when it has a file
	transcripts map[string][]string
	// locked is what the fake PCLocked answers: false until the page's Lock is pressed
	locked bool
	out    io.Writer
	// build is what the waiting list names as the serving build (-build): restarting the preview on the same
	// port with another one shows an open page reloading itself
	build string

	// fixture and now are what the sheet's projects and the agents a create makes are built from
	fixture string
	now     time.Time
	// createDelay and projectsDelay are how long a create, and an empty or failing project list, wait before
	// answering; tests shorten them
	createDelay   time.Duration
	projectsDelay time.Duration
	// newCount numbers the agents a create makes: fx-new-1, fx-new-2, ...
	newCount int
	// held is how many of a tab's last transcript lines its stream leaves out of the backlog and then sends one
	// per holdStep, counted from the tab's first connection (heldStart). Everything else about the
	// stream, a reconnect included, follows from how many lines exist by then.
	held      map[string]int
	holdStep  time.Duration
	heldStart map[string]time.Time
	// other serves the other computer of the machines fixture, nil in the rest; otherDown is how many asks for its list
	// still find it asleep. on is put before what is recorded here, for that computer's own preview
	other     http.Handler
	otherDown int
	on        string
}

func newPreview(fixture string, now time.Time, out io.Writer) (*preview, error) {
	if fixture == fixtureMachines {
		return newMachinesPreview(now, out)
	}
	list, err := fixtureList(fixture, now)
	if err != nil {
		return nil, err
	}
	p := &preview{
		list:          list,
		agents:        fixtureAgents(fixture, now),
		runs:          fixtureRuns(fixture, now),
		transcripts:   map[string][]string{},
		out:           out,
		fixture:       fixture,
		now:           now,
		createDelay:   previewCreateDelay,
		projectsDelay: previewProjectsDelay,
		held:          map[string]int{},
		holdStep:      streamHoldStep,
		heldStart:     map[string]time.Time{},
	}
	if fixture == fixtureChat {
		p.held[streamTab] = streamHeld
		p.held[kindsTab] = kindsHeld
	}
	// one without a file opens empty
	for _, a := range p.agents {
		if _, ok := p.transcripts[a.Tab]; ok {
			continue
		}
		lines, err := transcriptOf(a.Tab, a.Name)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, err
		}
		p.transcripts[a.Tab] = lines
	}
	return p, nil
}

// transcriptOf reads the recorded transcript a tab shows: its own entry in tabTranscripts, else the one named
// after its agent.
func transcriptOf(tab, name string) ([]string, error) {
	if file, ok := tabTranscripts[tab]; ok {
		name = file
	}
	data, err := testdata.ReadFile("testdata/" + name + ".jsonl")
	if err != nil {
		return nil, fmt.Errorf("transcript of %s: %w", name, err)
	}
	return transcriptLines(data), nil
}

func transcriptLines(data []byte) []string {
	var lines []string
	for line := range bytes.SplitSeq(data, []byte("\n")) {
		if line = bytes.TrimSpace(line); len(line) > 0 {
			lines = append(lines, string(line))
		}
	}
	return lines
}

func (p *preview) handler(origin, vapid string) http.Handler {
	d := p.deps()
	d.Origin, d.VapidPublic = origin, vapid
	return remotemode.NewHandler(d)
}

func (p *preview) deps() remotemode.Deps {
	return remotemode.Deps{
		Static:  web.FS,
		Build:   p.build,
		Verify:  func(*http.Request) error { return nil },
		Waiting: p.waiting,
		Answer:  p.answer,
		Off: func(context.Context) error {
			p.record("off", struct{}{})
			return nil
		},
		Subscribe: func(_ context.Context, sub remotemode.PushSubscription) error {
			p.record("subscribe", sub)
			return nil
		},
		Agents:        p.agentsList,
		Stream:        p.stream,
		Act:           p.act,
		Manage:        p.manage,
		Transcript:    p.transcript,
		Changes:       p.changes,
		Diff:          p.diff,
		Folder:        p.folder,
		File:          p.file,
		PCLock:        p.pcLock,
		PCVolume:      p.pcVolume,
		PCLocked:      p.pcLocked,
		Projects:      p.projects,
		NewAgent:      p.newAgent,
		Sessions:      p.sessions,
		SessionLines:  p.sessionLines,
		SessionResume: p.sessionResume,
		Machines:      p.machines,
		Machine:       p.machine,
	}
}

func (p *preview) agentsList(context.Context) ([]remotemode.ListedAgent, []remotemode.ListedRun, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	return slices.Clone(p.agents), slices.Clone(p.runs), nil
}

// lookup gives the agent in tab as its chat draws it, or the *GoneError of a tab with none.
func (p *preview) lookup(tab string) (remotemode.ChatAgent, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	i := p.agentAt(tab)
	if tab == exitedTab || i < 0 || !p.agents[i].Openable {
		return remotemode.ChatAgent{}, &remotemode.GoneError{Reason: remotemode.EndExited}
	}
	a := p.agents[i]
	return remotemode.ChatAgent{
		Tab: a.Tab, Name: a.Name, Project: a.Project, Runtime: a.Runtime, State: a.State, Since: a.Since,
		Line: a.Line, ORef: a.ORef, PermId: a.PermId,
	}, nil
}

// agentAt is tab's index in p.agents, -1 with none; p.mu is held.
func (p *preview) agentAt(tab string) int {
	return slices.IndexFunc(p.agents, func(a remotemode.ListedAgent) bool { return a.Tab == tab })
}

// setState moves tab's agent to state, since now; p.mu is held.
func (p *preview) setState(tab, state, line string) {
	if i := p.agentAt(tab); i >= 0 {
		p.agents[i].State, p.agents[i].Since, p.agents[i].Line = state, time.Now().UnixMilli(), line
	}
}

// lineOffsets gives the byte offset each line starts at, and the offset after the last, when the lines are
// joined by newlines and each ends in one: the same cursor the real transcript reader hands the page, over the
// fixture's lines.
func lineOffsets(lines []string) []int64 {
	offs := make([]int64, len(lines)+1)
	for i, l := range lines {
		offs[i+1] = offs[i] + int64(len(l)) + 1
	}
	return offs
}

// linesOf is tab's recorded transcript. A create adds one while the stream reads, so the map is read under the
// lock; a slice in it is never changed, only replaced.
func (p *preview) linesOf(tab string) []string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.transcripts[tab]
}

// shown is how many of tab's n lines exist now, and when the next one appears (zero when none is to come). A
// tab with held lines starts with the last ones missing and gains one per holdStep from its first connection,
// which stamps the clock.
func (p *preview) shown(tab string, n int, now time.Time) (int, time.Time) {
	p.mu.Lock()
	defer p.mu.Unlock()
	held := min(p.held[tab], n)
	if held == 0 || p.holdStep <= 0 {
		return n, time.Time{}
	}
	start, ok := p.heldStart[tab]
	if !ok {
		start = now
		p.heldStart[tab] = start
	}
	appeared := min(held, int(now.Sub(start)/p.holdStep))
	count := n - held + appeared
	if appeared == held {
		return count, time.Time{}
	}
	return count, start.Add(time.Duration(appeared+1) * p.holdStep)
}

// stream sends the agent and its backlog, then holds the stream open until the page leaves, sending the agent again
// when an act changed it. The backlog is
// the last 200 lines on a first connection (from below 0) and the lines from byte offset from on after a
// reconnect, as the real stream has it; either way it carries the offsets of its first line and its end, so
// the page's cursor and Last-Event-ID are real. A tab with held lines (the chat fixture's fx-stream and fx-kinds) leaves
// them out until their time, then sends them after the backlog as they come due: a line alone when the stream wakes
// on time, the lines that came due together when it wakes late, as the real tail sends a chunk per batch and the
// page appends whatever chunk arrives. Its backlog and a reconnect's hold only the lines that exist by then.
func (p *preview) stream(ctx context.Context, tab string, from int64, sink remotemode.StreamSink) error {
	a, err := p.lookup(tab)
	if err != nil {
		return err
	}
	if err := sink.Agent(a); err != nil {
		return err
	}
	lines := p.linesOf(tab)
	offs := lineOffsets(lines)
	shown, next := p.shown(tab, len(lines), time.Now())
	first := max(0, shown-previewBacklogLines)
	if from >= 0 {
		first = min(shown, sort.Search(len(lines), func(i int) bool { return offs[i] >= from }))
	}
	chunk := remotemode.TranscriptChunk{Lines: lines[first:shown], Cursor: offs[first], End: offs[shown], Backlog: true}
	if err := sink.Lines(chunk); err != nil {
		return err
	}
	for !next.IsZero() {
		if sleepFor(ctx, time.Until(next)) != nil {
			return nil
		}
		var now int
		now, next = p.shown(tab, len(lines), time.Now())
		if now <= shown {
			continue
		}
		chunk := remotemode.TranscriptChunk{Lines: lines[shown:now], Cursor: offs[shown], End: offs[now]}
		if err := sink.Lines(chunk); err != nil {
			return err
		}
		shown = now
	}
	for sleepFor(ctx, 300*time.Millisecond) == nil {
		next, err := p.lookup(tab)
		if err != nil {
			return err
		}
		if next != a {
			a = next
			if err := sink.Agent(a); err != nil {
				return err
			}
		}
	}
	return nil
}

// sleepFor waits d, or until ctx ends, and returns ctx's error in that case.
func sleepFor(ctx context.Context, d time.Duration) error {
	if d <= 0 {
		return ctx.Err()
	}
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-t.C:
		return nil
	}
}

// transcript is the page of up to 200 lines that ends at byte offset before, and records the request. Like
// the real one it serves only an agent the phone can open.
func (p *preview) transcript(_ context.Context, tab string, before int64) (remotemode.TranscriptChunk, error) {
	if _, err := p.lookup(tab); err != nil {
		return remotemode.TranscriptChunk{}, err
	}
	lines := p.linesOf(tab)
	offs := lineOffsets(lines)
	// the first line that ends past before bounds the page: every line before it ends at or before before
	end := sort.Search(len(lines), func(i int) bool { return offs[i+1] > before })
	start := max(0, end-previewPageLines)
	p.record("transcript", struct {
		Tab    string `json:"tab"`
		Before int64  `json:"before"`
	}{tab, before})
	return remotemode.TranscriptChunk{Lines: lines[start:end], Cursor: offs[start]}, nil
}

// act records what would reach the agent; the state check is remotemode's, not the preview's. A message sets an agent
// working, one asleep after previewCreateDelay, so the page's Waking note can be seen; fx-refused never wakes.
func (p *preview) act(ctx context.Context, tab string, act remotemode.AgentAction) error {
	a, err := p.lookup(tab)
	if err != nil {
		return err
	}
	if a.State == remotemode.PhoneAsleep {
		if err := sleepFor(ctx, p.createDelay); err != nil {
			return err
		}
		if tab == refusedTab {
			return fmt.Errorf("%w: %s", remotemode.ErrWrongState, refusedReason)
		}
	}
	p.record("input", struct {
		Tab    string `json:"tab"`
		Action string `json:"action"`
		Text   string `json:"text"`
	}{tab, act.Kind, act.Text})
	if act.Kind == remotemode.ActionApprove || act.Kind == remotemode.ActionDeny ||
		(act.Kind == remotemode.ActionSend && a.State == remotemode.PhoneAsleep) {
		p.mu.Lock()
		p.setState(tab, remotemode.PhoneWorking, "Reading your message")
		p.mu.Unlock()
	}
	return nil
}

// manage does the row menu's acts on the fixture's agents. fx-bench-runner has background work, so its first sleep
// asks, and fx-refused refuses to wake.
func (p *preview) manage(_ context.Context, tab string, req remotemode.ManageRequest) (remotemode.ManageResult, error) {
	a, err := p.lookup(tab)
	if err != nil {
		return remotemode.ManageResult{}, err
	}
	if req.Act == remotemode.ManageSleep && tab == busyTab && !req.Force {
		return remotemode.ManageResult{Background: []string{"npm run dev"}}, nil
	}
	if req.Act == remotemode.ManageWake && tab == refusedTab {
		return remotemode.ManageResult{}, fmt.Errorf("%w: %s", remotemode.ErrWrongState, refusedReason)
	}
	p.record("manage", struct {
		Tab   string `json:"tab"`
		Act   string `json:"act"`
		Name  string `json:"name"`
		Force bool   `json:"force"`
	}{tab, req.Act, req.Name, req.Force})
	p.mu.Lock()
	defer p.mu.Unlock()
	switch req.Act {
	case remotemode.ManageRename:
		if req.Name != "" {
			p.agents[p.agentAt(tab)].Name = req.Name
		}
	case remotemode.ManageSleep:
		p.setState(tab, remotemode.PhoneAsleep, a.Line)
	case remotemode.ManageWake:
		p.setState(tab, remotemode.PhoneIdle, a.Line)
	case remotemode.ManageClose:
		// a new slice, so a list given out earlier is never changed under its encoder
		p.agents = slices.DeleteFunc(slices.Clone(p.agents), func(a remotemode.ListedAgent) bool { return a.Tab == tab })
	}
	return remotemode.ManageResult{}, nil
}

// fixtureSessions is the history: one conversation open in an agent, ones that can be continued, one that cannot, and
// a second page.
func fixtureSessions(now time.Time) []remotemode.SessionRow {
	ago := func(d time.Duration) int64 { return now.Add(-d).UnixMilli() }
	return []remotemode.SessionRow{
		{Id: sessionId(1), Title: "Rewrite the related-work paragraph", Project: "lab-report", LastActive: ago(25 * time.Minute), Tab: "fx-lab-notes", Resumable: true},
		{Id: sessionId(2), Title: "Fix the push notes that arrive twice", Project: "waveterm", LastActive: ago(3 * time.Hour), Resumable: true},
		{Id: sessionId(3), Title: "Why does the nightly backup skip /var/lib?", Project: "siem", LastActive: ago(26 * time.Hour), Resumable: true},
		{Id: sessionId(4), Title: "Move the stale notes to the archive", Project: "arc_vault", LastActive: ago(3 * 24 * time.Hour)},
		{Id: sessionId(5), Title: "Plan the phone page", Project: "waveterm", LastActive: ago(9 * 24 * time.Hour), Resumable: true},
	}
}

func sessionId(n int) string { return fmt.Sprintf("00000000-0000-4000-8000-%012d", n) }

// previewSessionsPage is small, so the page's Load more shows.
const previewSessionsPage = 4

func (p *preview) sessions(_ context.Context, query, cursor string) (remotemode.SessionsPage, error) {
	rows := slices.DeleteFunc(fixtureSessions(p.now), func(r remotemode.SessionRow) bool {
		return !strings.Contains(strings.ToLower(r.Title), strings.ToLower(query))
	})
	if cursor != "" {
		return remotemode.SessionsPage{Sessions: rows[min(previewSessionsPage, len(rows)):]}, nil
	}
	if len(rows) > previewSessionsPage {
		return remotemode.SessionsPage{Sessions: rows[:previewSessionsPage], Next: "more"}, nil
	}
	return remotemode.SessionsPage{Sessions: rows}, nil
}

func (p *preview) session(id string) (remotemode.SessionRow, error) {
	for _, r := range fixtureSessions(p.now) {
		if r.Id == id {
			return r, nil
		}
	}
	return remotemode.SessionRow{}, &remotemode.GoneError{Reason: remotemode.EndExited}
}

// sessionLines pages transcript-kinds' lines, which every fixture conversation holds.
func (p *preview) sessionLines(_ context.Context, id string, before int64) (remotemode.TranscriptChunk, error) {
	if _, err := p.session(id); err != nil {
		return remotemode.TranscriptChunk{}, err
	}
	lines, err := transcriptOf(kindsTab, "")
	if err != nil {
		return remotemode.TranscriptChunk{}, err
	}
	offs := lineOffsets(lines)
	end := len(lines)
	if before >= 0 {
		end = sort.Search(len(lines), func(i int) bool { return offs[i+1] > before })
	}
	start := max(0, end-previewPageLines)
	return remotemode.TranscriptChunk{Lines: lines[start:end], Cursor: offs[start]}, nil
}

func (p *preview) sessionResume(ctx context.Context, id, text string) (remotemode.SessionResumeResult, error) {
	r, err := p.session(id)
	if err != nil {
		return remotemode.SessionResumeResult{}, err
	}
	if err := sleepFor(ctx, p.createDelay); err != nil {
		return remotemode.SessionResumeResult{}, err
	}
	p.record("resume", map[string]string{"id": id, "text": text})
	if r.Tab != "" {
		return remotemode.SessionResumeResult{Tab: r.Tab}, nil
	}
	tab := "fx-resumed-" + id[len(id)-1:]
	return remotemode.SessionResumeResult{Tab: tab}, p.addNewAgent(tab, remotemode.ProjectChoice{Name: r.Project})
}

// blockORef is the oref of a fixture tab's terminal block: the preview's blocks are named after their tabs.
func blockORef(tab string) string { return "block:" + tab }

// options is what the New agent sheet lists in this fixture, without the wait an empty or failing list makes.
func (p *preview) options() remotemode.NewAgentOptions {
	opts := remotemode.NewAgentOptions{Projects: fixtureProjects(p.now), Models: slices.Clone(fixtureModels)}
	switch p.fixture {
	case fixtureNoProjects:
		opts.Projects = []remotemode.ProjectChoice{}
	case fixtureQuota:
		opts.Quota = quotaLine
	}
	return opts
}

// projects is Deps.Projects. It answers at once, except where the sheet's Loading projects… state is shown:
// the project list that is empty and the one that cannot be read answer after projectsDelay. Reading it
// records nothing.
func (p *preview) projects(ctx context.Context) (remotemode.NewAgentOptions, error) {
	if p.fixture == fixtureNoProjects || p.fixture == fixtureProjectsDown {
		if err := sleepFor(ctx, p.projectsDelay); err != nil {
			return remotemode.NewAgentOptions{}, err
		}
	}
	if p.fixture == fixtureProjectsDown {
		return remotemode.NewAgentOptions{}, errors.New(projectsDownReason)
	}
	return p.options(), nil
}

// newAgent is Deps.NewAgent. A path or model the sheet did not list is a bad request, as the real create has
// it. A valid one waits createDelay, so the sheet's Starting… can be seen, then records the request and:
//   - cuscofi-app fails with the no-window text;
//   - template makes fx-new-late and answers ready: false with the reason;
//   - any other project makes fx-new-<n>, ready to open.
func (p *preview) newAgent(ctx context.Context, req remotemode.NewAgentRequest) (remotemode.NewAgentResult, error) {
	if p.fixture == fixtureProjectsDown {
		return remotemode.NewAgentResult{}, errors.New(projectsDownReason)
	}
	opts := p.options()
	i := slices.IndexFunc(opts.Projects, func(c remotemode.ProjectChoice) bool { return c.Path == req.Path })
	if i < 0 {
		return remotemode.NewAgentResult{}, fmt.Errorf("%w: %q is not a listed project", remotemode.ErrNewAgentInput, req.Path)
	}
	if req.Model != "" && !slices.ContainsFunc(opts.Models, func(m remotemode.ModelChoice) bool { return m.Id == req.Model }) {
		return remotemode.NewAgentResult{}, fmt.Errorf("%w: %q is not a listed model", remotemode.ErrNewAgentInput, req.Model)
	}
	if err := sleepFor(ctx, p.createDelay); err != nil {
		return remotemode.NewAgentResult{}, err
	}
	p.record("newagent", req)
	proj := opts.Projects[i]
	switch proj.Name {
	case failingProject:
		return remotemode.NewAgentResult{}, errors.New(noWindowText)
	case lateProject:
		if err := p.addNewAgent(lateTab, proj); err != nil {
			return remotemode.NewAgentResult{}, err
		}
		return remotemode.NewAgentResult{Tab: lateTab, Reason: lateReason}, nil
	}
	p.mu.Lock()
	p.newCount++
	tab := fmt.Sprintf("fx-new-%d", p.newCount)
	p.mu.Unlock()
	if err := p.addNewAgent(tab, proj); err != nil {
		return remotemode.NewAgentResult{}, err
	}
	return remotemode.NewAgentResult{Tab: tab, Ready: true}, nil
}

// addNewAgent lists the agent a create or a resume made: a working claude in the project's name, with the phone-chat
// transcript.
func (p *preview) addNewAgent(tab string, proj remotemode.ProjectChoice) error {
	lines, err := transcriptOf(tab, "phone-chat")
	if err != nil {
		return err
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	p.transcripts[tab] = lines
	if p.agentAt(tab) < 0 {
		p.agents = append(p.agents, remotemode.ListedAgent{
			Tab: tab, Name: proj.Name, Project: proj.Name, Runtime: "claude", State: remotemode.PhoneWorking,
			Line: "Starting up", Openable: true, ORef: blockORef(tab),
		})
	}
	return nil
}

func (p *preview) pcLock(context.Context) error {
	p.mu.Lock()
	p.locked = true
	p.mu.Unlock()
	p.record("pclock", struct{}{})
	return nil
}

// pcLocked answers unlocked until Lock is pressed, then locked, so the page's Locked word and disabled button show.
func (p *preview) pcLocked(context.Context) (bool, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.locked, nil
}

// pcVolume refuses mute, so the page's error line under the Computer buttons can be shown.
func (p *preview) pcVolume(_ context.Context, step string) error {
	if step == "mute" {
		return errors.New(muteRefusal)
	}
	p.record("pcvolume", map[string]string{"step": step})
	return nil
}

func (p *preview) waiting(context.Context) (remotemode.WaitingList, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.list, nil
}

func (p *preview) answer(_ context.Context, oref, askID string, answers []baseds.AgentAnswerItem) error {
	if oref == withdrawnORef || oref == blockORef(askingGoneTab) {
		return remotemode.ErrAskGone
	}
	p.mu.Lock()
	idx := -1
	for i, q := range p.list.Questions {
		if q.ORef == oref && q.AskId == askID {
			idx = i
			break
		}
	}
	if idx >= 0 {
		// a new array, so a list waiting handed out earlier is never changed under its encoder
		p.list.Questions = append(p.list.Questions[:idx:idx], p.list.Questions[idx+1:]...)
		// the agent whose block it was asked on works on: its row loses the question and its asking chip, and, as a
		// working agent's does, its since (agentsList hands out copies, so this is not seen by an encoder)
		for i := range p.agents {
			if p.agents[i].ORef == oref {
				p.agents[i].State, p.agents[i].Since, p.agents[i].Line = remotemode.PhoneWorking, 0, answeredLine
			}
		}
	}
	p.mu.Unlock()
	if idx < 0 {
		return remotemode.ErrAskGone
	}
	p.record("answer", map[string]any{"oref": oref, "askid": askID, "answers": answers})
	return nil
}

func (p *preview) record(what string, v any) {
	data, err := json.Marshal(v)
	if err != nil {
		log.Printf("remotepreview: encode %s: %v", what, err)
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	fmt.Fprintf(p.out, "%s %s%s %s\n", linePrefix, p.on, what, data)
}

// vapidPublic is a real P-256 public key, so the page hands pushManager.subscribe a well-formed one.
func vapidPublic() (string, error) {
	key, err := ecdh.P256().GenerateKey(rand.Reader)
	if err != nil {
		return "", fmt.Errorf("generate vapid key: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(key.PublicKey().Bytes()), nil
}

// mainBased is the fixtures that are main: some with a change to the New agent sheet, one with agents that own
// its questions. They share main's agents, runs and held runs.
func mainBased(name string) bool {
	switch name {
	case fixtureMain, fixtureQuota, fixtureNoProjects, fixtureProjectsDown, fixtureJoined:
		return true
	}
	return false
}

func fixtureList(name string, now time.Time) (remotemode.WaitingList, error) {
	switch {
	case name == fixtureEmpty || name == fixtureInput:
		return remotemode.WaitingList{}, nil
	case name == fixtureJoined:
		return joinedFixture(now), nil
	case mainBased(name):
		return mainFixture(now), nil
	case name == fixtureChat:
		return chatFixture(now), nil
	}
	return remotemode.WaitingList{}, fmt.Errorf("unknown fixture %q: want %s, %s, %s, %s, %s, %s, %s, %s or %s", name,
		fixtureMain, fixtureEmpty, fixtureInput, fixtureQuota, fixtureNoProjects, fixtureProjectsDown, fixtureJoined, fixtureChat, fixtureMachines)
}

// fixtureCore is the agents most scenarios open; each one's Name names its transcript under testdata/, unless its tab
// has an entry in tabTranscripts.
func fixtureCore(name string, now time.Time) []remotemode.ListedAgent {
	ago := func(d time.Duration) int64 { return now.Add(-d).UnixMilli() }
	var core []remotemode.ListedAgent
	switch {
	case mainBased(name):
		core = []remotemode.ListedAgent{
			{
				Tab: "fx-siem-deploy", Name: "siem-deploy", Project: "siem", Runtime: "claude",
				State: remotemode.PhonePermission, Since: ago(4 * time.Minute),
				Line:   "Wants to run: ssh deploy@siem-236 'sudo systemctl restart ingest'",
				PermId: "fx-perm-siem",
			},
			{
				Tab: "fx-phone-chat", Name: "phone-chat", Project: "waveterm", Runtime: "claude",
				State: remotemode.PhoneWorking, Since: ago(time.Minute),
				Line: "Running node scripts/cdp/verify.mjs remote-phone",
			},
			{
				Tab: "fx-vault-sync", Name: "vault-sync", Project: "arc_vault", Runtime: "pi",
				State: remotemode.PhoneIdle, Since: ago(6 * time.Minute),
				Line: "Moved the 3 stale notes to archive/ and pushed. Anything else?",
			},
		}
	case name == fixtureInput:
		core = []remotemode.ListedAgent{{
			Tab: "fx-docs-worker", Name: "docs-worker", Project: "waveterm", Runtime: "claude",
			State: remotemode.PhoneInput, Since: ago(3 * time.Minute),
			Line: "Drafted the Access policy section with the one-email rule:",
		}}
	case name == fixtureChat:
		// both ask a Token burn question; the second's is answered at the desk by the time the phone answers it
		core = []remotemode.ListedAgent{
			{
				Tab: askingTab, Name: "review-fanout", Project: "waveterm", Runtime: "claude",
				State: remotemode.PhoneAsking, Since: ago(2 * time.Minute), Line: "Asking you a question",
			},
			{
				Tab: askingGoneTab, Name: "review-fanout-b", Project: "waveterm", Runtime: "claude",
				State: remotemode.PhoneAsking, Since: ago(3 * time.Minute), Line: "Asking you a question",
			},
		}
	}
	for i := range core {
		core[i].Openable = true
	}
	return core
}

// fixtureModels are the models the sheet offers: aliases, in the catalog's order.
var fixtureModels = []remotemode.ModelChoice{
	{Id: "opus", Label: "Opus"},
	{Id: "sonnet", Label: "Sonnet"},
	{Id: "haiku", Label: "Haiku"},
}

// fixtureProjects is the sheet's project list, newest first, in every fixture: arcterm (2 minutes ago, its
// saved route Opus), cuscofi-app (yesterday, Sonnet), template (3 days ago), oki_backend_public (Nov 2),
// arcterm-vault (Nov 6) and eight older ones, none of which has "arc" in its name. The two dates are the ones the
// boards show, so Nov 2 is this year's (a week or more back) and Nov 6 the year before, which keeps the list newest
// first; each older project is ten days older than the one above it.
func fixtureProjects(now time.Time) []remotemode.ProjectChoice {
	const day = 24 * time.Hour
	noon := func(year int, month time.Month, d int) time.Time {
		return time.Date(year, month, d, 12, 0, 0, 0, now.Location())
	}
	nov2 := noon(now.Year(), time.November, 2)
	if nov2.After(now.Add(-7 * day)) {
		nov2 = nov2.AddDate(-1, 0, 0)
	}
	nov6 := noon(nov2.Year()-1, time.November, 6)
	at := []time.Time{now.Add(-2 * time.Minute), now.Add(-day), now.Add(-3 * day), nov2, nov6}
	names := []string{"arcterm", "cuscofi-app", "template", "oki_backend_public", "arcterm-vault"}
	models := map[string]string{"arcterm": "opus", "cuscofi-app": "sonnet"}
	for i, older := range []string{"api-gateway", "docs-site", "mobile-app", "notes", "infra", "billing", "design-kit", "scratch"} {
		names = append(names, older)
		at = append(at, nov6.Add(-time.Duration(i+1)*10*day))
	}
	projects := make([]remotemode.ProjectChoice, len(names))
	for i, n := range names {
		projects[i] = remotemode.ProjectChoice{
			Name: n, Path: `C:\Users\arc\IdeaProjects\` + n, LastActive: at[i].UnixMilli(), Model: models[n],
		}
	}
	return projects
}

// fixtureAgents is the roster behind the phone's project list, in the order the real list has: by state, then
// the longest waiting first, a working agent (which lists no since) after the waiting ones, then by name. It holds
// the main fixture's three core agents (fixtureCore) and five more:
//   - fx-bench-runner, a working pi agent whose sleep asks first, since it has work in the background;
//   - fx-lab-notes, an idle claude agent whose line is the first sentence of its last reply
//     (testdata/lab-notes.jsonl), its transcript longer than the stream's backlog;
//   - fx-codex-scan, an idle codex agent, which the phone cannot open;
//   - fx-refused and fx-push-notes, asleep; the first never wakes.
//
// The joined fixture lists three more first, asking claude agents, each in a block that owns one
// of main's questions (joinedAgents).
//
// The chat fixture's roster is its two asking agents, fx-stream and fx-kinds: idle claude agents. fx-stream's transcript is lab-notes' and fx-kinds' is testdata/transcript-kinds.jsonl, one of
// each kind the phone's chat draws; the last lines of both arrive after the backlog (preview.held).
//
// Every agent carries its tab's block as its oref, which is what a waiting question is joined
// to its agent's row by.
func fixtureAgents(name string, now time.Time) []remotemode.ListedAgent {
	if name == fixtureEmpty {
		return nil
	}
	agents := fixtureRoster(name, now)
	for i := range agents {
		agents[i].ORef = blockORef(agents[i].Tab)
	}
	return agents
}

// joinedAgents are the asking agents of the joined fixture: each one's tab is the block of a question of
// mainFixture (the oldest first, as asking agents list), and each has been asking for as long as that question has
// been waiting. The first two are in waveterm; the third is in arc_vault, though its question is named for waveterm, which
// is the project the phone must show it under.
func joinedAgents(now time.Time) []remotemode.ListedAgent {
	ago := func(d time.Duration) int64 { return now.Add(-d).UnixMilli() }
	const line = "Asking you a question"
	return []remotemode.ListedAgent{
		{
			Tab: "fx-remote-port", Name: "remote-mode-lead", Project: "waveterm", Runtime: "claude",
			State: remotemode.PhoneAsking, Since: ago(14 * time.Minute), Line: line, Openable: true,
		},
		{
			Tab: "fx-remote-checks", Name: "push-worker", Project: "waveterm", Runtime: "claude",
			State: remotemode.PhoneAsking, Since: ago(6 * time.Minute), Line: line, Openable: true,
		},
		{
			Tab: "fx-remote-withdrawn", Name: "docs-worker", Project: "arc_vault", Runtime: "claude",
			State: remotemode.PhoneAsking, Since: ago(2 * time.Minute), Line: line, Openable: true,
		},
	}
}

// fixtureRoster is the roster of fixtureAgents before the orefs are set.
func fixtureRoster(name string, now time.Time) []remotemode.ListedAgent {
	ago := func(d time.Duration) int64 { return now.Add(-d).UnixMilli() }
	core := fixtureCore(name, now)
	if name == fixtureInput {
		return core
	}
	if name == fixtureChat {
		return []remotemode.ListedAgent{
			core[0],
			core[1],
			{
				Tab: streamTab, Name: "lab-notes", Project: "lab-report", Runtime: "claude",
				State: remotemode.PhoneIdle, Since: ago(25 * time.Minute), Openable: true, Line: "Rewrote the related-work paragraph and added the two missing citations.",
			},
			{
				Tab: kindsTab, Name: "chat-steps", Project: "waveterm", Runtime: "claude",
				State: remotemode.PhoneIdle, Since: ago(9 * time.Minute), Openable: true, Line: "Understood. Edits stay one line, and the fold row reads as the desk's does.",
			},
		}
	}
	siem, chat, vault := core[0], core[1], core[2]
	chat.Since = 0 // a working agent lists no since
	var asking []remotemode.ListedAgent
	if name == fixtureJoined {
		asking = joinedAgents(now)
	}
	return append(asking, []remotemode.ListedAgent{
		siem,
		{
			Tab: "fx-bench-runner", Name: "bench-runner", Project: "waveterm", Runtime: "pi",
			State: remotemode.PhoneWorking, Line: "Running go test ./pkg/orchestrate", Openable: true,
		},
		chat,
		{
			Tab: "fx-lab-notes", Name: "lab-notes", Project: "lab-report", Runtime: "claude",
			State: remotemode.PhoneIdle, Since: ago(25 * time.Minute), Openable: true,
			Line: "Rewrote the related-work paragraph and added the two missing citations.",
		},
		{
			Tab: "fx-codex-scan", Name: "codex-scan", Project: "waveterm", Runtime: "codex",
			State: remotemode.PhoneIdle, Since: ago(12 * time.Minute),
		},
		{
			Tab: refusedTab, Name: "refused", Project: "waveterm", Runtime: "claude",
			State: remotemode.PhoneAsleep, Since: ago(8 * time.Minute), Openable: true,
		},
		{
			Tab: "fx-push-notes", Name: "push-notes", Project: "waveterm", Runtime: "claude",
			State: remotemode.PhoneAsleep, Since: ago(5 * time.Hour), Openable: true,
			Line: "The notes go out once now. Asleep since the last check passed.",
		},
		vault,
	}...)
}

// fixtureRuns is the run behind the Runs section: "Phone agent list", with two workers working and one
// waiting on a permission, which only the desk can answer, so the run needs you.
func fixtureRuns(name string, now time.Time) []remotemode.ListedRun {
	if !mainBased(name) {
		return nil
	}
	ago := func(d time.Duration) int64 { return now.Add(-d).UnixMilli() }
	return []remotemode.ListedRun{{
		Key: "dag-fx1", Name: "Phone agent list", NeedsYou: true,
		Workers: []remotemode.RunWorkerRow{
			{
				Tab: "fx-run-take", Label: "Send and wake in the handler", State: remotemode.PhoneWorking,
				Line: "Editing pkg/remotemode/manage.go",
			},
			{
				Tab: "fx-run-review", Label: "Review: Transcript pages", State: remotemode.PhoneWorking,
				Line: "Reading pkg/remotemode/transcriptpage.go",
			},
			{
				Tab: "fx-run-pc", Label: "Computer controls", State: remotemode.PhonePermission,
				Line: "Wants to run: go build ./pkg/remotemode/...", Since: ago(2 * time.Minute),
			},
		},
	}}
}

const portPreview = `## Default port

The phone listener binds 127.0.0.1:8765 while remote mode is on.
cloudflared points the public hostname at http://localhost:8765.

- free on most machines
- the guide's dashboard step already names it
- changeable later with wsh remote setup --port`

const heldConflict = `merge wave/5d24e7b8 into main: exit status 1
Auto-merging pkg/remotemode/handler.go
CONFLICT (content): Merge conflict in pkg/remotemode/handler.go
Auto-merging scripts/cdp/scenarios.mjs
CONFLICT (content): Merge conflict in scripts/cdp/scenarios.mjs
Automatic merge failed; fix conflicts and then commit the result.`

const heldDirty = `land run 9af211aa: git merge --no-ff wave/9af211aa: exit status 1
error: Your local changes to the following files would be overwritten by merge:
	frontend/app/view/agents/settingssurface.tsx
	scripts/cdp/scenarios.mjs
Please commit your changes or stash them before you merge.
Aborting`

// burnQuestion is a Token burn card as the gate asks it: three subagents, what they would cost and where the
// session and the windows stand. It is built by tokengate.Question, so the phone shows the real card.
func burnQuestion(now time.Time) baseds.AgentAskQuestion {
	fiveHour, week := 63.0, 21.0
	fiveHourReset := now.Add(95 * time.Minute).Unix()
	weekReset := now.Add(3 * 24 * time.Hour).Unix()
	share, weekShare := 9, 2
	sessionFiveHour, sessionWeek := 18, 3
	return tokengate.Question(
		tokengate.Spawn{
			Tool: "Agent", Agents: 3, ContextTokens: 182_000, ContextMax: 1_000_000, SessionModel: "opus",
			Calls: []tokengate.Call{
				{Type: "general-purpose", Model: "sonnet", Description: "Review the transcript pages"},
				{Type: "general-purpose", Model: "sonnet", Description: "Review the stream route"},
				{Type: "Explore", Description: "Find every caller of drawBody"},
			},
		},
		tokengate.Priced{
			Estimate: 1_400_000, Typical: 1_200_000, Low: 800_000, High: 2_100_000,
			Basis: []string{"14 general-purpose", "3 Explore"},
		},
		tokengate.Quota{
			FiveHourPct: &fiveHour, FiveHourReset: &fiveHourReset, Share: &share,
			WeekPct: &week, WeekReset: &weekReset, WeekShare: &weekShare,
			Session: &tokengate.SessionUse{FiveHourPct: &sessionFiveHour, WeekPct: &sessionWeek, Subagents: 2},
		},
		time.Local,
	)
}

// chatFixture is the waiting list of the chat fixture: one Token burn question for each of its two asking
// agents, each on the block its agent is in.
func chatFixture(now time.Time) remotemode.WaitingList {
	ago := func(d time.Duration) int64 { return now.Add(-d).UnixMilli() }
	ask := func(tab, name, askID string, d time.Duration) remotemode.WaitingQuestion {
		return remotemode.WaitingQuestion{
			Key: "ask:" + blockORef(tab), ORef: blockORef(tab), AskId: askID,
			Source: name, Project: "waveterm", Runtime: "claude", WaitingSince: ago(d),
			Questions: []baseds.AgentAskQuestion{burnQuestion(now)},
		}
	}
	return remotemode.WaitingList{
		Questions: []remotemode.WaitingQuestion{
			ask(askingGoneTab, "review-fanout-b", "fx-ask-burn-gone", 3*time.Minute),
			ask(askingTab, "review-fanout", "fx-ask-burn", 2*time.Minute),
		},
		Shown: []remotemode.WaitingShown{},
	}
}

// joinedFixture is main's waiting list and one question more: a run worker's, on a block no listed agent is in, so it
// stays an orphan while main's three are each owned by one of joinedAgents. The list is ordered by wait, the longest
// first, as the real one is.
func joinedFixture(now time.Time) remotemode.WaitingList {
	orphan := remotemode.WaitingQuestion{
		Key: "ask:block:fx-run-worker-ask", ORef: "block:fx-run-worker-ask", AskId: "fx-ask-worker",
		Source: "run worker", Project: "waveterm", Runtime: "claude", WaitingSince: now.Add(-9 * time.Minute).UnixMilli(),
		Questions: []baseds.AgentAskQuestion{{
			Header:   "Land",
			Question: "The worker's checks pass. Should it land its branch now, or wait for the other tasks of the run?",
			Options: []baseds.AgentAskOption{
				{Label: "Land now"},
				{Label: "Wait for the run"},
			},
		}},
	}
	list := mainFixture(now)
	at := slices.IndexFunc(list.Questions, func(q remotemode.WaitingQuestion) bool { return q.WaitingSince > orphan.WaitingSince })
	if at < 0 {
		at = len(list.Questions)
	}
	list.Questions = slices.Insert(list.Questions, at, orphan)
	return list
}

func mainFixture(now time.Time) remotemode.WaitingList {
	ago := func(d time.Duration) int64 { return now.Add(-d).UnixMilli() }
	return remotemode.WaitingList{
		Questions: []remotemode.WaitingQuestion{
			{
				Key: "ask:block:fx-remote-port", ORef: "block:fx-remote-port", AskId: "fx-ask-port",
				Source: "remote-mode lead", Project: "waveterm", Runtime: "claude", WaitingSince: ago(14 * time.Minute),
				Questions: []baseds.AgentAskQuestion{{
					Header:   "Port",
					Question: "Which port should the phone listener use by default? cloudflared's public hostname has to point at the same one.",
					Options: []baseds.AgentAskOption{
						{Label: "8765 (Recommended)", Description: "Free on most machines and already named in the guide", Preview: portPreview},
						{Label: "8080", Description: "Common, but often taken by a local dev server"},
						{Label: "A free port each start", Description: "Never collides, but the tunnel's hostname must change each time"},
					},
				}},
			},
			{
				Key: "ask:block:fx-remote-checks", ORef: "block:fx-remote-checks", AskId: "fx-ask-checks",
				Source: "push worker", Project: "waveterm", Runtime: "pi", WaitingSince: ago(6 * time.Minute),
				Questions: []baseds.AgentAskQuestion{
					{
						Header:   "Retry",
						Question: "A push service answered 503. Should the pusher retry it?",
						Options: []baseds.AgentAskOption{
							{Label: "Retry on the next tick", Description: "The note goes out at most 5 s late"},
							{Label: "Drop it", Description: "The owner sees it on the next open instead"},
						},
					},
					{
						Header:      "Checks",
						Question:    "Which checks should the pusher's tests cover?",
						MultiSelect: true,
						Options: []baseds.AgentAskOption{
							{Label: "410 drops the subscription"},
							{Label: "404 drops the subscription"},
							{Label: "No question text in a payload"},
						},
					},
				},
			},
			{
				Key: "ask:" + withdrawnORef, ORef: withdrawnORef, AskId: "fx-ask-withdrawn",
				Source: "docs worker", Project: "waveterm", Runtime: "claude", WaitingSince: ago(2 * time.Minute),
				Questions: []baseds.AgentAskQuestion{{
					Header:   "Guide",
					Question: "Should the setup guide show the Access policy step with screenshots?",
					Options: []baseds.AgentAskOption{
						{Label: "Text only"},
						{Label: "Text and screenshots"},
					},
				}},
			},
		},
		Shown: []remotemode.WaitingShown{
			{
				Key: "run-land-held:fx-run-merge", Kind: jarvis.AttentionRunLandHeld, Title: "Answer Arc from the phone",
				Project: "waveterm", WaitingSince: ago(48 * time.Minute), Reason: heldConflict,
			},
			{
				Key: "run-land-held:fx-run-dirty", Kind: jarvis.AttentionRunLandHeld, Title: "Cockpit Remote on pill",
				Project: "waveterm", WaitingSince: ago(3*time.Hour + 5*time.Minute), Reason: heldDirty,
			},
		},
	}
}
