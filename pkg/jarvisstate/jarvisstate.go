// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package jarvisstate is the work-ledger query engine (Axis 1): deterministic derivations over the
// two lossless legs (wstore runs + sealed evidence, agentsessions scans) plus the derived layers
// (dossiers, attention). The functions here are pure over already-fetched inputs so tests need no
// OS or RPC; fetch.go is the thin wire layer that fetches the legs.
package jarvisstate

import (
	"sort"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/agentsessions"
	"github.com/wavetermdev/waveterm/pkg/conductor"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/jarvisdossier"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// runTerminalStatuses are the statuses a run can end in; everything else is in-flight.
var runTerminalStatuses = map[string]bool{"done": true, "cancelled": true}

// ActiveWork derives the per-project needs-you surface: in-flight runs with status, live sessions
// (Status is "done" only after the transcript finished), attention items (project resolved
// through the run they wait on), and dossier blockers (dossiers carry no project label — they group
// under "").
// workerORefsFor returns the sorted, deduplicated union of a run's phase worker orefs. Runs carry no
// identity for their workers elsewhere on the wire; this is what lets the frontend suppress a live
// agent already represented by its Run.
func workerORefsFor(r *waveobj.Run) []string {
	var all []string
	for _, p := range r.Phases {
		all = append(all, p.WorkerOrefs...)
	}
	return sortedUnique(all)
}

// sortedUnique drops empties and duplicates and sorts; nil when nothing is left, so the wire omits it.
func sortedUnique(orefs []string) []string {
	seen := make(map[string]bool)
	var out []string
	for _, oref := range orefs {
		if oref != "" && !seen[oref] {
			seen[oref] = true
			out = append(out, oref)
		}
	}
	sort.Strings(out)
	return out
}

// isDagWorker reports a run the engine launched for one task of an orchestrator's DAG. Its lead's run
// stands for it in the ledger; listed on its own it reads as a run you started, one per task. A brainstorm
// session's run (builder check, approach judge) has no lead, but is no run you started either.
func isDagWorker(r *waveobj.Run) bool {
	return (r.DagORef != "" && r.Mode != "orchestrator") || jarvis.IsBrainstormSession(r)
}

func ActiveWork(runs []*waveobj.Run, sessions []agentsessions.SessionInfo, attention []wshrpc.AttentionItem, dossiers []jarvisdossier.Dossier) []wshrpc.ActiveWorkItem {
	// a worker's tabs ride on its lead's row, which is what keeps them from surfacing as direct agents
	crewTabs := map[string][]string{}
	for _, r := range runs {
		if isDagWorker(r) {
			crewTabs[r.DagORef] = append(crewTabs[r.DagORef], workerORefsFor(r)...)
		}
	}
	var out []wshrpc.ActiveWorkItem
	for _, r := range runs {
		if runTerminalStatuses[r.Status] || isDagWorker(r) {
			continue
		}
		tabs := workerORefsFor(r)
		if r.DagORef != "" && len(crewTabs[r.DagORef]) > 0 {
			tabs = sortedUnique(append(tabs, crewTabs[r.DagORef]...))
		}
		statusTs := r.StatusTs
		if statusTs == 0 {
			statusTs = r.CreatedTs
		}
		out = append(out, wshrpc.ActiveWorkItem{
			Project: r.ProjectPath, Kind: "run", Title: r.Goal,
			Detail: "status: " + r.Status, Ts: r.CreatedTs, NavTarget: "run:" + r.OID,
			WorkerORefs: tabs, Mode: r.Mode, StatusTs: statusTs,
		})
	}
	runByID := make(map[string]*waveobj.Run, len(runs))
	for _, r := range runs {
		runByID[r.OID] = r
	}
	for _, a := range attention {
		proj := ""
		if r, ok := runByID[a.RunId]; ok {
			proj = r.ProjectPath
		}
		out = append(out, wshrpc.ActiveWorkItem{
			Project: proj, Kind: "attention", Title: a.Source,
			Detail: a.Action + ": " + a.Text, Ts: a.WaitingSince, NavTarget: "run:" + a.RunId,
		})
	}
	for _, s := range sessions {
		if s.Status == "done" {
			continue
		}
		title := s.Task
		if title == "" {
			title = s.ID
		}
		out = append(out, wshrpc.ActiveWorkItem{
			Project: s.ProjectPath, Kind: "session", Title: title,
			Detail: s.Runtime + " " + s.Model, Ts: s.LastActiveTs,
		})
	}
	for _, d := range dossiers {
		if len(d.Blockers) == 0 {
			continue
		}
		out = append(out, wshrpc.ActiveWorkItem{
			Kind: "blocker", Title: d.Objective, Detail: joinBlockers(d.Blockers),
			Ts: d.Updated, NavTarget: "task:" + d.ID,
		})
	}
	return out
}

func joinBlockers(bs []string) string {
	out := ""
	for i, b := range bs {
		if i > 0 {
			out += ", "
		}
		out += b
	}
	return out
}

// Shipped returns the completed, evidence-sealed runs within the window, newest first.
// windowStartMs 0 means unbounded. A done run without sealed evidence is not "shipped" — the seal
// is the lossless record and its absence means the run's outcome is not trustworthy.
func Shipped(runs []*waveobj.Run, windowStartMs int64) []wshrpc.ShippedItem {
	var out []wshrpc.ShippedItem
	for _, r := range runs {
		if r.Status != "done" || r.Evidence == nil || isDagWorker(r) {
			continue
		}
		if windowStartMs > 0 && r.CompletedTs < windowStartMs {
			continue
		}
		item := wshrpc.ShippedItem{
			Project: r.ProjectPath, RunOID: r.OID, Goal: r.Goal, Summary: r.Evidence.Summary,
			Files: r.Evidence.Files, Verifs: r.Evidence.Verifs, CompletedTs: r.CompletedTs,
			HasReport: strings.TrimSpace(r.Report) != "", Mode: r.Mode,
		}
		if r.EffortRef != nil {
			item.EffortOID, item.ChunkLabel = r.EffortRef.EffortOID, r.EffortRef.ChunkLabel
		}
		out = append(out, item)
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].CompletedTs > out[j].CompletedTs })
	return out
}

