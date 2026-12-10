// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The Service tests are an external package (study_test) like the store tests: they run the commands the way the RPC
// layer does, on temp dirs, with a stub in the place of the model and a stub publisher in the place of the event broker.
// Their helpers carry the prefix svc, so they cannot collide with the other test files' of this package.
package study_test

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	. "github.com/wavetermdev/waveterm/pkg/study"
	"github.com/wavetermdev/waveterm/pkg/sysmsg"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// svcRunner is the model: it answers each call by the words of its system prompt, counts the calls and can be slowed or
// failed.
type svcRunner struct {
	mu      sync.Mutex
	systems []string
	delay   time.Duration
	err     error
	// the answer of each kind of call
	user, reading, reply, questions, check, report string
	tags                                           func(prompt string) string
}

func (r *svcRunner) run(ctx context.Context, system, prompt string) (string, error) {
	r.mu.Lock()
	r.systems = append(r.systems, system)
	delay, err := r.delay, r.err
	r.mu.Unlock()
	if delay > 0 {
		select {
		case <-time.After(delay):
		case <-ctx.Done():
			return "", ctx.Err()
		}
	}
	if err != nil {
		return "", err
	}
	switch {
	case strings.Contains(system, "the note at the end of a day's English report"):
		return r.report, nil
	case strings.Contains(system, "who writes to a coding agent"):
		return r.user, nil
	case strings.Contains(system, "long English text pasted"):
		return r.reading, nil
	case strings.Contains(system, "read a coding agent's reply"):
		return r.reply, nil
	case strings.Contains(system, "interview practice questions"):
		return r.questions, nil
	case strings.Contains(system, "sort the sections"):
		if r.tags != nil {
			return r.tags(prompt), nil
		}
	case strings.Contains(system, "answers to interview questions by typing"):
		return r.check, nil
	}
	return "", errors.New("the stub does not know this call")
}

func (r *svcRunner) calls() int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return len(r.systems)
}

// svcEvents is the stub publisher.
type svcEvents struct {
	mu   sync.Mutex
	list []wshrpc.StudyChangedData
}

func (e *svcEvents) add(d wshrpc.StudyChangedData) {
	e.mu.Lock()
	e.list = append(e.list, d)
	e.mu.Unlock()
}

// count is how many events of this part were published (a session of "" matches any).
func (e *svcEvents) count(part, session string) int {
	e.mu.Lock()
	defer e.mu.Unlock()
	n := 0
	for _, d := range e.list {
		if d.Part == part && (session == "" || d.Session == session) {
			n++
		}
	}
	return n
}

type svcEnv struct {
	svc                            *Service
	clock                          *testClock
	vault                          Vault
	notes                          Notes
	vaultDir, machineDir, notesDir string
	blockDir                       string // the working folder of every block's agent
	run                            *svcRunner
	events                         *svcEvents
}

const (
	svcBlock   = "block-1"
	svcSession = "sess-1"
	// seven words, so it is a study message
	svcMsg = "can you check why the build is fail"
)

// the model's answers
const (
	svcUserFix = "BETTER: Can you check why the build is failing?\n" +
		"FIX: is fail => is failing | Sau \"is\" dùng V-ing. | is + verb\n" +
		"FIX: can you check => could you check | Lịch sự hơn một chút. | modal verbs\n" +
		"ALSO: Why is the build red?"
	svcUserGood = "GOOD: \"heads-up\" is the right word here. Dùng rất tự nhiên.\nALSO: FYI, the build is red."
	svcReply    = "SHORT: The build failed. One test is flaky.\nVI: Build bị lỗi. Có một test không ổn định.\n" +
		"WORD: flaky | không ổn định | adj | /ˈfleɪki/ | One test is flaky and fails at random."
	svcReading = "OWN: Please explain this article to me.\nWORD: rollback | hoàn tác | noun | /ˈroʊlbæk/ | We did a rollback after the outage.\n" +
		"SHORT: The text is about an outage.\nVI: Bài nói về một sự cố."
)

func newSvcEnv(t *testing.T) *svcEnv {
	t.Helper()
	e := &svcEnv{
		clock:      &testClock{t: at(2026, time.December, 9, 10, 0)},
		vaultDir:   t.TempDir(),
		machineDir: t.TempDir(),
		run:        &svcRunner{user: svcUserFix, reading: svcReading, reply: svcReply},
		events:     &svcEvents{},
	}
	e.vault = Vault{Dir: e.vaultDir, Now: e.clock.Now}
	e.notes = Notes{Dir: e.machineDir, Now: e.clock.Now}
	e.svc = e.service()
	return e
}

// service is a Service on the env's dirs; a second one is a wavesrv restart.
func (e *svcEnv) service() *Service {
	return New(Config{
		VaultDir:   e.vaultDir,
		MachineDir: e.machineDir,
		NotesDir:   func() string { return e.notesDir },
		BlockDir:   func(string) string { return e.blockDir },
		// no word lists, so a test of the notebook never finds the lists' words in it; a test that wants lists passes its own
		Decks:      func() []Deck { return nil },
		Run:        e.run.run,
		Publish:    e.events.add,
		Now:        e.clock.Now,
		HookAppear: 20 * time.Millisecond,
		HookMax:    400 * time.Millisecond,
	})
}

func (e *svcEnv) on(t *testing.T) {
	t.Helper()
	yes := true
	if _, err := e.svc.Set(context.Background(), wshrpc.CommandStudySetData{EnglishOnly: &yes}); err != nil {
		t.Fatal(err)
	}
}

func (e *svcEnv) off(t *testing.T) {
	t.Helper()
	no := false
	if _, err := e.svc.Set(context.Background(), wshrpc.CommandStudySetData{EnglishOnly: &no}); err != nil {
		t.Fatal(err)
	}
}

func (e *svcEnv) prompt(t *testing.T, text string) string {
	t.Helper()
	line, err := e.svc.Prompt(context.Background(), wshrpc.CommandStudyPromptData{BlockId: svcBlock, Session: svcSession, Prompt: text})
	if err != nil {
		t.Fatal(err)
	}
	return line
}

func (e *svcEnv) begin(t *testing.T, kind, text string) wshrpc.CommandStudyHookBeginRtnData {
	t.Helper()
	call, err := e.svc.HookBegin(context.Background(), wshrpc.CommandStudyHookBeginData{BlockId: svcBlock, Session: svcSession, Kind: kind, Text: text})
	if err != nil {
		t.Fatal(err)
	}
	return call
}

func (e *svcEnv) end(t *testing.T, key, answer string) {
	t.Helper()
	if err := e.svc.HookEnd(context.Background(), wshrpc.CommandStudyHookEndData{Key: key, Text: answer}); err != nil {
		t.Fatal(err)
	}
}

func (e *svcEnv) note(t *testing.T, kind, text string) wshrpc.StudyNote {
	t.Helper()
	n, ok := e.notes.Get(svcSession, Key(text), kind)
	if !ok {
		t.Fatalf("no %s note of %q; the session holds %+v", kind, text, e.notes.List(svcSession))
	}
	return n
}

func (e *svcEnv) day() Day { return e.vault.Day(e.clock.Now()) }

func svcWordOf(t *testing.T, v Vault, word string) wshrpc.StudyWordEntry {
	t.Helper()
	for _, w := range v.Words() {
		if strings.EqualFold(w.Word, word) {
			return w
		}
	}
	t.Fatalf("the notebook has no %q: %+v", word, v.Words())
	return wshrpc.StudyWordEntry{}
}

func svcPaste(words int) string {
	return "<pasted_content id=\"p1\">" + strings.TrimSpace(strings.Repeat("outage ", words)) + "</pasted_content id=\"p1\">"
}

func TestServicePromptWhileOnGivesTheContextLineAPendingNoteAndTheMark(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)

	if line := e.prompt(t, svcMsg); line != ContextLine(wshrpc.StudyLevel_Easy) || line == "" {
		t.Fatalf("Prompt = %q, want the Easy context line", line)
	}
	note := e.note(t, wshrpc.StudyKind_User, svcMsg)
	if note.State != wshrpc.StudyNoteState_Pending || note.Mark != "on:Easy" || note.Ts != e.clock.Now().UnixMilli() {
		t.Errorf("the note = %+v, want pending, marked on:Easy, with the time in Unix ms", note)
	}
	if got := e.day().Messages; got != 1 {
		t.Errorf("Messages = %d, want the study message counted", got)
	}
	if e.events.count(wshrpc.StudyPart_Notes, svcSession) != 1 {
		t.Errorf("the pending note was not published: %+v", e.events.list)
	}

	// the same message again is the same note: no second count, no second line
	e.prompt(t, svcMsg)
	if got := e.day().Messages; got != 1 || len(e.notes.List(svcSession)) != 1 {
		t.Errorf("the same message made a second record: %d counted, %+v", got, e.notes.List(svcSession))
	}
	// the next message has no line: the toggle was already on at that level
	other := "please run the tests again after the fix"
	e.prompt(t, other)
	if n := e.note(t, wshrpc.StudyKind_User, other); n.Mark != "" {
		t.Errorf("the second message carries the line %q", n.Mark)
	}
	if got := e.day().Messages; got != 2 {
		t.Errorf("Messages = %d, want 2", got)
	}
}

