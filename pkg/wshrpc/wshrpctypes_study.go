// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshrpc

import "context"

// StudyCommands is arcterm's English study mode (pkg/study, docs/superpowers/specs/2026-12-09-english-study-mode-design.md).
// wavesrv owns every study fact (the toggle, the level, each message's correction note, the notebook, the daily counters
// and the Monday recap); the `wsh agent-hook` context line, the arc mod inside the agent's claude and the cockpit only
// ask it through these commands.
type StudyCommands interface {
	// the toggle and the level; StudyState also runs the Monday re-evaluation when its week has no recap yet
	StudyStateCommand(ctx context.Context) (*StudyState, error)
	StudySetCommand(ctx context.Context, data CommandStudySetData) (*StudyState, error)
	// the synchronous UserPromptSubmit hook: the level's context line ("" when off or not eligible), and the record of
	// the message it makes if the mod's begin has not yet
	StudyPromptCommand(ctx context.Context, data CommandStudyPromptData) (*CommandStudyPromptRtnData, error)
	// the arc mod's half (pkg/chatsuggest Hooks pattern): begin a message's or a reply's call, run it in the agent's own
	// claude, end it with the model's answer
	StudyHookBeginCommand(ctx context.Context, data CommandStudyHookBeginData) (*CommandStudyHookBeginRtnData, error)
	StudyHookEndCommand(ctx context.Context, data CommandStudyHookEndData) error
	// Chat's half: a session's notes, and the headless fallback for a note still pending when someone is looking at it
	StudyNotesCommand(ctx context.Context, data CommandStudyNotesData) (*CommandStudyNotesRtnData, error)
	StudyNoteAskCommand(ctx context.Context, data CommandStudyNoteAskData) (*StudyNote, error)
	// counters the cockpit sees first: a summary opened, a word looked up
	StudyCountCommand(ctx context.Context, data CommandStudyCountData) error
	// the notebook
	StudyWordsCommand(ctx context.Context) (*CommandStudyWordsRtnData, error)
	StudyWordAddCommand(ctx context.Context, data CommandStudyWordAddData) (*StudyWordEntry, error)
	StudyReviewCommand(ctx context.Context, data CommandStudyReviewData) (*StudyWordEntry, error)
	// the daily typed practice
	StudyTodayCommand(ctx context.Context) (*StudyToday, error)
	StudyTodayCheckCommand(ctx context.Context, data CommandStudyTodayCheckData) (*StudyToday, error)
	// the Study surface's Overview
	StudyOverviewCommand(ctx context.Context, data CommandStudyOverviewData) (*StudyOverview, error)
}

// the levels (StudyState.Level), easiest first
const (
	StudyLevel_Easy   = "Easy"
	StudyLevel_Medium = "Medium"
	StudyLevel_Hard   = "Hard"
	StudyLevel_Native = "Native"
)

// the kinds of a note (StudyNote.Kind) and of a hook call (CommandStudyHookBeginData.Kind: user or reply; wavesrv decides
// reading from a message that holds a long paste)
const (
	StudyKind_User    = "user"
	StudyKind_Reading = "reading"
	StudyKind_Reply   = "reply"
	StudyKind_Mark    = "mark"
)

// the states of a note (StudyNote.State)
const (
	StudyNoteState_Pending = "pending"
	StudyNoteState_Done    = "done"
	StudyNoteState_Failed  = "failed"
)

// the verdicts of a user note (StudyNote.Verdict): English with mistakes, English that is fine, Vietnamese
const (
	StudyVerdict_Fix  = "fix"
	StudyVerdict_Good = "good"
	StudyVerdict_Vi   = "vi"
)

// the sources of a word (StudyWord.Source)
const (
	StudySource_Reply  = "reply"
	StudySource_Paste  = "paste"
	StudySource_Lookup = "lookup"
)

// the events of CommandStudyCountData
const (
	StudyEvent_ViOpened    = "vi-opened"
	StudyEvent_ShortOpened = "short-opened"
	StudyEvent_Lookup      = "lookup"
)

