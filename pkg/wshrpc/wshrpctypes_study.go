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
	StudyWordAddCommand(ctx context.Context, data CommandStudyWordAddData) (*CommandStudyWordAddRtnData, error)
	StudyReviewCommand(ctx context.Context, data CommandStudyReviewData) (*StudyWordEntry, error)
	// the daily typed practice
	StudyTodayCommand(ctx context.Context) (*StudyToday, error)
	StudyTodayCheckCommand(ctx context.Context, data CommandStudyTodayCheckData) (*StudyToday, error)
	// the Study surface's Overview
	StudyOverviewCommand(ctx context.Context, data CommandStudyOverviewData) (*StudyOverview, error)
	// a sentence about the person's own work with a word of the notebook, corrected by the Chat correction (one haiku call)
	StudyUseItCommand(ctx context.Context, data CommandStudyUseItData) (*CommandStudyUseItRtnData, error)
	// the monthly test (docs/superpowers/specs/2026-12-10-study-five-features-design.md, decision 4): the month's test as
	// the cockpit may see it, one started (or resumed), the answers saved as they go, and the answers handed in to be graded
	StudyTestCommand(ctx context.Context) (*StudyTest, error)
	StudyTestStartCommand(ctx context.Context) (*StudyTest, error)
	StudyTestSaveCommand(ctx context.Context, data CommandStudyTestSaveData) (*StudyTest, error)
	StudyTestSubmitCommand(ctx context.Context, data CommandStudyTestSaveData) (*StudyTest, error)
	// the day's English report (pkg/study/report.go): its note for tomorrow written again after a failed call
	StudyReportRetryCommand(ctx context.Context) error
	// the slow read (pkg/study/read.go, docs/superpowers/specs/2026-12-13-study-listen-slow-read-design.md): the day's
	// long reply of the person's own agents, split into the parts the Read tab shows one at a time, and the check of the
	// summary the person wrote after the last part (one haiku call)
	StudyReadCommand(ctx context.Context) (*StudyRead, error)
	StudyReadCheckCommand(ctx context.Context, data CommandStudyReadCheckData) (*StudyRead, error)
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

// the sources of a word (StudyWord.Source): say is the English a SAY line gave for a Vietnamese phrase the person put into
// an English sentence, list a word of the built-in word lists that filled a day's list, hand a word typed into the Words
// tab's + Add word box, chat a word picked in Chat with Add to words, read a word picked in the Read tab's text
const (
	StudySource_Reply  = "reply"
	StudySource_Paste  = "paste"
	StudySource_Lookup = "lookup"
	StudySource_Say    = "say"
	StudySource_List   = "list"
	StudySource_Hand   = "hand"
	StudySource_Chat   = "chat"
	StudySource_Read   = "read"
)

// the fixed kinds of a mistake (StudyFix.Kind, StudyMistakeCount.Kind): pkg/study CategorizeKind maps whatever the model
// wrote, and every old log row, to one of these. Other has no tip. The Study surface's tips catalogue
// (frontend/app/view/study/studytips.ts) keys its mistake tips by the same ids.
const (
	StudyMistakeKind_Article     = "article"
	StudyMistakeKind_Plural      = "plural"
	StudyMistakeKind_ThirdS      = "third-s"
	StudyMistakeKind_Tense       = "tense"
	StudyMistakeKind_Literal     = "literal"
	StudyMistakeKind_Preposition = "preposition"
	StudyMistakeKind_WordOrder   = "word-order"
	StudyMistakeKind_Other       = "other"
)

// the events of CommandStudyCountData
const (
	StudyEvent_ViOpened    = "vi-opened"
	StudyEvent_ShortOpened = "short-opened"
	StudyEvent_Lookup      = "lookup"
)

// the CEFR levels of the monthly test (StudyTestResult.Writing, Reading, Listening, Overall), easiest first: A2 reads as
// Easy, B1 as Medium, B2 as Hard and C1 as Native
const (
	StudyCefr_A2 = "A2"
	StudyCefr_B1 = "B1"
	StudyCefr_B2 = "B2"
	StudyCefr_C1 = "C1"
)