// Ended returns the runs that ended without shipping within the window, newest first. No run status is
// "failed", so that is a cancelled run; DAG workers and brainstorm sessions stay out, as in ActiveWork.
// windowStartMs 0 means unbounded.
func Ended(runs []*waveobj.Run, windowStartMs int64) []wshrpc.EndedItem {
	var out []wshrpc.EndedItem
	for _, r := range runs {
		if r.Status != jarvis.RunStatus_Cancelled || isDagWorker(r) {
			continue
		}
		ts := endedTs(r)
		if windowStartMs > 0 && ts < windowStartMs {
			continue
		}
		out = append(out, wshrpc.EndedItem{
			Project: r.ProjectPath, RunOID: r.OID, Goal: r.Goal, Status: r.Status, Mode: r.Mode, CompletedTs: ts,
		})
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].CompletedTs > out[j].CompletedTs })
	return out
}

// endedTs is when a cancelled run ended: its CancelledTs, or for a run cancelled before that field was
// recorded, the last time one of its phases started or finished, else its creation.
func endedTs(r *waveobj.Run) int64 {
	if r.CancelledTs > 0 {
		return r.CancelledTs
	}
	ts := r.CreatedTs
	for _, p := range r.Phases {
		ts = max(ts, p.StartedTs, p.DoneTs)
	}
	return ts
}

// DecisionEntry is one vault decision's ledger-relevant projection (a pure input; the fetch layer
// loads it from the decisions collection).
type DecisionEntry struct {
	ID        string
	Summary   string
	CreatedTs int64
}

