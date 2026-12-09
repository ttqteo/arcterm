// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import "context"

// MemHygieneCommands is the Setup surface's Memory tab: Arc checks each registered project's Claude
// Code auto memory (pkg/memhygiene), proposes changes with evidence, applies the routine ones itself
// after each check (one batch, undone as a whole or change by change), and applies the rest only when
// the user accepts them. These types are also the stored shape of a project's state file.
type MemHygieneCommands interface {
	ListMemoryHygieneCommand(ctx context.Context) (*CommandListMemoryHygieneRtnData, error)
	// starts a check and returns at once: a check runs model calls, which can't fit the rpc budget
	CheckMemoryHygieneCommand(ctx context.Context, data CommandCheckMemoryHygieneData) error
	DecideMemoryChangeCommand(ctx context.Context, data CommandDecideMemoryChangeData) (*MemHygieneProject, error)
	// starts a one-memory judge call and returns at once, like the check: a model call can't fit the rpc budget
	AskMemoryAgentCommand(ctx context.Context, data CommandAskMemoryAgentData) error
	// undoes a batch Arc applied after a check, newest change first; one change is DecideMemoryChange's undo
	UndoMemoryBatchCommand(ctx context.Context, data CommandUndoMemoryBatchData) (*MemHygieneProject, error)
	// starts Fix all (one headless model call that repairs the open lint Reviews) and returns at once, like the check
	FixMemoryLintCommand(ctx context.Context, data CommandFixMemoryLintData) error
}

const (
	MemVerdict_Apply  = "apply"
	MemVerdict_Keep   = "keep"
	MemVerdict_Undo   = "undo"
	MemVerdict_Reopen = "reopen"
	MemVerdict_Delete = "delete"

	// a Review another change (a delete from it, or an agent proposal) replaced; not pending
	MemStatus_Superseded = "superseded"
)

// why a routine change Arc applies after a check was left for the user
const (
	MemSkip_Changed = "changed" // its memory changed on disk since the check
	MemSkip_Overlap = "overlap" // it acts on a memory a change earlier in the batch already rewrote
	MemSkip_Failed  = "failed"  // the apply failed; Error says why
)

// the lint rule a MemEvidence warning comes from; every other warning leaves Rule empty
const (
	MemRule_Unindexed     = "unindexed"
	MemRule_DeadIndexLink = "dead-index-link"
	MemRule_FileGone      = "file-gone"
	MemRule_NoName        = "no-name"
	MemRule_TaskGone      = "task-gone"
)

// MemBatch.Kind: "" is a batch of routine changes after a check
const MemBatch_Fix = "fix"

type CommandUndoMemoryBatchData struct {
	Project string `json:"project"`
	BatchId string `json:"batchid"`
}

// MemBatch is the routine changes Arc applied together after a check, or one Fix all (Kind "fix"). Newest first on the project.
type MemBatch struct {
	Id          string        `json:"id"`
	Kind        string        `json:"kind,omitempty"` // "" routine, MemBatch_Fix
	At          int64         `json:"at"`             // unix ms
	ChangeIds   []string      `json:"changeids"`      // apply order
	Skipped     []MemSkip     `json:"skipped"`        // the routine changes it left for the user
	IndexBefore MemIndexStats `json:"indexbefore"`    // the index its changes edit, before and after
	IndexAfter  MemIndexStats `json:"indexafter"`
}

type MemSkip struct {
	ChangeId string `json:"changeid"`
	Kind     string `json:"kind"`
	Title    string `json:"title"`
	Reason   string `json:"reason"` // MemSkip_*
	Error    string `json:"error"`  // MemSkip_Failed only
}

type CommandListMemoryHygieneRtnData struct {
	Projects []MemHygieneProject `json:"projects"`
}

type CommandCheckMemoryHygieneData struct {
	Project string `json:"project"`
}

type CommandFixMemoryLintData struct {
	Project string `json:"project"`
}

type CommandDecideMemoryChangeData struct {
	Project  string `json:"project"`
	ChangeId string `json:"changeid"`
	Verdict  string `json:"verdict"` // apply|keep|undo|reopen|delete (delete: only on an open Review)
}

type CommandAskMemoryAgentData struct {
	Project  string `json:"project"`
	ChangeId string `json:"changeid"`
}

type MemHygieneProject struct {
	Project      string         `json:"project"`
	Path         string         `json:"path"`
	CheckedAt    int64          `json:"checkedat"`   // unix ms; 0 = never checked
	NextCheckAt  int64          `json:"nextcheckat"` // unix ms, a week after the last attempt; 0 = never attempted
	Checking     bool           `json:"checking"`
	LastError    string         `json:"lasterror"` // the last failed check's reason; the last good result stays
	Memories     int            `json:"memories"`
	Sessions     int            `json:"sessions"`
	Folder       string         `json:"folder"`       // the memory folder its sessions load today
	SharedWith   []string       `json:"sharedwith"`   // other registered projects loading Folder; empty = its own
	OwnFolder    string         `json:"ownfolder"`    // split target; "" unless sharing or formerly sharing
	FormerShared string         `json:"formershared"` // the shared folder it loaded before switching over
	SwitchedAt   int64          `json:"switchedat"`
	Index        MemIndexStats  `json:"index"`              // Folder's MEMORY.md
	OwnIndex     *MemIndexStats `json:"ownindex,omitempty"` // OwnFolder's, during a split
	Changes      []MemChange    `json:"changes"`
	Batches      []MemBatch     `json:"batches"`          // routine changes Arc applied, newest first
	Asking       *MemAsk        `json:"asking,omitempty"` // the one-memory ask running now
	Fixing       *MemAsk        `json:"fixing,omitempty"` // Fix all running now; ChangeId is empty
	AskWaiting   []string       `json:"askwaiting"`       // change ids queued behind Asking
	JudgedBy     string         `json:"judgedby"`         // "" or "claude (OpenRouter has no key)" after the fallback
}

