// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure: assemble the cockpit-wide "needs you" list — review gates, Gatekeeper escalations and blocked
// workers, in that order, oldest first within each kind. This is the single definition; the frontend
// derivations it replaces (railneeds.ts / channelneeds.ts) were deleted, because a snapshot of every
// channel's runs is not live and could never see a gate outside the active channel.

package jarvis

import (
	"context"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"log"
	"runtime"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentask"
	"github.com/wavetermdev/waveterm/pkg/agentworker"
	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/blockcontroller"
	"github.com/wavetermdev/waveterm/pkg/cleanslate"
	"github.com/wavetermdev/waveterm/pkg/council"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/learn"
	"github.com/wavetermdev/waveterm/pkg/machineid"
	"github.com/wavetermdev/waveterm/pkg/runqueue"
	"github.com/wavetermdev/waveterm/pkg/sessionideas"
	"github.com/wavetermdev/waveterm/pkg/util/shellutil"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// controllerStatusFn reads a block's live controller status (nil when no controller exists). A var for tests.
var controllerStatusFn = blockcontroller.GetBlockControllerRuntimeStatus

const (
	AttentionEscalation = "escalation"
	AttentionAsk        = "ask"
	// dag items: statuses mirror orchestrate.DagStatus_* but are spelled here because jarvis is the
	// engine's client (orchestrate imports jarvis for run status — importing it back would cycle).
	AttentionDagGate    = "dag-gate"
	AttentionDagBlocked = "dag-blocked"
	// run outcome items: a finished run's branch that could not be merged back, and a finished run whose result
	// was not fully verified, which the human acknowledges once read.
	AttentionRunLandHeld   = "run-land-held"
	AttentionRunUnverified = "run-unverified"
	// a queued start (pkg/runqueue) the engine could not make: it names no channel or run, only the queue entry
	AttentionRunQueueBlocked = "run-queue-blocked"
	// a chunk whose due date has come, still open: it names no channel, so it addresses the
	// initiative through ORef and the chunk through ChunkLabel.
	AttentionChunkDue = "chunk-due"
	// a plan an agent proposed: one item per initiative in play with proposed chunks, waiting since the oldest
	AttentionPlanReview = "plan-review"
	// a correction the user made in two sessions, proposed as a line for a skill or a Claude memory: it names
	// the proposal through LearnID, which the card's Accept, Edit and Dismiss decide.
	AttentionLearnProposal = "learn-proposal"
	// a council paused after step 1 for the person's cuts and questions: it names no channel either, so it
	// addresses the council through ORef (council:<id>) and opens on its Discussion, where Continue is pressed
	AttentionCouncil = "council"
	// the footer's bug button's reports (pkg/bugreport): one row for all of them, in three forms the frontend tells apart
	// without a wire field, by ORef agent: (open the agent that holds them), else by an empty ProjectPath (pick the
	// repo), else process (start the agent)
	AttentionBugReports = "bug-reports"
	// the ideas a scan found in the person's sessions (pkg/sessionideas), after 7 days with nothing opened: one row for all of
	// them, which opens the Brief's From your sessions region and offers Next week
	AttentionSessionIdeas = "session-ideas"
	// a Clean Slate in force (pkg/cleanslate): what it stopped waits on one Resume. One row, kept until the Resume ends
	// it; it opens the report (ORef cleanslate) and its button resumes
	AttentionCleanSlate = "clean-slate"
	// an agent worker's answer whose parent ended before it was read (pkg/agentworker): one row per worker, derived from
	// the marks on its block, so it survives a restart. Its row opens the worker's tab (ORef tab:<id>); the one in-place
	// act is Acknowledge, which clears the marks.
	AttentionWorkerOrphan = "worker-orphan"
)

// mirrors orchestrate.TaskState_*, spelled here for the same reason as the dag statuses above.
const (
	taskStateDone          = "done"
	taskStateSkipped       = "skipped"
	taskStateFailed        = "failed"
	taskStatePending       = "pending"
	taskStateReviewFailed  = "review-failed"
	maxConsecutiveFailures = 3 // mirrors orchestrate.MaxConsecutiveFailures
)

// AttentionChannel is one channel's contribution: its identity plus the rows the builder reads.
type AttentionChannel struct {
	OID      string
	Name     string
	Runs     []*waveobj.Run
	Messages []*waveobj.ChannelMessage
}

// AttentionInput is everything BuildAttention needs, already fetched. The three ask maps are all keyed
// by the ask's BLOCK oref (the pending-ask registry's key), and are produced by GatherAttention:
//   - AskChannel:    block oref -> owning channel oid ("" or missing = a standalone agent)
//   - AskWorker:     block oref -> worker display name
//   - AskWorkerORef: block oref -> the worker's TAB oref, used to find its owning run phase
type AttentionInput struct {
	Channels      []AttentionChannel
	PendingAsks   map[string]agentask.PendingAsk
	AskChannel    map[string]string
	AskWorker     map[string]string
	AskWorkerORef map[string]string
	Dags          []*waveobj.TaskGroup // engine-owned task DAGs (awaiting-review/blocked surface items)
	// Efforts are every initiative, for their due chunks; Today is the local date to hold their Due
	// against (DueLayout). Passed in, not read off the clock, so the builder stays pure.
	Efforts []*waveobj.Effort
	Today   string
	// Queue is the run queue's entries, in queue order; only the blocked ones make an item.
	Queue []wshrpc.RunQueueEntry
	// Learn are the pending learned-addition proposals, oldest first as learn.Store.Pending returns them.
	Learn []learn.Proposal
	// Councils are every council; only the ones awaiting the person make an item.
	Councils []*council.Council
	// BugReports is what GatherBugReports read: the reports that wait or are held by an agent, and arcterm's repo. Nil
	// (not read) and all-zero both make no row. BugReportsSince is when that wait began, unix ms.
	BugReports      *wshrpc.BugReportStatus
	BugReportsSince int64
	// SessionIdeas is the ideas store as Load read it (nil: not read, no row); NowMs is the clock its 7 days are held
	// against and an initiative's review card reads its age by, unix ms. Passed in, not read off the clock, so the
	// builder stays pure.
	SessionIdeas *wshrpc.SessionIdeasData
	NowMs        int64
	// CleanSlate is the Clean Slate in force, nil when none is (or it could not be read)
	CleanSlate *wshrpc.CleanSlateData
	// OrphanWorkers are the workers whose parent ended before their answer was read, as gatherOrphanWorkers read their
	// blocks' marks; each makes an item.
	OrphanWorkers []OrphanWorker
	// Machine is this machine, which the initiatives' items are held against (markElsewhere).
	Machine ThisMachine
}

// OrphanWorker is one worker whose agent block carries agent:orphants: TabId its tab, Name what the cockpit calls it
// (its session label, else the tab's name), Line the first line of its answer ("" when none was read), Since when it
// became an orphan, unix ms, and ProjectPath the main checkout of the folder it works in ("" when its block names none),
// which scopes its item under a project filter once its tab has left the roster.
type OrphanWorker struct {
	TabId       string
	Name        string
	Line        string
	Since       int64
	ProjectPath string
}

// runForWorker finds the run whose phases claim this worker tab oref.
func runForWorker(runs []*waveobj.Run, workerORef string) *waveobj.Run {
	if workerORef == "" {
		return nil
	}
	for _, r := range runs {
		for _, p := range r.Phases {
			if slices.Contains(p.WorkerOrefs, workerORef) {
				return r
			}
		}
	}
	return nil
}

func runID(run *waveobj.Run) string {
	if run == nil {
		return ""
	}
	return run.ID
}

// findRun locates a run by id across every channel in the input: a dag names its owning run id but not
// which channel holds the row for it.
func findRun(channels []AttentionChannel, id string) *waveobj.Run {
	if id == "" {
		return nil
	}
	for _, ch := range channels {
		for _, r := range ch.Runs {
			if r.ID == id {
				return r
			}
		}
	}
	return nil
}

// attribution is the initiative a waiting thing belongs to, read off the owning run's EffortRef. Both
// halves or neither: a chunk label with no effort oid names something the Brief cannot resolve, and the
// oid is what the frontend joins the title from, so the pair travels together.
func attribution(run *waveobj.Run) (effortOID string, chunkLabel string) {
	if run == nil || run.EffortRef == nil || run.EffortRef.EffortOID == "" {
		return "", ""
	}
	return run.EffortRef.EffortOID, run.EffortRef.ChunkLabel
}

// doneTasks counts the group's finished tasks. Skipped counts as finished — the human decided it, and a
// denominator that kept counting it would report the group as less complete than it is.
func doneTasks(g *waveobj.TaskGroup) int {
	n := 0
	for _, t := range g.Tasks {
		if t.State == taskStateDone || t.State == taskStateSkipped {
			n++
		}
	}
	return n
}

// firstLine is the first line of a multi-line message, for a row that carries one short sentence.
func firstLine(s string) string {
	line, _, _ := strings.Cut(s, "\n")
	return line
}

// attentionSourceMaxLen bounds a row's source line. A run's goal can be kilobytes; the row's text is the
// question that needs deciding, and a whole goal in front of it pushes it out of view.
const attentionSourceMaxLen = 80

// goalHeadline is the first line of a goal, cut to attentionSourceMaxLen runes, for a row that names its run.
func goalHeadline(goal string) string {
	line := strings.TrimSpace(firstLine(strings.TrimSpace(goal)))
	if r := []rune(line); len(r) > attentionSourceMaxLen {
		return string(r[:attentionSourceMaxLen-1]) + "…"
	}
	return line
}

// blockedTask is the task a blocked group is stopped on, and whether retrying it is the action: a failed
// review is judged, and a merge git refused or a failed Verify is resolved by hand, so only a failed task
// is retryable.
func blockedTask(g *waveobj.TaskGroup) (string, bool) {
	for _, t := range g.Tasks {
		if t.State == taskStateReviewFailed {
			return t.ID, false
		}
	}
	for _, t := range g.Tasks {
		if t.State == "blocked-merge" || t.State == "verify-failed" {
			return t.ID, false
		}
	}
	for _, t := range g.Tasks {
		if t.State == "failed" {
			return t.ID, true
		}
	}
	return "", false
}

// fixTree names where a blocked merge is fixed: the owner's landing tree, which is not where a human
// looks by default, or else the checkout.
func fixTree(owner *waveobj.Run) string {
	if owner != nil && owner.LandPath != "" {
		return owner.LandPath
	}
	return "the project checkout"
}

// dagBlockedReason says what holds a blocked dag, in the order the engine's digest (buildNext) ranks the
// human's actions: a failed review, a merge, a failed Verify, then failed tasks. At the failure limit the
// count wins over a failed task, because it explains why dispatch stopped. Anything else names each task
// that is not finished or waiting, since the count read "0 consecutive failures" for a state it did not
// cover.
func dagBlockedReason(g *waveobj.TaskGroup, owner *waveobj.Run) (text, why string) {
	done := fmt.Sprintf("%d of %d tasks done.", doneTasks(g), len(g.Tasks))
	name := func(t waveobj.TaskNode) string {
		if t.Label != "" {
			return t.Label
		}
		return t.ID
	}
	for _, t := range g.Tasks {
		if t.State != taskStateReviewFailed {
			continue
		}
		text = fmt.Sprintf("Review of %s failed", name(t))
		if note := firstLine(t.ReviewNote); note != "" {
			text += ": " + note
		}
		return text, fmt.Sprintf("%s The lead was woken to judge it: approve it as it is with `wsh jarvis dag approve %s`, send it back with `wsh jarvis dag sendback %s \"<guidance>\"`, or retry or skip it.", done, t.ID, t.ID)
	}
	for _, t := range g.Tasks {
		if t.State != "blocked-merge" {
			continue
		}
		if t.MergeError != "" {
			return fmt.Sprintf("Merge of %s was refused: %s", name(t), firstLine(t.MergeError)),
				fmt.Sprintf("%s Clear what git refused over, then retry with `wsh jarvis dag merge %s --continue`.", done, t.ID)
		}
		return fmt.Sprintf("Merge of %s is blocked by a conflict and needs resolving.", name(t)),
			fmt.Sprintf("%s Resolve the conflict in %s, `git add` it without committing, then run `wsh jarvis dag merge %s --continue`, which commits the squash.", done, fixTree(owner), t.ID)
	}
	for _, t := range g.Tasks {
		if t.State == "verify-failed" {
			return fmt.Sprintf("Verify failed after %s merged.", name(t)),
				fmt.Sprintf("%s Commit a fix in %s, then re-run Verify with `wsh jarvis dag merge %s --continue`.", done, fixTree(owner), t.ID)
		}
	}
	// mirrors orchestrate.FinalState_Failed; the lead gets the whole detail in its wake
	if g.Final != nil && g.Final.State == "failed" && g.Final.Killed {
		return "A step of the final stage was killed before it finished: " + strings.TrimSuffix(firstLine(g.Final.Detail), ":"),
			fmt.Sprintf("%s It judged nothing, so no fix round follows: rerun the stage with `wsh runs rerun-final %s` once whatever killed it is gone.", done, g.RunID)
	}
	if g.Final != nil && g.Final.State == "failed" {
		return "The final stage failed on the merged result: " + strings.TrimSuffix(firstLine(g.Final.Detail), ":"),
			done + " The lead fixes it in a fix round (`wsh jarvis dag submit --round`); after the last round the call is yours."
	}
	if g.Failures >= maxConsecutiveFailures {
		return fmt.Sprintf("%d consecutive failures — decide retry/skip.", g.Failures),
			done + " The group stays stopped until you retry or skip."
	}
	for _, t := range g.Tasks {
		if t.State != "failed" {
			continue
		}
		text = name(t) + " failed"
		if t.LastFailureKind != "" {
			text += ": " + t.LastFailureKind
		}
		return text, fmt.Sprintf("%s Retry it with `wsh jarvis dag retry %s`, skip it, or escalate it to another model.", done, t.ID)
	}
	var held []string
	for _, t := range g.Tasks {
		if t.State != taskStateDone && t.State != taskStateSkipped && t.State != taskStatePending {
			held = append(held, fmt.Sprintf("%s is %s", name(t), t.State))
		}
	}
	text = "The group is blocked."
	if len(held) > 0 {
		text = "The group is blocked: " + strings.Join(held, ", ")
	}
	return text, done + " `wsh jarvis dag status` lists each task's actions."
}

func BuildAttention(in AttentionInput) []wshrpc.AttentionItem {
	var gates, escalations, asks, unverified []wshrpc.AttentionItem
	// ask orefs already represented by an escalation card — one waiting thing, one item.
	escalated := map[string]bool{}

	for _, ch := range in.Channels {
		for _, run := range ch.Runs {
			if IsBrainstormSession(run) {
				continue
			}
			if it, ok := landHeldItem(ch, run, in.Dags); ok {
				gates = append(gates, it)
			}
			if it, ok := unverifiedItem(ch, run); ok {
				unverified = append(unverified, it)
			}
		}

		for _, m := range ch.Messages {
			if m.Kind != "jarvis-escalation" || m.Data == "" {
				continue
			}
			var card JarvisCardData
			if err := json.Unmarshal([]byte(m.Data), &card); err != nil || card.AskORef == "" {
				continue
			}
			// The registry is authoritative: an escalation whose ask was answered (by Jarvis or the
			// human) had its registry entry claimed and dropped, so it is no longer waiting. The ask id
			// matters because the agent's next ask takes the same oref, and would revive this card.
			if p, pending := in.PendingAsks[card.AskORef]; !pending || p.AskId != card.AskId {
				continue
			}
			escalated[card.AskORef] = true
			name := in.AskWorker[card.AskORef]
			if name == "" {
				name = "worker"
			}
			workerRun := runForWorker(ch.Runs, card.WorkerORef)
			escEffort, escChunk := attribution(workerRun)
			escalations = append(escalations, wshrpc.AttentionItem{
				Kind:         AttentionEscalation,
				Key:          "esc:" + m.ID,
				ChannelId:    ch.OID,
				ChannelName:  ch.Name,
				RunId:        runID(workerRun),
				Source:       name,
				Text:         card.Question,
				Action:       "Decide",
				AskORef:      card.AskORef,
				WaitingSince: m.Ts,
				EffortOID:    escEffort,
				ChunkLabel:   escChunk,
				Why:          fmt.Sprintf("Jarvis escalated this instead of answering it; %s is paused until it is decided.", name),
			})
		}
	}

	for _, g := range in.Dags {
		owner := findRun(in.Channels, g.RunID)
		// a run's end settles its blocked dag (orchestrate.endedRunSettles), but on the tick its completion pokes,
		// which lands after the run's own update: until then the dag is not the human's
		if owner != nil && (owner.Status == RunStatus_Done || owner.Status == RunStatus_Cancelled) {
			continue
		}
		// statuses mirror orchestrate.DagStatus_AwaitingReview / DagStatus_Blocked (see AttentionDagGate).
		switch g.Status {
		case "awaiting-review":
			gates = append(gates, dagGateItems(in, g)...)
		case "blocked":
			blockedEffort, blockedChunk := attribution(owner)
			text, why := dagBlockedReason(g, owner)
			taskID, retry := blockedTask(g)
			gates = append(gates, wshrpc.AttentionItem{
				Kind:         AttentionDagBlocked,
				Key:          "dag-blocked:" + g.ID,
				TaskId:       taskID,
				Retry:        retry,
				ChannelId:    g.ChannelId,
				ChannelName:  channelNameFor(in.Channels, g.ChannelId),
				RunId:        g.RunID,
				Source:       dagSource(in.Channels, g),
				Text:         text,
				Action:       "Review",
				WaitingSince: g.UpdatedTs,
				EffortOID:    blockedEffort,
				ChunkLabel:   blockedChunk,
				Why:          why,
			})
		}
	}

	byOID := map[string]AttentionChannel{}
	for _, ch := range in.Channels {
		byOID[ch.OID] = ch
	}
	for oref, p := range in.PendingAsks {
		// a plan task's question is its lead's until the lead forwards it or its deadline passes
		if escalated[oref] || p.Owner == agentask.AskOwner_Lead {
			continue
		}
		chOID := in.AskChannel[oref]
		ch := byOID[chOID]
		name := in.AskWorker[oref]
		fallback := "worker"
		why := ""
		// a channel-less ask is a standalone agent: its tab is how the Brief reaches it
		tabORef := ""
		if ch.OID == "" && strings.HasPrefix(in.AskWorkerORef[oref], "tab:") {
			tabORef = in.AskWorkerORef[oref]
			fallback = "agent"
			why = "The agent is paused until you answer."
		}
		if name == "" {
			name = fallback
		}
		if why == "" {
			why = fmt.Sprintf("%s is paused until you answer.", name)
		}
		askRun := runForWorker(ch.Runs, in.AskWorkerORef[oref])
		askEffort, askChunk := attribution(askRun)
		asks = append(asks, wshrpc.AttentionItem{
			Kind:         AttentionAsk,
			Key:          "ask:" + oref,
			ChannelId:    ch.OID,
			ChannelName:  ch.Name,
			RunId:        runID(askRun),
			Source:       name,
			Text:         askText(p.Questions),
			Action:       "Answer",
			AskORef:      oref,
			WaitingSince: p.Ts,
			ORef:         tabORef,
			EffortOID:    askEffort,
			ChunkLabel:   askChunk,
			Why:          why,
		})
	}

	// Kind is the priority claim — a gate blocks a whole pipeline, an ask blocks one worker. Age only
	// breaks ties inside a kind. Key is the final tiebreak so map iteration cannot reorder equal items.
	due := chunkDueItems(in.Efforts, in.Today)
	plans := planReviewItems(in.Efforts)
	queued := queueBlockedItems(in.Queue)
	inits := initiativeItems(in.Efforts, in.Channels, in.NowMs)
	markElsewhere(in.Efforts, in.Machine, due, plans, inits)
	learned := learnItems(in.Learn)
	councils := councilItems(in.Councils)
	bugReports := bugReportItems(in.BugReports, in.BugReportsSince)
	ideas := sessionIdeasItems(in.SessionIdeas, in.NowMs)
	slate := cleanSlateItems(in.CleanSlate)
	orphans := workerOrphanItems(in.OrphanWorkers)
	for _, group := range [][]wshrpc.AttentionItem{gates, escalations, asks, queued, inits, plans, unverified, orphans, due, learned, councils} {
		g := group
		sort.SliceStable(g, func(i, j int) bool {
			if g[i].WaitingSince != g[j].WaitingSince {
				return g[i].WaitingSince < g[j].WaitingSince
			}
			return g[i].Key < g[j].Key
		})
	}

	out := make([]wshrpc.AttentionItem, 0, len(gates)+len(escalations)+len(asks)+len(queued)+len(inits)+len(plans)+len(unverified)+len(orphans)+len(due)+len(learned)+len(councils)+len(bugReports)+len(ideas)+len(slate))
	// a Clean Slate holds everything at once: every run and agent it stopped waits on its one Resume
	out = append(out, slate...)
	out = append(out, gates...)
	out = append(out, escalations...)
	out = append(out, asks...)
	// a blocked queued start holds no worker, but the person handed it over to run without them: it outranks
	// a finding nobody asked about, and it stays until they start it or drop it
	out = append(out, queued...)
	// an initiative's check-in, finished report or pause stops its conductor's work as a queued start does, so it
	// stands with the queue, before the plans
	out = append(out, inits...)
	// a proposed plan waits on the person, but nothing runs while it does
	out = append(out, plans...)
	// an unverified outcome holds nothing at all: the run is done
	out = append(out, unverified...)
	// a worker's answer nobody is left to read: the worker is done and asleep, nothing runs while it waits
	out = append(out, orphans...)
	// a due chunk is a date you set yourself, about work nothing is running yet
	out = append(out, due...)
	// a proposal is a suggestion: nothing is stopped or late if it waits
	out = append(out, learned...)
	// a paused council holds nothing running, but its experts' step 1 sits unread until the person continues
	out = append(out, councils...)
	// nothing is stopped while reports wait: nobody reads them until the person presses Process
	out = append(out, bugReports...)
	// a reminder of ideas nobody asked about: nothing is stopped or late if they wait
	out = append(out, ideas...)
	fillOriginTabs(out, in.Channels)
	return out
}

// fillOriginTabs sets OriginTabId on every item that names a run, from the run with that id among the channels' runs:
// the list names a run only by id, and the run, which this builder holds, knows the tab that started it. One pass
// here covers every kind that carries a RunId; a run the cockpit started has no origin, and a run no channel holds
// leaves the item with none.
func fillOriginTabs(items []wshrpc.AttentionItem, channels []AttentionChannel) {
	origins := map[string]string{}
	for _, ch := range channels {
		for _, r := range ch.Runs {
			if _, seen := origins[r.ID]; !seen {
				origins[r.ID] = r.OriginTabId
			}
		}
	}
	for i := range items {
		if items[i].RunId != "" {
			items[i].OriginTabId = origins[items[i].RunId]
		}
	}
}

// workerOrphanItems is one row per orphaned worker: its name, that its parent ended and the first line of its answer,
// opening its tab, with Acknowledge to clear it. It waits since the worker became an orphan. The name is in the text:
// the Brief's one-item Waiting strip draws only the title (the text), and the worker is what the person must be able
// to tell apart. A worker with no name has nothing to name, so its text says only that its parent ended. Source, which
// the rows draw beside the text (the Brief's sub line, Sidecar's who, a notification's body), is the worker's short
// tab id, "Worker <8 characters>", the handle `wsh agents read` takes, so the name is not drawn twice. ProjectPath is
// the worker's project folder, which scopes the item under a project filter.
func workerOrphanItems(orphans []OrphanWorker) []wshrpc.AttentionItem {
	var out []wshrpc.AttentionItem
	for _, o := range orphans {
		var text string
		switch {
		case o.Name != "" && o.Line != "":
			text = o.Name + ": its parent ended. " + o.Line
		case o.Name != "":
			text = o.Name + ": its parent ended."
		case o.Line != "":
			text = "Its parent ended: " + o.Line
		default:
			text = "Its parent ended"
		}
		out = append(out, wshrpc.AttentionItem{
			Kind:         AttentionWorkerOrphan,
			Key:          "worker-orphan:" + o.TabId,
			Source:       "Worker " + agentworker.ShortTab(o.TabId),
			Text:         text,
			Action:       "Acknowledge",
			ORef:         "tab:" + o.TabId,
			WaitingSince: o.Since,
			ProjectPath:  o.ProjectPath,
		})
	}
	return out
}

// CleanSlateRef is the address of the Clean Slate's report, the one ORef its row carries (the frontend's address.ts).
const CleanSlateRef = "cleanslate"

// cleanSlateItems is the one row for the Clean Slate in force, or none: what it stopped, in a line, waiting since the
// stop. The row stays until the Resume clears the record; one that could not bring everything back leaves it, and
// the row then counts what is still stopped.
func cleanSlateItems(d *wshrpc.CleanSlateData) []wshrpc.AttentionItem {
	if d == nil {
		return nil
	}
	asking := 0
	for _, a := range d.Agents {
		if a.Asking {
			asking++
		}
	}
	text := fmt.Sprintf("%s paused, %s asleep", countNoun(len(d.Runs), "run"), countNoun(len(d.Agents), "agent"))
	if asking > 0 {
		text += fmt.Sprintf(", %d with a question kept", asking)
	}
	var why []string
	if len(d.Trees) > 0 {
		why = append(why, countNoun(len(d.Trees), "checkout")+" with uncommitted files")
	}
	if len(d.Failed) > 0 {
		why = append(why, countNoun(len(d.Failed), "thing")+" could not be stopped or resumed")
	}
	return []wshrpc.AttentionItem{{
		Kind:         AttentionCleanSlate,
		Key:          "clean-slate",
		Source:       "All agents",
		Text:         text,
		Action:       "Resume",
		ORef:         CleanSlateRef,
		WaitingSince: d.StoppedTs,
		Why:          strings.Join(why, " · "),
	}}
}

// countNoun is n and its noun, plural unless n is 1.
func countNoun(n int, noun string) string {
	if n == 1 {
		return "1 " + noun
	}
	return fmt.Sprintf("%d %ss", n, noun)
}

// sessionIdeasWaitMs is how long the ideas wait in review, unopened, before the Waiting line raises them (and what Next
// week puts them off for, wshserver SessionIdeasMarkCommand).
const (
	sessionIdeasDayMs  = int64(24 * time.Hour / time.Millisecond)
	sessionIdeasWaitMs = 7 * sessionIdeasDayMs
)

// sessionIdeasItems is the one row for the ideas that wait in review, or none: raised once the wait has run 7 days and
// Next week has not put it off. The wait runs from the later of the person's last look (SeenTs) and the oldest idea
// waiting, so looking at the ideas without deciding them starts the 7 days again. The row's Why lists the gists the scan
// stored (the scan's words, not a sentence composed from counts like the other rows' Why), so the row says what waits
// without being opened.
func sessionIdeasItems(d *wshrpc.SessionIdeasData, nowMs int64) []wshrpc.AttentionItem {
	if d == nil || nowMs < d.SnoozedUntil {
		return nil
	}
	var gists []string
	oldest := int64(0)
	for _, idea := range d.Ideas {
		if idea.State != wshrpc.SessionIdeaState_Review {
			continue
		}
		gists = append(gists, idea.Gist)
		if oldest == 0 || idea.FoundTs < oldest {
			oldest = idea.FoundTs
		}
	}
	if len(gists) == 0 {
		return nil
	}
	since := max(d.SeenTs, oldest)
	if nowMs-since < sessionIdeasWaitMs {
		return nil
	}
	noun := "ideas"
	if len(gists) == 1 {
		noun = "idea"
	}
	return []wshrpc.AttentionItem{{
		Kind:         AttentionSessionIdeas,
		Key:          "session-ideas",
		Source:       "Session ideas",
		Text:         fmt.Sprintf("%d %s from your sessions, waiting %d days", len(gists), noun, (nowMs-since)/sessionIdeasDayMs),
		Action:       "Review",
		WaitingSince: since,
		Why:          strings.Join(gists, " · "),
	}}
}

// bugReportItems is the one row for the bug reports, or none. Handling wins over waiting: while an agent holds reports
// the row opens it and offers no second Process. Otherwise the reports that wait are processed once the repo is found,
// and the repo picked while it is not. A repo found rides in ProjectPath on the handling form too (the Needs-you strip
// drops a row that names no project under a project filter); the frontend reads the agent: ORef first, so that does
// not make it the process form. The no-repo form keeps no ProjectPath: that is how the frontend knows it.
func bugReportItems(st *wshrpc.BugReportStatus, since int64) []wshrpc.AttentionItem {
	if st == nil {
		return nil
	}
	item := wshrpc.AttentionItem{Kind: AttentionBugReports, Key: "bug-reports", Source: "arcterm", WaitingSince: since}
	switch {
	case st.Handling > 0 && st.Handler != "":
		item.Text = fmt.Sprintf("Đang xử lý %d báo lỗi", st.Handling)
		item.Action = "Mở agent"
		item.ORef = "agent:" + st.Handler
		item.ProjectPath = st.RepoPath
	case st.Waiting > 0 && st.RepoPath != "":
		item.Text = fmt.Sprintf("%d báo lỗi arcterm chờ xử lý", st.Waiting)
		item.Action = "Xử lý"
		item.ProjectPath = st.RepoPath
	case st.Waiting > 0:
		item.Text = "Không tìm thấy repo arcterm"
		item.Action = "Chọn thư mục…"
	default:
		return nil
	}
	return []wshrpc.AttentionItem{item}
}

// councilItems are the councils paused at the pause after step 1, one row each. A council in any other state
// makes none, so one resolved elsewhere (Continue pressed in the app) leaves on the next refresh.
func councilItems(councils []*council.Council) []wshrpc.AttentionItem {
	var out []wshrpc.AttentionItem
	for _, c := range councils {
		if c == nil || c.State != council.StateAwaiting {
			continue
		}
		out = append(out, wshrpc.AttentionItem{
			Kind:         AttentionCouncil,
			Key:          "council:" + c.Id,
			ORef:         "council:" + c.Id,
			ProjectPath:  c.Project,
			Text:         "Council waiting on you: " + c.Feature,
			Action:       "Open",
			WaitingSince: c.Updated,
		})
	}
	return out
}

// queueBlockedItems are the queued starts the engine gave up on, one each. A waiting entry makes none: it is
// only waiting its turn, and the tree shows it.
func queueBlockedItems(queue []wshrpc.RunQueueEntry) []wshrpc.AttentionItem {
	var out []wshrpc.AttentionItem
	for _, e := range queue {
		if e.State != wshrpc.RunQueueState_Blocked {
			continue
		}
		out = append(out, wshrpc.AttentionItem{
			Kind:         AttentionRunQueueBlocked,
			Key:          "run-queue-blocked:" + e.Id,
			QueueId:      e.Id,
			Source:       e.Title,
			Text:         "Did not start: " + e.Reason,
			Action:       "Start",
			WaitingSince: e.QueuedTs,
			Why:          "Start now starts it anyway; Remove drops it from the queue.",
		})
	}
	return out
}

// learnItems are the pending proposals, one card each. The card's Why is the user's own words, so the evidence
// is on the row and nothing is summarised.
func learnItems(proposals []learn.Proposal) []wshrpc.AttentionItem {
	var out []wshrpc.AttentionItem
	for _, p := range proposals {
		quotes := make([]string, 0, len(p.Quotes))
		for _, q := range p.Quotes {
			quotes = append(quotes, "“"+q.Quote+"”")
		}
		out = append(out, wshrpc.AttentionItem{
			Kind:         AttentionLearnProposal,
			Key:          "learn:" + p.ID,
			LearnID:      p.ID,
			Source:       learnSource(p.Target),
			Text:         p.Text,
			Action:       "Accept",
			WaitingSince: p.Since,
			Why:          strings.Join(quotes, " · "),
		})
	}
	return out
}

// learnSource names a proposal's target for the card: the skill, or the project a memory belongs to.
func learnSource(target string) string {
	if name, ok := strings.CutPrefix(target, "skill:"); ok {
		return "Skill · " + name
	}
	cwd := strings.TrimPrefix(target, "memory:")
	cwd = strings.TrimRight(cwd, `/\`)
	if i := strings.LastIndexAny(cwd, `/\`); i >= 0 {
		cwd = cwd[i+1:]
	}
	return "Memory · " + cwd
}

// chunkDueItems are the open chunks whose due date has come, in initiatives still in play. A chunk leaves
// the list when it is done, deferred or skipped, or its date moves on; the date is in the key, so a date
// moved on that comes due again is news again. A chunk saved for later is never listed: it waits in the Brief's
// Later section, with its due chip once the day has come.
func chunkDueItems(efforts []*waveobj.Effort, today string) []wshrpc.AttentionItem {
	if today == "" {
		return nil
	}
	var out []wshrpc.AttentionItem
	for _, e := range efforts {
		if e == nil || (e.Status != "active" && e.Status != "paused") {
			continue
		}
		for _, c := range e.Chunks {
			if c.Later {
				continue // a saved item never needs you; its Later row carries the due chip
			}
			if c.Due == "" || c.Due > today {
				continue
			}
			if c.Status != "pending" && c.Status != "active" && c.Status != "blocked" {
				continue
			}
			var since int64
			if d, err := time.ParseInLocation(DueLayout, c.Due, time.Local); err == nil {
				since = d.UnixMilli()
			}
			out = append(out, wshrpc.AttentionItem{
				Kind:         AttentionChunkDue,
				Key:          "chunk-due:" + e.OID + ":" + c.Label + ":" + c.Due,
				Source:       e.Title,
				Text:         c.Label,
				Action:       "Open",
				ORef:         waveobj.MakeORef(waveobj.OType_Effort, e.OID).String(),
				EffortOID:    e.OID,
				Project:      e.Project,
				ChunkLabel:   c.Label,
				WaitingSince: since,
				Why:          "Due " + c.Due + ".",
			})
		}
	}
	return out
}

// planReviewItems are the initiatives whose plan waits on the person: proposed chunks, not yet accepted or dropped.
// The key names only the initiative, so accepting some of the chunks keeps the one item and its count moves.
// A proposal whose ProposedNote names a run (ProposalRun) is left out: those are the run's leftover and show in To
// review, so an initiative whose proposals are all run work raises nothing.
func planReviewItems(efforts []*waveobj.Effort) []wshrpc.AttentionItem {
	var out []wshrpc.AttentionItem
	for _, e := range efforts {
		if e == nil || (e.Status != "active" && e.Status != "paused") {
			continue
		}
		n, since := 0, int64(0)
		proposer, proposedTs := "", int64(0)
		for _, c := range e.Chunks {
			if c.Status != "proposed" {
				continue
			}
			// a run's leftover is To review's (jarvisstate.RunReview), not Needs you's: it is not counted, is not the
			// proposer and does not set how long this item has waited
			if ProposalRun(c) != "" {
				continue
			}
			n++
			if since == 0 || (c.UpdatedTs != 0 && c.UpdatedTs < since) {
				since = c.UpdatedTs
			}
			for _, note := range c.Notes {
				if note.Session != "" && note.Text == ProposedNote && note.Ts >= proposedTs {
					proposer, proposedTs = note.Session, note.Ts
				}
			}
		}
		if n == 0 {
			continue
		}
		out = append(out, wshrpc.AttentionItem{
			Kind:         AttentionPlanReview,
			Key:          "plan-review:" + e.OID,
			Source:       e.Title,
			Text:         fmt.Sprintf("%d proposed", n),
			Action:       "Review",
			ORef:         waveobj.MakeORef(waveobj.OType_Effort, e.OID).String(),
			EffortOID:    e.OID,
			Project:      e.Project,
			ProposerORef: proposer,
			WaitingSince: since,
			Why:          "An agent proposed these chunks. They count once you accept them.",
		})
	}
	return out
}

// landHeldFinalFailed mirrors the reason orchestrate.finalHold holds a land with when the final stage failed.
const landHeldFinalFailed = "the final stage failed"

// landHeldItem is a done run whose branch the engine did not merge back, with the reason. The run's work is
// finished and waits only on the human clearing the reason, or dismissing the item. A failed final stage is a
// reason no fix clears, so that row names what failed and the forced land instead. A hold made by another
// session's unsaved edits to files the run changes lands by itself once they are committed, and carries them
// (Overlap) so the UI offers Land anyway, which lands now and keeps them on top.
func landHeldItem(ch AttentionChannel, run *waveobj.Run, dags []*waveobj.TaskGroup) (wshrpc.AttentionItem, bool) {
	// mirrors orchestrate.LandState_Held
	if run.Land == nil || run.Land.State != "held" || run.Land.Dismissed {
		return wshrpc.AttentionItem{}, false
	}
	effortOID, chunkLabel := attribution(run)
	text := "The run's branch was not merged back: " + run.Land.Reason
	why := fmt.Sprintf("The work is on wave/%s. Clear the reason, then run `wsh runs land %s`.", run.ID, run.ID)
	if run.Land.Reason == landHeldFinalFailed {
		if failed := finalFailure(dagOfRun(dags, run.ID)); failed != "" {
			text = "The final stage failed" + failed
		}
		why = fmt.Sprintf("The work is on wave/%s. Landing again reads the same failed stage, and a fix on the branch does not clear it: Land anyway (`wsh runs land %s --force`) lands it as it is, or Open shows what failed.", run.ID, run.ID)
	} else if len(run.Land.Overlap) > 0 {
		why = fmt.Sprintf("The work is on wave/%s. It lands by itself once those edits are committed; Land anyway (`wsh runs land %s --force --carry %s`) lands it now and keeps them on top.", run.ID, run.ID, CarryArg(run.Land.Overlap))
	} else if run.Land.Dirty {
		why = fmt.Sprintf("The work is on wave/%s. It lands by itself once the checkout is clear (changes committed, stashed or moved aside, a merge, rebase or cherry-pick finished or aborted); `wsh runs land %s` tries now.", run.ID, run.ID)
	}
	return wshrpc.AttentionItem{
		Kind:         AttentionRunLandHeld,
		Key:          "run-land-held:" + run.ID,
		ChannelId:    ch.OID,
		ChannelName:  ch.Name,
		RunId:        run.ID,
		Source:       goalHeadline(run.Goal),
		Text:         text,
		Reason:       run.Land.Reason,
		Action:       "Review",
		WaitingSince: run.CompletedTs,
		EffortOID:    effortOID,
		ChunkLabel:   chunkLabel,
		Why:          why,
		Overlap:      run.Land.Overlap,
	}, true
}

// CarryArg is the value of `wsh runs land --force --carry <value>` for a list of files, as it is printed to paste
// into a shell. It is the one place that writes a carry list on a command line. The flag is a string slice, which
// reads each value as one CSV record, so the files are written as a CSV record (a name holding a comma or a double
// quote is CSV-quoted and comes back whole); that record is one shell word, so it is POSIX-quoted (a name holding a
// space stays together). Ordinary names stay bare: `src/app.ts,src/b.ts` prints as it reads.
func CarryArg(files []string) string {
	if len(files) == 0 {
		return ""
	}
	var record strings.Builder
	w := csv.NewWriter(&record)
	// a write to a strings.Builder does not fail
	_ = w.Write(files)
	w.Flush()
	return shellutil.HardQuote(strings.TrimSuffix(record.String(), "\n"))
}

func dagOfRun(dags []*waveobj.TaskGroup, runID string) *waveobj.TaskGroup {
	for _, g := range dags {
		if g.RunID == runID {
			return g
		}
	}
	return nil
}

// finalFailure is what a failed final stage failed on, as the tail of a sentence: the first failing scenario step
// of its shots manifest and how many more failed, else the first line of its detail. The detail keeps only the
// output's tail, which a long Final pushes its FAIL line out of; the manifest keeps every step.
func finalFailure(g *waveobj.TaskGroup) string {
	// mirrors orchestrate.FinalState_Failed
	if g == nil || g.Final == nil || g.Final.State != "failed" {
		return ""
	}
	first, more := "", 0
	for _, shot := range g.Final.Shots {
		for _, step := range shot.Steps {
			if step.State != "fail" {
				continue
			}
			if first == "" {
				first = shot.Name + ", " + step.Step
			} else {
				more++
			}
		}
	}
	switch {
	case first != "" && more == 1:
		return " at " + first + " (and 1 more step)"
	case first != "" && more > 1:
		return fmt.Sprintf(" at %s (and %d more steps)", first, more)
	case first != "":
		return " at " + first
	case strings.TrimSpace(g.Final.Detail) != "":
		return ": " + strings.TrimSuffix(firstLine(g.Final.Detail), ":")
	}
	return ""
}

// unverifiedItem is a done run whose result nothing fully checked: the final stage's unverified reasons, and
// the land's notes (a base that moved under the run). It stays until the human acknowledges it.
func unverifiedItem(ch AttentionChannel, run *waveobj.Run) (wshrpc.AttentionItem, bool) {
	if run.Status != RunStatus_Done || run.VerificationAckTs != 0 {
		return wshrpc.AttentionItem{}, false
	}
	var reasons []string
	// mirrors orchestrate.FinalState_Unverified
	if ev := run.Evidence; ev != nil && ev.Verification != nil && ev.Verification.State == "unverified" {
		reasons = append(reasons, ev.Verification.Reasons...)
	}
	if run.Land != nil {
		reasons = append(reasons, run.Land.Notes...)
	}
	if len(reasons) == 0 {
		return wshrpc.AttentionItem{}, false
	}
	effortOID, chunkLabel := attribution(run)
	return wshrpc.AttentionItem{
		Kind:         AttentionRunUnverified,
		Key:          "run-unverified:" + run.ID,
		ChannelId:    ch.OID,
		ChannelName:  ch.Name,
		RunId:        run.ID,
		Source:       goalHeadline(run.Goal),
		Text:         fmt.Sprintf("Finished, but %d %s not verified.", len(reasons), pluralThings(len(reasons))),
		Action:       "Accept",
		WaitingSince: run.CompletedTs,
		EffortOID:    effortOID,
		ChunkLabel:   chunkLabel,
		Why:          fmt.Sprintf("Not verified: %s. Once read, accept it with `wsh runs ack %s`.", strings.TrimRight(strings.Join(reasons, "; "), "."), run.ID),
	}, true
}

func pluralThings(n int) string {
	if n == 1 {
		return "thing was"
	}
	return "things were"
}

// dagGateItems is one row per task the engine is holding, not one per group: a dag with three gated
// tasks used to render a single row and the human could not tell which task was waiting. The predicate
// is orchestrate's own (control.go:196, digest.go:198, scheduler.go:13).
func dagGateItems(in AttentionInput, g *waveobj.TaskGroup) []wshrpc.AttentionItem {
	var out []wshrpc.AttentionItem
	effortOID, chunkLabel := attribution(findRun(in.Channels, g.RunID))
	done := doneTasks(g)
	for _, t := range g.Tasks {
		if !t.Gate || t.State != taskStateDone || t.Released {
			continue
		}
		label := t.Label
		if label == "" {
			label = t.ID
		}
		// LastActivity is the newest observed child transcript write, so on a finished task it
		// approximates when that task stopped. Unlike the group's UpdatedTs it differs per task, which
		// is what makes oldest-first inside the kind order the rows by how long each has really waited.
		since := t.LastActivity
		if since <= 0 {
			since = g.UpdatedTs
		}
		out = append(out, wshrpc.AttentionItem{
			Kind:         AttentionDagGate,
			Key:          "dag-gate:" + g.ID + ":" + t.ID,
			TaskId:       t.ID,
			ChannelId:    g.ChannelId,
			ChannelName:  channelNameFor(in.Channels, g.ChannelId),
			RunId:        g.RunID,
			Source:       dagSource(in.Channels, g),
			Text:         fmt.Sprintf("Approve %s before the DAG proceeds.", label),
			Action:       "Review",
			WaitingSince: since,
			EffortOID:    effortOID,
			ChunkLabel:   chunkLabel,
			Why: fmt.Sprintf("%d of %d tasks done. Everything downstream stays queued until this one is released.",
				done, len(g.Tasks)),
		})
	}
	if len(out) == 0 {
		// the engine says it is holding this dag but no task matches. Rather than drop a gate the human
		// still has to clear, degrade to the group-level row this function replaced.
		out = append(out, wshrpc.AttentionItem{
			Kind:         AttentionDagGate,
			Key:          "dag-gate:" + g.ID,
			ChannelId:    g.ChannelId,
			ChannelName:  channelNameFor(in.Channels, g.ChannelId),
			RunId:        g.RunID,
			Source:       dagSource(in.Channels, g),
			Text:         "Approve the gate before the DAG proceeds.",
			Action:       "Review",
			WaitingSince: g.UpdatedTs,
			EffortOID:    effortOID,
			ChunkLabel:   chunkLabel,
			Why: fmt.Sprintf("%d of %d tasks done. Everything downstream stays queued until the gate is released.",
				done, len(g.Tasks)),
		})
	}
	return out
}

// askQuestionMax bounds the ask row's text. Every other row carries one short sentence, and an agent's
// question can run to a paragraph — a row that wraps to five lines pushes the rest of the queue off the
// screen, which is the opposite of what this list is for.
const askQuestionMax = 140

// askFallbackText is what the row said for every ask before it carried the question. Kept as the
// degraded reading: a malformed ask should still produce a row you can act on.
const askFallbackText = "Waiting on your reply"

// askText is the agent's own question. The registry has carried it all along (PendingAsk.Questions),
// and printing a fixed literal instead meant a queue of three asks said the same thing three times,
// so the human had to open each one to find out which was worth answering.
func askText(qs []baseds.AgentAskQuestion) string {
	if len(qs) == 0 {
		return askFallbackText
	}
	// Fields+Join rather than a newline replace: a question is composed for a terminal picker and can
	// carry hard-wrapped lines and runs of padding, all of which have to collapse for a one-line row.
	q := strings.Join(strings.Fields(qs[0].Question), " ")
	if q == "" {
		return askFallbackText
	}
	if r := []rune(q); len(r) > askQuestionMax {
		// runes, not bytes: a byte slice would cut a multi-byte character in half and emit invalid UTF-8.
		q = string(r[:askQuestionMax]) + "…"
	}
	if len(qs) > 1 {
		// a multi-question ask is one picker sequence, so say the first question is not all of it —
		// otherwise the row understates what answering actually costs.
		q = fmt.Sprintf("%s (+%d more)", q, len(qs)-1)
	}
	return q
}

// dagSource is the attention source line for a dag item: its title, else the owning run's goal.
func dagSource(channels []AttentionChannel, g *waveobj.TaskGroup) string {
	if g.Title != "" {
		return goalHeadline(g.Title)
	}
	for _, ch := range channels {
		for _, run := range ch.Runs {
			if run.ID == g.RunID {
				return goalHeadline(run.Goal)
			}
		}
	}
	return "orchestration dag"
}

func channelNameFor(channels []AttentionChannel, oid string) string {
	for _, ch := range channels {
		if ch.OID == oid {
			return ch.Name
		}
	}
	return ""
}

// attentionMessageWindow bounds the per-channel message read. Only escalation cards are scanned, and a
// card whose ask is no longer pending is dropped by the registry check anyway — recent history suffices.
const attentionMessageWindow = 50

// GatherAttention reads the live inputs and builds the list. Channels and runs come from the store;
// pending asks come from the in-process registry, which is why this list is authoritative for the
// current server lifetime rather than absolutely (a wavesrv restart empties it until agents re-raise).
// The store reads are the Shared ones: the cockpit polls this, and decoding every run, dag and report
// on each poll was most of what wavesrv allocated. Nothing here or in BuildAttention may modify them.
func GatherAttention(ctx context.Context) ([]wshrpc.AttentionItem, error) {
	chans, err := wstore.GetChannelsShared(ctx)
	if err != nil {
		return nil, fmt.Errorf("listing channels: %w", err)
	}
	runsByChannel := make(map[string][]*waveobj.Run, len(chans))
	for _, ch := range chans {
		runs, err := wstore.GetChannelRunsShared(ctx, ch.OID)
		if err != nil {
			return nil, fmt.Errorf("getting runs for channel %s: %w", ch.OID, err)
		}
		runsByChannel[ch.OID] = runs
	}
	return GatherAttentionFromLedger(ctx, chans, runsByChannel)
}

// GatherAttentionFromLedger builds the attention list from channel/run rows the caller already holds,
// skipping the second full channels+runs read. Callers without them should use GatherAttention.
func GatherAttentionFromLedger(ctx context.Context, chans []*waveobj.Channel, runsByChannel map[string][]*waveobj.Run) ([]wshrpc.AttentionItem, error) {
	pendingAsks, err := LivePendingAsks(ctx)
	if err != nil {
		return nil, err
	}
	in := AttentionInput{
		PendingAsks:   pendingAsks,
		AskChannel:    map[string]string{},
		AskWorker:     map[string]string{},
		AskWorkerORef: map[string]string{},
	}
	for _, ch := range chans {
		msgs, err := wstore.GetChannelMessages(ctx, ch.OID, 0, attentionMessageWindow)
		if err != nil {
			return nil, fmt.Errorf("getting messages for channel %s: %w", ch.OID, err)
		}
		in.Channels = append(in.Channels, AttentionChannel{
			OID: ch.OID, Name: ch.Name, Runs: runsByChannel[ch.OID], Messages: msgs,
		})
	}
	for blockORef := range in.PendingAsks {
		workerORef := ChannelOwnerORef(ctx, blockORef)
		in.AskWorkerORef[blockORef] = workerORef
		owner, _, source := ResolveAskOwner(ctx, workerORef)
		if owner != nil {
			in.AskChannel[blockORef] = owner.OID
		}
		if source != "" {
			in.AskWorker[blockORef] = source
		}
	}
	// engine DAGs: load the group of every run carrying a DagORef (children share the owner's oref,
	// so dedupe by dag id); non-loadable groups are skipped — attention degrades gracefully.
	seenDags := map[string]bool{}
	for _, ch := range in.Channels {
		for _, run := range ch.Runs {
			if run.DagORef == "" || seenDags[run.DagORef] {
				continue
			}
			seenDags[run.DagORef] = true
			if g, gerr := wstore.GetDagShared(ctx, run.DagORef); gerr == nil {
				in.Dags = append(in.Dags, g)
			}
		}
	}
	// initiatives: unreadable means no due rows, logged rather than failing the list, same posture as the
	// non-loadable dag above, since a queue missing one kind is still worth showing
	// The efforts are the store's cached objects, shared: BuildAttention only reads them (chunkDueItems, planReviewItems
	// and initiativeItems copy strings and numbers out and write nothing), and nothing here keeps or changes one.
	if efforts, eerr := effortstore.GetAllShared(ctx); eerr != nil {
		log.Printf("jarvis attention: efforts unreadable, due rows omitted: %v", eerr)
	} else {
		in.Efforts = efforts
	}
	// and for proposals: a bad notes log must never empty Needs you
	if proposals, lerr := learn.Default().Pending(); lerr != nil {
		log.Printf("jarvis attention: learn proposals unreadable, learn rows omitted: %v", lerr)
	} else {
		in.Learn = proposals
	}
	// and for councils: an unreadable folder means no council rows, logged
	if councils, cerr := council.List(""); cerr != nil {
		log.Printf("jarvis attention: councils unreadable, council rows omitted: %v", cerr)
	} else {
		in.Councils = councils
	}
	// and for the bug reports: an unreadable folder means no row, logged, so a bad reports folder cannot empty Needs you
	if st, since, berr := GatherBugReports(ctx); berr != nil {
		log.Printf("jarvis attention: bug reports unreadable, their row omitted: %v", berr)
	} else {
		in.BugReports, in.BugReportsSince = &st, since
	}
	// the clock is read whether or not the ideas are: the initiatives' review cards age by it too
	in.NowMs = time.Now().UnixMilli()
	// and for the session ideas: an unreadable store means no row, logged, as the bug reports above
	if ideas, ierr := sessionideas.Default().Load(); ierr != nil {
		log.Printf("jarvis attention: session ideas unreadable, their row omitted: %v", ierr)
	} else {
		in.SessionIdeas = &ideas
	}
	// and for the Clean Slate: an unreadable record means no row, logged, as the ideas above
	if slate, serr := cleanslate.Load(); serr != nil {
		log.Printf("jarvis attention: clean slate unreadable, its row omitted: %v", serr)
	} else {
		in.CleanSlate = slate
	}
	// and for the orphaned workers: unreadable tabs mean no rows, logged, as the ideas above
	if orphans, oerr := gatherOrphanWorkers(ctx); oerr != nil {
		log.Printf("jarvis attention: tabs unreadable, orphaned worker rows omitted: %v", oerr)
	} else {
		in.OrphanWorkers = orphans
	}
	queue, qerr := runqueue.List()
	if qerr != nil {
		return nil, fmt.Errorf("reading the run queue: %w", qerr)
	}
	in.Queue = queue
	in.Today = time.Now().Format(DueLayout)
	projects := wconfig.GetWatcher().GetFullConfig().Projects
	in.Machine = ThisMachine{ID: machineid.Self(), GOOS: runtime.GOOS, HasProject: func(name string) bool {
		return strings.TrimSpace(projects[name].Path) != ""
	}}
	return BuildAttention(in), nil
}

// gatherOrphanWorkers reads the workers whose parent ended before their answer was read: the tabs whose agent block (the
// first) carries agent:orphants. It goes by the mark alone, not by agent:parenttab, so what the mark says is the whole
// derivation: Acknowledge clears the marks and the row is gone, and so is it when its tab closes. It starts from the
// blocks that carry the mark (an indexed query: they are few, and a walk of every tab and its first block read 7.5 GB of
// allocations in the 2026-12-10 profile), then loads the tab each names in its ParentORef and keeps the block only when
// the tab exists and lists it first. Blocks and tabs are the Shared reads the roster makes, so a poll decodes only what
// changed since the last. The rows come in the index's order, which does not matter: BuildAttention sorts them by when
// they began waiting and then by key, and the key holds the tab id.
func gatherOrphanWorkers(ctx context.Context) ([]OrphanWorker, error) {
	marked, err := wstore.GetOrphanMarkedBlocksShared(ctx)
	if err != nil {
		return nil, fmt.Errorf("loading the marked blocks: %w", err)
	}
	if len(marked) == 0 {
		return nil, nil
	}
	tabIds := make([]string, 0, len(marked))
	for _, block := range marked {
		if tabId, ok := strings.CutPrefix(block.ParentORef, waveobj.OType_Tab+":"); ok {
			tabIds = append(tabIds, tabId)
		}
	}
	tabs, err := wstore.DBGetObjsShared[*waveobj.Tab](ctx, tabIds)
	if err != nil {
		return nil, fmt.Errorf("loading the tabs of the marked blocks: %w", err)
	}
	var out []OrphanWorker
	for _, block := range marked {
		tabId, _ := strings.CutPrefix(block.ParentORef, waveobj.OType_Tab+":")
		tab := tabs[tabId]
		if tab == nil || len(tab.BlockIds) == 0 || tab.BlockIds[0] != block.OID {
			continue
		}
		since := metaMillis(block.Meta, waveobj.MetaKey_AgentOrphanTs)
		if since <= 0 {
			continue
		}
		name := strings.TrimSpace(tab.Meta.GetString(waveobj.MetaKey_SessionLabel, ""))
		if name == "" {
			name = tab.Name
		}
		out = append(out, OrphanWorker{
			TabId:       tab.OID,
			Name:        name,
			Line:        strings.TrimSpace(block.Meta.GetString(waveobj.MetaKey_AgentOrphanLine, "")),
			Since:       since,
			ProjectPath: MainCheckoutCached(block.Meta.GetString(waveobj.MetaKey_CmdCwd, "")),
		})
	}
	return out, nil
}

// metaMillis is an integer meta value: the store hands numbers back as float64, one written in this process may still
// be an int64.
func metaMillis(meta waveobj.MetaMapType, key string) int64 {
	switch v := meta[key].(type) {
	case float64:
		return int64(v)
	case int64:
		return v
	case int:
		return int64(v)
	}
	return 0
}

// LivePendingAsks is the registry's pending asks minus the ones whose agent is gone. Closing an
// agent's terminal deletes the block but nothing tells the ask registry, so the ask outlived the
// thing that raised it and the attention badge kept counting a question nobody could answer. Pruning
// here rather than off the blockclose event also survives a missed event: every poll re-checks.
// A pruned ask is retired for real — claimed, its --wait caller cancelled, and cleared to the
// frontend — not just filtered out of this one response.
//
// Two ways to be gone: the block object is deleted, or the block is a kept shell whose process ended
// without a clear ever coming. A paused run's agent is not gone: a pause ended its process on purpose, so its ask
// stays for the person to answer, and the answer is held for the resumed agent (agentask.HoldAnswer). The same holds
// for an agent put to sleep while it asked (agent:sleeping with agent:sleepasking): its wake asks again, and carries
// the answer. An agent slept idle has no such mark, and its ended process retires its ask as any other.
func LivePendingAsks(ctx context.Context) (map[string]agentask.PendingAsk, error) {
	pendingAsks := agentask.GlobalRegistry.List()
	for oref, pending := range pendingAsks {
		parsed, err := waveobj.ParseORef(oref)
		if err != nil || parsed.OType != waveobj.OType_Block {
			continue
		}
		block, err := wstore.DBGet[*waveobj.Block](ctx, parsed.OID)
		if err != nil {
			return nil, fmt.Errorf("checking pending ask block %s: %w", parsed.OID, err)
		}
		if block != nil {
			// a kept block whose process ended has no clear coming: the agent that would send it is gone
			rs := controllerStatusFn(parsed.OID)
			if rs == nil || rs.ShellProcStatus != blockcontroller.Status_Done {
				continue
			}
			if metaSleepAsking(block.Meta) {
				continue
			}
			paused, err := blockRunPaused(ctx, block)
			if err != nil {
				return nil, fmt.Errorf("checking the run of pending ask block %s: %w", parsed.OID, err)
			}
			if paused {
				continue
			}
		}
		delete(pendingAsks, oref)
		claimed, ok := agentask.GlobalRegistry.Claim(oref, pending.AskId)
		if !ok {
			continue
		}
		agentask.GlobalRegistry.ResolveWaiter(claimed.AskId, agentask.WaitResult{Cancelled: true})
		PublishAgentAsk(baseds.AgentAskData{ORef: oref, AskId: claimed.AskId, Cleared: true})
	}
	return pendingAsks, nil
}