func TestServicePromptKeepsTheLineForWhatIsNoStudyMessage(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	for _, text := range []string{"ok", "/clear", "! git status"} {
		if line := e.prompt(t, text); line == "" {
			t.Errorf("Prompt(%q) = no line: the agent still writes English to a short reply", text)
		}
	}
	if list := e.notes.List(svcSession); len(list) != 0 {
		t.Errorf("a command or a short reply made notes: %+v", list)
	}
	if got := e.day().Messages; got != 0 {
		t.Errorf("Messages = %d, want none counted", got)
	}
	// no block or session to keep a record under: nothing
	for _, d := range []wshrpc.CommandStudyPromptData{
		{Session: svcSession, Prompt: svcMsg},
		{BlockId: svcBlock, Prompt: svcMsg},
	} {
		if line, err := e.svc.Prompt(context.Background(), d); line != "" || err != nil {
			t.Errorf("Prompt(%+v) = %q, %v, want nothing", d, line, err)
		}
	}
}

func TestServiceAMessageArctermSentGetsNoCheck(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	const nudge = "The app restarted while you were working. Check the working tree and carry on where you left off."
	sysmsg.Note(svcBlock, nudge)
	if line := e.prompt(t, nudge); line == "" {
		t.Error("Prompt of arcterm's nudge gave no line: the reply is still in the level's English")
	}
	if call := e.begin(t, wshrpc.StudyKind_User, nudge); call.Key != "" {
		t.Errorf("HookBegin of arcterm's nudge began a call: %+v", call)
	}
	if call := e.begin(t, wshrpc.StudyKind_Reply, "I checked the tree and the tests pass now."); call.Key != "" {
		t.Errorf("the reply to arcterm's nudge began a call: %+v", call)
	}
	if list := e.notes.List(svcSession); len(list) != 0 {
		t.Errorf("arcterm's nudge made notes: %+v", list)
	}
	if got := e.day().Messages; got != 0 {
		t.Errorf("Messages = %d, want arcterm's nudge not counted", got)
	}
	// the person's own message after it is checked as ever
	if call := e.begin(t, wshrpc.StudyKind_User, svcMsg); call.Key == "" {
		t.Error("the person's message after the nudge got no call")
	}
}

func TestServicePromptWhileOffGivesNothingAndOneOffMark(t *testing.T) {
	e := newSvcEnv(t)

	// a session that never had a study message gets no line
	if line := e.prompt(t, svcMsg); line != "" {
		t.Fatalf("Prompt while off = %q, want nothing", line)
	}
	if list := e.notes.List(svcSession); len(list) != 0 {
		t.Fatalf("a session with no study message got a record while off: %+v", list)
	}

	e.on(t)
	e.prompt(t, "first message with study on")
	e.off(t)
	// a command is passed over: the line waits for a message it can be drawn over
	if line := e.prompt(t, "/clear"); line != "" || len(e.notes.List(svcSession)) != 1 {
		t.Fatalf("a command while off: %q, %+v", line, e.notes.List(svcSession))
	}
	before := e.events.count(wshrpc.StudyPart_Notes, svcSession)
	msg := "ok merge vào main đi"
	if line := e.prompt(t, msg); line != "" {
		t.Fatalf("Prompt while off = %q, want nothing", line)
	}
	mark := e.note(t, wshrpc.StudyKind_Mark, msg)
	if mark.Mark != "off" || mark.State != wshrpc.StudyNoteState_Done {
		t.Errorf("the off record = %+v, want a done mark note of off", mark)
	}
	if e.events.count(wshrpc.StudyPart_Notes, svcSession) != before+1 {
		t.Error("the off line was not published")
	}
	e.prompt(t, "and one more message while it is off")
	marks := 0
	for _, n := range e.notes.List(svcSession) {
		if n.Kind == wshrpc.StudyKind_Mark {
			marks++
		}
	}
	if marks != 1 {
		t.Errorf("%d off marks, want exactly one", marks)
	}
}

func TestServiceBeginAndEndStoreTheNoteTheMistakesAndTheCounters(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	if err := e.vault.AddWords([]wshrpc.StudyWord{{Word: "build"}, {Word: "check"}}); err != nil {
		t.Fatal(err)
	}
	e.prompt(t, svcMsg) // the hook comes first, as it usually does

	call := e.begin(t, wshrpc.StudyKind_User, svcMsg)
	if call.Key == "" || call.System == "" || !strings.Contains(call.Prompt, svcMsg) {
		t.Fatalf("begin = %+v, want a key and the call for the message", call)
	}
	if call.Key == Key(svcMsg) || !strings.HasPrefix(call.Key, Key(svcMsg)+".") {
		t.Errorf("the call key %q is the bare message key, two sessions with one text would share it", call.Key)
	}
	if got := e.day().Messages; got != 1 {
		t.Errorf("Messages = %d after the hook and the mod both recorded it, want 1", got)
	}

	events := e.events.count(wshrpc.StudyPart_Notes, svcSession)
	e.end(t, call.Key, svcUserFix)
	note := e.note(t, wshrpc.StudyKind_User, svcMsg)
	if note.State != wshrpc.StudyNoteState_Done || note.Verdict != wshrpc.StudyVerdict_Fix || len(note.Fixes) != 2 ||
		note.Better == "" || note.Also == "" || note.Mark != "on:Easy" || note.Session != svcSession || note.Key != Key(svcMsg) {
		t.Errorf("the note = %+v", note)
	}
	if e.events.count(wshrpc.StudyPart_Notes, svcSession) != events+1 {
		t.Error("the finished note was not published")
	}
	if e.events.count(wshrpc.StudyPart_Words, "") != 0 {
		t.Error("a note with no words published a words change")
	}
	if d := e.day(); d.English != 1 || d.Mistakes != 2 {
		t.Errorf("counters = %+v, want 1 English message and 2 mistakes", d)
	}
	log, err := os.ReadFile(filepath.Join(e.vaultDir, "mistakes", "2026-12.jsonl"))
	// the kinds the model wrote are logged as the fixed ids: "is + verb" is literal, "modal verbs" belongs to none
	if err != nil || strings.Count(string(log), "\n") != 2 || !strings.Contains(string(log), `"kind":"literal"`) || !strings.Contains(string(log), `"kind":"other"`) {
		t.Errorf("the mistake log = %q, %v, want one line per FIX, with the fixed kinds", log, err)
	}
	if got := e.svc.Words().Mistakes; len(got) != 2 || got[0].Total != 1 {
		t.Errorf("Words().Mistakes = %+v, want the two patterns from the log", got)
	}
	// a notebook word the person wrote right counts as a review; one inside a wrong span does not
	if w := svcWordOf(t, e.vault, "build"); w.Reps != 1 || !strings.Contains(strings.Join(w.Tags, ","), "you wrote it") {
		t.Errorf("build = %+v, want credited as written right", w)
	}
	if w := svcWordOf(t, e.vault, "check"); w.Reps != 0 {
		t.Errorf("check = %+v, want it not credited: it sits in a wrong span", w)
	}

	// the call is over: a second end, or the same message again, changes nothing
	e.end(t, call.Key, svcUserGood)
	if again := e.begin(t, wshrpc.StudyKind_User, svcMsg); again.Key != "" {
		t.Errorf("begin for a message whose note is done = %+v, want nothing", again)
	}
	if d := e.day(); d.English != 1 || d.Mistakes != 2 {
		t.Errorf("counters moved on a repeated end: %+v", d)
	}
}

func TestServiceBeginBeforeTheHookMakesTheRecordAndTheHookReusesIt(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	call := e.begin(t, wshrpc.StudyKind_User, svcMsg)
	if call.Key == "" {
		t.Fatal("begin with no hook before it made no call")
	}
	if n := e.note(t, wshrpc.StudyKind_User, svcMsg); n.Mark != "on:Easy" || n.State != wshrpc.StudyNoteState_Pending {
		t.Errorf("the note begin made = %+v", n)
	}
	e.prompt(t, svcMsg)
	if n := e.note(t, wshrpc.StudyKind_User, svcMsg); n.Mark != "on:Easy" {
		t.Errorf("the hook after begin changed the line: %+v", n)
	}
	if got := e.day().Messages; got != 1 {
		t.Errorf("Messages = %d, want 1", got)
	}
}

func TestServiceAGoodMessageCountsEnglishWithNoMistake(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	call := e.begin(t, wshrpc.StudyKind_User, svcMsg)
	e.end(t, call.Key, svcUserGood)
	note := e.note(t, wshrpc.StudyKind_User, svcMsg)
	if note.Verdict != wshrpc.StudyVerdict_Good || note.Good == "" {
		t.Errorf("the note = %+v, want verdict good", note)
	}
	if d := e.day(); d.English != 1 || d.Mistakes != 0 {
		t.Errorf("counters = %+v", d)
	}
}

