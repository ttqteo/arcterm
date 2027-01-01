// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import (
	"context"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

// EffortCommands is the tracker surface: one atomic create, one atomic op-union mutate, plus
// lightweight list/get for the CLI (independent of the heavy WorkState ledger query).
type EffortCommands interface {
	EffortCreateCommand(ctx context.Context, data CommandEffortCreateData) (*CommandEffortCreateRtnData, error)
	EffortMutateCommand(ctx context.Context, data CommandEffortMutateData) (*CommandEffortMutateRtnData, error)
	EffortListCommand(ctx context.Context, data CommandEffortListData) (*CommandEffortListRtnData, error)
	EffortGetCommand(ctx context.Context, data CommandEffortGetData) (*CommandEffortGetRtnData, error)
	EffortDeleteCommand(ctx context.Context, data CommandEffortDeleteData) error
	// EffortPinCommand pins or unpins an effort to the Brief's cards. A pin is a view preference: it writes
	// no event or note and keeps UpdatedTs.
	EffortPinCommand(ctx context.Context, data CommandEffortPinData) (*CommandEffortPinRtnData, error)
	// EffortChunkDriftCommand counts the commits on the initiative's project since the chunk was written.
	EffortChunkDriftCommand(ctx context.Context, data CommandEffortChunkDriftData) (*CommandEffortChunkDriftRtnData, error)
	// EffortStaleCommand lists the open chunks whose named files changed or went away since they were written.
	EffortStaleCommand(ctx context.Context, data CommandEffortStaleData) (*CommandEffortStaleRtnData, error)
	// EffortBackfillBaseCommand stamps a BaseCommit on the open chunks written before chunks kept one.
	EffortBackfillBaseCommand(ctx context.Context, data CommandEffortBackfillBaseData) (*CommandEffortBackfillBaseRtnData, error)
	// EffortBackfillProposedCommand moves the pending chunks that name a recent orchestrator run to proposed, so they
	// show in To review (the one-time backlog pass; see jarvis.PickBacklogProposals).
	EffortBackfillProposedCommand(ctx context.Context) (*CommandEffortBackfillProposedRtnData, error)
	// EffortAutoCommand runs an initiative autonomously: it sets the initiative's Conductor and starts the conductor, or
	// reopens its tab when the person closed it with the record kept. An initiative that already has a live conductor is
	// refused.
	EffortAutoCommand(ctx context.Context, data CommandEffortAutoData) (*CommandEffortAutoRtnData, error)
	// EffortHandoffCommand ends the conductor's kickoff: it records the person's four answers (done line, non-goals,
	// failure criteria, landing) and the chunk count, and lets the conductor go on.
	EffortHandoffCommand(ctx context.Context, data CommandEffortHandoffData) error
	// EffortRegroundCommand answers the re-ground hook of a conductor's tab after a compaction: the text the hook injects
	// to remind it of its kickoff and its rules. It answers "" when the terminal is not a handed-off conductor's.
	EffortRegroundCommand(ctx context.Context, data CommandEffortRegroundData) (string, error)
	// EffortConductorActCommand is the person's brake on an initiative's conductor: pause, resume, keep going or stop at
	// the check-in, or acknowledge the done item (conductor.Act*). A call whose SourceBlock is the conductor's tab or
	// one of its workers is refused: the conductor cannot lift its own pause.
	EffortConductorActCommand(ctx context.Context, data CommandEffortConductorActData) error
	// EffortFinishCommand is how a conductor ends: it records the final report and marks the conductor finished. Only a
	// block in the conductor's own tab may call it, and only after the hand-off.
	EffortFinishCommand(ctx context.Context, data CommandEffortFinishData) error
	// EffortConductorSeedCommand is the dev app's fixture door: it sets (or, with no Conductor, clears) an
	// initiative's conductor record, so a scenario can stage a pause or a check-in. It is refused outside the dev app.
	EffortConductorSeedCommand(ctx context.Context, data CommandEffortConductorSeedData) error
	// EffortMergeCommand is the final Merge of an initiative that finished on its own branch: it lands the branch into
	// the project's checkout (Check and Verify re-run on the merged result). A held merge is a result, not an error; a
	// call whose SourceBlock is the conductor's tab or one of its workers is refused, as the brakes are.
	EffortMergeCommand(ctx context.Context, data CommandEffortMergeData) (*CommandEffortMergeRtnData, error)
}