// the grades of CommandStudyReviewData
const (
	StudyGrade_Again = "again"
	StudyGrade_Hard  = "hard"
	StudyGrade_Good  = "good"
	StudyGrade_Easy  = "easy"
)

// the parts of StudyChangedData (the event study:changed)
const (
	StudyPart_State    = "state"
	StudyPart_Notes    = "notes"
	StudyPart_Words    = "words"
	StudyPart_Today    = "today"
	StudyPart_Overview = "overview"
)

// StudyChangedData is the event study:changed: which part of the study facts changed, and for the notes part the session
// whose notes did. A reader re-reads that part with the command that returns it.
type StudyChangedData struct {
	Part    string `json:"part"`              // StudyPart_*
	Session string `json:"session,omitempty"` // the notes part: the session whose notes changed
}

// StudyState is the toggle and where the person stands. OffDays is whole days since the toggle went off (0 while on or
// when never on); Nudge says to invite them back (off for more than 3 days and not snoozed). TodayDone counts the done
// items of today's practice (0-3); Due is the notebook words due now; Words is the notebook's size. NotesDir is the
// per-machine interview notes folder ("" when not picked).
type StudyState struct {
	EnglishOnly bool   `json:"englishonly"`
	Level       string `json:"level"` // StudyLevel_*
	LevelSince  int64  `json:"levelsince"`
	OffDays     int    `json:"offdays"`
	Nudge       bool   `json:"nudge"`
	TodayDone   int    `json:"todaydone"`
	Due         int    `json:"due"`
	Words       int    `json:"words"`
	NotesDir    string `json:"notesdir"`
}

// CommandStudySetData changes the toggle (EnglishOnly), the level (Level, a manual Keep / Change level) or snoozes the
// nudge (Snooze: "Not this week", the nudge off for 7 days). Whatever is left empty stays as it was.
type CommandStudySetData struct {
	EnglishOnly *bool  `json:"englishonly,omitempty"`
	Level       string `json:"level,omitempty"`
	Snooze      bool   `json:"snooze,omitempty"`
}

// CommandStudyPromptData is the person's prompt as the UserPromptSubmit hook sees it.
type CommandStudyPromptData struct {
	BlockId string `json:"blockid"`
	Session string `json:"session"`
	Prompt  string `json:"prompt"`
}

// CommandStudyPromptRtnData is the context line the hook prints; empty when study is off or the agent is not eligible.
type CommandStudyPromptRtnData struct {
	Context string `json:"context"`
}

// CommandStudyHookBeginData is the message or reply the arc mod begins a call for. Kind is user or reply; wavesrv decides
// reading when a user message holds a long paste.
type CommandStudyHookBeginData struct {
	BlockId string `json:"blockid"`
	Session string `json:"session"`
	Kind    string `json:"kind"`
	Text    string `json:"text"`
}

// CommandStudyHookBeginRtnData is the completion the mod runs and the key it ends the call with; an empty Key means
// there is nothing to do (study off, not eligible, too short, already done).
type CommandStudyHookBeginRtnData struct {
	Key    string `json:"key"`
	System string `json:"system"`
	Prompt string `json:"prompt"`
}

// CommandStudyHookEndData is the model's answer to the call Key names, or Failed when the mod got none.
type CommandStudyHookEndData struct {
	Key    string `json:"key"`
	Text   string `json:"text,omitempty"`
	Failed bool   `json:"failed,omitempty"`
}

// StudyFix is one mistake in a message: the wrong span, the right one, a short reason in Vietnamese and a short English
// label of the mistake pattern ("past tense in stories", "is + verb") that the mistake log groups by.
type StudyFix struct {
	Wrong string `json:"wrong"`
	Right string `json:"right"`
	Why   string `json:"why,omitempty"`
	Kind  string `json:"kind,omitempty"`
}