func TestServiceAMessageInVietnameseCountsNoEnglish(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	msg := "tại sao build bị lỗi vậy bạn ơi"
	call := e.begin(t, wshrpc.StudyKind_User, msg)
	e.end(t, call.Key, "INEN: Why did the build fail?\nALSO: Why is the build broken?")
	note := e.note(t, wshrpc.StudyKind_User, msg)
	if note.Verdict != wshrpc.StudyVerdict_Vi || note.InEN == "" {
		t.Errorf("the note = %+v, want verdict vi", note)
	}
	if d := e.day(); d.Messages != 1 || d.English != 0 {
		t.Errorf("counters = %+v, want a message and no English one", d)
	}
}

func TestServiceAFailedEndStoresAFailedNote(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	call := e.begin(t, wshrpc.StudyKind_User, svcMsg)
	if err := e.svc.HookEnd(context.Background(), wshrpc.CommandStudyHookEndData{Key: call.Key, Failed: true}); err != nil {
		t.Fatal(err)
	}
	note := e.note(t, wshrpc.StudyKind_User, svcMsg)
	if note.State != wshrpc.StudyNoteState_Failed || note.Mark != "on:Easy" || len(note.Fixes) != 0 {
		t.Errorf("the note = %+v, want failed with its line kept", note)
	}
	if d := e.day(); d.English != 0 || d.Mistakes != 0 {
		t.Errorf("a failed call counted: %+v", d)
	}
	// a call that was answered with nothing is a failed one too, and so is an answer with nothing to draw
	for i, answer := range []string{"  \n ", "I cannot help with that."} {
		msg := svcMsg + " " + string(rune('a'+i))
		c := e.begin(t, wshrpc.StudyKind_User, msg)
		e.end(t, c.Key, answer)
		if n := e.note(t, wshrpc.StudyKind_User, msg); n.State != wshrpc.StudyNoteState_Failed {
			t.Errorf("answer %q stored %+v, want a failed note, not an empty one", answer, n)
		}
	}
	// an end for a call nobody began is dropped
	if err := e.svc.HookEnd(context.Background(), wshrpc.CommandStudyHookEndData{Key: "nothing.here", Text: svcUserFix}); err != nil {
		t.Errorf("an unknown end errored: %v", err)
	}
}

func TestServiceBeginWhileOffIsEmptyAndMakesNothing(t *testing.T) {
	e := newSvcEnv(t)
	for _, kind := range []string{wshrpc.StudyKind_User, wshrpc.StudyKind_Reply} {
		if call := e.begin(t, kind, svcMsg); call.Key != "" {
			t.Errorf("begin %s while off = %+v, want nothing", kind, call)
		}
	}
	if _, err := os.Stat(filepath.Join(e.machineDir, "notes")); !os.IsNotExist(err) {
		t.Errorf("begin while off made a notes folder: %v", err)
	}
	if _, err := os.Stat(filepath.Join(e.vaultDir, "state.json")); !os.IsNotExist(err) {
		t.Errorf("begin while off wrote state.json: %v", err)
	}
	// what it cannot work with is an error, which the mod only logs
	for _, d := range []wshrpc.CommandStudyHookBeginData{
		{Session: svcSession, Kind: wshrpc.StudyKind_User, Text: svcMsg},
		{BlockId: svcBlock, Kind: wshrpc.StudyKind_User, Text: svcMsg},
		{BlockId: svcBlock, Session: svcSession, Kind: "mark", Text: svcMsg},
	} {
		if _, err := e.svc.HookBegin(context.Background(), d); err == nil {
			t.Errorf("begin %+v did not fail", d)
		}
	}
}

func TestServiceBeginSkipsWhatNeedsNoCorrection(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	for _, text := range []string{"ok", "/clear", "! git status", "thanks again"} {
		if call := e.begin(t, wshrpc.StudyKind_User, text); call.Key != "" {
			t.Errorf("begin(%q) = %+v, want nothing", text, call)
		}
	}
}

func TestServiceTwoSessionsWithOneTextHaveTheirOwnCalls(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	one := e.begin(t, wshrpc.StudyKind_User, svcMsg)
	two, err := e.svc.HookBegin(context.Background(), wshrpc.CommandStudyHookBeginData{BlockId: "block-2", Session: "sess-2", Kind: wshrpc.StudyKind_User, Text: svcMsg})
	if err != nil {
		t.Fatal(err)
	}
	if one.Key == "" || two.Key == "" || one.Key == two.Key {
		t.Fatalf("call keys %q and %q: two sessions that sent one text must not share a call", one.Key, two.Key)
	}
	e.end(t, two.Key, svcUserGood)
	if n, _ := e.notes.Get("sess-2", Key(svcMsg), wshrpc.StudyKind_User); n.State != wshrpc.StudyNoteState_Done {
		t.Errorf("sess-2's note = %+v", n)
	}
	if n := e.note(t, wshrpc.StudyKind_User, svcMsg); n.State != wshrpc.StudyNoteState_Pending {
		t.Errorf("sess-1's note moved with sess-2's end: %+v", n)
	}
}

func TestServiceAReplyIsBegunOnlyAfterAStudyMessage(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	reply := "The build failed because one test is flaky. Do you want me to rerun it?"

	// no prompt seen yet by this wavesrv: nothing to summarise a reply of
	if call := e.begin(t, wshrpc.StudyKind_Reply, reply); call.Key != "" {
		t.Errorf("a reply with no study message before it was begun: %+v", call)
	}
	e.prompt(t, "ok") // not a study message
	if call := e.begin(t, wshrpc.StudyKind_Reply, reply); call.Key != "" {
		t.Errorf("a reply to a short answer was begun: %+v", call)
	}

	e.prompt(t, svcMsg)
	call := e.begin(t, wshrpc.StudyKind_Reply, reply)
	if call.Key == "" || !strings.Contains(call.Prompt, "flaky") {
		t.Fatalf("begin reply = %+v", call)
	}
	e.end(t, call.Key, svcReply)
	note := e.note(t, wshrpc.StudyKind_Reply, reply)
	if note.State != wshrpc.StudyNoteState_Done || note.Short == "" || note.Vi == "" || len(note.Words) != 1 || note.Mark != "" {
		t.Errorf("the reply note = %+v", note)
	}
	if got := e.day().Replies; got != 1 {
		t.Errorf("Replies = %d, want 1", got)
	}
	if w := svcWordOf(t, e.vault, "flaky"); w.Source != wshrpc.StudySource_Reply || w.Sentence == "" {
		t.Errorf("flaky = %+v, want a reply word with the reply's sentence", w)
	}
	if e.events.count(wshrpc.StudyPart_Words, "") != 1 {
		t.Error("the new word was not published")
	}

	// the same reply twice is one note; and a person who turns it off gets no calls
	if again := e.begin(t, wshrpc.StudyKind_Reply, reply); again.Key != "" {
		t.Errorf("a reply with a done note was begun again: %+v", again)
	}
	e.off(t)
	e.prompt(t, svcMsg)
	if call := e.begin(t, wshrpc.StudyKind_Reply, reply+" More."); call.Key != "" {
		t.Errorf("a reply was begun while off: %+v", call)
	}
}

func TestServiceAReplyWithNothingToDrawStoresNoWordsAndNoCount(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	e.prompt(t, svcMsg)
	reply := "Done. The tests pass now."
	call := e.begin(t, wshrpc.StudyKind_Reply, reply)
	e.end(t, call.Key, "WORD: flaky | không ổn định | adj | /x/ | One test is flaky.")
	if n := e.note(t, wshrpc.StudyKind_Reply, reply); n.State != wshrpc.StudyNoteState_Failed {
		t.Errorf("a reply answer with words and no summary = %+v, want failed", n)
	}
	if got := e.day().Replies; got != 0 || len(e.vault.Words()) != 0 {
		t.Errorf("a failed reply counted: %d replies, %+v", got, e.vault.Words())
	}
}

func TestServiceAReadingNoteCarriesItsWordsAndCountsTheEnglishItFound(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	text := "please explain this article to me\n" + svcPaste(85)

	e.prompt(t, text)
	if n := e.note(t, wshrpc.StudyKind_Reading, text); n.State != wshrpc.StudyNoteState_Pending {
		t.Fatalf("the hook made %+v, want a pending reading note", n)
	}
	call := e.begin(t, wshrpc.StudyKind_User, text)
	if call.Key == "" || !strings.Contains(call.System, "long English text pasted") {
		t.Fatalf("begin = %+v, want the reading call (wavesrv decides reading)", call)
	}
	e.end(t, call.Key, svcReading)
	note := e.note(t, wshrpc.StudyKind_Reading, text)
	if note.State != wshrpc.StudyNoteState_Done || note.Own == "" || len(note.Words) != 1 || note.Short == "" {
		t.Errorf("the note = %+v", note)
	}
	if w := svcWordOf(t, e.vault, "rollback"); w.Source != wshrpc.StudySource_Paste {
		t.Errorf("rollback = %+v, want a paste word", w)
	}
	if d := e.day(); d.Messages != 1 || d.English != 1 {
		t.Errorf("counters = %+v, want the typed English counted", d)
	}

	// typed Vietnamese is no English message; a paste with nothing typed is no study message at all
	viText := "giải thích bài này giúp tôi nhé\n" + svcPaste(90)
	c := e.begin(t, wshrpc.StudyKind_User, viText)
	e.end(t, c.Key, "INEN: Please explain this article to me.\nWORD: outage | sự cố | noun | /ˈaʊtɪdʒ/ | The outage lasted an hour.\nSHORT: It is about an outage.\nVI: Về một sự cố.")
	pasteOnly := svcPaste(95)
	c = e.begin(t, wshrpc.StudyKind_User, pasteOnly)
	e.end(t, c.Key, svcReading)
	if d := e.day(); d.Messages != 2 || d.English != 1 {
		t.Errorf("counters = %+v, want 2 messages and still 1 English one", d)
	}
}

