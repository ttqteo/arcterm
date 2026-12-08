// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentpair

import (
	"context"
	"errors"
	"fmt"
	"log"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/agentmsg"
	"github.com/wavetermdev/waveterm/pkg/agentobserve"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// What Link.State says of an agent. LinkGone is for good: the tab was deleted or its session ended. An agent that is
// only not on the roster yet (wavesrv has just restarted and is relaunching it) reads LinkWorking, so a restart never
// marks a member gone.
const (
	LinkIdle     = "idle"
	LinkWorking  = "working"
	LinkAsking   = "asking"
	LinkSleeping = "sleeping"
	LinkGone     = "gone"
)

// pairHarnesses are the harnesses a pair can seat: the ones whose last answer arcterm can read.
var pairHarnesses = map[string]bool{"claude": true, "pi": true}

// briefTurns is how many of the working agent's recent turns are read for the plan and spec paths they name.
const briefTurns = 12

// AgentFacts is what the roster knows of one agent tab.
type AgentFacts struct {
	Name       string
	Harness    string
	Project    string
	Cwd        string
	Transcript string
}

// session is the agent's session id: its transcript's file name without the extension, "" when it has no transcript yet.
func (f AgentFacts) session() string { return agentobserve.TranscriptSession(f.Transcript) }

// Link is the manager's view of the live agents. It is an interface because the manager is tested without any: wavesrv
// supplies one over the roster.
type Link interface {
	// State is one of the Link constants.
	State(ctx context.Context, tab string) (string, error)
	// Send hands the agent a prompt, waking it when it sleeps.
	Send(ctx context.Context, tab, text string) error
	// LastAnswer is the agent's latest reply and when it ended (ms). An agent that has not answered yet gives "", 0 and
	// no error: an error means the answer could not be read.
	LastAnswer(ctx context.Context, tab string) (text string, ts int64, err error)
	// AnswerAt is the agent's reply in the transcript record uuid, and when it ended (ms). A uuid that is not a reply in
	// the agent's transcript is an error that says so: it never falls back to the latest reply.
	AnswerAt(ctx context.Context, tab, uuid string) (text string, ts int64, err error)
	// Tokens is Input + CacheRead + CacheCreation + Output of the agent's session since sinceMs.
	Tokens(ctx context.Context, tab string, sinceMs int64) (int64, error)
	// Agent names the tab; an error for a tab that is not an agent.
	Agent(ctx context.Context, tab string) (AgentFacts, error)
	// ReplyBeforePrompt is the agent's reply that its newest typed prompt answers, with its transcript record uuid and
	// when it ended (ms): the reply an agent asking for a judge offered it on. None gives "" and no error.
	ReplyBeforePrompt(ctx context.Context, tab string) (uuid, text string, ts int64, err error)
	// RecentTexts is the texts of the agent's last n turns, oldest first.
	RecentTexts(ctx context.Context, tab string, n int) ([]string, error)
	// OpenAsk is the question card the agent waits on (an AskUserQuestion it raised that nobody answered yet), nil when
	// none. A held command's card is no question of the agent's and is not given.
	OpenAsk(ctx context.Context, tab string) (*Ask, error)
	// Sleep puts the idle agent to sleep now, with no compaction first (its session is kept, and a send wakes it). It
	// refuses an agent that is not idle and one with background work running, with an error that says so: a refusal is
	// never a sleep.
	Sleep(ctx context.Context, tab string) error
}

// Manager owns the pairs: the store, the relay, the stops, the hold. Its pair files are read on the first call of any
// method (or by Load at boot); from then on the index of the pairs that are not ended is in memory, with the newest pair
// of each tab (rest.go) so the resting judges are known without reading the ended pairs again.
type Manager struct {
	Link    Link
	Dir     string
	Publish func(wshrpc.PairUpdateData)
	// PublishRequest tells the cockpit to open the judge an agent asked for (request.go), or that the request expired
	PublishRequest func(wshrpc.PairJudgeRequestData)
	Now            func() time.Time // nil: time.Now

	mu      sync.Mutex // the index and every write of a pair
	loaded  bool
	pairs   map[string]*Pair   // by id
	last    map[string]tabLast // by tab: the newest pair it took part in
	sending map[string]bool    // the tabs a delivery is on its way to
	// sleepOnIdle holds the launched judges whose round ended while they were working or asking: each sleeps at its next
	// turn end. It is in memory only: a restart drops it, and the idle rule puts such a judge to sleep in the end.
	sleepOnIdle map[string]bool
	// requests holds the judges agents asked for (request.go), by the asking agent's tab, until its turn ends. In memory
	// only: a restart drops them, with no word to the person.
	requests map[string]judgeRequest
}

func (m *Manager) now() time.Time {
	if m.Now != nil {
		return m.Now()
	}
	return time.Now()
}

func (m *Manager) nowMs() int64 { return m.now().UnixMilli() }

// lock takes the mutex and, the first time (or the first after a failed read), reads the pair files into the index.
func (m *Manager) lock() {
	m.mu.Lock()
	if m.pairs == nil {
		m.pairs = map[string]*Pair{}
		m.last = map[string]tabLast{}
		m.sending = map[string]bool{}
		m.sleepOnIdle = map[string]bool{}
		m.requests = map[string]judgeRequest{}
	}
	if m.loaded {
		return
	}
	all, err := store{dir: m.Dir}.readAll()
	if err != nil {
		log.Printf("pairs: %v\n", err) // not loaded: the next call reads again
		return
	}
	active, ended := split(all)
	for _, p := range ended {
		m.indexLocked(p) // the ended pairs are not kept: what the index needs of them is each tab's newest
	}
	for _, p := range active {
		if m.pairs[p.Id] == nil {
			m.pairs[p.Id] = p
		}
		m.indexLocked(p)
	}
	m.loaded = true
}

// saveLocked stamps the pair's updated time and writes it. Every change saves through here, so the stamp is the last
// save's; a failed save keeps the stamp in the index and the next save moves it on.
func (m *Manager) saveLocked(p *Pair) error {
	p.UpdatedTs = m.nowMs()
	err := store{dir: m.Dir}.save(p)
	if err != nil {
		log.Printf("pairs: %v\n", err)
	}
	return err
}

func (m *Manager) publish(u wshrpc.PairUpdateData) {
	if m.Publish != nil {
		m.Publish(u)
	}
}

// change runs fn on the pair under the lock. When fn says it changed the pair, the pair is saved and published, and an
// ended one leaves the index (its judges, when launched, now rest). It reports whether there was such a pair. A failed
// save is logged: the index holds the change and the next one saves the whole pair again.
func (m *Manager) change(id string, fn func(p *Pair) bool) bool {
	m.lock()
	p := m.pairs[id]
	if p == nil {
		m.mu.Unlock()
		return false
	}
	changed := fn(p)
	if changed {
		m.saveLocked(p)
	}
	if changed || p.State == StateEnded {
		m.indexLocked(p)
	}
	if p.State == StateEnded {
		delete(m.pairs, id)
	}
	u := wshrpc.PairUpdateData{PairId: p.Id, WorkerTab: p.Worker.Tab}
	m.mu.Unlock()
	if changed {
		m.publish(u)
	}
	return true
}

// ErrNoPair is what a pair that is not in the index (never made, or ended) answers with.
var ErrNoPair = errors.New("no pair")

func errNoPair(id string) error { return fmt.Errorf("%w %q", ErrNoPair, id) }

// pairOf is the pair a tab is in, as its working agent (worker true) or as a judge that is not gone. The lock is held.
func (m *Manager) pairOf(tab string) (p *Pair, worker bool) {
	for _, p := range m.pairs {
		if p.Worker.Tab == tab {
			return p, true
		}
		for _, j := range p.Judges {
			if j.Tab == tab && !j.Gone {
				return p, false
			}
		}
	}
	return nil, false
}

func isJudge(p *Pair, tab string) bool {
	return slices.ContainsFunc(p.Judges, func(j Side) bool { return j.Tab == tab && !j.Gone })
}

// memberTabs is the working agent's tab and then each judge's that is not gone.
func memberTabs(p *Pair) []string {
	tabs := []string{p.Worker.Tab}
	for _, j := range liveJudges(p) {
		tabs = append(tabs, j.Tab)
	}
	return tabs
}

func (m *Manager) members(id string) []string {
	m.lock()
	defer m.mu.Unlock()
	if p := m.pairs[id]; p != nil {
		return memberTabs(p)
	}
	return nil
}

// List is the pairs that are not ended, oldest first.
func (m *Manager) List() []wshrpc.PairInfo {
	m.lock()
	defer m.mu.Unlock()
	all := make([]*Pair, 0, len(m.pairs))
	for _, p := range m.pairs {
		all = append(all, p)
	}
	sort.Slice(all, func(i, j int) bool {
		if all[i].CreatedTs != all[j].CreatedTs {
			return all[i].CreatedTs < all[j].CreatedTs
		}
		return all[i].Id < all[j].Id
	})
	infos := make([]wshrpc.PairInfo, 0, len(all))
	for _, p := range all {
		infos = append(infos, Info(p))
	}
	return infos
}

// Get is one pair in full.
func (m *Manager) Get(id string) (*wshrpc.PairView, error) {
	m.lock()
	defer m.mu.Unlock()
	p := m.pairs[id]
	if p == nil {
		return nil, errNoPair(id)
	}
	return View(p), nil
}

// Paired reports whether the tab is in a pair that is not ended.
func (m *Manager) Paired(tab string) bool {
	m.lock()
	defer m.mu.Unlock()
	p, _ := m.pairOf(tab)
	return p != nil
}

// Relaying reports whether the tab is the working agent or a live judge of a pair that relays (not stopped, not ended):
// the pair may hand it the other side's reply at any moment, so the sleep loop leaves it awake.
func (m *Manager) Relaying(tab string) bool {
	m.lock()
	defer m.mu.Unlock()
	p, _ := m.pairOf(tab)
	return p != nil && p.State == StateRelaying
}

// chosenReply is the reply a pair starts from: the working agent's latest, or the older one a transcript record uuid names.
type chosenReply struct {
	text     string
	ts       int64  // the chosen reply's time
	latestTs int64  // the agent's latest answer's time: the relay takes what the agent says after it
	record   string // the record uuid the person chose; "" for the latest
	// later says the agent has gone on since the chosen reply: its time is not the latest answer's. The newest reply
	// chosen by its uuid is the latest, so it is no older reply and gives today's brief.
	later bool
}

// readChosen reads the reply from names at tab ("" is the latest). The latest is read too, for the time the relay starts
// after. A uuid that is not a reply of the agent's transcript is an error: nothing falls back to the latest.
func (m *Manager) readChosen(ctx context.Context, tab, from string) (chosenReply, error) {
	text, ts, err := m.Link.LastAnswer(ctx, tab)
	if err != nil {
		return chosenReply{}, fmt.Errorf("reading the latest reply of %s: %w", tab, err)
	}
	c := chosenReply{text: text, ts: ts, latestTs: ts}
	if from == "" {
		return c, nil
	}
	if c.text, c.ts, err = m.Link.AnswerAt(ctx, tab, from); err != nil {
		return chosenReply{}, fmt.Errorf("reading reply %s of %s: %w", from, tab, err)
	}
	c.record, c.later = from, c.ts != c.latestTs
	return c, nil
}

// Brief is the launch task of a new judge for the working agent at workerTab, for its latest reply, or for the older one
// the transcript record uuid from names.
func (m *Manager) Brief(ctx context.Context, workerTab, from string) (string, error) {
	facts, err := m.Link.Agent(ctx, workerTab)
	if err != nil {
		return "", err
	}
	m.lock()
	p, isWorker := m.pairOf(workerTab)
	m.mu.Unlock()
	if p != nil && isWorker {
		from = "" // the judge joins that pair, which has its first message already (as Start reads it)
	}
	c, err := m.readChosen(ctx, workerTab, from)
	if err != nil {
		return "", err
	}
	var ask *Ask
	if !c.later {
		ask = m.openAsk(ctx, workerTab)
	}
	return m.briefText(ctx, workerTab, JudgeBriefInput{
		WorkerName: facts.Name, Reply: c.text, Later: c.later, Transcript: facts.Transcript, Record: c.record, Ask: ask,
	}), nil
}

// openAsk is the question card the working agent at tab waits on, nil when none or when it cannot be read (logged): a
// judge that is not shown the card still judges the reply.
func (m *Manager) openAsk(ctx context.Context, tab string) *Ask {
	ask, err := m.Link.OpenAsk(ctx, tab)
	if err != nil {
		log.Printf("pair: reading the open question of %s: %v\n", tab, err)
		return nil
	}
	if ask == nil || len(ask.Questions) == 0 {
		return nil
	}
	return ask
}

// briefText is JudgeBrief for in, with the plan and spec paths the working agent's recent turns name. in.WorkerTab and
// in.Docs are set here.
func (m *Manager) briefText(ctx context.Context, workerTab string, in JudgeBriefInput) string {
	texts, err := m.Link.RecentTexts(ctx, workerTab, briefTurns)
	if err != nil {
		log.Printf("pair brief: reading the recent turns of %s: %v\n", workerTab, err) // the brief goes without paths
	}
	if strings.TrimSpace(in.Reply) != "" {
		texts = append(texts, in.Reply)
	}
	in.WorkerTab, in.Docs = workerTab, DocsAtHand(texts)
	return JudgeBrief(in)
}

// startPlan says what Start does for d: make a new pair (existing is "") or add a judge to the working agent's pair.
// The lock is held.
func (m *Manager) startPlan(d wshrpc.CommandPairStartData) (existing string, err error) {
	if p, _ := m.pairOf(d.JudgeTab); p != nil {
		return "", fmt.Errorf("agent %s is already in a pair", d.JudgeTab)
	}
	p, isWorker := m.pairOf(d.WorkerTab)
	if p != nil && !isWorker {
		return "", fmt.Errorf("agent %s judges another pair", d.WorkerTab)
	}
	if p != nil {
		return p.Id, nil
	}
	return "", nil
}

func (m *Manager) pairable(ctx context.Context, tab string) (AgentFacts, error) {
	facts, err := m.Link.Agent(ctx, tab)
	if err != nil {
		return AgentFacts{}, err
	}
	if !pairHarnesses[facts.Harness] {
		return AgentFacts{}, fmt.Errorf("agent %s runs %q: a pair seats claude and pi agents", tab, facts.Harness)
	}
	return facts, nil
}

// Start pairs the working agent with a judge, or adds the judge to the working agent's pair.
func (m *Manager) Start(ctx context.Context, d wshrpc.CommandPairStartData) (*wshrpc.PairView, error) {
	if d.WorkerTab == "" || d.JudgeTab == "" {
		return nil, errors.New("a pair needs a working agent and a judge")
	}
	if d.WorkerTab == d.JudgeTab {
		return nil, errors.New("an agent cannot judge itself")
	}
	m.lock()
	existing, err := m.startPlan(d)
	m.mu.Unlock()
	if err != nil {
		return nil, err
	}

	workerFacts, err := m.pairable(ctx, d.WorkerTab)
	if err != nil {
		return nil, err
	}
	judgeFacts, err := m.pairable(ctx, d.JudgeTab)
	if err != nil {
		return nil, err
	}
	// the reply a new pair starts from: the latest, or the older one d.From names. A judge that joins a pair finds its
	// first message made, so From is not read for it.
	var chosen chosenReply
	var judgeSeen int64
	if existing == "" {
		if chosen, err = m.readChosen(ctx, d.WorkerTab, d.From); err != nil {
			return nil, err
		}
	}
	// the question card the reply ends in: the judge is shown it and answers it for the card to pre-fill. An older reply
	// is not the one the card follows
	var ask *Ask
	if existing != "" || !chosen.later {
		ask = m.openAsk(ctx, d.WorkerTab)
	}
	if !d.Briefed {
		// a judge that is already running keeps what it said before the pair: only its answers from now count
		if _, judgeSeen, err = m.Link.LastAnswer(ctx, d.JudgeTab); err != nil {
			return nil, fmt.Errorf("reading the latest reply of %s: %w", d.JudgeTab, err)
		}
	}

	m.lock()
	if again, err := m.startPlan(d); err != nil || again != existing {
		m.mu.Unlock()
		if err == nil {
			err = errors.New("the pair changed while it was starting: try again")
		}
		return nil, err
	}
	now := m.nowMs()
	judge := Side{Tab: d.JudgeTab, Name: judgeFacts.Name, Harness: judgeFacts.Harness, Session: judgeFacts.session(), Briefed: d.Briefed, Launched: d.Launched}
	// what the index said of the judge before it joined: a start that has to be undone gives it back
	priorRest, hadRest := m.last[d.JudgeTab]
	var p *Pair
	if existing == "" {
		tokenCap := d.TokenCap
		if tokenCap <= 0 {
			tokenCap = DefaultTokenCap
		}
		p = &Pair{
			Id: uuid.NewString(), Project: workerFacts.Project, HoldHeavy: d.HoldHeavy, TokenCap: tokenCap, Note: d.Note,
			Worker:    Side{Tab: d.WorkerTab, Name: workerFacts.Name, Harness: workerFacts.Harness, Session: workerFacts.session()},
			Judges:    []Side{judge},
			CreatedTs: now, CapFromTs: now, State: StateRelaying, JudgeTokens: true,
			Messages: []Message{}, Pending: map[string][]string{}, Seen: map[string]int64{},
		}
		if strings.TrimSpace(chosen.text) != "" {
			// the chosen reply is the conversation's first message, with its own time; the judge owes an answer to it. The
			// agent is seen up to its latest answer, so the relay starts with its next turn and the turns between the
			// chosen reply and now are not taken
			ts := chosen.ts
			if ts == 0 {
				ts = now
			}
			p.Messages = append(p.Messages, Message{Id: nextId(p), From: FromWorker, Tab: d.WorkerTab, Ts: ts, Raw: chosen.text})
			p.Seen[d.WorkerTab] = chosen.latestTs
			p.Later = chosen.later
		}
		m.pairs[p.Id] = p
	} else {
		p = m.pairs[existing]
		p.Judges = append(p.Judges, judge)
		if p.State == StateStopped && p.StopReason == StopJudgesGone {
			resume(p, now)
		}
	}
	if !d.Briefed {
		p.Seen[d.JudgeTab] = judgeSeen
	}
	if ask != nil {
		setAsk(p, ask)
	}
	m.indexLocked(p)                  // the judge is in a pair again: it rests no more
	delete(m.sleepOnIdle, d.JudgeTab) // and the sleep a finished round asked of it is off
	saveErr := m.saveLocked(p)
	id, workerName, reply := p.Id, p.Worker.Name, newestWorkerRaw(p)
	u := wshrpc.PairUpdateData{PairId: p.Id, WorkerTab: p.Worker.Tab}
	m.mu.Unlock()
	if saveErr != nil {
		m.undoStart(id, d.JudgeTab, existing == "", priorRest, hadRest)
		return nil, saveErr
	}
	m.publish(u)

	if !d.Briefed {
		brief := m.briefText(ctx, d.WorkerTab, JudgeBriefInput{
			WorkerName: workerName, Reply: reply, Note: d.Note, Later: chosen.later, Transcript: workerFacts.Transcript, Record: chosen.record,
			Ask: ask,
		})
		if err := m.Link.Send(ctx, d.JudgeTab, agentmsg.PairEnvelope(brief)); err != nil {
			m.undoStart(id, d.JudgeTab, existing == "", priorRest, hadRest)
			return nil, fmt.Errorf("briefing the judge: %w", err)
		}
	}
	// a briefed judge may have answered before the pair existed: take what each member has said, as a turn end does
	m.catchUp(ctx, id, m.members(id), true, false)
	return m.Get(id)
}

// undoStart takes back a Start whose judge could not be reached: a new pair ends, a judge added to a pair leaves it and
// the index gives back what it held of that judge (prior, when had).
func (m *Manager) undoStart(id, judgeTab string, newPair bool, prior tabLast, had bool) {
	m.change(id, func(p *Pair) bool {
		if newPair {
			p.State = StateEnded
			return true
		}
		p.Judges = slices.DeleteFunc(p.Judges, func(j Side) bool { return j.Tab == judgeTab })
		delete(p.Seen, judgeTab)
		return true
	})
	if newPair {
		return // the ended pair is the judge's newest, as a reload reads it
	}
	m.mu.Lock()
	if had {
		m.last[judgeTab] = prior
	} else {
		delete(m.last, judgeTab)
	}
	m.mu.Unlock()
}

func newestWorkerRaw(p *Pair) string {
	if i := newestWorker(p); i >= 0 {
		return p.Messages[i].Raw
	}
	return ""
}

func nextId(p *Pair) string { return fmt.Sprintf("m%d", len(p.Messages)+1) }

// Say is the person's message, or their answer to an A item. It resumes a stopped pair.
func (m *Manager) Say(ctx context.Context, d wshrpc.CommandPairSayData) error {
	text := strings.TrimSpace(d.Text)
	if text == "" {
		return errors.New("an empty message")
	}
	var refused error
	if !m.change(d.PairId, func(p *Pair) bool {
		if refused = checkSay(p, d); refused != nil {
			return false
		}
		m.appendPerson(p, text, d.To, d.ReplyTo, d.Item)
		return true
	}) {
		return errNoPair(d.PairId)
	}
	if refused != nil {
		return refused
	}
	m.deliverAll(ctx, d.PairId, true)
	return nil
}

// checkSay refuses a message to nobody in the pair or a reply to no message of it.
func checkSay(p *Pair, d wshrpc.CommandPairSayData) error {
	switch d.To {
	case "", ToBoth, ToWorker, ToJudge:
	default:
		if !isJudge(p, d.To) {
			return fmt.Errorf("%q is not in this pair", d.To)
		}
	}
	if d.ReplyTo != "" && messageIndex(p, d.ReplyTo) < 0 {
		return fmt.Errorf("no message %q to reply to", d.ReplyTo)
	}
	return nil
}

func messageIndex(p *Pair, id string) int {
	return slices.IndexFunc(p.Messages, func(m Message) bool { return m.Id == id })
}

// appendPerson adds the person's message to the conversation, queues it for where it goes and resumes a stopped pair.
func (m *Manager) appendPerson(p *Pair, text, to, replyTo string, item int) {
	if to == "" {
		to = ToBoth
	}
	msg := Message{Id: nextId(p), From: FromPerson, Ts: m.nowMs(), Raw: text, To: to, ReplyTo: replyTo, Item: item}
	p.Messages = append(p.Messages, msg)
	enqueue(p, msg)
	if p.State == StateStopped {
		resume(p, msg.Ts)
	}
}

func (m *Manager) addSystem(p *Pair, text string) {
	p.Messages = append(p.Messages, Message{Id: nextId(p), From: FromSystem, Ts: m.nowMs(), Raw: text})
}

// addPause writes the system message that says the pair paused. Its Raw is the "Paused: …" line, so a reader that knows
// no Pause (wsh read, an old frontend) still reads a line. Its Pause keeps the moment: why, the judge's summary and the
// Decided lists then, so the card is drawn from the file and a later list never shows on an older pause.
func (m *Manager) addPause(p *Pair, text, reason string) {
	pause := &wshrpc.PairPause{Reason: reason, Summary: pauseSummary(p), Decided: Decided(p)}
	p.Messages = append(p.Messages, Message{Id: nextId(p), From: FromSystem, Ts: m.nowMs(), Raw: text, Pause: pause})
}

// pauseSummary is the `summary:` line of the newest judge message after the working agent's newest one, the reply that
// caused the pause; "" when there is no such message or it wrote none. Whatever the pause's reason, this is the one place
// the summary is read.
func pauseSummary(p *Pair) string {
	for i := len(p.Messages) - 1; i > newestWorker(p); i-- {
		if p.Messages[i].From == FromJudge {
			marks, _ := JudgeMarks(p.Messages[i].Raw)
			return marks.Summary
		}
	}
	return ""
}

// resume puts a stopped pair back to relaying. After a token-cap stop the cap counts again from now.
func resume(p *Pair, now int64) {
	if p.StopReason == StopTokenCap {
		p.CapFromTs, p.Tokens, p.Worker.Tokens = now, 0, 0
		for i := range p.Judges {
			p.Judges[i].Tokens = 0
		}
	}
	p.State, p.StopReason = StateRelaying, ""
}

// recipients are the tabs a message queues for: a working agent's message for every live judge; a judge's for the
// working agent and the other judges; the person's where its To sends it. The system's goes nowhere.
func recipients(p *Pair, msg Message) []string {
	var tabs []string
	switch msg.From {
	case FromWorker:
		for _, j := range liveJudges(p) {
			tabs = append(tabs, j.Tab)
		}
	case FromJudge:
		tabs = append(tabs, p.Worker.Tab)
		for _, j := range liveJudges(p) {
			if j.Tab != msg.Tab {
				tabs = append(tabs, j.Tab)
			}
		}
	case FromPerson:
		switch msg.To {
		case ToWorker:
			tabs = append(tabs, p.Worker.Tab)
		case ToJudge:
			for _, j := range liveJudges(p) {
				tabs = append(tabs, j.Tab)
			}
		case ToBoth, "":
			tabs = memberTabs(p)
		default:
			if isJudge(p, msg.To) {
				tabs = append(tabs, msg.To)
			}
		}
	}
	return tabs
}

func enqueue(p *Pair, msg Message) {
	for _, tab := range recipients(p, msg) {
		p.Pending[tab] = append(p.Pending[tab], msg.Id)
	}
}

// callsFor reports whether a message asks the agent at tab to answer. A working agent answers a judge or the person; a
// judge answers the working agent or the person. Another judge's message is context for its next prompt: two judges
// answering each other would talk past the working agent for good.
//
// A person's message to both calls a judge only once the working agent has answered it. Until then the judge holds it as
// context, and it comes with the worker's answer in one prompt: the judge judges that answer and does not answer the
// person alongside it. A message to the judge alone (`@judge`, or its tab) calls at once.
func callsFor(p *Pair, tab string, msg Message) bool {
	if tab == p.Worker.Tab {
		return msg.From == FromJudge || msg.From == FromPerson
	}
	switch msg.From {
	case FromWorker:
		return true
	case FromPerson:
		return !toBoth(msg) || workerAnswered(p, msg)
	}
	return false
}

// toBoth reports whether the person's message goes to every member, as recipients reads it: no To is both.
func toBoth(msg Message) bool { return msg.To == ToBoth || msg.To == "" }

// workerAnswered reports whether the working agent has answered a message: it has been taken out of the agent's queue (it
// was sent) and a message of the agent's comes after it, or its turn on it ended with no reply to record (NoReply).
func workerAnswered(p *Pair, msg Message) bool {
	i := messageIndex(p, msg.Id)
	return i >= 0 && !slices.Contains(p.Pending[p.Worker.Tab], msg.Id) && (newestWorker(p) > i || msg.NoReply)
}

// markNoReply is the working agent's turn end with no new reply: the person's messages to both it was sent and has not
// answered get NoReply, so the judges take them now rather than wait for a worker message that may never come. It
// reports whether it marked any.
func markNoReply(p *Pair) bool {
	marked := false
	for i := newestWorker(p) + 1; i < len(p.Messages); i++ {
		msg := &p.Messages[i]
		if msg.From == FromPerson && toBoth(*msg) && !msg.NoReply && !slices.Contains(p.Pending[p.Worker.Tab], msg.Id) {
			msg.NoReply, marked = true, true
		}
	}
	return marked
}

// waitsForAnswer reports whether a message in tab's queue is only context for now: the person's message to both, that the
// working agent has not answered yet and so does not call the judge. It stays in the queue when the queue is sent.
func waitsForAnswer(p *Pair, tab string, msg Message) bool {
	return msg.From == FromPerson && !callsFor(p, tab, msg)
}

func callsForAnswer(p *Pair, tab string) bool {
	if tab != p.Worker.Tab && !isJudge(p, tab) {
		return false
	}
	for _, id := range p.Pending[tab] {
		if i := messageIndex(p, id); i >= 0 && callsFor(p, tab, p.Messages[i]) {
			return true
		}
	}
	return false
}

// removeIds takes ids out of tab's queue, and the queue with them when it is empty.
func removeIds(p *Pair, tab string, ids []string) {
	left := slices.DeleteFunc(slices.Clone(p.Pending[tab]), func(id string) bool { return slices.Contains(ids, id) })
	if len(left) == 0 {
		delete(p.Pending, tab)
		return
	}
	p.Pending[tab] = left
}

// answeredBy is the message a reply from tab answers: the newest one that was sent to it and called for an answer. A reply
// never quotes a message its author has already answered: when the newest one was, the reply answers nothing (a turn of
// the agent's own), and it does not fall back to an older one, which came in the same batch or was never sent. A judge's
// reply a stop withheld from the working agent was never sent either: it is passed over, so a turn of the working agent's
// own after a no-new-points or settled stop answers nothing, and ends the round.
func answeredBy(p *Pair, tab string) string {
	for i := len(p.Messages) - 1; i >= 0; i-- {
		msg := p.Messages[i]
		if msg.Withheld {
			continue
		}
		if callsFor(p, tab, msg) && slices.Contains(recipients(p, msg), tab) && !slices.Contains(p.Pending[tab], msg.Id) {
			if answeredAlready(p, tab, msg.Id) {
				return ""
			}
			return msg.Id
		}
	}
	return ""
}

// answeredAlready reports whether a message from tab already replies to the message.
func answeredAlready(p *Pair, tab, id string) bool {
	return slices.ContainsFunc(p.Messages, func(m Message) bool { return m.Tab == tab && m.ReplyTo == id })
}

// Watches reports whether a turn end of the tab is the manager's business: it is in a pair that is not ended, it is a
// launched judge whose round ended while it was working and that sleeps at its next turn end, or it asked for a judge.
func (m *Manager) Watches(tab string) bool {
	m.lock()
	defer m.mu.Unlock()
	p, _ := m.pairOf(tab)
	_, asked := m.requests[tab]
	return p != nil || m.sleepOnIdle[tab] || asked
}

// TurnEnded is an agent reporting idle: when a finished round left it to sleep at its turn end, it sleeps; when it is a
// member of a pair, take what it answered, count tokens, run the stop rule and deliver the queues that can go.
func (m *Manager) TurnEnded(ctx context.Context, tab string) {
	m.lock()
	// first, before the early return of a tab in no pair: a resting judge is in none. A judge a new round has taken
	// back keeps awake, and only drops the request.
	sleepNow := m.sleepOnIdle[tab]
	delete(m.sleepOnIdle, tab)
	req, asked := m.takeRequestLocked(tab)
	p, _ := m.pairOf(tab)
	var id string
	var noSession bool
	if p != nil {
		id = p.Id
		noSession = sideOf(p, tab).Session == ""
		sleepNow = false
	}
	m.mu.Unlock()
	if asked {
		// the turn the agent asked in is over: its last line is in the transcript, so the pair the cockpit starts now
		// sees the agent past it
		m.publishRequest(wshrpc.PairJudgeRequestData{WorkerTab: tab, From: req.from})
	}
	if sleepNow {
		m.sleepJudge(ctx, tab)
	}
	if id == "" {
		return
	}
	if noSession {
		m.takeSession(ctx, id, tab)
	}
	m.catchUp(ctx, id, []string{tab}, true, true)
}

// WorkerAsked is an agent raising a question card mid-turn. When it is the working agent of a relaying pair, the reply
// the card follows is taken now, as a turn end would take it, so the judges read it with the card's questions while the
// person still has the card in front of them: the card pre-fills their answers. Its turn has not ended, so a person's
// message to both is not marked as answered with no reply.
func (m *Manager) WorkerAsked(ctx context.Context, tab string) {
	m.lock()
	p, isWorker := m.pairOf(tab)
	var id string
	if p != nil && isWorker && p.State == StateRelaying {
		id = p.Id
	}
	m.mu.Unlock()
	if id != "" {
		m.catchUp(ctx, id, []string{tab}, true, false)
	}
}

// sideOf is the member of the pair at tab: its working agent, or a judge that is not gone. It points into the pair, so
// the lock must be held while it is read or written.
func sideOf(p *Pair, tab string) *Side {
	if p.Worker.Tab == tab {
		return &p.Worker
	}
	for i := range p.Judges {
		if p.Judges[i].Tab == tab && !p.Judges[i].Gone {
			return &p.Judges[i]
		}
	}
	return nil
}

// takeSession gives the side at tab the session id its agent has now, for a side that joined with none (an agent with no
// transcript yet). A read that fails is logged and the next turn end asks again; a side that has an id is never read.
func (m *Manager) takeSession(ctx context.Context, id, tab string) {
	facts, err := m.Link.Agent(ctx, tab)
	if err != nil {
		log.Printf("pair %s: reading the session of %s: %v\n", id, tab, err)
		return
	}
	session := facts.session()
	if session == "" {
		return
	}
	m.change(id, func(p *Pair) bool {
		s := sideOf(p, tab)
		if s == nil || s.Session != "" { // another turn end took it first
			return false
		}
		s.Session = session
		return true
	})
}

// Load reads the pairs now and, for each member the roster knows, takes an answer it gave while wavesrv was down and
// delivers what waits for it. At boot the roster is empty and relaunches agents that report later, so a member that
// reads gone is no news: Load skips it and keeps its queue, and its first idle after the restore goes through
// TurnEnded.
func (m *Manager) Load(ctx context.Context) {
	m.lock()
	ids := make([]string, 0, len(m.pairs))
	for id := range m.pairs {
		ids = append(ids, id)
	}
	m.mu.Unlock()
	sort.Strings(ids)
	for _, id := range ids {
		var known []string
		for _, tab := range m.members(id) {
			state, err := m.Link.State(ctx, tab)
			if err != nil {
				log.Printf("pair %s: the state of %s: %v\n", id, tab, err)
				continue
			}
			if state != LinkGone {
				known = append(known, tab)
			}
		}
		m.catchUp(ctx, id, known, false, false)
	}
}

// catchUp takes the answers of tabs, settles the pair's counts and stop, and delivers every queue that can go. turnEnd
// says the tabs' turns just ended (TurnEnded), as against a catch-up at a start or a load, where an agent may still be
// working on what it was sent.
func (m *Manager) catchUp(ctx context.Context, id string, tabs []string, trustGone, turnEnd bool) {
	tookJudge := false
	for _, tab := range tabs {
		if m.takeAnswer(ctx, id, tab, turnEnd) == FromJudge {
			tookJudge = true
		}
	}
	m.settle(ctx, id, tookJudge)
	m.deliverAll(ctx, id, trustGone)
}

// RoundEndedLine is the system line that says why a pair ended when the person went back to the working agent.
const RoundEndedLine = "Round ended: you went back to the working agent"

// takeAnswer adds the agent's latest answer to the conversation when the pair has not taken it yet, and says whose it
// was (FromWorker, FromJudge, or "" when there was nothing new, or when the working agent's turn ended the round).
//
// While the pair relays, every reply of the working agent is the pair's: recorded and queued for the judges. Once it is
// stopped (whatever the reason, the token cap included) the working agent's reply does not resume it: to go on, the
// person writes in the conversation, presses Resume or Judge again. What the reply is then depends on whether it owes an
// answer:
//   - it answers a message (answeredBy names one: the judge's reply the working agent was already working on when the
//     pair stopped): it is recorded and queued for the judge as any worker message, and the judge reads it once the
//     person resumes. The pair stays stopped.
//   - it answers nothing: the person went back to the working agent (a message in its own Chat or terminal, wsh agents
//     send, Sidecar), and the round ends. The reply is marked seen and saved but neither recorded nor queued, the pair
//     ends with a line that says why, the working agent is told what it may run now that no judge holds its commands,
//     and the launched judges are put to sleep.
//
// At the working agent's turn end (turnEnd) with no new reply, the turn wrote only tool calls: the person's messages to
// both it was sent are marked NoReply (markNoReply), so the judges have them without a worker message to wait for.
func (m *Manager) takeAnswer(ctx context.Context, id, tab string, turnEnd bool) string {
	text, ts, err := m.Link.LastAnswer(ctx, tab)
	if err != nil {
		log.Printf("pair %s: reading the answer of %s: %v\n", id, tab, err)
		return ""
	}
	took := ""
	var ended *roundEnd
	m.change(id, func(p *Pair) bool {
		if strings.TrimSpace(text) == "" || ts <= p.Seen[tab] {
			return turnEnd && tab == p.Worker.Tab && markNoReply(p)
		}
		from := FromJudge
		switch {
		case tab == p.Worker.Tab:
			from = FromWorker
		case !isJudge(p, tab):
			return false
		}
		replyTo := answeredBy(p, tab)
		if from == FromWorker && p.State == StateStopped && replyTo == "" {
			p.Seen[tab] = ts
			ended = m.endRound(p)
			return true
		}
		msg := Message{Id: nextId(p), From: from, Tab: tab, Ts: ts, Raw: text, ReplyTo: replyTo}
		if from == FromWorker {
			msg.Held, p.Held = p.Held, nil // the heavy commands refused since its last message hang on this one
		} else {
			takePick(p, tab, ts, text)
		}
		p.Seen[tab] = ts
		p.Messages = append(p.Messages, msg)
		enqueue(p, msg)
		took = from
		return true
	})
	if ended != nil {
		m.afterRound(ctx, ended)
	}
	return took
}

// settle counts the pair's tokens since its cap started and runs the stop rule. The cap counts the judges' tokens only:
// most of what the working agent spends is work it would do with no judge at all. The working agent's own count is still
// read and stored, for the view to show. The rule reads the judges' replies, so it runs when one was just taken (or no
// judge is left), not on every turn end: after the person resumes a stop the judge's old reply is still the newest, and a
// rule run at the working agent's next turn end would stop it again.
func (m *Manager) settle(ctx context.Context, id string, tookJudge bool) {
	m.lock()
	p := m.pairs[id]
	if p == nil {
		m.mu.Unlock()
		return
	}
	since, tabs := p.CapFromTs, memberTabs(p)
	m.mu.Unlock()

	// a session that cannot be read keeps its last count, so the total never drops for a failed read
	counts := map[string]int64{}
	for _, tab := range tabs {
		n, err := m.Link.Tokens(ctx, tab, since)
		if err != nil {
			log.Printf("pair %s: counting the tokens of %s: %v\n", id, tab, err)
			continue
		}
		counts[tab] = n
	}

	m.change(id, func(p *Pair) bool {
		changed := false
		if p.CapFromTs == since {
			_, changed = setSideTokens(&p.Worker, counts)
			var total int64
			for i := range p.Judges {
				n, c := setSideTokens(&p.Judges[i], counts)
				total += n
				changed = changed || c
			}
			// the first recount of a pair saved before the cap counted judges only moves its saved total onto them
			if p.Tokens != total || !p.JudgeTokens {
				p.Tokens, p.JudgeTokens, changed = total, true, true
			}
		}
		if p.State != StateRelaying {
			return changed
		}
		reason := ""
		if tookJudge || len(liveJudges(p)) == 0 {
			reason = StopVerdict(p)
		}
		if reason == "" && p.Tokens >= p.TokenCap {
			reason = StopTokenCap
		}
		if reason != "" {
			m.stop(p, reason)
			changed = true
		}
		return changed
	})
}

// setSideTokens takes a side's new count when one was read (a gone judge is not read, so it keeps its last) and returns
// the side's count and whether that moved it.
func setSideTokens(s *Side, counts map[string]int64) (n int64, changed bool) {
	if read, ok := counts[s.Tab]; ok && read != s.Tokens {
		s.Tokens, changed = read, true
	}
	return s.Tokens, changed
}

// stop pauses the pair and says why in one system message: the "Paused: …" line as its text, and a snapshot of the moment
// as its Pause (see addPause). The judge replies behind a no-new-points or a settled stop ask nothing of the working
// agent, and delivering them would start a turn that restarts the exchange: they leave its queue. Every other queue is
// kept.
func (m *Manager) stop(p *Pair, reason string) {
	p.State, p.StopReason = StateStopped, reason
	switch reason {
	case StopNoNewPoints:
		m.addPause(p, "Paused: the judge has no new points", reason)
	case StopSettled:
		m.addPause(p, "Paused: both agree", reason)
	case StopTokenCap:
		m.addPause(p, fmt.Sprintf("Paused: judge token cap reached (%.1fM)", float64(p.TokenCap)/1e6), reason)
	case StopJudgesGone:
		m.addPause(p, "Paused: no judge is left", reason)
	case StopPaused:
		m.addPause(p, "Paused: you paused the judge", reason)
	}
	if reason == StopNoNewPoints || reason == StopSettled {
		var behind []string
		for i := newestWorker(p) + 1; i < len(p.Messages); i++ {
			msg := &p.Messages[i]
			if msg.From != FromJudge {
				continue
			}
			behind = append(behind, msg.Id)
			// one still in the queue was never sent: the working agent has not read it, so a turn of its own answers it
			// no more than it answers nothing (answeredBy)
			if slices.Contains(p.Pending[p.Worker.Tab], msg.Id) {
				msg.Withheld = true
			}
		}
		removeIds(p, p.Worker.Tab, behind)
	}
}

// deliverAll tries every member's queue. trustGone says whether a member the link reads gone is marked gone.
func (m *Manager) deliverAll(ctx context.Context, id string, trustGone bool) {
	for _, tab := range m.members(id) {
		m.deliver(ctx, id, tab, trustGone)
	}
}

// deliver sends tab its queue as one prompt when the queue calls for an answer, the pair relays and the agent is at
// rest (idle, or asleep: a send wakes it). It never holds the lock across the link. A failed send is logged and the
// queue stays for the next try.
func (m *Manager) deliver(ctx context.Context, id, tab string, trustGone bool) {
	m.lock()
	p := m.pairs[id]
	if p == nil || p.State != StateRelaying || m.sending[tab] || !callsForAnswer(p, tab) ||
		(tab == p.Worker.Tab && waitsOnJudgeRead(p)) {
		m.mu.Unlock()
		return
	}
	m.sending[tab] = true
	m.mu.Unlock()
	defer func() {
		m.mu.Lock()
		delete(m.sending, tab)
		m.mu.Unlock()
	}()

	state, err := m.Link.State(ctx, tab)
	if err != nil {
		log.Printf("pair %s: the state of %s: %v\n", id, tab, err)
		return
	}
	switch state {
	case LinkIdle, LinkSleeping:
	case LinkGone:
		if trustGone {
			m.memberGone(id, tab)
		}
		return
	default:
		return // working or asking: its turn end delivers
	}

	// a judge that is handed the working agent's reply is shown the question card the agent waits on after it
	var ask *Ask
	if m.judgeOf(id, tab) {
		ask = m.openAsk(ctx, m.workerOf(id))
	}
	prompt, ids, briefed, sentAsk := m.buildPrompt(id, tab, ask)
	if len(ids) == 0 {
		return
	}
	if err := m.Link.Send(ctx, tab, agentmsg.PairEnvelope(prompt)); err != nil {
		log.Printf("pair %s: sending to %s: %v\n", id, tab, err)
		return
	}
	m.change(id, func(p *Pair) bool {
		removeIds(p, tab, ids)
		if briefed {
			p.WorkerBriefed = true
		}
		if sentAsk != nil {
			setAsk(p, sentAsk)
		}
		return true
	})
}

// buildPrompt is tab's queue as one prompt, the ids it holds and whether it opens with the worker brief. It is empty
// when the queue stopped calling for an answer meanwhile. A person's message to both that does not call the judge yet
// stays in the queue, out of the prompt and out of the ids: it goes with the worker's answer to it, so the judge never
// reads it ahead of the answer it is to judge. ask is the question card the working agent waits on, for a judge: a
// prompt that hands the judge a reply of the working agent's adds the card's questions (AskSection) and returns it as
// sentAsk.
func (m *Manager) buildPrompt(id, tab string, ask *Ask) (prompt string, ids []string, briefed bool, sentAsk *Ask) {
	m.lock()
	defer m.mu.Unlock()
	p := m.pairs[id]
	if p == nil || p.State != StateRelaying || !callsForAnswer(p, tab) {
		return "", nil, false, nil
	}
	var items []RelayItem
	for _, mid := range p.Pending[tab] {
		i := messageIndex(p, mid)
		if i >= 0 && waitsForAnswer(p, tab, p.Messages[i]) {
			continue
		}
		ids = append(ids, mid)
		if i >= 0 {
			items = append(items, relayItem(p, p.Messages[i]))
		}
	}
	first := ""
	if tab == p.Worker.Tab && !p.WorkerBriefed {
		var names []string
		for _, j := range liveJudges(p) {
			names = append(names, j.Name)
		}
		first, briefed = WorkerBrief(names), true
		if p.Later {
			first += "\n\n" + OlderReplyNote(firstWorkerTs(p))
		}
	}
	prompt = RelayPrompt(items, first)
	if ask != nil && slices.ContainsFunc(items, func(it RelayItem) bool { return it.From == FromWorker }) {
		prompt += "\n\n" + AskSection(ask)
		sentAsk = ask
	}
	return prompt, ids, briefed, sentAsk
}

// judgeOf reports whether tab is a live judge of the pair id.
func (m *Manager) judgeOf(id, tab string) bool {
	m.lock()
	defer m.mu.Unlock()
	p := m.pairs[id]
	return p != nil && isJudge(p, tab)
}

// workerOf is the working agent's tab of the pair id, "" for no such pair.
func (m *Manager) workerOf(id string) string {
	m.lock()
	defer m.mu.Unlock()
	if p := m.pairs[id]; p != nil {
		return p.Worker.Tab
	}
	return ""
}

// setAsk records the question card a judge was shown. A judge's pick for another card no longer answers anything.
func setAsk(p *Pair, ask *Ask) {
	p.Ask = ask
	if p.AskPick != nil && p.AskPick.AskId != ask.Id {
		p.AskPick = nil
	}
}

// takePick reads the judge at tab's answers to the question card it was shown from its reply raw (ts its time), and
// keeps them as the pair's AskPick. A reply with no arc-answer block leaves an earlier pick as it is.
func takePick(p *Pair, tab string, ts int64, raw string) {
	answers := AskAnswers(raw, p.Ask)
	if len(answers) == 0 {
		return
	}
	name := ""
	if s := sideOf(p, tab); s != nil {
		name = s.Name
	}
	p.AskPick = &wshrpc.PairAskPick{AskId: p.Ask.Id, JudgeTab: tab, JudgeName: name, Ts: ts, Answers: answers}
}

// firstWorkerTs is the time of the working agent's first message in the pair: the reply the judge was started on. 0 when
// there is none.
func firstWorkerTs(p *Pair) int64 {
	if i := slices.IndexFunc(p.Messages, func(m Message) bool { return m.From == FromWorker }); i >= 0 {
		return p.Messages[i].Ts
	}
	return 0
}

func relayItem(p *Pair, msg Message) RelayItem {
	it := RelayItem{From: msg.From, Tab: msg.Tab, Ts: msg.Ts, Text: msg.Raw}
	switch {
	case msg.Tab == p.Worker.Tab:
		it.Name = p.Worker.Name
	case msg.From == FromJudge:
		it.Text = withoutAnswer(msg.Raw)
		for _, j := range p.Judges {
			if j.Tab == msg.Tab {
				it.Name = j.Name
			}
		}
	case msg.From == FromPerson:
		// the receiver has no field for an item or a quote: they go in the text
		if msg.Item > 0 {
			it.Text = fmt.Sprintf("Answer to A%d: %s", msg.Item, msg.Raw)
		}
		if i := messageIndex(p, msg.ReplyTo); i >= 0 {
			shown, _ := shownOf(p.Messages[i])
			it.Text = "> " + firstLine(shown) + "\n" + it.Text
		}
	}
	return it
}

// memberGone marks a member the link reports gone for good: a judge leaves the exchange with a line saying so (and the
// pair stops when it was the last), the working agent's going ends the pair.
func (m *Manager) memberGone(id, tab string) {
	m.change(id, func(p *Pair) bool {
		if tab == p.Worker.Tab {
			p.Worker.Gone, p.State = true, StateEnded
			m.addSystem(p, "The working agent is gone: the pair ended")
			return true
		}
		for i := range p.Judges {
			j := &p.Judges[i]
			if j.Tab != tab || j.Gone {
				continue
			}
			j.Gone = true
			delete(p.Pending, tab)
			m.addSystem(p, fmt.Sprintf("The judge %q is gone", j.Name))
			if p.State == StateRelaying {
				if reason := StopVerdict(p); reason != "" {
					m.stop(p, reason)
				}
			}
			return true
		}
		return false
	})
}