// StudyWord is a word worth learning with the sentence it came from. Source is StudySource_*.
type StudyWord struct {
	Word     string `json:"word"`
	Vi       string `json:"vi,omitempty"`
	Pos      string `json:"pos,omitempty"`
	Ipa      string `json:"ipa,omitempty"`
	Also     string `json:"also,omitempty"`
	Sentence string `json:"sentence,omitempty"`
	Source   string `json:"source,omitempty"`
}

// StudyNote is what study made of one message or reply, kept on this machine under (Session, Key, Kind). Kind is
// StudyKind_*, State StudyNoteState_*. A user note has a Verdict (fix: Better + Fixes + Also; good: Good + Also; vi: InEN
// + Also); a reading note has Own (the typed part corrected), Words, Short and Vi; a reply note has Short, Vi and Words.
// Mark is the toggle line riding on the message: "on:<Level>" on the first study message after the toggle went on (or
// the level changed), "off" on the first message sent while off in a session that had study messages (a note of kind
// mark, with no correction), "" otherwise.
type StudyNote struct {
	Session string      `json:"session"`
	Key     string      `json:"key"`
	Kind    string      `json:"kind"`
	Ts      int64       `json:"ts"`
	Mark    string      `json:"mark,omitempty"`
	State   string      `json:"state"`
	Verdict string      `json:"verdict,omitempty"`
	Better  string      `json:"better,omitempty"`
	Good    string      `json:"good,omitempty"`
	InEN    string      `json:"inen,omitempty"`
	Also    string      `json:"also,omitempty"`
	Own     string      `json:"own,omitempty"`
	Short   string      `json:"short,omitempty"`
	Vi      string      `json:"vi,omitempty"`
	Fixes   []StudyFix  `json:"fixes,omitempty"`
	Words   []StudyWord `json:"words,omitempty"`
}

// CommandStudyNotesData asks for one session's notes.
type CommandStudyNotesData struct {
	Session string `json:"session"`
}

// CommandStudyNotesRtnData is a session's notes, oldest first.
type CommandStudyNotesRtnData struct {
	Notes []StudyNote `json:"notes"`
}

// CommandStudyNoteAskData asks for the note of a message (Kind user) or a reply (Kind reply) whose note is still pending
// or missing: wavesrv waits for the mod a moment, then runs claude headless on haiku. The answer is the note as it is
// then (a failed call is state failed).
type CommandStudyNoteAskData struct {
	BlockId string `json:"blockid"`
	Session string `json:"session"`
	Kind    string `json:"kind"`
	Text    string `json:"text"`
}

// CommandStudyCountData counts one event. vi-opened and short-opened count once per (session, key, event); lookup counts
// every call, the client sending one per Quick translate result.
type CommandStudyCountData struct {
	Event   string `json:"event"` // StudyEvent_*
	Session string `json:"session,omitempty"`
	Key     string `json:"key,omitempty"`
}

// StudyWordEntry is a notebook word with its review state: when it was added, when it is next due (Unix ms), the interval
// in days, its strength (0 New/never reviewed, 1-2 Learning, 3 Known), the reviews and the lapses, and its tags
// ("looked up", "you wrote it").
type StudyWordEntry struct {
	StudyWord
	Added    int64    `json:"added"`
	Due      int64    `json:"due"`
	Interval float64  `json:"interval"`
	Strength int      `json:"strength"`
	Reps     int      `json:"reps"`
	Lapses   int      `json:"lapses"`
	Tags     []string `json:"tags,omitempty"`
}

// StudyMistakeCount is one mistake pattern: its label, an example, how often last week and in all.
type StudyMistakeCount struct {
	Kind    string `json:"kind"`
	Example string `json:"example,omitempty"`
	Week    int    `json:"week"`
	Total   int    `json:"total"`
}

// CommandStudyWordsRtnData is the notebook and the repeated mistakes the Notebook tab lists.
type CommandStudyWordsRtnData struct {
	Words    []StudyWordEntry    `json:"words"`
	Mistakes []StudyMistakeCount `json:"mistakes"`
}