func TestServiceAskWaitsForTheModAndRunsNoModel(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	e.prompt(t, svcMsg)
	call := e.begin(t, wshrpc.StudyKind_User, svcMsg)
	go func() {
		time.Sleep(40 * time.Millisecond)
		_ = e.svc.HookEnd(context.Background(), wshrpc.CommandStudyHookEndData{Key: call.Key, Text: svcUserFix})
	}()
	note, err := e.svc.NoteAsk(context.Background(), wshrpc.CommandStudyNoteAskData{BlockId: svcBlock, Session: svcSession, Kind: wshrpc.StudyKind_User, Text: svcMsg})
	if err != nil {
		t.Fatal(err)
	}
	if note.State != wshrpc.StudyNoteState_Done || note.Verdict != wshrpc.StudyVerdict_Fix {
		t.Errorf("the ask answered %+v, want the mod's note", note)
	}
	if got := e.run.calls(); got != 0 {
		t.Errorf("the headless runner ran %d times for a note the mod made", got)
	}
	if d := e.day(); d.English != 1 || d.Mistakes != 2 {
		t.Errorf("counters = %+v, the note was counted once", d)
	}
}

func TestServiceAskWithNoModRunsTheHeadlessRunnerOnce(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	e.prompt(t, svcMsg)
	ask := wshrpc.CommandStudyNoteAskData{BlockId: svcBlock, Session: svcSession, Kind: wshrpc.StudyKind_User, Text: svcMsg}

	events := e.events.count(wshrpc.StudyPart_Notes, svcSession)
	note, err := e.svc.NoteAsk(context.Background(), ask)
	if err != nil {
		t.Fatal(err)
	}
	if note.State != wshrpc.StudyNoteState_Done || note.Verdict != wshrpc.StudyVerdict_Fix || note.Mark != "on:Easy" {
		t.Errorf("the ask answered %+v", note)
	}
	if got := e.run.calls(); got != 1 {
		t.Fatalf("the headless runner ran %d times, want once", got)
	}
	if e.events.count(wshrpc.StudyPart_Notes, svcSession) != events+1 {
		t.Error("the outcome of the ask was not published")
	}
	if d := e.day(); d.English != 1 || d.Mistakes != 2 {
		t.Errorf("counters = %+v", d)
	}

	// asked again, it is stored: no second call, no second count
	if again, err := e.svc.NoteAsk(context.Background(), ask); err != nil || again.State != wshrpc.StudyNoteState_Done {
		t.Errorf("the second ask = %+v, %v", again, err)
	}
	if got := e.run.calls(); got != 1 {
		t.Errorf("the second ask ran the model again: %d calls", got)
	}
	// and a late end of a call the mod began after all changes nothing
	late := e.begin(t, wshrpc.StudyKind_User, svcMsg)
	if late.Key != "" {
		t.Errorf("begin after the note was stored = %+v", late)
	}
}

func TestServiceTwoAsksForOneNoteShareOneHeadlessCall(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	e.prompt(t, svcMsg)
	e.run.delay = 80 * time.Millisecond
	ask := wshrpc.CommandStudyNoteAskData{BlockId: svcBlock, Session: svcSession, Kind: wshrpc.StudyKind_User, Text: svcMsg}
	var wg sync.WaitGroup
	notes := make([]wshrpc.StudyNote, 3)
	for i := range notes {
		wg.Go(func() {
			n, err := e.svc.NoteAsk(context.Background(), ask)
			if err != nil {
				t.Error(err)
			}
			notes[i] = n
		})
	}
	wg.Wait()
	if got := e.run.calls(); got != 1 {
		t.Errorf("%d headless calls for one note, want 1", got)
	}
	for i, n := range notes {
		if n.State != wshrpc.StudyNoteState_Done {
			t.Errorf("ask %d answered %+v", i, n)
		}
	}
	if d := e.day(); d.English != 1 {
		t.Errorf("counters = %+v, the note was counted once", d)
	}
}

func TestServiceAskThatFailsStoresAFailedNote(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	e.prompt(t, svcMsg)
	e.run.err = errors.New("claude is not installed")
	ask := wshrpc.CommandStudyNoteAskData{BlockId: svcBlock, Session: svcSession, Kind: wshrpc.StudyKind_User, Text: svcMsg}
	note, err := e.svc.NoteAsk(context.Background(), ask)
	if err != nil || note.State != wshrpc.StudyNoteState_Failed {
		t.Fatalf("the ask = %+v, %v, want a failed note and no error: Chat draws nothing", note, err)
	}
	if n := e.note(t, wshrpc.StudyKind_User, svcMsg); n.State != wshrpc.StudyNoteState_Failed || n.Mark != "on:Easy" {
		t.Errorf("the stored note = %+v", n)
	}
	e.run.err = nil
	if again, _ := e.svc.NoteAsk(context.Background(), ask); again.State != wshrpc.StudyNoteState_Failed {
		t.Errorf("a failed note was asked again and became %+v", again)
	}
	if got := e.run.calls(); got != 1 {
		t.Errorf("%d calls, want the one that failed", got)
	}
}

func TestServiceAskThatIsCancelledStoresNothing(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	e.prompt(t, svcMsg)
	e.run.delay = time.Second
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Millisecond)
	defer cancel()
	_, err := e.svc.NoteAsk(ctx, wshrpc.CommandStudyNoteAskData{BlockId: svcBlock, Session: svcSession, Kind: wshrpc.StudyKind_User, Text: svcMsg})
	if err == nil {
		t.Error("an ask whose caller gave up answered with no error")
	}
	if n := e.note(t, wshrpc.StudyKind_User, svcMsg); n.State != wshrpc.StudyNoteState_Pending {
		t.Errorf("the note = %+v, want it still pending: the caller left, the call did not fail", n)
	}
}

func TestServiceAskForAMessageWithNoNote(t *testing.T) {
	e := newSvcEnv(t)
	ask := wshrpc.CommandStudyNoteAskData{BlockId: svcBlock, Session: svcSession, Kind: wshrpc.StudyKind_User, Text: svcMsg}

	// off: no call, nothing stored
	note, err := e.svc.NoteAsk(context.Background(), ask)
	if err != nil || note.State != wshrpc.StudyNoteState_Failed || e.run.calls() != 0 || len(e.notes.List(svcSession)) != 0 {
		t.Fatalf("an ask while off: %+v, %v, %d calls, %+v", note, err, e.run.calls(), e.notes.List(svcSession))
	}

	// on: the hook never ran (an agent with no hook installed), so the ask makes the record and the call
	e.on(t)
	note, err = e.svc.NoteAsk(context.Background(), ask)
	if err != nil || note.State != wshrpc.StudyNoteState_Done || note.Mark != "on:Easy" || e.run.calls() != 1 {
		t.Fatalf("an ask while on: %+v, %v, %d calls", note, err, e.run.calls())
	}
	if got := e.day().Messages; got != 1 {
		t.Errorf("Messages = %d, want the message counted", got)
	}

	// a message that is no study message gets no call
	short, err := e.svc.NoteAsk(context.Background(), wshrpc.CommandStudyNoteAskData{Session: svcSession, Kind: wshrpc.StudyKind_User, Text: "ok"})
	if err != nil || short.State != wshrpc.StudyNoteState_Failed || e.run.calls() != 1 {
		t.Errorf("an ask for a short message: %+v, %v, %d calls", short, err, e.run.calls())
	}
	for _, bad := range []wshrpc.CommandStudyNoteAskData{
		{Session: svcSession, Kind: wshrpc.StudyKind_User},
		{Kind: wshrpc.StudyKind_User, Text: svcMsg},
		{Session: svcSession, Kind: "mark", Text: svcMsg},
	} {
		if _, err := e.svc.NoteAsk(context.Background(), bad); err == nil {
			t.Errorf("ask %+v did not fail", bad)
		}
	}
}

func TestServiceAskForAReplyAfterANonStudyMessageMakesNoCall(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	e.prompt(t, "ok")
	reply := "The build failed because one test is flaky. Do you want me to rerun it?"
	note, err := e.svc.NoteAsk(context.Background(), wshrpc.CommandStudyNoteAskData{Session: svcSession, Kind: wshrpc.StudyKind_Reply, Text: reply})
	if err != nil || note.State != wshrpc.StudyNoteState_Failed || e.run.calls() != 0 {
		t.Errorf("the ask = %+v, %v, %d calls", note, err, e.run.calls())
	}
	e.prompt(t, svcMsg)
	note, err = e.svc.NoteAsk(context.Background(), wshrpc.CommandStudyNoteAskData{Session: svcSession, Kind: wshrpc.StudyKind_Reply, Text: reply})
	if err != nil || note.State != wshrpc.StudyNoteState_Done || note.Short == "" || e.run.calls() != 1 {
		t.Errorf("the ask after a study message = %+v, %v, %d calls", note, err, e.run.calls())
	}
	if got := e.day().Replies; got != 1 {
		t.Errorf("Replies = %d", got)
	}
}