type MemAsk struct {
	ChangeId  string `json:"changeid"`
	StartedAt int64  `json:"startedat"` // unix ms
	Runtime   string `json:"runtime"`   // the runtime the ask runs on, e.g. claude
}

type MemIndexStats struct {
	Exists bool `json:"exists"`
	Lines  int  `json:"lines"`
	Bytes  int  `json:"bytes"`
}

type MemChange struct {
	Id            string        `json:"id"`             // sha256 of kind + sorted file paths + their hashes; stable across checks
	Kind          string        `json:"kind"`           // delete|trim|merge|move-to-doc|add-to-index|move-here|copy-here|remove-shared|settings|review|fix
	Group         string        `json:"group"`          // ""|shared|own|switch (the split's three groups)
	Lint          bool          `json:"lint,omitempty"` // on a Review: its memory has a warning a lint rule raised (Evidence.Rule set)
	Title         string        `json:"title"`
	Note          string        `json:"note"`
	ApplyLabel    string        `json:"applylabel"` // the rail button label
	Effect        string        `json:"effect"`     // the table cell
	Files         []MemFileRef  `json:"files"`      // every file the change touches, with sha256 at check time ("" = must not exist yet)
	Evidence      []MemEvidence `json:"evidence"`
	Diffs         []MemDiff     `json:"diffs"`
	IndexDelta    MemIndexDelta `json:"indexdelta"`    // effect on Folder's MEMORY.md
	OwnIndexDelta MemIndexDelta `json:"ownindexdelta"` // effect on OwnFolder's MEMORY.md
	Op            MemOp         `json:"op"`
	Status        string        `json:"status"`       // open|applied|kept|conflict|superseded (a Review another change replaced; not pending)
	ConflictFile  string        `json:"conflictfile"` // the file whose hash changed since the check
	DecidedAt     int64         `json:"decidedat"`
	BackupUntil   int64         `json:"backupuntil"`
	ApplyId       string        `json:"applyid"`
	Body          string        `json:"body"`         // the memory's text, frontmatter stripped (Reviews and agent proposals)
	Verdict       string        `json:"verdict"`      // the reason section's sentence
	DocLines      []MemDocLine  `json:"doclines"`     // the doc lines the reason section quotes
	Source        string        `json:"source"`       // "" or "agent" (an Ask an agent proposal)
	ProposedAt    int64         `json:"proposedat"`   // unix ms
	FromReview    string        `json:"fromreview"`   // on a delete or agent proposal: the Review it came from
	SupersededBy  string        `json:"supersededby"` // on a Review: the change that took its place
	AskReason     string        `json:"askreason"`    // on a Review: the judge's reason when it found the memory fine
	AskedAt       int64         `json:"askedat"`      // unix ms
	AskedBy       string        `json:"askedby"`      // the runtime that answered
	AskError      string        `json:"askerror"`     // on a Review: a failed ask's error
}

type MemDocLine struct {
	Doc  string `json:"doc"`
	Line int    `json:"line"`
	Text string `json:"text"`
}

type MemFileRef struct {
	Path   string `json:"path"`
	Sha256 string `json:"sha256"`
}

type MemEvidence struct {
	Tone string `json:"tone"` // ok|warn|none
	Text string `json:"text"`
	Code string `json:"code"`           // the monospace tail
	Rule string `json:"rule,omitempty"` // MemRule_* on a warning a lint rule raised; "" on every other
}

type MemDiff struct {
	Path  string        `json:"path"`
	Note  string        `json:"note"`
	Lines []MemDiffLine `json:"lines"`
}

type MemDiffLine struct {
	Sign string `json:"sign"` // "-", "+" or " "
	Text string `json:"text"`
}

type MemIndexDelta struct {
	Lines int `json:"lines"`
	Bytes int `json:"bytes"`
}

// MemOp is what apply writes; folders are absolute.
type MemOp struct {
	Folder         string     `json:"folder"`      // the folder the memory files live in (the source, for split moves)
	Memories       []string   `json:"memories"`    // memory file names in Folder the change acts on
	Old            string     `json:"old"`         // trim: the exact passage
	New            string     `json:"new"`         // trim: its replacement
	IndexRemove    []string   `json:"indexremove"` // exact index lines removed from Folder's MEMORY.md
	IndexAdd       string     `json:"indexadd"`    // one index line added to IndexFolder's MEMORY.md
	IndexFolder    string     `json:"indexfolder"` // defaults to Folder
	WriteName      string     `json:"writename"`   // merge: the file written
	WriteBody      string     `json:"writebody"`
	DocPath        string     `json:"docpath"` // move-to-doc
	DocSection     string     `json:"docsection"`
	DocPassage     string     `json:"docpassage"`
	ToFolder       string     `json:"tofolder"`         // move-here / copy-here destination
	SettingsPath   string     `json:"settingspath"`     // settings: the file
	SettingsValue  string     `json:"settingsvalue"`    // settings: the autoMemoryDirectory value
	StripHarvester bool       `json:"stripharvester"`   // add-to-index: drop source/source_hash/harvested_at
	Writes         []MemWrite `json:"writes,omitempty"` // fix: every file it writes or removes, as one all-or-nothing change
}

// MemWrite is one file a fix change writes (or removes), named relative to MemOp.Folder; MEMORY.md may be one.
type MemWrite struct {
	Name   string `json:"name"`
	Body   string `json:"body"`
	Remove bool   `json:"remove,omitempty"`
}