// CommandStudyWordAddData adds a word by hand (Quick translate's Add to notebook).
type CommandStudyWordAddData struct {
	Word     string `json:"word"`
	Vi       string `json:"vi,omitempty"`
	Sentence string `json:"sentence,omitempty"`
	Source   string `json:"source,omitempty"` // StudySource_*; empty is lookup
}

// CommandStudyReviewData grades one review of a word: again, hard, good or easy.
type CommandStudyReviewData struct {
	Word  string `json:"word"`
	Grade string `json:"grade"` // StudyGrade_*
}

// StudyTodayItem is one of the day's three practice questions (Kind intro, star or technical): where it came from (File
// and Heading, empty for intro and the built-in questions), the person's Answer once checked, its Fixes, the short
// spoken version ReadAloud, and whether it is Done.
type StudyTodayItem struct {
	Kind      string     `json:"kind"`
	Question  string     `json:"question"`
	File      string     `json:"file,omitempty"`
	Heading   string     `json:"heading,omitempty"`
	Answer    string     `json:"answer,omitempty"`
	ReadAloud string     `json:"readaloud,omitempty"`
	Fixes     []StudyFix `json:"fixes,omitempty"`
	Done      bool       `json:"done"`
}

// StudyToday is the day's practice. Summary is set once all three are done ("Most common slip: <kind>"); NotesDir is the
// interview notes folder in use ("" when the questions are the built-in ones and Today asks to pick one).
type StudyToday struct {
	Date     string           `json:"date"`
	Items    []StudyTodayItem `json:"items"`
	Summary  string           `json:"summary,omitempty"`
	NotesDir string           `json:"notesdir,omitempty"`
}

// CommandStudyTodayCheckData checks the answer to item Index of today's practice.
type CommandStudyTodayCheckData struct {
	Index  int    `json:"index"`
	Answer string `json:"answer"`
}

// StudyRecap is one Monday's re-evaluation: the week it covers (YYYY-Www, From to To as dates), the level move and its
// reason, the most repeated mistakes and the words worth keeping.
type StudyRecap struct {
	Week     string              `json:"week"`
	From     string              `json:"from"`
	To       string              `json:"to"`
	OldLevel string              `json:"oldlevel"`
	NewLevel string              `json:"newlevel"`
	Reason   string              `json:"reason"`
	Top      []StudyMistakeCount `json:"top,omitempty"`
	Words    []string            `json:"words,omitempty"`
}

// StudyWeekPoint is one week of the Overview's two charts.
type StudyWeekPoint struct {
	Week           string  `json:"week"`
	MistakesPerMsg float64 `json:"mistakespermsg"`
	Level          string  `json:"level"`
}

// StudyOverview is the Study surface's Overview: the latest recap, the four numbers (this week and last), the charts'
// weeks, the repeated mistakes, the older recaps, and the notebook's Learned (Known) and Due counts.
type StudyOverview struct {
	Recap              *StudyRecap         `json:"recap,omitempty"`
	EnglishPct         int                 `json:"englishpct"`
	EnglishPctLast     int                 `json:"englishpctlast"`
	MistakesPerMsg     float64             `json:"mistakespermsg"`
	MistakesPerMsgLast float64             `json:"mistakespermsglast"`
	ViOpened           int                 `json:"viopened"`
	Replies            int                 `json:"replies"`
	PracticeDays       int                 `json:"practicedays"`
	Weeks              []StudyWeekPoint    `json:"weeks"`
	Mistakes           []StudyMistakeCount `json:"mistakes"`
	Recaps             []StudyRecap        `json:"recaps"`
	Learned            int                 `json:"learned"`
	Due                int                 `json:"due"`
}

// CommandStudyOverviewData picks the range of the Overview's charts and lists: 4 or 12 weeks, 0 for all.
type CommandStudyOverviewData struct {
	Weeks int `json:"weeks"`
}