// the states of a monthly test (StudyTest.State); a month with no test file reads as ""
const (
	StudyTestState_InProgress = "in-progress"
	StudyTestState_Done       = "done"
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
	StudyPart_Test     = "test"
	// a new day's report was made (StudyState.Report carries it): the cockpit toasts it once
	StudyPart_Report = "report"
	// the slow read changed: a long reply was kept as a candidate, the day's text was picked, or its summary was checked
	StudyPart_Read = "read"
)

// the answers of a slow read's check (StudyRead.Got): the summary names the text's main point (yes), a side point or half
// of it (partly), or neither (no)
const (
	StudyReadGot_Yes    = "yes"
	StudyReadGot_Partly = "partly"
	StudyReadGot_No     = "no"
)

// StudyChangedData is the event study:changed: which part of the study facts changed, and for the notes part the session
// whose notes did. A reader re-reads that part with the command that returns it.
type StudyChangedData struct {
	Part    string `json:"part"`              // StudyPart_*
	Session string `json:"session,omitempty"` // the notes part: the session whose notes changed
}

// StudyState is the toggle and where the person stands. OffDays is whole days since the toggle went off (0 while on or
// when never on); Nudge says to invite them back (off for more than 3 days and not snoozed). TodayDone counts the done
// items of today's practice (0-3); Due is the notebook words due now (a New word that is not in today's list is not due);
// Words is the notebook's size. NotesDir is the per-machine interview notes folder ("" when not picked).
//
// The English hours (the per-machine setting study:hours): Hours is the setting as resolved (the default spelled out when
// the setting is empty, "off" when the schedule is off), Until is the end of the hours ("18:00") while the toggle is on
// inside them, OffToday says the person turned it off inside the hours and the schedule will not turn it on again before
// the next working day. Daily is today's list of new words, with the ones already graded marked done; it is empty until
// the day's list exists.
type StudyState struct {
	EnglishOnly bool             `json:"englishonly"`
	Level       string           `json:"level"` // StudyLevel_*
	LevelSince  int64            `json:"levelsince"`
	OffDays     int              `json:"offdays"`
	Nudge       bool             `json:"nudge"`
	TodayDone   int              `json:"todaydone"`
	Due         int              `json:"due"`
	Words       int              `json:"words"`
	NotesDir    string           `json:"notesdir"`
	Until       string           `json:"until,omitempty"`
	OffToday    bool             `json:"offtoday,omitempty"`
	Hours       string           `json:"hours,omitempty"`
	Daily       []StudyDailyWord `json:"daily,omitempty"`
	// TestDue says this month's test is waiting: from the first Monday-Friday day of the month until it is submitted
	TestDue bool `json:"testdue,omitempty"`
	// OffProjects is the projects English only leaves alone, by folder name in lower case (pkg/study/projects.go)
	OffProjects []string `json:"offprojects,omitempty"`
	// Report is the newest day's English report of the last week, nil for none (pkg/study/report.go)
	Report *StudyReport `json:"report,omitempty"`
	// ReadDue says today's slow read waits: the day has a text (picked, or a candidate it would pick) and no check yet
	ReadDue bool `json:"readdue,omitempty"`
}

// the states of StudyReport.NoteState
const (
	StudyReportNote_Pending = "pending"
	StudyReportNote_Done    = "done"
	StudyReportNote_Failed  = "failed"
)

// StudyReport is one day's English report, made at 17:30 on a day of the English hours that had English study messages:
// the day's numbers, its most common mistakes (Top, each one's Week being its count that day), the words added that day,
// the reviewed words due by the end of tomorrow, and haiku's short note for tomorrow, written after the numbers.
type StudyReport struct {
	Day         string              `json:"day"` // YYYY-MM-DD
	MadeAt      int64               `json:"madeat"`
	Messages    int                 `json:"messages"` // study messages written in English
	Mistakes    int                 `json:"mistakes"`
	Top         []StudyMistakeCount `json:"top,omitempty"`
	NewWords    int                 `json:"newwords"`
	Words       []string            `json:"words,omitempty"` // up to 10 of the words added that day, oldest first
	DueTomorrow int                 `json:"duetomorrow"`
	Note        string              `json:"note,omitempty"`
	NoteState   string              `json:"notestate"` // StudyReportNote_*
}