// Timeline merges run, session, decision, and dossier events into one timestamp-descending stream,
// optionally windowed (windowStartMs 0 = unbounded). Status changes are not event-logged anywhere,
// so a dossier's current status is reported on its UpdatedTs event — the honest shape of the data.
func Timeline(runs []*waveobj.Run, sessions []agentsessions.SessionInfo, decisions []DecisionEntry, dossiers []jarvisdossier.Dossier, efforts []*waveobj.Effort, windowStartMs int64) []wshrpc.TimelineEvent {
	var evs []wshrpc.TimelineEvent
	add := func(ev wshrpc.TimelineEvent) {
		if windowStartMs > 0 && ev.Ts < windowStartMs {
			return
		}
		evs = append(evs, ev)
	}
	for _, r := range runs {
		if isDagWorker(r) {
			continue
		}
		effortOID := ""
		if r.EffortRef != nil {
			effortOID = r.EffortRef.EffortOID
		}
		add(wshrpc.TimelineEvent{Ts: r.CreatedTs, Kind: "run-created", Project: r.ProjectPath, Title: r.Goal, Detail: "status: " + r.Status, NavTarget: "run:" + r.OID, EffortOID: effortOID})
		if r.CompletedTs > 0 {
			detail := ""
			if r.Evidence != nil {
				detail = r.Evidence.Summary
			}
			add(wshrpc.TimelineEvent{Ts: r.CompletedTs, Kind: "run-done", Project: r.ProjectPath, Title: r.Goal, Detail: detail, NavTarget: "run:" + r.OID, EffortOID: effortOID})
		}
	}
	for _, s := range sessions {
		add(wshrpc.TimelineEvent{Ts: s.StartedTs, Kind: "session", Project: s.ProjectPath, Title: s.Task, Detail: s.Runtime + " " + s.Model})
	}
	for _, d := range decisions {
		add(wshrpc.TimelineEvent{Ts: d.CreatedTs, Kind: "decision", Title: d.Summary})
	}
	runOIDs := make(map[string]bool, len(runs))
	for _, r := range runs {
		runOIDs[r.OID] = true
	}
	for _, d := range dossiers {
		if shadowsRun(d, runOIDs) {
			continue
		}
		add(wshrpc.TimelineEvent{Ts: d.Updated, Kind: "dossier", Title: d.Objective, Detail: "status: " + d.Status, NavTarget: "task:" + d.ID})
	}
	for _, e := range efforts {
		if e.Status == "archived" {
			continue
		}
		for _, ev := range e.Events {
			detail := ev.Text
			if ev.Label != "" {
				detail = ev.Label + " · " + detail
			}
			add(wshrpc.TimelineEvent{Ts: ev.Ts, Kind: ev.Kind, Project: e.Project, Title: e.Title, Detail: detail, NavTarget: "effort:" + e.OID})
		}
	}
	sort.SliceStable(evs, func(i, j int) bool { return evs[i].Ts > evs[j].Ts })
	return evs
}

// shadowsRun reports a record captured for a run (jarviscapture refs it as "run-<oid>"): its status
// follows the run's, so its update event repeats the run's own started and done events.
func shadowsRun(d jarvisdossier.Dossier, runOIDs map[string]bool) bool {
	for _, ref := range d.Refs {
		if oid, ok := strings.CutPrefix(ref, "run-"); ok && runOIDs[oid] {
			return true
		}
	}
	return false
}

// Delta is the bring-up answer: everything new since sinceMs (Timeline windowed) plus attention
// items raised inside the window — the one leg Timeline does not see.
func Delta(sinceMs int64, runs []*waveobj.Run, sessions []agentsessions.SessionInfo, decisions []DecisionEntry, attention []wshrpc.AttentionItem, dossiers []jarvisdossier.Dossier, efforts []*waveobj.Effort) []wshrpc.TimelineEvent {
	evs := Timeline(runs, sessions, decisions, dossiers, efforts, sinceMs)
	runByID := make(map[string]string, len(runs))
	for _, r := range runs {
		runByID[r.OID] = r.ProjectPath
	}
	for _, a := range attention {
		if a.WaitingSince < sinceMs {
			continue
		}
		evs = append(evs, wshrpc.TimelineEvent{
			Ts: a.WaitingSince, Kind: "attention", Project: runByID[a.RunId],
			Title: a.Source, Detail: a.Action + ": " + a.Text, NavTarget: "run:" + a.RunId,
		})
	}
	sort.SliceStable(evs, func(i, j int) bool { return evs[i].Ts > evs[j].Ts })
	return evs
}

// LaterNoteMaxRunes caps the first note an EffortLaterItem carries: the passage Ask agent quotes, in every ledger snapshot.
const LaterNoteMaxRunes = 1000