func TestServiceCount(t *testing.T) {
	e := newSvcEnv(t)
	ctx := context.Background()
	count := func(svc *Service, event, session, key string) {
		t.Helper()
		if err := svc.Count(ctx, wshrpc.CommandStudyCountData{Event: event, Session: session, Key: key}); err != nil {
			t.Fatal(err)
		}
	}

	count(e.svc, wshrpc.StudyEvent_ViOpened, "s1", "k1")
	count(e.svc, wshrpc.StudyEvent_ViOpened, "s1", "k1")
	if got := e.day().ViOpened; got != 1 {
		t.Errorf("vi-opened twice for one key = %d, want 1", got)
	}
	count(e.svc, wshrpc.StudyEvent_ViOpened, "s1", "k2")
	count(e.svc, wshrpc.StudyEvent_ViOpened, "s2", "k1")
	if got := e.day().ViOpened; got != 3 {
		t.Errorf("vi-opened for three (session, key) pairs = %d, want 3", got)
	}
	count(e.svc, wshrpc.StudyEvent_ShortOpened, "s1", "k1")
	count(e.svc, wshrpc.StudyEvent_ShortOpened, "s1", "k1")
	if d := e.day(); d.ShortOpened != 1 || d.ViOpened != 3 {
		t.Errorf("short-opened is counted apart from vi-opened: %+v", d)
	}

	count(e.svc, wshrpc.StudyEvent_Lookup, "", "")
	count(e.svc, wshrpc.StudyEvent_Lookup, "", "")
	if got := e.day().Lookups; got != 2 {
		t.Errorf("lookup twice = %d, want 2", got)
	}

	// a restart keeps the seen set
	restarted := e.service()
	count(restarted, wshrpc.StudyEvent_ViOpened, "s1", "k1")
	count(restarted, wshrpc.StudyEvent_Lookup, "", "")
	if d := e.day(); d.ViOpened != 3 || d.Lookups != 3 {
		t.Errorf("after a restart: %+v, want the seen vi-opened not counted again and the lookup counted", d)
	}
	if _, err := os.Stat(filepath.Join(e.machineDir, "counted.json")); err != nil {
		t.Errorf("the seen set is not a machine file: %v", err)
	}
	if _, err := os.Stat(filepath.Join(e.vaultDir, "counted.json")); err == nil {
		t.Error("the seen set was written to the vault")
	}

	// a row opened again a long time after is a new count
	e.clock.t = e.clock.t.Add(61 * 24 * time.Hour)
	count(restarted, wshrpc.StudyEvent_ViOpened, "s1", "k1")
	if got := e.day().ViOpened; got != 1 {
		t.Errorf("vi-opened on the day 61 days later = %d, want 1", got)
	}

	for _, bad := range []wshrpc.CommandStudyCountData{
		{Event: "clicked", Session: "s", Key: "k"},
		{Event: wshrpc.StudyEvent_ViOpened, Key: "k"},
		{Event: wshrpc.StudyEvent_ShortOpened, Session: "s"},
	} {
		if err := e.svc.Count(ctx, bad); err == nil {
			t.Errorf("Count(%+v) did not fail", bad)
		}
	}
}

func TestServiceEveryListGoesOutAsAnArray(t *testing.T) {
	e := newSvcEnv(t)
	ctx := context.Background()
	today, err := e.svc.Today(ctx)
	if err != nil {
		t.Fatal(err)
	}
	// the always-present lists have no omitempty, so a nil slice would go out as null where the TS types say []
	for name, c := range map[string]struct {
		v     any
		wants []string
	}{
		"notes":    {wshrpc.CommandStudyNotesRtnData{Notes: e.svc.Notes("nobody")}, []string{`"notes":[]`}},
		"words":    {e.svc.Words(), []string{`"words":[]`, `"mistakes":[]`}},
		"today":    {today, []string{`"items":[{`}},
		"overview": {e.svc.Overview(ctx, wshrpc.CommandStudyOverviewData{Weeks: 0}), []string{`"weeks":[]`, `"mistakes":[]`, `"recaps":[]`}},
	} {
		raw, err := json.Marshal(c.v)
		if err != nil {
			t.Fatal(err)
		}
		if strings.Contains(string(raw), "null") {
			t.Errorf("%s goes out with a null in it: %s", name, raw)
		}
		for _, want := range c.wants {
			if !strings.Contains(string(raw), want) {
				t.Errorf("%s = %s, lacks %s", name, raw, want)
			}
		}
	}
}

func TestServiceStateRunsTheMondayRuleOnce(t *testing.T) {
	e := newSvcEnv(t)
	ctx := context.Background()
	recap := filepath.Join(e.vaultDir, "recaps", "2026-W50.json")

	// nothing counted yet: a person who never used the toggle gets no recap files
	e.clock.t = at(2026, time.December, 7, 9, 0)
	if st, err := e.svc.State(ctx); err != nil || st.EnglishOnly {
		t.Fatalf("State = %+v, %v", st, err)
	}
	if _, err := os.Stat(recap); !os.IsNotExist(err) {
		t.Fatalf("a vault with nothing counted got a recap: %v", err)
	}

	// last week had 12 English messages with no mistake: up one level, once, at the first State on Monday
	e.on(t)
	last := at(2026, time.December, 2, 10, 0)
	for field, n := range map[string]int{FieldMessages: 12, FieldEnglish: 12} {
		if err := e.vault.Count(last, field, n); err != nil {
			t.Fatal(err)
		}
	}
	e.events = &svcEvents{}
	e.svc = e.service()
	st, err := e.svc.State(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if st.Level != wshrpc.StudyLevel_Medium || !st.EnglishOnly {
		t.Errorf("State = %+v, want Medium after the Monday rule", st)
	}
	if _, err := os.Stat(recap); err != nil {
		t.Errorf("no recap was written: %v", err)
	}
	if e.events.count(wshrpc.StudyPart_Overview, "") != 1 || e.events.count(wshrpc.StudyPart_State, "") != 1 {
		t.Errorf("events = %+v, want one overview and one state", e.events.list)
	}
	// asked again the same day, and on later days of the week: no second run
	if _, err := e.svc.State(ctx); err != nil {
		t.Fatal(err)
	}
	e.clock.t = at(2026, time.December, 8, 9, 0)
	if st, _ := e.svc.State(ctx); st.Level != wshrpc.StudyLevel_Medium {
		t.Errorf("State on Tuesday = %+v", st)
	}
	if e.events.count(wshrpc.StudyPart_Overview, "") != 1 {
		t.Errorf("the rule ran again: %+v", e.events.list)
	}
}

func TestServiceStateDoesNotRecapAWeekBeforeTheFirstUse(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	e.prompt(t, svcMsg) // counted today, in the current week
	if _, err := e.svc.State(context.Background()); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(e.vaultDir, "recaps")); !os.IsNotExist(err) {
		t.Errorf("a person who began this week got a recap of the week before: %v", err)
	}
}

// Set answers the state the way State does, from the one view: the cockpit keeps Set's answer in the atom State's goes in.
func TestServiceSetAnswersWhatStateAnswers(t *testing.T) {
	e := newSvcEnv(t)
	ctx := context.Background()
	yes := true
	set, err := e.svc.Set(ctx, wshrpc.CommandStudySetData{EnglishOnly: &yes})
	if err != nil {
		t.Fatal(err)
	}
	state, err := e.svc.State(ctx)
	if err != nil {
		t.Fatal(err)
	}
	a, _ := json.Marshal(set)
	b, _ := json.Marshal(state)
	if string(a) != string(b) || !set.EnglishOnly {
		t.Errorf("Set answered %s, State answers %s, want one view with the toggle on", a, b)
	}
}

func TestServiceSetChangesTheToggleTheLevelAndTheSnooze(t *testing.T) {
	e := newSvcEnv(t)
	ctx := context.Background()
	yes := true
	st, err := e.svc.Set(ctx, wshrpc.CommandStudySetData{EnglishOnly: &yes, Level: wshrpc.StudyLevel_Hard})
	if err != nil || !st.EnglishOnly || st.Level != wshrpc.StudyLevel_Hard {
		t.Fatalf("Set = %+v, %v", st, err)
	}
	if e.events.count(wshrpc.StudyPart_State, "") != 1 {
		t.Errorf("events = %+v, want state published", e.events.list)
	}
	// the context line and the call follow the level at once
	if line := e.prompt(t, svcMsg); line != ContextLine(wshrpc.StudyLevel_Hard) {
		t.Errorf("Prompt = %q, want the Hard line", line)
	}
	if _, err := e.svc.Set(ctx, wshrpc.CommandStudySetData{Level: "Expert"}); err == nil {
		t.Error("a level that is none was accepted")
	}
	e.off(t)
	e.clock.t = e.clock.t.Add(4 * 24 * time.Hour)
	if st, _ := e.svc.State(ctx); !st.Nudge || st.OffDays != 4 {
		t.Fatalf("State = %+v, want the nudge after 4 days off", st)
	}
	if st, err := e.svc.Set(ctx, wshrpc.CommandStudySetData{Snooze: true}); err != nil || st.Nudge {
		t.Errorf("after Snooze: %+v, %v", st, err)
	}
	e.svc = e.service()
	if line := e.prompt(t, svcMsg); line != "" {
		t.Errorf("Prompt after a restart while off = %q", line)
	}
}

