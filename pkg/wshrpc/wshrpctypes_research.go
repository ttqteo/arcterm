// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import "context"

// ResearchCommands is a project's experiment ledger (.arc/research.yaml), read and resolved by wavesrv, and the check of
// its papers against it (spec docs/superpowers/specs/2026-12-29-research-hub-design.md).
type ResearchCommands interface {
	ResearchLedgerCommand(ctx context.Context, data CommandResearchLedgerData) (*ResearchLedger, error)
	ResearchCheckStartCommand(ctx context.Context, data CommandResearchCheckData) error // returns once the check has started
	ResearchCheckStopCommand(ctx context.Context, data CommandResearchCheckData) error
	ResearchIgnoreCommand(ctx context.Context, data CommandResearchIgnoreData) error
}

type CommandResearchLedgerData struct {
	Root  string `json:"root"`  // the folder holding .arc
	Since string `json:"since"` // the Stamp last read, "" for none
}

type CommandResearchCheckData struct {
	Root  string `json:"root"`
	Paper string `json:"paper"` // as written in `papers`
}

type CommandResearchIgnoreData struct {
	Root   string `json:"root"`
	Paper  string `json:"paper"`  // as written in `papers`
	Key    string `json:"key"`    // the sentence's Key
	Ignore bool   `json:"ignore"` // false takes an Ignore back
}

// ResearchLedger is a ledger file with every pointer resolved. No slice of it is null, except in an Unchanged answer.
type ResearchLedger struct {
	Root        string               `json:"root"`
	File        string               `json:"file"`                // the ledger file's path
	Missing     bool                 `json:"missing,omitempty"`   // no ledger file
	Unchanged   bool                 `json:"unchanged,omitempty"` // Since still holds: nothing else is set but Root, File and Stamp
	Stamp       string               `json:"stamp"`               // changes when anything the answer was made from does
	Error       string               `json:"error,omitempty"`     // the file does not parse
	ErrorLine   int                  `json:"errorline,omitempty"` // the line of Error, 0 when unknown
	Experiments []ResearchExperiment `json:"experiments"`         // in file order
	Gaps        []ResearchGap        `json:"gaps"`                // a register's headings with no entry
	Problems    []string             `json:"problems"`            // a register that cannot be read, and why
	Papers      []ResearchPaper      `json:"papers"`
}

type ResearchExperiment struct {
	Id         string             `json:"id"`
	Title      string             `json:"title"`
	Pending    bool               `json:"pending,omitempty"` // every question is pending
	Questions  []ResearchQuestion `json:"questions"`
	Limits     []ResearchLimit    `json:"limits"` // its own first, then those other entries put on it
	Conclusion []ResearchPassage  `json:"conclusion"`
	Rule       []ResearchPassage  `json:"rule"`
	Forbidden  []ResearchPassage  `json:"forbidden"`           // what must not be written
	Signed     *ResearchCommit    `json:"signed,omitempty"`    // set whenever the file has `signed`; a commit that is not found has Hash as written and Ts 0
	RuleCheck  string             `json:"rulecheck,omitempty"` // "unchanged" | "changed" | "unknown" (signed, and it cannot be compared: Errors says why); "" when not signed
	ReadOn     string             `json:"readon,omitempty"`    // the day the result was read: "2026-12-26" or "2026-12-26 09:33"
	DayTs      int64              `json:"dayts,omitempty"`     // ms, the newest of ReadOn, the conclusion commit and the signing commit; 0 when none
	Results    *ResearchLink      `json:"results,omitempty"`
	Labels     *ResearchLink      `json:"labels,omitempty"`
	Errors     []string           `json:"errors"` // what is wrong with the entry; a question's own errors are on the question
}

type ResearchQuestion struct {
	Ask     string   `json:"ask"`
	Result  string   `json:"result"`            // "pending" | "met" | "not_met" | "described"
	Numbers string   `json:"numbers,omitempty"` // the figures behind the result, as written
	Rule    string   `json:"rule,omitempty"`    // a quote of the rule's passages
	Allowed string   `json:"allowed,omitempty"` // the sentence that may be written, quoted from the rule's passages
	Errors  []string `json:"errors"`
}