// EffortSummaryOf projects one effort into its ledger shape (no trails; the detail RPC serves those).
//
// A later chunk (EffortChunk.Later) is not the initiative's work, so it is in none of Chunks, Done, Total or ActiveChunk
// and its notes are no LastNote candidates: every reader of the summary follows that without learning of the mark, and
// an initiative whose only chunks are later keeps an idea's shape. The open ones are in Later instead.
func EffortSummaryOf(e *waveobj.Effort) wshrpc.EffortSummary {
	s := wshrpc.EffortSummary{
		ORef: "effort:" + e.OID, Title: e.Title, Project: e.Project, Ticket: e.Ticket,
		Status: e.Status, ParentOID: e.ParentOID, UpdatedTs: e.UpdatedTs, PinnedTs: e.PinnedTs,
	}
	for _, c := range e.Chunks {
		if c.Later {
			if item, ok := laterItemOf(e, c); ok {
				s.Later = append(s.Later, item)
			}
			continue
		}
		cs := wshrpc.EffortChunkSummary{
			Label: c.Label, Status: c.Status, Stage: c.Stage, Owner: c.Owner, Priority: c.Priority, WorkRefs: c.WorkRefs,
			Design: c.Design.Clone(),
		}
		if c.Status == "blocked" {
			cs.Blocked = blockedOf(c)
		}
		s.Chunks = append(s.Chunks, cs)
		if c.Status == "done" {
			s.Done++
		}
		// a proposed chunk is the agent's suggestion until accepted: not part of the work yet
		if c.Status != "proposed" {
			s.Total++
		}
	}
	// the chunk the order of work names first: the active chunk, else the highest-ranked pending one, else the
	// highest-ranked blocked or deferred one (the same rule advance opens by). s.Chunks holds no later chunk, so none
	// can be picked.
	if next := waveobj.NextChunkIndex(len(s.Chunks), func(i int) (string, string) {
		return s.Chunks[i].Status, s.Chunks[i].Priority
	}); next >= 0 {
		s.ActiveChunk = s.Chunks[next].Label
	}
	s.LastNote = lastNoteOf(e)
	s.Conductor = conductorSummaryOf(e)
	return s
}

// conductorSummaryOf is what the row's word and the band read of an initiative's conductor: nil when it has none. Phase
// is conductor.Phase's word. ChunkTotal is the check-in's count (conductor.ChunkTotal), not the summary's Total, which
// also counts skipped chunks. Note is the newest chunk note the conductor's own session ("agent:<tab>") wrote, cut to its
// first line as every summary's note is; a later chunk's note is no candidate, as it is none for LastNote.
func conductorSummaryOf(e *waveobj.Effort) *wshrpc.EffortConductorSummary {
	c := e.Conductor
	if c == nil {
		return nil
	}
	out := &wshrpc.EffortConductorSummary{
		Phase:      conductor.Phase(c),
		Landing:    c.Landing,
		Tab:        c.Tab,
		ChunkTotal: len(conductor.ChunkTotal(e.Chunks)),
		Baseline:   c.Baseline,
		Branch:     c.Branch,
		BaseBranch: c.BaseBranch,
		SyncedTs:   c.SyncedTs,
		MergeHold:  c.MergeHold,
	}
	if c.Tab != "" {
		session := "agent:" + c.Tab
		var newest *waveobj.EffortNote
		for _, ch := range e.Chunks {
			if ch.Later {
				continue
			}
			for i := range ch.Notes {
				if ch.Notes[i].Session == session && (newest == nil || ch.Notes[i].Ts > newest.Ts) {
					newest = &ch.Notes[i]
				}
			}
		}
		if newest != nil {
			out.Note = noteLine(newest.Text)
		}
	}
	return out
}

// laterItemOf is a later chunk as the Later section draws it, and whether it is still open there: a chunk that is
// pending, active or blocked. Done, skipped and deferred leave the section, as does a proposed chunk, which is a
// suggestion not yet accepted. Since is the chunk's first note, else its (latest) chunk-added event, else its
// UpdatedTs; Note, Session and Conversation come from the first note. Design and WorkRefs come from the chunk: a later
// item that holds a design is where New run is offered, unless a run holds it already.
func laterItemOf(e *waveobj.Effort, c waveobj.EffortChunk) (wshrpc.EffortLaterItem, bool) {
	if c.Status != "pending" && c.Status != "active" && c.Status != "blocked" {
		return wshrpc.EffortLaterItem{}, false
	}
	item := wshrpc.EffortLaterItem{Label: c.Label, Status: c.Status, Due: c.Due, Design: c.Design.Clone()}
	// the refs are copied, so a reader of the summary changing them leaves the chunk alone
	if len(c.WorkRefs) > 0 {
		item.WorkRefs = append([]waveobj.ChunkWorkRef(nil), c.WorkRefs...)
	}
	var since int64
	if len(c.Notes) > 0 {
		first := c.Notes[0]
		since = first.Ts
		item.Note = first.Text
		if r := []rune(item.Note); len(r) > LaterNoteMaxRunes {
			item.Note = string(r[:LaterNoteMaxRunes])
		}
		item.Session, item.Conversation = first.Session, first.Conversation
	}
	if since <= 0 {
		for _, ev := range e.Events {
			if ev.Kind == "chunk-added" && ev.Label == c.Label && ev.Ts > since {
				since = ev.Ts
			}
		}
	}
	if since <= 0 {
		since = c.UpdatedTs
	}
	item.Since = since
	return item, true
}