// CommandEffortMergeData names the initiative to merge. SourceBlock is the calling terminal ("block:<id>"), which the
// server checks is not the conductor's own tab or one of its workers; it is empty from the app.
type CommandEffortMergeData struct {
	EffortOID   string `json:"effortoid"`
	SourceBlock string `json:"sourceblock,omitempty"`
}

// CommandEffortMergeRtnData is the land's result: State is "landed" or "held", Reason says why it is held, and Commit is
// the merge commit of a landed one.
type CommandEffortMergeRtnData struct {
	State  string `json:"state"`
	Reason string `json:"reason,omitempty"`
	Commit string `json:"commit,omitempty"`
}

// CommandEffortConductorActData names the initiative and the action (conductor.ActPause, ActResume, ActKeepGoing,
// ActStop, ActAck). SourceBlock is the calling terminal ("block:<id>"), which the server checks is not the
// conductor's own tab or one of its workers; it is empty from the app.
type CommandEffortConductorActData struct {
	EffortOID   string `json:"effortoid"`
	Action      string `json:"action"`
	SourceBlock string `json:"sourceblock,omitempty"`
}

// CommandEffortFinishData is the conductor's final report, the text of the file `wsh effort finish --report` read.
// SourceBlock is the calling terminal ("block:<id>"), which must be in the conductor's own tab.
type CommandEffortFinishData struct {
	EffortOID   string `json:"effortoid"`
	Report      string `json:"report"`
	SourceBlock string `json:"sourceblock,omitempty"`
}

// CommandEffortConductorSeedData is the record the dev app's fixture door stores; nil clears it.
type CommandEffortConductorSeedData struct {
	EffortOID string                   `json:"effortoid"`
	Conductor *waveobj.EffortConductor `json:"conductor,omitempty"`
}

// CommandEffortAutoData runs an initiative autonomously. Goal is what the conductor should achieve, in the person's
// words; it may be empty.
type CommandEffortAutoData struct {
	EffortOID string `json:"effortoid"`
	Goal      string `json:"goal,omitempty"`
}

type CommandEffortAutoRtnData struct {
	TabId    string `json:"tabid"`              // the conductor's tab
	Reopened bool   `json:"reopened,omitempty"` // the conductor's tab was closed and has been opened again, its record kept
}

// CommandEffortHandoffData is the kickoff's answers. Landing is "branch" or "main".
type CommandEffortHandoffData struct {
	EffortOID string `json:"effortoid"`
	Done      string `json:"done"`
	NotDoing  string `json:"notdoing"`
	FailedIf  string `json:"failedif"`
	Landing   string `json:"landing"`
}

// CommandEffortRegroundData names the terminal that asks, as "block:<id>".
type CommandEffortRegroundData struct {
	SourceBlock string `json:"sourceblock"`
}

// CommandEffortPinData pins (Pin true) or unpins an effort. Past the cap (jarvis.MaxPinnedEfforts), a pin
// without ReplaceOldest changes nothing and answers CapReached with the oldest pin; with ReplaceOldest it
// unpins that one and pins this one in one call.
type CommandEffortPinData struct {
	EffortOID     string `json:"effortoid"`
	Pin           bool   `json:"pin"`
	ReplaceOldest bool   `json:"replaceoldest,omitempty"`
}

type CommandEffortPinRtnData struct {
	Pinned     bool          `json:"pinned"`               // the effort's pin state after the call
	CapReached bool          `json:"capreached,omitempty"` // the pin was refused: the cap is full
	Oldest     *EffortPinRef `json:"oldest,omitempty"`     // the oldest pin, when CapReached
}