func TestServiceTheStateIsReadAgainWhenAnotherMachineChangesIt(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	if line := e.prompt(t, svcMsg); line == "" {
		t.Fatal("no line while on")
	}
	// the vault syncs a state.json from a machine where the toggle went off
	other := Vault{Dir: e.vaultDir, Now: func() time.Time { return e.clock.Now().Add(time.Hour) }}
	if err := other.SetEnglish(false); err != nil {
		t.Fatal(err)
	}
	if line := e.prompt(t, "another message that is long enough"); line != "" {
		t.Errorf("Prompt = %q after the toggle went off elsewhere", line)
	}
}

func TestServiceWordAddAndReview(t *testing.T) {
	e := newSvcEnv(t)
	ctx := context.Background()
	added, err := e.svc.WordAdd(ctx, wshrpc.CommandStudyWordAddData{Word: "  Flaky ", Vi: "không ổn định"})
	if err != nil {
		t.Fatal(err)
	}
	entry := added.Word
	if entry.Word != "Flaky" || entry.Vi != "không ổn định" || entry.Source != wshrpc.StudySource_Lookup ||
		strings.Join(entry.Tags, ",") != "looked up" || entry.Due == 0 {
		t.Errorf("the card = %+v", entry)
	}
	if added.Existed {
		t.Error("a new word came back as existed")
	}
	if e.events.count(wshrpc.StudyPart_Words, "") != 1 {
		t.Error("the new word was not published")
	}
	// a word the notebook has is not added twice and is not changed: it comes back as it is, with Existed
	again, err := e.svc.WordAdd(ctx, wshrpc.CommandStudyWordAddData{Word: "flaky", Sentence: "This test is flaky.", Source: wshrpc.StudySource_Lookup})
	if err != nil || again.Word.Word != "Flaky" || again.Word.Sentence != "" || len(e.vault.Words()) != 1 {
		t.Errorf("a second add = %+v, %v, %d words, want the one card as it was", again, err, len(e.vault.Words()))
	}
	if !again.Existed {
		t.Error("a word the notebook had came back as new")
	}
	if _, err := e.svc.WordAdd(ctx, wshrpc.CommandStudyWordAddData{Word: "  "}); err == nil {
		t.Error("a blank word was added")
	}
	if _, err := e.svc.WordAdd(ctx, wshrpc.CommandStudyWordAddData{Word: "x", Source: "nope"}); err == nil {
		t.Error("a source that is none was accepted")
	}

	reviewed, err := e.svc.Review(ctx, wshrpc.CommandStudyReviewData{Word: "flaky", Grade: wshrpc.StudyGrade_Good})
	if err != nil || reviewed.Strength != 1 || reviewed.Reps != 1 || reviewed.Interval != 4 {
		t.Errorf("Review = %+v, %v, want a first Good: strength 1, 4 days", reviewed, err)
	}
	if e.events.count(wshrpc.StudyPart_Words, "") != 2 {
		t.Errorf("events = %+v, want a words change for the first add and the review, none for the add of a word the notebook had", e.events.list)
	}
	if _, err := e.svc.Review(ctx, wshrpc.CommandStudyReviewData{Word: "nothing", Grade: wshrpc.StudyGrade_Good}); err == nil {
		t.Error("a word that is not in the notebook was reviewed")
	}
	if got := e.svc.Words().Words; len(got) != 1 || got[0].Strength != 1 {
		t.Errorf("Words = %+v", got)
	}
}

// the Words tab's box (hand) and Chat's Add to words (chat) are sources of a word; the sentence they came with is kept
func TestServiceWordAddTakesTheHandAndChatSources(t *testing.T) {
	e := newSvcEnv(t)
	ctx := context.Background()
	for _, src := range []string{wshrpc.StudySource_Hand, wshrpc.StudySource_Chat} {
		word := "word-" + src
		got, err := e.svc.WordAdd(ctx, wshrpc.CommandStudyWordAddData{Word: word, Sentence: "We run a " + word + " here.", Source: src})
		if err != nil {
			t.Fatalf("source %s: %v", src, err)
		}
		if got.Existed || got.Word.Word != word || got.Word.Source != src || got.Word.Sentence != "We run a "+word+" here." {
			t.Errorf("source %s: %+v", src, got)
		}
	}
	if n := len(e.vault.Words()); n != 2 {
		t.Errorf("%d words in the notebook, want 2", n)
	}
}

func TestServiceTodayWithNoFolderUsesTheBuiltInQuestionsOnce(t *testing.T) {
	e := newSvcEnv(t)
	ctx := context.Background()
	today, err := e.svc.Today(ctx)
	if err != nil {
		t.Fatal(err)
	}
	starQ, techQ := FallbackQuestions(e.clock.Now())
	if today.Date != "2026-12-09" || len(today.Items) != 3 || today.NotesDir != "" || today.Summary != "" {
		t.Fatalf("Today = %+v", today)
	}
	kinds := []string{today.Items[0].Kind, today.Items[1].Kind, today.Items[2].Kind}
	if strings.Join(kinds, ",") != "intro,star,technical" || today.Items[0].Question != IntroQuestion ||
		today.Items[1].Question != starQ || today.Items[2].Question != techQ {
		t.Errorf("items = %+v", today.Items)
	}
	for _, it := range today.Items {
		if it.File != "" || it.Heading != "" || it.Done {
			t.Errorf("a built-in item with a source or done: %+v", it)
		}
	}
	if got := e.run.calls(); got != 0 {
		t.Errorf("built-in questions made %d model calls", got)
	}
	raw, err := os.ReadFile(filepath.Join(e.vaultDir, "today", "2026-12-09.json"))
	if err != nil || strings.Contains(string(raw), "notesdir") {
		t.Errorf("the day's file = %s, %v: the machine's folder must not be in the vault", raw, err)
	}
	if st, _ := e.svc.State(ctx); st.TodayDone != 0 {
		t.Errorf("State = %+v", st)
	}

	again, err := e.svc.Today(ctx)
	if err != nil || again.Items[1].Question != starQ || e.events.count(wshrpc.StudyPart_Today, "") != 1 {
		t.Errorf("the second Today = %+v, %v, %d events", again, err, e.events.count(wshrpc.StudyPart_Today, ""))
	}
}