type ResearchLimit struct {
	Text      string   `json:"text"`
	From      string   `json:"from,omitempty"` // the entry that set it, "" for the entry's own
	AppliesTo []string `json:"appliesto"`      // the other entries it was put on
}

// ResearchPassage is what one pointer of the file finds.
type ResearchPassage struct {
	Where      string `json:"where"`                // "PREREG.md 12.41, part 22" or "commit 4f1c2a9be"
	File       string `json:"file,omitempty"`       // "" for a commit's message
	Line       int    `json:"line,omitempty"`       // first line in the working copy, from 1
	EndLine    int    `json:"endline,omitempty"`    // last line in the working copy
	Commit     string `json:"commit,omitempty"`     // the commit whose message Text is
	Text       string `json:"text"`                 // word for word
	SignedText string `json:"signedtext,omitempty"` // the rule as signed, only when it differs from Text
	Error      string `json:"error,omitempty"`      // why the pointer finds nothing
}

type ResearchCommit struct {
	Hash    string `json:"hash"`
	Subject string `json:"subject,omitempty"`
	Ts      int64  `json:"ts"` // ms
}

// ResearchLink is a `results` or `labels` path.
type ResearchLink struct {
	Path    string `json:"path"` // as written
	Abs     string `json:"abs"`
	Missing bool   `json:"missing,omitempty"` // not on this machine, which is no error of the entry
}

// ResearchGap is a heading of a register with no entry.
type ResearchGap struct {
	Id    string `json:"id"`
	Title string `json:"title"`
	File  string `json:"file"`
	Line  int    `json:"line"`
}

type ResearchPaper struct {
	Path      string               `json:"path"` // as written in `papers`
	Abs       string               `json:"abs"`
	Error     string               `json:"error,omitempty"` // the file is missing, or is not .html, .htm, .tex or .md
	Running   bool                 `json:"running,omitempty"`
	StartTs   int64                `json:"startts,omitempty"`   // ms, when the running check started
	LastEnd   string               `json:"lastend,omitempty"`   // "failed" | "stopped" when the last try gave no result, else ""
	LastError string               `json:"lasterror,omitempty"` // why it failed
	LastEndTs int64                `json:"lastendts,omitempty"` // ms, when the last try ended
	Result    *ResearchCheckResult `json:"result,omitempty"`    // the last check that finished, kept through a failed or stopped one
}

type ResearchCheckResult struct {
	StartTs   int64              `json:"startts"` // ms
	EndTs     int64              `json:"endts"`   // ms
	Model     string             `json:"model"`
	Changed   []string           `json:"changed"` // what differs from what the check read ("the paper", "the ledger", a passage's Where); empty is up to date
	Sentences []ResearchSentence `json:"sentences"`
	LeftOut   int                `json:"leftout"` // quotes not found in the paper
	NotRead   []string           `json:"notread"` // files a .tex loads that no finished check of this ledger covers
	Skipped   []string           `json:"skipped"` // ids of entries in error, not held against the paper
}

// ResearchSentence is a sentence of a paper that rests on an entry: fine, or saying more than an entry allows.
type ResearchSentence struct {
	Key         string `json:"key"` // names the sentence and what it was held against, for Ignore
	Quote       string `json:"quote"`
	Line        int    `json:"line"` // in the paper's file, from 1
	Fine        bool   `json:"fine,omitempty"`
	RestsOn     string `json:"restson"`               // the entry's id
	Breaks      string `json:"breaks,omitempty"`      // the id of the entry whose rule or limit it breaks, "" when Fine
	AgainstKind string `json:"againstkind,omitempty"` // "rule" | "allowed" | "forbidden" | "limit" | "pending"
	Against     string `json:"against,omitempty"`     // the text of that rule or limit
	Missing     string `json:"missing,omitempty"`     // what is missing, in the model's one sentence
	Ignored     bool   `json:"ignored,omitempty"`
}