// EffortPinRef names a pinned effort, for the cap-reached answer.
type EffortPinRef struct {
	OID   string `json:"oid"`
	Title string `json:"title"`
}

type CommandEffortCreateData struct {
	Title     string                   `json:"title"`
	Project   string                   `json:"project,omitempty"`
	Ticket    string                   `json:"ticket,omitempty"`
	ParentOID string                   `json:"parentoid,omitempty"`
	Chunks    []CommandEffortChunkSeed `json:"chunks,omitempty"` // may be empty; chunks can be added later
	// Proposed seeds every chunk as a proposal (status proposed, with the "proposed" note), the way `chunk add
	// --proposed` does. SourceBlock is the calling terminal ("block:<id>"), from which the server derives the notes'
	// author, session and run, as on CommandEffortMutateData.
	Proposed    bool   `json:"proposed,omitempty"`
	SourceBlock string `json:"sourceblock,omitempty"`
	// Note, when set, is the initiative's first note in place of "effort created", written by you: Chat's Save as
	// idea puts the passage it was saved from there, and where it was said. NoteSession is that agent
	// ("agent:<tabid>"), kept on the note as an agent's note keeps its session.
	Note        string `json:"note,omitempty"`
	NoteSession string `json:"notesession,omitempty"`
}

type CommandEffortChunkSeed struct {
	Label string `json:"label"`
	Owner string `json:"owner,omitempty"`
}

type CommandEffortCreateRtnData struct {
	EffortOID string `json:"effortoid"`
}

// CommandEffortMutateData carries one atomic batch: all ops validate, then all apply. A failing op
// aborts the whole command.
type CommandEffortMutateData struct {
	EffortOID string     `json:"effortoid"`
	Ops       []EffortOp `json:"ops"`
	Note      string     `json:"note,omitempty"` // appended to the affected trail as the batch's note
	// Author stamps the notes this batch writes; only "you" is accepted from a caller (the cockpit). A
	// terminal sends SourceBlock instead and the server derives "agent", its session and its run.
	Author      string `json:"author,omitempty"`
	SourceBlock string `json:"sourceblock,omitempty"` // "block:<id>" of the calling terminal
}

type CommandEffortMutateRtnData struct {
	Effort *waveobj.Effort `json:"effort"` // post-mutation object
}

type CommandEffortListData struct {
	Project         string `json:"project,omitempty"`         // "" = all non-archived efforts
	IncludeArchived bool   `json:"includearchived,omitempty"` // archived efforts are hidden unless asked for
}

type CommandEffortListRtnData struct {
	Efforts []EffortSummary `json:"efforts"`
}

type CommandEffortGetData struct {
	EffortOID string `json:"effortoid"`
	// SourceBlock is the calling terminal ("block:<id>"), sent by `wsh effort show`: an agent that reads an
	// initiative is working on it, so its session is linked to it. The cockpit's own reads send none.
	SourceBlock string `json:"sourceblock,omitempty"`
}

type CommandEffortGetRtnData struct {
	Effort *waveobj.Effort `json:"effort"`
}

type CommandEffortDeleteData struct {
	EffortOID string `json:"effortoid"`
}