// StudyDailyWord is one of the day's new words to learn: the word, its English definition and Vietnamese meaning, and
// whether it has been graded once (left New), which is what done means for the day.
type StudyDailyWord struct {
	Word string `json:"word,omitempty"`
	Def  string `json:"def,omitempty"`
	Vi   string `json:"vi,omitempty"`
	Done bool   `json:"done,omitempty"`
}

// CommandStudySetData changes the toggle (EnglishOnly), the level (Level, a manual Keep / Change level) or snoozes the
// nudge (Snooze: "Not this week", the nudge off for 7 days). ProjectOff adds a project English only leaves alone (a folder
// name, or a path whose last folder names it) and ProjectOn takes one out. Whatever is left empty stays as it was.
type CommandStudySetData struct {
	EnglishOnly *bool  `json:"englishonly,omitempty"`
	Level       string `json:"level,omitempty"`
	Snooze      bool   `json:"snooze,omitempty"`
	ProjectOff  string `json:"projectoff,omitempty"`
	ProjectOn   string `json:"projecton,omitempty"`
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

// StudyFix is one mistake in a message: the wrong span, the right one, a short reason in Vietnamese and the kind of the
// mistake (StudyMistakeKind_*, or the free text the model wrote before the fixed list) that the mistake log groups by.
// Tip is how the tip of the kind shows under the fix: "full" (a line under the fix), "chip" (a small tip button beside the
// kind) or empty (no tip: the kind is other, or the note is older than tips). It is decided once, when the note is stored.
type StudyFix struct {
	Wrong string `json:"wrong"`
	Right string `json:"right"`
	Why   string `json:"why,omitempty"`
	Kind  string `json:"kind,omitempty"`
	Tip   string `json:"tip,omitempty"`
}

// StudyWord is a word worth learning with the sentence it came from. Source is StudySource_*. Def is its meaning in short,
// simple English and Syn one close word for it; both are empty until they are filled, and Vi is then the meaning the card
// shows (the Vietnamese comes second, once Def is there).
type StudyWord struct {
	Word     string `json:"word"`
	Def      string `json:"def,omitempty"`
	Syn      string `json:"syn,omitempty"`
	Vi       string `json:"vi,omitempty"`
	Pos      string `json:"pos,omitempty"`
	Ipa      string `json:"ipa,omitempty"`
	Also     string `json:"also,omitempty"`
	Sentence string `json:"sentence,omitempty"`
	Source   string `json:"source,omitempty"`
}

// StudySay is one Vietnamese phrase the person put into an English sentence and the English the correction used for it
// (Vi as written, En as it stands in Better).
type StudySay struct {
	Vi string `json:"vi,omitempty"`
	En string `json:"en,omitempty"`
}

// StudyReadTip is the reading tip a reading note carries: Id is the tip ("read-skim" for a text of several paragraphs,
// "read-long-sentence" for a long sentence), and for read-long-sentence Sentence is the long sentence copied from the
// paste with its Subject and its main Verb. The tip's text itself is in the frontend's catalogue.
type StudyReadTip struct {
	Id       string `json:"id,omitempty"`
	Sentence string `json:"sentence,omitempty"`
	Subject  string `json:"subject,omitempty"`
	Verb     string `json:"verb,omitempty"`
}

// StudyNote is what study made of one message or reply, kept on this machine under (Session, Key, Kind). Kind is
// StudyKind_*, State StudyNoteState_*. A user note has a Verdict (fix: Better + Fixes + Says + Also; good: Good + Also;
// vi: InEN + Also); a reading note has Own (the typed part corrected), Words, Short, Vi and Tip; a reply note has Short, Vi
// and Words. Says are the Vietnamese phrases of a mostly English message with the English used for each: a note with any
// is a fix even when it has no Fixes. Mark is the toggle line riding on the message: "on:<Level>" on the first study
// message after the toggle went on (or the level changed), "off" on the first message sent while off in a session that
// had study messages (a note of kind mark, with no correction), "" otherwise.
type StudyNote struct {
	Session string        `json:"session"`
	Key     string        `json:"key"`
	Kind    string        `json:"kind"`
	Ts      int64         `json:"ts"`
	Mark    string        `json:"mark,omitempty"`
	State   string        `json:"state"`
	Verdict string        `json:"verdict,omitempty"`
	Better  string        `json:"better,omitempty"`
	Good    string        `json:"good,omitempty"`
	InEN    string        `json:"inen,omitempty"`
	Also    string        `json:"also,omitempty"`
	Own     string        `json:"own,omitempty"`
	Short   string        `json:"short,omitempty"`
	Vi      string        `json:"vi,omitempty"`
	Fixes   []StudyFix    `json:"fixes,omitempty"`
	Words   []StudyWord   `json:"words,omitempty"`
	Says    []StudySay    `json:"says,omitempty"`
	Tip     *StudyReadTip `json:"tip,omitempty"`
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
// ("looked up", "you wrote it", "word list"). Seen is how often the word came again after it was added. Waiting marks a
// New word that is not in today's list: it is not due, not counted in Due and not in the review queue until a day's list
// takes it.
type StudyWordEntry struct {
	StudyWord
	Added    int64    `json:"added"`
	Due      int64    `json:"due"`
	Interval float64  `json:"interval"`
	Strength int      `json:"strength"`
	Reps     int      `json:"reps"`
	Lapses   int      `json:"lapses"`
	Tags     []string `json:"tags,omitempty"`
	Seen     int      `json:"seen,omitempty"`
	Waiting  bool     `json:"waiting,omitempty"`
}

// StudyMistakeCount is one mistake pattern: its kind (StudyMistakeKind_*; the Tips table shows its label), an example,
// how often last week and in all. Wrong and Right are the newest real example split into the person's own span and the
// right one, for the Tips table; Example is the same pair as "wrong → right".
type StudyMistakeCount struct {
	Kind    string `json:"kind"`
	Example string `json:"example,omitempty"`
	Week    int    `json:"week"`
	Total   int    `json:"total"`
	Wrong   string `json:"wrong,omitempty"`
	Right   string `json:"right,omitempty"`
}

// CommandStudyWordsRtnData is the notebook and the repeated mistakes the Notebook tab lists.
type CommandStudyWordsRtnData struct {
	Words    []StudyWordEntry    `json:"words"`
	Mistakes []StudyMistakeCount `json:"mistakes"`
}

// CommandStudyWordAddData adds a word by hand: the Words tab's + Add word box, Chat's Add to words and Quick translate's
// Add to notebook.
type CommandStudyWordAddData struct {
	Word     string `json:"word"`
	Vi       string `json:"vi,omitempty"`
	Sentence string `json:"sentence,omitempty"`
	Source   string `json:"source,omitempty"` // StudySource_*; empty is lookup
}

// CommandStudyWordAddRtnData is the card as the notebook has it after the add. Existed says the notebook already had the
// word, so nothing new was added ("already there" is not an error).
type CommandStudyWordAddRtnData struct {
	Word    StudyWordEntry `json:"word"`
	Existed bool           `json:"existed,omitempty"`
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
	// Tests are the finished monthly tests' results, oldest first (the Overview's level lines); empty with none
	Tests []StudyTestResult `json:"tests,omitempty"`
	// ReadDays is the days of this week whose slow read was checked (the Overview's Slow reads tile, "<n> of 7")
	ReadDays int `json:"readdays,omitempty"`
}

// CommandStudyOverviewData picks the range of the Overview's charts and lists: 4 or 12 weeks, 0 for all.
type CommandStudyOverviewData struct {
	Weeks int `json:"weeks"`
}

// CommandStudyUseItData is a sentence the person wrote with Word, a word of their notebook, about their own work.
type CommandStudyUseItData struct {
	Word     string `json:"word"`
	Sentence string `json:"sentence"`
}

// CommandStudyUseItRtnData is the correction of that sentence as a user note's fields (Verdict is StudyVerdict_*), and
// whether it counts as the person using the word right (Used): then the word gained the tag "you wrote it".
type CommandStudyUseItRtnData struct {
	Verdict string     `json:"verdict,omitempty"`
	Better  string     `json:"better,omitempty"`
	Good    string     `json:"good,omitempty"`
	Fixes   []StudyFix `json:"fixes,omitempty"`
	Used    bool       `json:"used,omitempty"`
}

// StudyTestQuestion is one multiple-choice question of the monthly test's reading or listening part. Answer is the index
// of the right choice and Picked the index the person chose; the cockpit gets Answer as -1 until the test is submitted,
// and Picked is -1 while the question is unanswered.
type StudyTestQuestion struct {
	Question string   `json:"question"`
	Choices  []string `json:"choices"`
	Answer   int      `json:"answer"`
	Picked   int      `json:"picked"`
}

// StudyTestPart is the reading or the listening part: its text and its questions. The cockpit gets the listening text
// empty until the test is submitted (the text stays hidden while the person listens).
type StudyTestPart struct {
	Text      string              `json:"text"`
	Questions []StudyTestQuestion `json:"questions"`
}

// StudyTestResult is a graded monthly test. Writing, Reading, Listening and Overall are CEFR levels (StudyCefr_*); the
// reading and listening levels come from the share of right answers, the writing level from the model's grading. Rubric
// is one line each on grammar, words and clarity, WorkOn two lines on what to work on. Level is the person's level at
// submit and Suggest the level (StudyLevel_*) the result points to, set only when Overall is two or more steps from Level:
// the result never changes the level by itself. Submitted is Unix ms.
type StudyTestResult struct {
	Month          string   `json:"month"` // YYYY-MM
	Writing        string   `json:"writing"`
	Reading        string   `json:"reading"`
	Listening      string   `json:"listening"`
	Overall        string   `json:"overall"`
	ReadingRight   int      `json:"readingright"`
	ReadingTotal   int      `json:"readingtotal"`
	ListeningRight int      `json:"listeningright"`
	ListeningTotal int      `json:"listeningtotal"`
	Rubric         []string `json:"rubric,omitempty"`
	WorkOn         []string `json:"workon,omitempty"`
	Level          string   `json:"level,omitempty"`
	Suggest        string   `json:"suggest,omitempty"`
	Submitted      int64    `json:"submitted"`
}

// StudyTest is one month's test as the cockpit sees it (the vault file study/tests/YYYY-MM.json with the answers hidden).
// State is StudyTestState_*, "" when the month has no test yet. Writing is the person's text so far; Reading and Listening
// hold the questions with Picked filled in; Result is set once the state is done.
type StudyTest struct {
	Month         string           `json:"month"` // YYYY-MM
	State         string           `json:"state,omitempty"`
	Started       int64            `json:"started,omitempty"`
	WritingPrompt string           `json:"writingprompt,omitempty"`
	Writing       string           `json:"writing,omitempty"`
	Reading       *StudyTestPart   `json:"reading,omitempty"`
	Listening     *StudyTestPart   `json:"listening,omitempty"`
	Result        *StudyTestResult `json:"result,omitempty"`
}

// CommandStudyTestSaveData is the answers so far (save) or the final ones (submit): the writing text and, per question,
// the index of the choice picked in the reading and listening parts (-1 for a question left blank).
type CommandStudyTestSaveData struct {
	Writing   string `json:"writing"`
	Reading   []int  `json:"reading"`
	Listening []int  `json:"listening"`
}

// StudyRead is the day's slow read as the cockpit sees it: Date is the day (YYYY-MM-DD, wavesrv's clock); From is the
// day the reply was written and Project the base name of the folder its agent worked in ("" for none); Words is the
// text's prose word count; Blocks are the text's parts, the ones the Read tab shows one at a time. No Blocks means the day
// has nothing to read yet. Once the person's summary is checked, Answer is that summary, Got is StudyReadGot_*, Main the
// text's main point in one sentence, Missed what the summary left out (for partly and no), Fixes the mistakes in the
// summary's English, and Done is true.
type StudyRead struct {
	Date    string     `json:"date"`
	From    string     `json:"from,omitempty"`
	Project string     `json:"project,omitempty"`
	Words   int        `json:"words,omitempty"`
	Blocks  []string   `json:"blocks,omitempty"`
	Answer  string     `json:"answer,omitempty"`
	Got     string     `json:"got,omitempty"`
	Main    string     `json:"main,omitempty"`
	Missed  string     `json:"missed,omitempty"`
	Fixes   []StudyFix `json:"fixes,omitempty"`
	Done    bool       `json:"done,omitempty"`
}

// CommandStudyReadCheckData checks the summary Answer of the slow read of Date (today, or yesterday for a read finished
// after midnight).
type CommandStudyReadCheckData struct {
	Date   string `json:"date"`
	Answer string `json:"answer"`
}