func svcWriteNotes(t *testing.T, dir string, files map[string]string) {
	t.Helper()
	for name, body := range files {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

var svcSectionRe = regexp.MustCompile(`(?m)^\[(\d+)\] (.+?) › (.+)$`)

// svcTags sorts the sections by the prefix of their file: star-, tech- and intro-
func svcTags(prompt string) string {
	var out []string
	for _, m := range svcSectionRe.FindAllStringSubmatch(prompt, -1) {
		kind := "other"
		switch {
		case strings.HasPrefix(m[2], "star-"):
			kind = "star"
		case strings.HasPrefix(m[2], "tech-"):
			kind = "technical"
		case strings.HasPrefix(m[2], "intro"):
			kind = "intro"
		}
		out = append(out, m[1]+": "+kind)
	}
	return strings.Join(out, "\n")
}

func TestServiceTodayFromTheNotesFolder(t *testing.T) {
	e := newSvcEnv(t)
	ctx := context.Background()
	e.notesDir = t.TempDir()
	svcWriteNotes(t, e.notesDir, map[string]string{
		"star-flaky.md": "# The flaky test story\nOur nightly build failed twice a week because of one flaky test, so I found it and fixed it.\n",
		"tech-siem.md":  "# SIEM card\nA SIEM collects logs from many servers, normalises them and raises alerts when a rule matches.\n",
		"intro-me.md":   "# About me\nI am a software engineer and a PhD student working on log analysis.\n",
	})
	e.run.tags = svcTags
	e.run.questions = "STAR: Tell me about a flaky test you fixed.\nTECH: What does a SIEM do?"

	today, err := e.svc.Today(ctx)
	if err != nil {
		t.Fatal(err)
	}
	star, tech := today.Items[1], today.Items[2]
	if star.Question != "Tell me about a flaky test you fixed." || star.File != "star-flaky.md" || star.Heading != "The flaky test story" ||
		tech.Question != "What does a SIEM do?" || tech.File != "tech-siem.md" || tech.Heading != "SIEM card" {
		t.Errorf("items = %+v", today.Items)
	}
	if today.NotesDir != e.notesDir {
		t.Errorf("NotesDir = %q, want the folder in use", today.NotesDir)
	}
	if got := e.run.calls(); got != 2 {
		t.Errorf("%d model calls, want the tag call and the question call", got)
	}
	if _, err := os.Stat(filepath.Join(e.machineDir, "interview-index.json")); err != nil {
		t.Errorf("the index is not a machine file: %v", err)
	}
}

func TestServiceTodayTakesABuiltInQuestionForATypeWithNoNoteAndRotatesTheUnits(t *testing.T) {
	e := newSvcEnv(t)
	ctx := context.Background()
	e.notesDir = t.TempDir()
	svcWriteNotes(t, e.notesDir, map[string]string{
		"star-a.md": "# Story A\nOur nightly build failed twice a week because of one flaky test, so I found it and fixed it.\n",
		"star-b.md": "# Story B\nA customer reported slow pages, so I profiled the service and moved one query to a cache.\n",
	})
	e.run.tags = svcTags
	e.run.questions = "STAR: Tell me about a story from your notes."
	_, techQ := FallbackQuestions(e.clock.Now())

	day1, err := e.svc.Today(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if day1.Items[1].File != "star-a.md" || day1.Items[2].Question != techQ || day1.Items[2].File != "" {
		t.Errorf("day 1 = %+v, want the star question from star-a.md and the built-in technical one", day1.Items)
	}

	// the next day takes the unit used longest ago, the one not used yet
	e.clock.t = e.clock.t.Add(24 * time.Hour)
	day2, err := e.svc.Today(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if day2.Items[1].File != "star-b.md" {
		t.Errorf("day 2 = %+v, want the star question from star-b.md", day2.Items)
	}
}

func TestServiceTodayFallsBackWhenTheModelFails(t *testing.T) {
	e := newSvcEnv(t)
	e.notesDir = t.TempDir()
	svcWriteNotes(t, e.notesDir, map[string]string{
		"star-flaky.md": "# The flaky test story\nOur nightly build failed twice a week because of one flaky test, so I found it and fixed it.\n",
	})
	e.run.tags = svcTags
	e.run.questions = "I could not write questions today."
	starQ, _ := FallbackQuestions(e.clock.Now())
	today, err := e.svc.Today(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if today.Items[1].Question != starQ || today.Items[1].File != "" || len(today.Items) != 3 {
		t.Errorf("items = %+v, want the built-in question when the call gave none", today.Items)
	}
	// a notes folder that is gone is no reason to fail the day
	e2 := newSvcEnv(t)
	e2.notesDir = filepath.Join(t.TempDir(), "gone")
	if today, err := e2.svc.Today(context.Background()); err != nil || len(today.Items) != 3 || e2.run.calls() != 0 {
		t.Errorf("Today with a missing folder = %+v, %v, %d calls", today, err, e2.run.calls())
	}
}

func TestServiceTodayCheck(t *testing.T) {
	e := newSvcEnv(t)
	ctx := context.Background()
	e.run.check = "FIX: i am work => I work | Không dùng am với work. | is + verb\nFIX: a engineer => an engineer | Trước nguyên âm dùng an. | articles\n" +
		"ALOUD: I work as an engineer."
	events := e.events.count(wshrpc.StudyPart_Today, "")

	today, err := e.svc.TodayCheck(ctx, wshrpc.CommandStudyTodayCheckData{Index: 0, Answer: "  I am work as a engineer.  "})
	if err != nil {
		t.Fatal(err)
	}
	it := today.Items[0]
	if !it.Done || it.Answer != "I am work as a engineer." || len(it.Fixes) != 2 || it.ReadAloud != "I work as an engineer." || today.Summary != "" {
		t.Errorf("item 0 = %+v, summary %q", it, today.Summary)
	}
	if e.events.count(wshrpc.StudyPart_Today, "") <= events {
		t.Error("the checked answer was not published")
	}
	if got := e.day().Practice; got != 1 {
		t.Errorf("Practice = %d, want 1", got)
	}
	if st, _ := e.svc.State(ctx); st.TodayDone != 1 {
		t.Errorf("TodayDone = %d, want 1", st.TodayDone)
	}
	// the same item checked again replaces its answer and counts no second practice
	if again, err := e.svc.TodayCheck(ctx, wshrpc.CommandStudyTodayCheckData{Index: 0, Answer: "I work as an engineer."}); err != nil || again.Items[0].Answer != "I work as an engineer." {
		t.Errorf("a second check = %+v, %v", again, err)
	}
	if got := e.day().Practice; got != 1 {
		t.Errorf("Practice = %d after a re-check, want 1", got)
	}

	// the other two make the day done, with the slip met most often
	e.run.check = "FIX: i am work => I work | x | is + verb\nALOUD: Fine."
	if _, err := e.svc.TodayCheck(ctx, wshrpc.CommandStudyTodayCheckData{Index: 1, Answer: "I am work in a team."}); err != nil {
		t.Fatal(err)
	}
	last, err := e.svc.TodayCheck(ctx, wshrpc.CommandStudyTodayCheckData{Index: 2, Answer: "It am work like this."})
	if err != nil {
		t.Fatal(err)
	}
	if last.Summary != "Done for today. Most common slip: Word-for-word translation." { // the label of the id literal
		t.Errorf("Summary = %q", last.Summary)
	}
	if got := e.day().Practice; got != 3 {
		t.Errorf("Practice = %d, want 3", got)
	}
	if st, _ := e.svc.State(ctx); st.TodayDone != 3 {
		t.Errorf("TodayDone = %d, want 3", st.TodayDone)
	}
	if ov := e.svc.Overview(ctx, wshrpc.CommandStudyOverviewData{Weeks: 4}); ov.PracticeDays != 1 {
		t.Errorf("PracticeDays = %d, want 1", ov.PracticeDays)
	}

	// a day of answers with no mistake kind is only done
	e.clock.t = e.clock.t.Add(24 * time.Hour)
	e.run.check = "ALOUD: All good."
	var done wshrpc.StudyToday
	for i := range 3 {
		if done, err = e.svc.TodayCheck(ctx, wshrpc.CommandStudyTodayCheckData{Index: i, Answer: "I like my work."}); err != nil {
			t.Fatal(err)
		}
	}
	if done.Summary != "Done for today." {
		t.Errorf("Summary = %q", done.Summary)
	}
}

func TestServiceTodaySummaryNamesTheKindByItsLabel(t *testing.T) {
	e := newSvcEnv(t)
	ctx := context.Background()
	// three answers whose fixes are the ids and free text; the article kind is met most often
	e.run.check = "FIX: a engineer => an engineer | x | article\nFIX: a apple => an apple | x | missing the\nFIX: he work => he works | x | third-s\nALOUD: Fine."
	var last wshrpc.StudyToday
	for i := range 3 {
		var err error
		if last, err = e.svc.TodayCheck(ctx, wshrpc.CommandStudyTodayCheckData{Index: i, Answer: "I am a engineer and a apple."}); err != nil {
			t.Fatal(err)
		}
	}
	if last.Summary != "Done for today. Most common slip: Articles (a/the)." {
		t.Errorf("Summary = %q", last.Summary)
	}
}

// svcSayAnswer is the model's answer to a mixed message: the English message, and one SAY line per Vietnamese phrase.
func svcSayAnswer(better string, lines ...string) string {
	return "BETTER: " + better + "\n" + strings.Join(lines, "\n") + "\nALSO: Could you tidy this up?"
}

func TestServiceTipModesAreStoredOnTheFixesOfTheNote(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	const article = "FIX: fix bug => fix a bug | Thiếu mạo từ. | missing the"
	answers := []string{
		// two article fixes in one message count once; the third fix's kind is other, which has no tip and no count
		"BETTER: x\n" + article + "\nFIX: in parser => in the parser | Thiếu \"the\". | article\nFIX: can you => could you | Lịch sự hơn. | modal verbs",
		"BETTER: x\n" + article,
		"BETTER: x\n" + article,
		"BETTER: x\n" + article,
		"BETTER: x\n" + article,
	}
	for i, answer := range answers {
		text := svcMsg + " " + string(rune('a'+i))
		call := e.begin(t, wshrpc.StudyKind_User, text)
		e.end(t, call.Key, answer)
		note := e.note(t, wshrpc.StudyKind_User, text) // the stored note, as Chat reads it
		want := "full"
		if i >= 3 {
			want = "chip"
		}
		for j, f := range note.Fixes {
			wantTip := want
			if f.Kind == "other" {
				wantTip = ""
			}
			if f.Tip != wantTip {
				t.Errorf("message %d, fix %d (%s) has tip %q, want %q", i+1, j+1, f.Kind, f.Tip, wantTip)
			}
		}
		if i == 0 && len(note.Fixes) != 3 {
			t.Fatalf("the first note = %+v, want 3 fixes", note)
		}
	}
	data, err := os.ReadFile(filepath.Join(e.vaultDir, "tips.json"))
	var f struct {
		Shown map[string]int `json:"shown"`
	}
	if err != nil || json.Unmarshal(data, &f) != nil || len(f.Shown) != 1 || f.Shown["article"] != 5 {
		t.Errorf("tips.json = %q (%v), want article counted once per message: 5", data, err)
	}
}

func TestServiceTipModesAreNotCountedForNotesWithNoFix(t *testing.T) {
	e := newSvcEnv(t)
	e.on(t)
	for _, c := range []struct{ kind, text, answer string }{
		{wshrpc.StudyKind_User, svcMsg, svcUserGood},
		{wshrpc.StudyKind_User, svcMsg + " again", "INEN: Check why the build fails.\nFIX: a => b | x | article"},
		{wshrpc.StudyKind_User, svcMsg + " once more", "BETTER: Check why the build fails."},
		{wshrpc.StudyKind_Reply, "The build failed. One test is flaky.", svcReply},
	} {
		if c.kind == wshrpc.StudyKind_Reply {
			e.prompt(t, svcMsg)
		}
		call := e.begin(t, c.kind, c.text)
		if call.Key == "" {
			t.Fatalf("no call for %q", c.text)
		}
		e.end(t, call.Key, c.answer)
	}
	if _, err := os.Stat(filepath.Join(e.vaultDir, "tips.json")); !os.IsNotExist(err) {
		t.Errorf("tips.json after notes with no fix: %v", err)
	}
}

func TestServiceAMixedMessageStoresItsSaysKeepsThemOutOfTheCountersAndNotebooksTheShortOnes(t *testing.T) {
	const msg = "please clean up this function, ý là gộp 2 hàm lại"
	const better = "Please clean up this function: merge the two functions into one."
	sixty, sixtyOne := strings.Repeat("b", 60), strings.Repeat("c", 61)
	e := newSvcEnv(t)
	e.on(t)
	call := e.begin(t, wshrpc.StudyKind_User, msg)
	if call.Key == "" {
		t.Fatal("no call for a mixed message")
	}
	words := e.events.count(wshrpc.StudyPart_Words, "")
	e.end(t, call.Key, svcSayAnswer(better,
		"SAY: gộp 2 hàm lại => merge the two functions",
		"SAY: sáu từ => one two three four five six",
		"SAY: bảy từ => one two three four five six seven",
		"SAY: sáu mươi chữ => "+sixty,
		"SAY: sáu mươi mốt chữ => "+sixtyOne,
	))
	note := e.note(t, wshrpc.StudyKind_User, msg)
	if note.State != "done" || note.Verdict != wshrpc.StudyVerdict_Fix || len(note.Fixes) != 0 || note.Better != better || len(note.Says) != 5 {
		t.Fatalf("the note = %+v, want verdict fix, no fixes, Better and the five says (every say is shown)", note)
	}
	if note.Says[2] != (wshrpc.StudySay{Vi: "bảy từ", En: "one two three four five six seven"}) {
		t.Errorf("the 7-word say = %+v, want it shown", note.Says[2])
	}

	// the notebook has the short ones: at most 6 words and 60 characters; the Vietnamese is the meaning, BETTER the sentence
	got := map[string]wshrpc.StudyWordEntry{}
	for _, w := range e.vault.Words() {
		got[w.Word] = w
	}
	for _, en := range []string{"merge the two functions", "one two three four five six", sixty} {
		w, ok := got[en]
		if !ok || w.Source != wshrpc.StudySource_Say || w.Sentence != better || w.Vi == "" {
			t.Errorf("the notebook entry of %q = %+v (found %v), want source say, BETTER as its sentence and the Vietnamese as its meaning", en, w, ok)
		}
	}
	if w := got["merge the two functions"]; w.Vi != "gộp 2 hàm lại" || w.Reps != 0 {
		t.Errorf("merge the two functions = %+v, want the phrase as its meaning and a card that is new", w)
	}
	if len(got) != 3 {
		t.Errorf("the notebook holds %d words (%v), want the 3 short ones: the 7-word and the 61-character phrases are shown, not kept", len(got), got)
	}
	if e.events.count(wshrpc.StudyPart_Words, "") != words+1 {
		t.Error("the words the say lines added were not published")
	}

	// a say is no mistake: nothing in the log, no mistake counted, no tip counted
	if d := e.day(); d.Mistakes != 0 {
		t.Errorf("Mistakes = %d, want 0 (a say is no mistake)", d.Mistakes)
	}
	if _, err := os.Stat(filepath.Join(e.vaultDir, "mistakes")); !os.IsNotExist(err) {
		t.Errorf("the mistake log was written for a message of says: %v", err)
	}
	if _, err := os.Stat(filepath.Join(e.vaultDir, "tips.json")); !os.IsNotExist(err) {
		t.Errorf("the tip counter was written for a message of says: %v", err)
	}
	if mistakes := e.svc.Words().Mistakes; len(mistakes) != 0 {
		t.Errorf("Words().Mistakes = %+v, want none", mistakes)
	}
}

func TestServiceAMixedMessageWithAFixCountsTheFixAndNotTheSay(t *testing.T) {
	const msg = "please clean up this function, ý là gộp 2 hàm lại"
	const better = "Please clean up this function and merge the two functions."
	e := newSvcEnv(t)
	e.on(t)
	call := e.begin(t, wshrpc.StudyKind_User, msg)
	e.end(t, call.Key, svcSayAnswer(better,
		"SAY: gộp 2 hàm lại => merge the two functions",
		"FIX: clean up this function => clean up this function | x | article", // same sides: no fix
		"FIX: please clean up this function, => please clean this function up | vì | word order",
	))
	note := e.note(t, wshrpc.StudyKind_User, msg)
	if note.Verdict != wshrpc.StudyVerdict_Fix || len(note.Fixes) != 1 || len(note.Says) != 1 || note.Fixes[0].Kind != "word-order" || note.Fixes[0].Tip != "full" {
		t.Fatalf("the note = %+v, want the one fix (with its tip) and the one say", note)
	}
	if d := e.day(); d.Mistakes != 1 || d.English != 1 {
		t.Errorf("counters = %+v, want 1 mistake (the fix, not the say)", d)
	}
	log, err := os.ReadFile(filepath.Join(e.vaultDir, "mistakes", "2026-12.jsonl"))
	if err != nil || strings.Count(string(log), "\n") != 1 || !strings.Contains(string(log), `"kind":"word-order"`) || strings.Contains(string(log), "gộp") {
		t.Errorf("the mistake log = %q, %v, want the one fix and no say", log, err)
	}
	data, _ := os.ReadFile(filepath.Join(e.vaultDir, "tips.json"))
	var f struct {
		Shown map[string]int `json:"shown"`
	}
	if json.Unmarshal(data, &f) != nil || len(f.Shown) != 1 || f.Shown["word-order"] != 1 {
		t.Errorf("tips.json = %q, want word-order 1 and nothing for the say", data)
	}
	if w := svcWordOf(t, e.vault, "merge the two functions"); w.Source != wshrpc.StudySource_Say || w.Sentence != better {
		t.Errorf("the say's word = %+v", w)
	}
}

func TestServiceASayPhraseAlreadyInTheNotebookKeepsItsCard(t *testing.T) {
	const msg = "please clean up this function, ý là gộp 2 hàm lại"
	e := newSvcEnv(t)
	e.on(t)
	if err := e.vault.AddWords([]wshrpc.StudyWord{{Word: "Merge the two functions", Vi: "hợp nhất", Sentence: "We merge the two functions.", Source: wshrpc.StudySource_Reply}}); err != nil {
		t.Fatal(err)
	}
	if _, err := e.vault.Review("merge the two functions", wshrpc.StudyGrade_Good); err != nil {
		t.Fatal(err)
	}
	call := e.begin(t, wshrpc.StudyKind_User, msg)
	e.end(t, call.Key, svcSayAnswer("Please merge the two functions.", "SAY: gộp 2 hàm lại => merge the two functions"))
	if n := len(e.vault.Words()); n != 1 {
		t.Fatalf("the notebook holds %d words, want the one it had", n)
	}
	if w := svcWordOf(t, e.vault, "merge the two functions"); w.Vi != "hợp nhất" || w.Sentence != "We merge the two functions." || w.Source != wshrpc.StudySource_Reply || w.Reps != 1 {
		t.Errorf("the card = %+v, want what the notebook had, review state included", w)
	}
}

func TestServiceTodayCheckRefusesWhatItCannotCheck(t *testing.T) {
	e := newSvcEnv(t)
	ctx := context.Background()
	e.run.check = "ALOUD: Fine."
	for _, d := range []wshrpc.CommandStudyTodayCheckData{
		{Index: 3, Answer: "x y z"}, {Index: -1, Answer: "x y z"}, {Index: 0, Answer: "   "},
	} {
		if _, err := e.svc.TodayCheck(ctx, d); err == nil {
			t.Errorf("TodayCheck(%+v) did not fail", d)
		}
	}
	e.run.err = errors.New("claude is not installed")
	if _, err := e.svc.TodayCheck(ctx, wshrpc.CommandStudyTodayCheckData{Index: 0, Answer: "I like my work."}); err == nil {
		t.Error("a check whose call failed did not fail")
	}
	e.run.err = nil
	today, _ := e.svc.Today(ctx)
	if today.Items[0].Done || e.day().Practice != 0 {
		t.Errorf("a failed check marked the item done: %+v, %d practice", today.Items[0], e.day().Practice)
	}
}