// EffortOp is one typed mutation. Op selects the behavior; the remaining fields are the op's
// arguments (validation picks which are required per op).
type EffortOp struct {
	Op        string `json:"op"`                  // rename | setProject | setTicket | setStatus | unarchive | link | addChunk | removeChunk | renameChunk | recheckChunk | moveChunk | setChunkStatus | setChunkStage | setChunkDue | setChunkLater | setChunkPriority | setChunkDesign | appendNote | editNote | removeNote | setOwner | advance | reopen
	Title     string `json:"title,omitempty"`     // rename
	Project   string `json:"project,omitempty"`   // setProject ("" clears)
	Ticket    string `json:"ticket,omitempty"`    // setTicket ("" clears)
	Status    string `json:"status,omitempty"`    // setStatus (effort) | setChunkStatus (chunk) | addChunk ("proposed" only)
	ParentOID string `json:"parentoid,omitempty"` // link ("" = unlink)
	Chunk     string `json:"chunk,omitempty"`     // chunk ref: exact label or 1-based index string
	Label     string `json:"label,omitempty"`     // addChunk label / renameChunk new label
	At        *int   `json:"at,omitempty"`        // addChunk insert position / moveChunk target / editNote,removeNote note index (1-based)
	Owner     string `json:"owner,omitempty"`     // addChunk / setOwner ("" clears)
	Stage     string `json:"stage,omitempty"`     // addChunk / setChunkStage ("" clears)
	Due       string `json:"due,omitempty"`       // addChunk / setChunkDue: a local date, YYYY-MM-DD ("" clears)
	Priority  string `json:"priority,omitempty"`  // addChunk / setChunkPriority: critical | high | medium | low | information ("" clears)
	Note      string `json:"note,omitempty"`      // appendNote text; also honored by setChunkStatus/advance/reopen as extra text, and by addChunk as the chunk's first note; editNote new text
	NoteTs    int64  `json:"notets,omitempty"`    // editNote/removeNote: the note's ts, a stale guard beside At
	Kind      string `json:"kind,omitempty"`      // attachWork: "run" | "agent"
	ORef      string `json:"oref,omitempty"`      // attachWork/detachWork: "run:<oid>" | "agent:<tabid>"
	// Later is the chunk's later mark (EffortChunk.Later): addChunk makes the chunk later, setChunkLater sets the mark
	// to this value (false drops it, as "" clears a due). Later chunks are not the initiative's work: see EffortChunk.Later.
	Later bool `json:"later,omitempty"`
	// Design is the approved design the chunk keeps (EffortChunk.Design): addChunk writes it with the chunk, in the one
	// op, and setChunkDesign replaces the design of an existing chunk (a second Save for later of the same brainstorm). A
	// SavedTs of 0 becomes the server's clock; any other value is kept, as Move to… and Undo carry the time of the first
	// save. setChunkDesign with no design, or a shape other than "", quick and orchestrator, is refused (EC-INVALID-DESIGN).
	Design *waveobj.SavedDesign `json:"design,omitempty"`
	// Session and Conversation are the agent session ("agent:<tabid>") and the conversation id that addChunk's first
	// note (Note) records. Honored only when the batch's author is "you", the cockpit saving a passage from a Chat; from
	// a terminal the server derives both from the calling block (NoteAuthor), so a caller's values are ignored.
	Session      string `json:"session,omitempty"`
	Conversation string `json:"conversation,omitempty"`
	// Base is the project's HEAD that addChunk, renameChunk and recheckChunk stamp on the chunk (BaseCommit).
	// The server fills it from the initiative's project; a caller's value is overwritten.
	Base string `json:"base,omitempty"`
}

// CommandEffortChunkDriftData asks how far the code has moved since a chunk was written.
type CommandEffortChunkDriftData struct {
	EffortOID string `json:"effortoid"`
	Chunk     string `json:"chunk"` // exact label or 1-based index string
}

// CommandEffortChunkDriftRtnData answers it. Known is false when there is nothing to measure: the chunk has no
// base, the initiative no project with a git checkout, or the base is not in that checkout's history.
type CommandEffortChunkDriftRtnData struct {
	Known  bool   `json:"known"`
	Base   string `json:"base,omitempty"`
	Behind int    `json:"behind"`           // commits on HEAD since Base
	BaseTs int64  `json:"basets,omitempty"` // unix ms of Base's commit
	// Inferred: the chunk has no BaseCommit (it predates the field), so Base is the commit HEAD was at when the
	// chunk was last updated.
	Inferred bool `json:"inferred,omitempty"`
	// Files are the files the chunk's text names that changed, or went away, since Base.
	Files []EffortStaleFile `json:"files,omitempty"`
}