// LastNoteMaxChars caps the newest note a summary carries. Agent notes run to several paragraphs, and every
// summary ships in every ledger snapshot; the Brief shows one truncated line of it.
const LastNoteMaxChars = 240

func lastNoteOf(e *waveobj.Effort) *wshrpc.EffortLastNote {
	var newest *waveobj.EffortNote
	chunk := ""
	consider := func(notes []waveobj.EffortNote, label string) {
		for i := range notes {
			if newest == nil || notes[i].Ts > newest.Ts {
				newest = &notes[i]
				chunk = label
			}
		}
	}
	consider(e.Notes, "")
	for _, c := range e.Chunks {
		if c.Later {
			continue // a saved passage is not where the initiative was left
		}
		consider(c.Notes, c.Label)
	}
	if newest == nil {
		return nil
	}
	return &wshrpc.EffortLastNote{
		Ts: newest.Ts, Text: noteLine(newest.Text), Chunk: chunk, Author: newest.Author, Session: newest.Session,
	}
}

// noteLine cuts a note to its first line, capped: the shape every summary carries
func noteLine(text string) string {
	line, _, _ := strings.Cut(strings.TrimSpace(text), "\n")
	if r := []rune(line); len(r) > LastNoteMaxChars {
		line = string(r[:LastNoteMaxChars])
	}
	return strings.TrimSpace(line)
}

// blockedStatusNote is the prefix setChunkStatus writes on the note that blocks a chunk
// (pkg/jarvis/effortops.go): "marked blocked · <what it needs>"
const blockedStatusNote = "marked blocked"

// blockedOf reads a blocked chunk's trail: when it was marked blocked and what it needs (the note given
// with the status), plus the newest note when one came after, which is often the one saying the blocker
// cleared. A chunk blocked before the trail recorded statuses has no marking note and reports neither.
func blockedOf(c waveobj.EffortChunk) *wshrpc.EffortChunkBlocked {
	var mark, newest *waveobj.EffortNote
	for i := range c.Notes {
		n := &c.Notes[i]
		if strings.HasPrefix(n.Text, blockedStatusNote) && (mark == nil || n.Ts >= mark.Ts) {
			mark = n
		}
		if newest == nil || n.Ts >= newest.Ts {
			newest = n
		}
	}
	b := &wshrpc.EffortChunkBlocked{}
	if mark != nil {
		b.Since = mark.Ts
		b.Needs = noteLine(strings.TrimPrefix(strings.TrimPrefix(mark.Text, blockedStatusNote), " · "))
	}
	if newest != nil && newest != mark {
		b.Latest = &wshrpc.EffortLastNote{Ts: newest.Ts, Text: noteLine(newest.Text), Chunk: c.Label, Author: newest.Author}
	}
	return b
}

// EffortSummaryOn is EffortSummaryOf as the machine `self` shows it: with the name of the other machine the initiative
// runs on. Every list of initiatives the cockpit reads is built with it (the Brief's through FetchWorkState, the rest
// through EffortListCommand), so the two cannot differ.
func EffortSummaryOn(e *waveobj.Effort, self jarvis.ThisMachine) wshrpc.EffortSummary {
	s := EffortSummaryOf(e)
	s.Elsewhere = jarvis.ElsewhereOf(e, self)
	return s
}

// Efforts projects the non-archived efforts, newest-updated first (input already sorted).
func Efforts(es []*waveobj.Effort, self jarvis.ThisMachine) []wshrpc.EffortSummary {
	var out []wshrpc.EffortSummary
	for _, e := range es {
		if e.Status == "archived" {
			continue
		}
		out = append(out, EffortSummaryOn(e, self))
	}
	return out
}