// EffortStaleFile is one file a chunk's label or notes name, measured against the commits landed on the project's
// HEAD since the chunk was written.
type EffortStaleFile struct {
	Mention   string `json:"mention"`             // as the chunk wrote it: "councilstore.ts", "pkg/x/y.go"
	Path      string `json:"path"`                // the repo path it resolved to (the first, when a bare name matches several)
	Changes   int    `json:"changes"`             // landed commits that touched it since the chunk was written
	Gone      bool   `json:"gone,omitempty"`      // no file by that name is tracked at HEAD any more
	RenamedTo string `json:"renamedto,omitempty"` // when Gone came from a rename, where it went
}

// EffortChunkStale is one open chunk the stale scan flags: a file it names changed or went away.
type EffortChunkStale struct {
	Chunk    string            `json:"chunk"` // label
	Index    int               `json:"index"` // 1-based
	Base     string            `json:"base,omitempty"`
	Inferred bool              `json:"inferred,omitempty"`
	Landed   int               `json:"landed"` // commits landed on HEAD's first-parent line since Base
	Files    []EffortStaleFile `json:"files"`
}

// EffortStaleEntry is one initiative's flagged chunks.
type EffortStaleEntry struct {
	EffortOID string             `json:"effortoid"`
	Title     string             `json:"title"`
	Project   string             `json:"project,omitempty"`
	Chunks    []EffortChunkStale `json:"chunks"`
}

// CommandEffortStaleData asks for the stale scan of one initiative, or every active one when EffortOID is "".
type CommandEffortStaleData struct {
	EffortOID string `json:"effortoid,omitempty"`
}

type CommandEffortStaleRtnData struct {
	Efforts   []EffortStaleEntry `json:"efforts"`
	ScannedTs int64              `json:"scannedts"`
}

// CommandEffortBackfillBaseData stamps a BaseCommit on the open chunks that have none (they predate the field):
// the commit HEAD was at when each was last updated. One initiative, or every one when EffortOID is "".
type CommandEffortBackfillBaseData struct {
	EffortOID string `json:"effortoid,omitempty"`
}

type CommandEffortBackfillBaseRtnData struct {
	Chunks  int `json:"chunks"`  // chunks stamped
	Efforts int `json:"efforts"` // initiatives touched
}

type CommandEffortBackfillProposedRtnData struct {
	Chunks  int `json:"chunks"`  // chunks moved to proposed
	Efforts int `json:"efforts"` // initiatives touched
}

// EffortSummary is the ledger-friendly projection of an effort (no note trails).
type EffortSummary struct {
	ORef        string               `json:"oref"`
	Title       string               `json:"title"`
	Project     string               `json:"project,omitempty"`
	Ticket      string               `json:"ticket,omitempty"`
	Status      string               `json:"status"`
	ParentOID   string               `json:"parentoid,omitempty"`
	Chunks      []EffortChunkSummary `json:"chunks,omitempty"`
	Done        int                  `json:"done"`
	Total       int                  `json:"total"`
	ActiveChunk string               `json:"activechunk,omitempty"` // the chunk next in the order of work (waveobj.NextChunkIndex): the active chunk, else the highest-ranked pending one
	UpdatedTs   int64                `json:"updatedts"`
	PinnedTs    int64                `json:"pinnedts,omitempty"` // when it was pinned to the Brief's cards; 0 = not pinned
	LastNote    *EffortLastNote      `json:"lastnote,omitempty"` // the newest note on the effort or any chunk
	// Later lists the chunks saved for later that are still open (status pending, active or blocked), in chunk order.
	// A later chunk is in no other field here: not in Chunks, Done, Total or ActiveChunk, and its notes are no LastNote
	// candidates, so the summary's readers follow "later is not the initiative's work" without learning of the mark.
	Later []EffortLaterItem `json:"later,omitempty"`
	// Conductor is what the initiative's conductor is doing, for the row's word and the band; nil when the initiative
	// has none.
	Conductor *EffortConductorSummary `json:"conductor,omitempty"`
	// Elsewhere names the other machine the initiative runs on, as AttentionItem.Elsewhere does; absent when it runs
	// here or nothing says (jarvisstate.EffortSummaryOn).
	Elsewhere string `json:"elsewhere,omitempty"`
}

// EffortConductorSummary is an initiative's conductor as the ledger shows it. Phase is conductor.Phase's word.
// ChunkTotal is len(conductor.ChunkTotal(chunks)), the check-in's count, and not the summary's Total (which counts
// skipped chunks). Note is the newest chunk note written by the conductor's own session. Branch, BaseBranch, SyncedTs
// and MergeHold are the initiative branch's (the record's fields of the same names): the band says where it lands,
// when main was last merged in, and why the last Merge was held.
type EffortConductorSummary struct {
	Phase      string `json:"phase"`
	Landing    string `json:"landing,omitempty"`
	Tab        string `json:"tab,omitempty"`
	Note       string `json:"note,omitempty"`
	ChunkTotal int    `json:"chunktotal"`
	Baseline   int    `json:"baseline"`
	Branch     string `json:"branch,omitempty"`
	BaseBranch string `json:"basebranch,omitempty"`
	SyncedTs   int64  `json:"syncedts,omitempty"`
	MergeHold  string `json:"mergehold,omitempty"`
}

// EffortLaterItem is one open later chunk as the Brief's Later section draws it, without its note trail.
type EffortLaterItem struct {
	Label  string `json:"label"`
	Status string `json:"status"` // pending | active | blocked
	Due    string `json:"due,omitempty"`
	// Since is when the item was saved, unix ms: the first note's ts, else the chunk-added event's, else the chunk's UpdatedTs.
	Since int64 `json:"since"`
	// Note is the first note's text, cut to 1,000 runes: the passage Ask agent quotes.
	Note string `json:"note,omitempty"`
	// Session and Conversation are the first note's agent session ("agent:<tabid>") and conversation id: Ask agent looks
	// for the live agent by the conversation, then by the tab, and resumes by the conversation only when neither is live.
	Session      string `json:"session,omitempty"`
	Conversation string `json:"conversation,omitempty"`
	// WorkRefs are the runs and agents working the item (a `run:` ref means a run holds it), so New run knows a chunk is taken.
	WorkRefs []waveobj.ChunkWorkRef `json:"workrefs,omitempty"`
	// Design is the approved design the item keeps (EffortChunk.Design); nil for an item saved with none.
	Design *waveobj.SavedDesign `json:"design,omitempty"`
}

// EffortLastNote is where an initiative was left: its newest note, cut to its first line so the ledger does
// not carry note trails.
type EffortLastNote struct {
	Ts      int64  `json:"ts"`
	Text    string `json:"text"`
	Chunk   string `json:"chunk,omitempty"` // the chunk the note is on; empty for an effort-level note
	Author  string `json:"author,omitempty"`
	Session string `json:"session,omitempty"` // "agent:<tabid>" when an agent wrote it
}

type EffortChunkSummary struct {
	Label    string                 `json:"label"`
	Status   string                 `json:"status"`
	Stage    string                 `json:"stage,omitempty"`
	Owner    string                 `json:"owner,omitempty"`
	Priority string                 `json:"priority,omitempty"` // critical | high | medium | low | information; "" when unset (ranks as medium)
	WorkRefs []waveobj.ChunkWorkRef `json:"workrefs,omitempty"`
	Blocked  *EffortChunkBlocked    `json:"blocked,omitempty"` // set only on a blocked chunk
	// Design is the approved design the chunk keeps (EffortChunk.Design): the chunk of a started run, still holding the
	// design it was saved with, shows New run again once the run is cancelled.
	Design *waveobj.SavedDesign `json:"design,omitempty"`
}

// EffortChunkBlocked is what the waiting queue shows for a blocked chunk without loading its trail.
type EffortChunkBlocked struct {
	Since  int64           `json:"since,omitempty"`  // when the chunk was marked blocked; 0 when no note recorded it
	Needs  string          `json:"needs,omitempty"`  // the note given with the status: what the blocker needs
	Latest *EffortLastNote `json:"latest,omitempty"` // the newest note, when it came after the marking
}
