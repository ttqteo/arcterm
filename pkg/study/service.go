// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

// Service is wavesrv's one owner of the study facts (spec "One record per message, one owner"): the toggle and the level,
// each message's note, the notebook, the counters, the Monday recap and the day's practice. The `wsh agent-hook`, the arc
// mod and the cockpit only ask it, through the StudyCommands RPCs (pkg/wshrpc/wshserver/wshserver_study.go is the thin
// glue). It follows the spec's flow of one message:
//
//	Prompt      the synchronous UserPromptSubmit hook: the level's context line, the pending note and the toggle mark
//	HookBegin   the mod's half: the haiku call to run in the agent's own claude, registered in Hooks
//	HookEnd     the model's answer: parse it, store the note, the words, the mistakes, the counters
//	NoteAsk     Chat's half: the stored note, else the mod's call, else headless claude on haiku
//
// The vault half (`<vault>/study/`) holds what syncs between machines; the machine half (`<wave data dir>/study/`) holds
// the notes, the interview index and the set of counts already made.

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/sysmsg"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// isSystem says whether a block's agent was given a message arcterm sent itself, which no check corrects.
var isSystem = sysmsg.Is

const (
	// the counts a (session, key, event) made once are remembered this long; a summary opened again after that counts again
	countedKeep = 60 * 24 * time.Hour
	// what the day's practice build may take in all: the tag calls and the question call, each of which has its own cut
	todayBuildTimeout = 150 * time.Second
	// the tables of in-memory facts are cleared past this many entries, so a long-lived wavesrv does not grow them for ever
	memoryCap = 2000
)

// StudyAgentEnv is the environment variable (value "1") the study agent is launched with in its block's cmd:env: the mark
// wavesrv reads, through Config.StudyAgent, to treat that agent as always in English mode. The cockpit sets the same name
// (frontend/app/view/study/studyagent.ts).
const StudyAgentEnv = "ARC_STUDY_AGENT"

// Config is what a Service needs from its host.
type Config struct {
	// VaultDir is `<vault>/study` (syncs between machines); MachineDir is `<wave data dir>/study` (this machine's only).
	VaultDir   string
	MachineDir string
	// NotesDir is the person's interview notes folder (the machine setting study:notesdir), "" when none is picked.
	NotesDir func() string
	// Hours is the machine setting study:hours, the hours English only turns on by itself: "" for the default, "off" for
	// none. Nil reads as "".
	Hours func() string
	// Decks is the word lists a day's list of new words falls back on; nil means the embedded ones (Decks). A test passes
	// its own, and a func that returns nothing leaves the notebook's words as the only ones.
	Decks func() []Deck
	// Run makes the headless haiku calls (RunHeadless in production, a stub in a test).
	Run Runner
	// RunSonnet makes the headless sonnet calls of the monthly test (RunHeadlessSonnet in production, a stub in a test).
	RunSonnet Runner
	// StudyAgent says whether a block is a study agent, the English tutor launched with StudyAgentEnv in its environment:
	// that agent is always in English mode, whatever the toggle or the project list says. Nil reads as false for every
	// block.
	StudyAgent func(blockId string) bool
	// BlockDir is the working folder of a block's agent, which says whether it is in a project English only leaves alone
	// (projects.go); nil or "" means in none.
	BlockDir func(blockId string) string
	// Publish sends the study:changed event; nil publishes nothing.
	Publish func(wshrpc.StudyChangedData)
	// Now is the clock (time.Now when nil).
	Now func() time.Time
	// HookAppear and HookMax are how long NoteAsk waits for the mod to begin and then to end its call; zero is HookAppear
	// and HookMax.
	HookAppear, HookMax time.Duration
}

// callInfo is what a Service remembers of a call it handed the mod: End brings back only the call key, and the message's
// text is needed to credit the words the person wrote and to see whether a paste came with Vietnamese.
type callInfo struct {
	kind, text string
	at         time.Time
}

type noteSlot struct{ session, kind, key string }

// stateCache keeps state.json between reads: begin runs for every prompt and every turn end of every agent, so while the
// toggle is off it costs one stat and no read.
type stateCache struct {
	mu   sync.Mutex
	mod  time.Time
	size int64
	st   VaultState
	have bool
}

// Service is safe for concurrent use.
type Service struct {
	vault      Vault
	notes      Notes
	machineDir string
	notesDir   func() string
	hours      func() string // the setting study:hours; never nil
	blockDir   func(blockId string) string
	deckLists  func() []Deck // the Config's Decks; nil means the embedded ones (decks())
	run        Runner
	runSonnet  Runner
	studyAgent func(blockId string) bool // the Config's StudyAgent; never nil
	publish    func(wshrpc.StudyChangedData)
	now        func() time.Time
	hooks      *Hooks
	index      *Index
	hookAppear time.Duration
	hookMax    time.Duration

	cache stateCache

	// settleMu makes the end of a note's call one step: a note is settled by whichever of the mod's end and Chat's ask comes
	// first, and the other changes nothing
	settleMu sync.Mutex

	metaMu    sync.Mutex
	lastStudy map[string]bool // session -> whether its last prompt was a study message
	calls     map[string]callInfo
	asking    map[noteSlot]chan struct{}
	countMu   sync.Mutex
	counted   map[string]int64 // session|key|event -> when, the counts made once
	todayMu   sync.Mutex
	weeklyMu  sync.Mutex
	// the day's report (report.go): held while one is made or its note saved; reportDay is the day this wavesrv made or
	// found a report for, so the minute tick does not look again
	reportMu  sync.Mutex
	reportDay string
	weeklyDay string

	words  wordsBg    // the notebook's background work (wordadd.go)
	testMu sync.Mutex // one step of the monthly test at a time (monthtest.go)
}

// New makes the Service of one wavesrv.
func New(cfg Config) *Service {
	now := cfg.Now
	if now == nil {
		now = time.Now
	}
	s := &Service{
		vault:      Vault{Dir: cfg.VaultDir, Now: now},
		notes:      Notes{Dir: cfg.MachineDir, Now: now},
		machineDir: cfg.MachineDir,
		notesDir:   cfg.NotesDir,
		hours:      cfg.Hours,
		blockDir:   cfg.BlockDir,
		deckLists:  cfg.Decks,
		run:        cfg.Run,
		runSonnet:  cfg.RunSonnet,
		studyAgent: cfg.StudyAgent,
		publish:    cfg.Publish,
		now:        now,
		hooks:      NewHooks(),
		index:      NewIndex(filepath.Join(cfg.MachineDir, "interview-index.json")),
		hookAppear: cfg.HookAppear,
		hookMax:    cfg.HookMax,
		lastStudy:  map[string]bool{},
		calls:      map[string]callInfo{},
		asking:     map[noteSlot]chan struct{}{},
	}
	if s.hookAppear <= 0 {
		s.hookAppear = HookAppear
	}
	if s.hookMax <= 0 {
		s.hookMax = HookMax
	}
	if s.run == nil {
		s.run = RunHeadless
	}
	if s.runSonnet == nil {
		s.runSonnet = RunHeadlessSonnet
	}
	if s.studyAgent == nil {
		s.studyAgent = func(string) bool { return false }
	}
	if s.hours == nil {
		s.hours = func() string { return "" }
	}
	return s
}

// decks is the word lists a day's list of new words falls back on: the Config's, or the embedded ones when it has none.
func (s *Service) decks() []Deck {
	if s.deckLists == nil {
		return Decks()
	}
	return s.deckLists()
}

func (s *Service) emit(part, session string) {
	if s.publish != nil {
		s.publish(wshrpc.StudyChangedData{Part: part, Session: session})
	}
}

// notesFolder is the interview notes folder of this machine, "" when none is picked.
func (s *Service) notesFolder() string {
	if s.notesDir == nil {
		return ""
	}
	return strings.TrimSpace(s.notesDir())
}

// vaultState is state.json, read again only when the file changed (a write of ours drops the cache, a sync from another
// machine moves its mtime). A vault with none is off at Easy.
func (s *Service) vaultState() VaultState {
	c := &s.cache
	c.mu.Lock()
	defer c.mu.Unlock()
	info, err := os.Stat(s.vault.path("state.json"))
	if err != nil {
		c.have = false
		return VaultState{Level: wshrpc.StudyLevel_Easy}
	}
	if c.have && info.ModTime().Equal(c.mod) && info.Size() == c.size {
		return c.st
	}
	c.st = s.vault.State()
	c.mod, c.size, c.have = info.ModTime(), info.Size(), true
	return c.st
}

func (s *Service) dropStateCache() {
	s.cache.mu.Lock()
	s.cache.have = false
	s.cache.mu.Unlock()
}

func (s *Service) setLastStudy(session string, study bool) {
	s.metaMu.Lock()
	defer s.metaMu.Unlock()
	if len(s.lastStudy) >= memoryCap {
		s.lastStudy = map[string]bool{}
	}
	s.lastStudy[session] = study
}

// lastWasStudy says whether the session's last prompt was a study message, and whether wavesrv has seen one since it
// started.
func (s *Service) lastWasStudy(session string) (study, known bool) {
	s.metaMu.Lock()
	defer s.metaMu.Unlock()
	study, known = s.lastStudy[session]
	return study, known
}

// beginMessage is the record of a study message, made by whichever of the hook's Prompt and the mod's begin comes first:
// the pending note with the toggle line that rides on it, and the message counted once, by the one that made it.
func (s *Service) beginMessage(session, text, kind, own, level string) (wshrpc.StudyNote, bool) {
	note, created := s.notes.EnsureMarked(session, Key(text), kind, true, level)
	if !created {
		return note, false
	}
	// a paste with nothing typed around it has no English of the person's to practice on, so it is no study message
	if kind != wshrpc.StudyKind_Reading || strings.TrimSpace(own) != "" {
		if err := s.vault.Count(s.now(), FieldMessages, 1); err != nil {
			log.Printf("[study] counting a message: %v", err)
		}
	}
	s.emit(wshrpc.StudyPart_Notes, session)
	return note, true
}

// englishOn says whether English mode reaches the block now: English only reaches it (the toggle is on and the block is in
// no project the list leaves alone, englishFor), or the block is the study agent, which is always in English mode
// (Config.StudyAgent). The func is asked only when English only does not already reach the block, because it reads the
// block from the store, and a study agent's session never gets the `off` line.
func (s *Service) englishOn(st VaultState, blockId string) bool {
	return s.englishFor(blockId, st) || (blockId != "" && s.studyAgent(blockId))
}

// Prompt is the UserPromptSubmit hook's ask: the context line for the next turn, "" when English mode is off for the block
// (the toggle is off, or the agent is in a project it leaves alone, and the block is no study agent) or there is no block
// or session to keep a record under (the hook has already left out a run's agent and a nested session). While on, a
// message worth a correction also gets its pending note and the toggle line due on it. While off, the first message after
// a stretch with the toggle on gets the `off` line. A record that cannot be made is logged and does not cost the line.
func (s *Service) Prompt(ctx context.Context, d wshrpc.CommandStudyPromptData) (string, error) {
	if d.BlockId == "" || d.Session == "" || strings.TrimSpace(d.Prompt) == "" {
		return "", nil
	}
	st := s.vaultState()
	if !s.englishOn(st, d.BlockId) {
		s.setLastStudy(d.Session, false)
		if err := s.markOff(d.Session, d.Prompt, st.Level); err != nil {
			log.Printf("[study] recording the off line: %v", err)
		}
		return "", nil
	}
	kind, own, _, ok := Classify(d.Prompt)
	// a message arcterm sent (a restart's nudge, a run's outcome) is no English of the person's: it keeps the line, so the
	// reply is still in the level's English, but gets no correction, and its reply no summary
	ok = ok && !isSystem(d.BlockId, d.Prompt)
	s.setLastStudy(d.Session, ok)
	if ok {
		s.beginMessage(d.Session, d.Prompt, kind, own, st.Level)
	}
	return ContextLine(st.Level), nil
}

// markOff records the `off` line on the first message of a session sent while the toggle is off, when the session had
// study messages before (a note of kind mark with no correction, so Chat can find the message by its key). A command is
// passed over, as it is no message in the transcript to draw a line over.
func (s *Service) markOff(session, prompt, level string) error {
	text := strings.TrimSpace(prompt)
	if slashCommandRe.MatchString(text) || bashCommandRe.MatchString(text) {
		return nil
	}
	if s.notes.MarkFor(session, false, level) != "off" {
		return nil
	}
	err := s.notes.Put(wshrpc.StudyNote{
		Session: session,
		Key:     Key(prompt),
		Kind:    wshrpc.StudyKind_Mark,
		Mark:    "off",
		State:   wshrpc.StudyNoteState_Done,
	})
	if err != nil {
		return err
	}
	s.emit(wshrpc.StudyPart_Notes, session)
	return nil
}

// HookBegin is the mod's ask for the call to run in the agent's own claude: the key to end it with, the system prompt and
// the prompt. An empty Key means there is nothing to do: the toggle is off, the message is a command or too short, its
// note is done already, or the reply follows a message that was no study message. A study agent's block is on whatever the
// toggle says. With the toggle off it costs one stat, and the read of a block with a message to look at.
func (s *Service) HookBegin(ctx context.Context, d wshrpc.CommandStudyHookBeginData) (wshrpc.CommandStudyHookBeginRtnData, error) {
	var none wshrpc.CommandStudyHookBeginRtnData
	if d.BlockId == "" || d.Session == "" {
		return none, errors.New("study: a hook call needs a block and a session")
	}
	if d.Kind != wshrpc.StudyKind_User && d.Kind != wshrpc.StudyKind_Reply {
		return none, fmt.Errorf("study: a hook call is for a %q or a %q, not %q", wshrpc.StudyKind_User, wshrpc.StudyKind_Reply, d.Kind)
	}
	st := s.vaultState()
	if strings.TrimSpace(d.Text) == "" || !s.englishOn(st, d.BlockId) {
		return none, nil
	}
	kind, key := d.Kind, Key(d.Text)
	var note wshrpc.StudyNote
	if d.Kind == wshrpc.StudyKind_User {
		k, own, _, ok := Classify(d.Text)
		ok = ok && !isSystem(d.BlockId, d.Text)
		s.setLastStudy(d.Session, ok)
		if !ok {
			return none, nil
		}
		kind = k
		note, _ = s.beginMessage(d.Session, d.Text, kind, own, st.Level)
	} else {
		if study, _ := s.lastWasStudy(d.Session); !study {
			return none, nil
		}
		// a long reply is kept as a candidate for the slow read; a failure is logged there and costs the note nothing
		s.captureRead(d.BlockId, d.Session, d.Text)
		var created bool
		if note, created = s.notes.Ensure(d.Session, key, kind, ""); created {
			s.emit(wshrpc.StudyPart_Notes, d.Session)
		}
	}
	if note.State != wshrpc.StudyNoteState_Pending {
		return none, nil
	}
	system, prompt := BuildCall(kind, d.Text, st.Level)
	if system == "" {
		return none, nil
	}
	callKey := s.hooks.Begin(d.Session, kind, key, system, prompt)
	s.rememberCall(callKey, callInfo{kind: kind, text: d.Text, at: s.now()})
	return wshrpc.CommandStudyHookBeginRtnData{Key: callKey, System: system, Prompt: prompt}, nil
}

func (s *Service) rememberCall(callKey string, info callInfo) {
	s.metaMu.Lock()
	defer s.metaMu.Unlock()
	for k, c := range s.calls {
		if info.at.Sub(c.at) > hookKeep {
			delete(s.calls, k)
		}
	}
	if len(s.calls) >= memoryCap {
		s.calls = map[string]callInfo{}
	}
	s.calls[callKey] = info
}

func (s *Service) takeCall(callKey string) (callInfo, bool) {
	s.metaMu.Lock()
	defer s.metaMu.Unlock()
	info, ok := s.calls[callKey]
	delete(s.calls, callKey)
	return info, ok
}

// HookEnd is the model's answer to the call HookBegin keyed, or the mod's word that it got none. An answer that is empty
// or has nothing to draw is a failed call: the note is stored as failed and Chat draws nothing. An end for a call that is
// unknown (wavesrv restarted since), replaced or already ended is dropped.
func (s *Service) HookEnd(ctx context.Context, d wshrpc.CommandStudyHookEndData) error {
	failed := d.Failed || strings.TrimSpace(d.Text) == ""
	session, key, ok := s.hooks.End(d.Key, d.Text, failed)
	if !ok {
		log.Printf("[study] a call end was dropped: its call is unknown, replaced or already ended")
		return nil
	}
	info, known := s.takeCall(d.Key)
	if !known {
		note, found := s.notes.Get(session, key)
		if !found {
			return fmt.Errorf("study: the call for key %s has no note", key)
		}
		info = callInfo{kind: note.Kind}
	}
	_, _, err := s.settle(session, key, info.kind, info.text, d.Text, failed)
	return err
}

// answerHasTag says whether the model's raw answer holds a line with this tag.
func answerHasTag(answer, tag string) bool {
	return firstTagged(scanTagged(answer, tagSet(tag)), tag) != ""
}

// settle ends the call of the note (session, key, kind): the answer is parsed into the note, stored with what the model
// gave and the facts that come out of it (words into the notebook, mistakes into the log, the counters), or the note is
// stored as failed. Whichever of the mod's end and Chat's ask gets here first settles it; a note that is not pending any
// more is returned as it is and nothing else changes. changed says this call settled it. Errors of the side effects come
// back with the note: the note itself is stored first.
func (s *Service) settle(session, key, kind, text, answer string, failed bool) (note wshrpc.StudyNote, changed bool, err error) {
	s.settleMu.Lock()
	defer s.settleMu.Unlock()
	cur, found := s.notes.Get(session, key, kind)
	if found && cur.State != wshrpc.StudyNoteState_Pending {
		return cur, false, nil
	}
	if !found {
		cur = wshrpc.StudyNote{Session: session, Key: key, Kind: kind, Ts: s.now().UnixMilli()}
	}
	parsed, ok := wshrpc.StudyNote{}, false
	if !failed {
		parsed, ok = ParseNote(kind, answer)
	}
	if !ok {
		cur.State = wshrpc.StudyNoteState_Failed
		if err := s.notes.Put(cur); err != nil {
			return cur, false, err
		}
		s.emit(wshrpc.StudyPart_Notes, session)
		return cur, true, nil
	}
	parsed.Session, parsed.Key, parsed.Ts, parsed.Mark = session, key, cur.Ts, cur.Mark
	// the tip counter goes up and the fixes get their look before the note is stored, so a note drawn again later, or on
	// the other machine, keeps the look it had
	tipErr := s.setTipModes(&parsed)
	if err := s.notes.Put(parsed); err != nil {
		return cur, false, err
	}
	err = errors.Join(tipErr, s.afterDone(parsed, text, answer))
	s.emit(wshrpc.StudyPart_Notes, session)
	if len(parsed.Words) > 0 || len(sayWords(parsed)) > 0 {
		s.emit(wshrpc.StudyPart_Words, "")
	}
	return parsed, true, err
}

// setTipModes counts a finished user note with fixes in the tip counter (once per kind, however many fixes of it) and sets
// each fix's Tip to how its kind's tip shows. A note with no fix, or of another kind, changes nothing: the says of a
// mixed message are no mistake and reach no counter.
func (s *Service) setTipModes(note *wshrpc.StudyNote) error {
	if note.Kind != wshrpc.StudyKind_User || note.Verdict != wshrpc.StudyVerdict_Fix || len(note.Fixes) == 0 {
		return nil
	}
	kinds := make([]string, len(note.Fixes))
	for i, f := range note.Fixes {
		kinds[i] = f.Kind
	}
	modes, err := s.vault.TipModes(kinds) // nil on an error: no fix of this note shows a tip
	for i := range note.Fixes {
		note.Fixes[i].Tip = modes[normKind(note.Fixes[i].Kind)]
	}
	return err
}

const (
	// a say's English goes into the notebook when it is a short phrase the person can reuse: this many words and characters
	// at most; a longer one is shown in the note and not kept
	sayKeepWords = 6
	sayKeepRunes = 60
)

// sayWords are the notebook entries a note's SAY lines make: the English of each phrase short enough to keep, with the
// Vietnamese the person wrote as its meaning and the corrected message (Better) as its sentence, source say.
func sayWords(note wshrpc.StudyNote) []wshrpc.StudyWord {
	var words []wshrpc.StudyWord
	for _, say := range note.Says {
		en := strings.Join(strings.Fields(say.En), " ")
		if en == "" || len(strings.Fields(en)) > sayKeepWords || utf8.RuneCountInString(en) > sayKeepRunes {
			continue
		}
		words = append(words, wshrpc.StudyWord{
			Word: en, Vi: strings.TrimSpace(say.Vi), Sentence: clipRunes(strings.TrimSpace(note.Better), noteSentenceRunes), Source: wshrpc.StudySource_Say,
		})
	}
	return words
}

// afterDone is what a finished note adds to the vault: the counters, the mistake log, the notebook and the credit for
// words the person wrote right. Every step runs; the errors come back together. The says of a mixed message add only to
// the notebook: they are no mistake, so they are in no log and no mistake counter (the message itself counts as the
// English message it is).
func (s *Service) afterDone(note wshrpc.StudyNote, text, answer string) error {
	var errs []error
	count := func(field string, n int) {
		if err := s.vault.Count(s.now(), field, n); err != nil {
			errs = append(errs, err)
		}
	}
	switch note.Kind {
	case wshrpc.StudyKind_User:
		_, own, _, _ := Classify(text)
		switch note.Verdict {
		case wshrpc.StudyVerdict_Fix:
			count(FieldEnglish, 1)
			count(FieldMistakes, len(note.Fixes))
			if err := s.vault.LogMistakes(note.Fixes); err != nil {
				errs = append(errs, err)
			}
			if err := s.vault.CreditUse(own, note.Fixes); err != nil {
				errs = append(errs, err)
			}
		case wshrpc.StudyVerdict_Good:
			count(FieldEnglish, 1)
			if err := s.vault.CreditUse(own, nil); err != nil {
				errs = append(errs, err)
			}
		}
	case wshrpc.StudyKind_Reading:
		// the typed part's English is told from Vietnamese by the model's INEN line: the note keeps either in Own. A reading
		// has no FIX lines, so it counts as an English message with no mistake found, and a paste with nothing typed as none
		if _, own, _, _ := Classify(text); strings.TrimSpace(own) != "" && !answerHasTag(answer, "INEN") {
			count(FieldEnglish, 1)
		}
	case wshrpc.StudyKind_Reply:
		count(FieldReplies, 1)
	}
	if words := append(append([]wshrpc.StudyWord(nil), note.Words...), sayWords(note)...); len(words) > 0 {
		if err := s.vault.AddWords(words); err != nil {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}

// Notes is a session's notes, oldest first; never nil.
func (s *Service) Notes(session string) []wshrpc.StudyNote {
	if session == "" {
		return []wshrpc.StudyNote{}
	}
	return s.notes.List(session)
}

// failedNote is the answer for a message that gets no correction and has no note to show: state failed, which Chat draws
// as nothing. It is not stored.
func (s *Service) failedNote(session, key, kind string) wshrpc.StudyNote {
	return wshrpc.StudyNote{Session: session, Key: key, Kind: kind, Ts: s.now().UnixMilli(), State: wshrpc.StudyNoteState_Failed}
}

// NoteAsk is Chat's ask for the note of a message (Kind user, which may turn out a reading) or a reply that is still
// pending or has none, because someone is looking at it. A stored note, done or failed, is answered as it is. Otherwise
// the mod's call is waited for (HookAppear to begin, HookMax to end), and when it does not come the headless claude runs
// once; a second ask for the same note joins the first. A call that fails or runs late stores state failed. A message that
// is no study message, or a note asked for while English mode is off for the block (the toggle is off and the block is no
// study agent) with none stored, is answered failed without a call.
func (s *Service) NoteAsk(ctx context.Context, d wshrpc.CommandStudyNoteAskData) (wshrpc.StudyNote, error) {
	if d.Session == "" || strings.TrimSpace(d.Text) == "" {
		return wshrpc.StudyNote{}, errors.New("study: a note ask needs a session and the message's text")
	}
	kind, key, own := d.Kind, Key(d.Text), ""
	switch d.Kind {
	case wshrpc.StudyKind_User:
		k, o, _, ok := Classify(d.Text)
		if !ok {
			return s.failedNote(d.Session, key, d.Kind), nil
		}
		kind, own = k, o
	case wshrpc.StudyKind_Reply:
	default:
		return wshrpc.StudyNote{}, fmt.Errorf("study: a note ask is for a %q or a %q, not %q", wshrpc.StudyKind_User, wshrpc.StudyKind_Reply, d.Kind)
	}
	start := time.Now()
	cur, found := s.notes.Get(d.Session, key, kind)
	if found && cur.State != wshrpc.StudyNoteState_Pending {
		return cur, nil
	}
	st := s.vaultState()
	if !found {
		if !s.englishOn(st, d.BlockId) {
			return s.failedNote(d.Session, key, kind), nil
		}
		if kind == wshrpc.StudyKind_Reply {
			if study, known := s.lastWasStudy(d.Session); known && !study {
				return s.failedNote(d.Session, key, kind), nil
			}
			if _, created := s.notes.Ensure(d.Session, key, kind, ""); created {
				s.emit(wshrpc.StudyPart_Notes, d.Session)
			}
		} else {
			s.beginMessage(d.Session, d.Text, kind, own, st.Level)
		}
	}

	slot := noteSlot{d.Session, kind, key}
	s.metaMu.Lock()
	if busy, ok := s.asking[slot]; ok {
		s.metaMu.Unlock()
		select {
		case <-busy:
		case <-ctx.Done():
			return wshrpc.StudyNote{}, ctx.Err()
		}
		note, _ := s.notes.Get(d.Session, key, kind)
		return note, nil
	}
	mine := make(chan struct{})
	s.asking[slot] = mine
	s.metaMu.Unlock()
	defer func() {
		s.metaMu.Lock()
		delete(s.asking, slot)
		s.metaMu.Unlock()
		close(mine)
	}()

	via := "mod"
	answer, ok := s.hooks.Await(ctx, d.Session, key, s.hookAppear, s.hookMax)
	if !ok {
		if note, stored := s.notes.Get(d.Session, key, kind); stored && note.State != wshrpc.StudyNoteState_Pending {
			// the mod's end came and stored it, as failed or done, while the wait ran out
			log.Printf("[study] note ask key=%s kind=%s via=stored %dms", key[:8], kind, time.Since(start).Milliseconds())
			return note, nil
		}
		if ctx.Err() != nil {
			return wshrpc.StudyNote{}, ctx.Err()
		}
		via = "headless"
		system, prompt := BuildCall(kind, d.Text, st.Level)
		var err error
		if answer, err = s.run(ctx, system, prompt); err != nil {
			if ctx.Err() != nil {
				return wshrpc.StudyNote{}, ctx.Err()
			}
			log.Printf("[study] note ask key=%s kind=%s via=headless %dms failed: %v", key[:8], kind, time.Since(start).Milliseconds(), err)
			answer = ""
		}
	}
	note, _, err := s.settle(d.Session, key, kind, d.Text, answer, strings.TrimSpace(answer) == "")
	if err != nil {
		log.Printf("[study] storing the note of key=%s: %v", key[:8], err)
	}
	log.Printf("[study] note ask key=%s kind=%s via=%s %dms state=%s", key[:8], kind, via, time.Since(start).Milliseconds(), note.State)
	return note, nil
}

// Count counts one event of the cockpit's: vi-opened and short-opened once per (session, key, event), however often the
// row is opened, lookup every time. The set of counts made is a machine file, so a restart does not count a row again.
func (s *Service) Count(ctx context.Context, d wshrpc.CommandStudyCountData) error {
	var field string
	switch d.Event {
	case wshrpc.StudyEvent_ViOpened:
		field = FieldViOpened
	case wshrpc.StudyEvent_ShortOpened:
		field = FieldShortOpened
	case wshrpc.StudyEvent_Lookup:
		field = FieldLookups
	default:
		return fmt.Errorf("study: %q is not an event to count", d.Event)
	}
	if d.Event != wshrpc.StudyEvent_Lookup {
		if d.Session == "" || d.Key == "" {
			return fmt.Errorf("study: counting %q needs the session and the key of the reply", d.Event)
		}
		first, err := s.firstCount(d.Session + "|" + d.Key + "|" + d.Event)
		if err != nil || !first {
			return err
		}
	}
	return s.vault.Count(s.now(), field, 1)
}

// firstCount says whether this is the first time key was counted, remembering it in counted.json.
func (s *Service) firstCount(key string) (bool, error) {
	s.countMu.Lock()
	defer s.countMu.Unlock()
	path := filepath.Join(s.machineDir, "counted.json")
	if s.counted == nil {
		seen, _ := readStore[map[string]int64](path)
		if seen == nil {
			seen = map[string]int64{}
		}
		s.counted = seen
	}
	nowMs := s.now().UnixMilli()
	for k, at := range s.counted {
		if nowMs-at > countedKeep.Milliseconds() {
			delete(s.counted, k)
		}
	}
	if _, done := s.counted[key]; done {
		return false, nil
	}
	s.counted[key] = nowMs
	if err := writeJSON(path, s.counted); err != nil {
		delete(s.counted, key)
		return false, err
	}
	return true, nil
}

// State is the toggle and where the person stands. It first runs the Monday re-evaluation, at most once a calendar day
// per wavesrv, and publishes the Overview and the state when that wrote a recap. A vault where nothing was counted before
// this week has nothing to evaluate, so a person who never used the toggle gets no recap files, and one who just turned it
// on does not open the Overview to a recap of a week before they began.
func (s *Service) State(ctx context.Context) (wshrpc.StudyState, error) {
	s.runWeeklyOnce()
	return s.stateView(), nil
}

// stateView is the state as State and Set both answer it (the cockpit keeps Set's answer in the same atom as State's): the
// vault's view, then the English hours' fields, then today's list of new words. The list is made first, so the answer of
// the day's first read of anything carries it.
func (s *Service) stateView() wshrpc.StudyState {
	s.ensureDaily()
	v := s.vault.StateView(s.notesFolder())
	s.scheduleView(&v)
	s.dailyView(&v)
	v.Report = s.vault.LatestReport(s.now())
	v.ReadDue = s.readDue(s.now())
	return v
}

func (s *Service) runWeeklyOnce() {
	now := s.now()
	day := now.Format(dateLayout)
	s.weeklyMu.Lock()
	defer s.weeklyMu.Unlock()
	if s.weeklyDay == day {
		return
	}
	if first, counted := s.vault.firstCountedWeek(now.Location()); !counted || !first.Before(weekStart(now)) {
		return
	}
	s.weeklyDay = day
	recap, err := s.vault.RunWeekly()
	if err != nil {
		log.Printf("[study] the Monday re-evaluation: %v", err)
		return
	}
	if recap == nil {
		return
	}
	s.dropStateCache()
	s.emit(wshrpc.StudyPart_Overview, "")
	s.emit(wshrpc.StudyPart_State, "")
}

// Set changes the toggle, the level or the nudge's snooze; what the data leaves empty stays as it was. It answers the
// state as it is then (the one State answers) and publishes it.
func (s *Service) Set(ctx context.Context, d wshrpc.CommandStudySetData) (wshrpc.StudyState, error) {
	var err error
	if d.EnglishOnly != nil {
		err = s.setEnglish(*d.EnglishOnly)
	}
	if err == nil && d.Level != "" {
		err = s.vault.SetLevel(d.Level)
	}
	if err == nil && d.Snooze {
		err = s.vault.Snooze()
	}
	if err == nil && d.ProjectOff != "" {
		err = s.vault.SetProjectOff(d.ProjectOff, true)
	}
	if err == nil && d.ProjectOn != "" {
		err = s.vault.SetProjectOff(d.ProjectOn, false)
	}
	s.dropStateCache()
	s.emit(wshrpc.StudyPart_State, "")
	if err != nil {
		return wshrpc.StudyState{}, err
	}
	return s.stateView(), nil
}

// Review grades one review of a word and answers the card as it is now.
func (s *Service) Review(ctx context.Context, d wshrpc.CommandStudyReviewData) (wshrpc.StudyWordEntry, error) {
	entry, err := s.vault.Review(d.Word, d.Grade)
	if err != nil {
		return wshrpc.StudyWordEntry{}, err
	}
	s.emit(wshrpc.StudyPart_Words, "")
	return entry, nil
}

// Overview is the Study surface's Overview over the last weeks weeks (4, 12; 0 for all).
func (s *Service) Overview(ctx context.Context, d wshrpc.CommandStudyOverviewData) wshrpc.StudyOverview {
	s.ensureDaily()
	return s.vault.Overview(d.Weeks)
}

// Today is the day's three practice items, built the first time it is asked on a day and kept in the vault. The
// notes folder in the answer is this machine's setting, never what the vault file holds.
func (s *Service) Today(ctx context.Context) (wshrpc.StudyToday, error) {
	s.todayMu.Lock()
	defer s.todayMu.Unlock()
	t, err := s.todayLocked(ctx)
	if err != nil {
		return wshrpc.StudyToday{}, err
	}
	t.NotesDir = s.notesFolder()
	return t, nil
}

func (s *Service) todayLocked(ctx context.Context) (wshrpc.StudyToday, error) {
	date := s.now().Format(dateLayout)
	if t, ok := s.vault.Today(date); ok && len(t.Items) > 0 {
		return t, nil
	}
	items, err := s.buildItems(ctx)
	if err != nil {
		return wshrpc.StudyToday{}, err
	}
	t := wshrpc.StudyToday{Date: date, Items: items}
	if err := s.vault.PutToday(t); err != nil {
		return wshrpc.StudyToday{}, err
	}
	s.emit(wshrpc.StudyPart_Today, "")
	return t, nil
}

// buildItems makes the day's questions: the intro, then a STAR and a technical one from the least recently used units of
// the notes folder (the index is refreshed and tagged first, and one call writes both questions), each from a built-in
// list when there is no folder, no unit of its type, or a call that failed. A call that failed is logged, not an error:
// the day gets built-in questions rather than none. Only the caller's own ctx ending is an error.
func (s *Service) buildItems(ctx context.Context) ([]wshrpc.StudyTodayItem, error) {
	starQ, techQ := FallbackQuestions(s.now())
	star := wshrpc.StudyTodayItem{Kind: UnitStar, Question: starQ}
	tech := wshrpc.StudyTodayItem{Kind: UnitTechnical, Question: techQ}
	if dir := s.notesFolder(); dir != "" {
		bctx, cancel := context.WithTimeout(ctx, todayBuildTimeout)
		defer cancel()
		if err := s.index.Refresh(dir); err != nil {
			log.Printf("[study] the interview notes folder: %v", err)
		} else {
			if err := s.index.Tag(bctx, s.run); err != nil {
				log.Printf("[study] %v", err)
			}
			starU, hasStar := s.index.Pick(UnitStar)
			techU, hasTech := s.index.Pick(UnitTechnical)
			if hasStar || hasTech {
				sq, tq, err := GenerateQuestions(bctx, s.run, starU, techU)
				if err != nil {
					log.Printf("[study] %v", err)
				}
				if hasStar && sq != "" {
					star = wshrpc.StudyTodayItem{Kind: UnitStar, Question: sq, File: starU.File, Heading: starU.Heading}
					s.index.MarkUsed(starU.ID)
				}
				if hasTech && tq != "" {
					tech = wshrpc.StudyTodayItem{Kind: UnitTechnical, Question: tq, File: techU.File, Heading: techU.Heading}
					s.index.MarkUsed(techU.ID)
				}
			}
		}
		if err := ctx.Err(); err != nil {
			return nil, err
		}
	}
	return []wshrpc.StudyTodayItem{{Kind: UnitIntro, Question: IntroQuestion}, star, tech}, nil
}

// TodayCheck checks the typed answer to item Index of today's practice with one haiku call, stores the answer with its
// fixes and the short version to read aloud, marks the item done and counts a practice done the first time. Once all
// three are done the day gets its Summary.
func (s *Service) TodayCheck(ctx context.Context, d wshrpc.CommandStudyTodayCheckData) (wshrpc.StudyToday, error) {
	t, err := s.Today(ctx)
	if err != nil {
		return wshrpc.StudyToday{}, err
	}
	if d.Index < 0 || d.Index >= len(t.Items) {
		return wshrpc.StudyToday{}, fmt.Errorf("study: today has no item %d", d.Index)
	}
	answer := strings.TrimSpace(d.Answer)
	fixes, aloud, err := CheckAnswer(ctx, s.run, t.Items[d.Index].Question, answer)
	if err != nil {
		return wshrpc.StudyToday{}, err
	}

	s.todayMu.Lock()
	defer s.todayMu.Unlock()
	stored, ok := s.vault.Today(t.Date)
	if !ok || d.Index >= len(stored.Items) {
		return wshrpc.StudyToday{}, fmt.Errorf("study: today's practice of %s is gone", t.Date)
	}
	first := !stored.Items[d.Index].Done
	item := &stored.Items[d.Index]
	item.Answer, item.Fixes, item.ReadAloud, item.Done = answer, fixes, aloud, true
	stored.Summary = ""
	if all := allDone(stored.Items); all {
		stored.Summary = todaySummary(stored.Items)
	}
	if err := s.vault.PutToday(stored); err != nil {
		return wshrpc.StudyToday{}, err
	}
	if first {
		if err := s.vault.Count(s.now(), FieldPractice, 1); err != nil {
			log.Printf("[study] counting a practice: %v", err)
		}
	}
	s.emit(wshrpc.StudyPart_Today, "")
	s.emit(wshrpc.StudyPart_Overview, "")
	stored.NotesDir = s.notesFolder()
	return stored, nil
}

func allDone(items []wshrpc.StudyTodayItem) bool {
	for _, it := range items {
		if !it.Done {
			return false
		}
	}
	return len(items) > 0
}

// todaySummary is the line that closes a day: the kind of mistake met most often in the day's answers (the first met wins
// a tie), named by its label (KindLabel), or only that the day is done when the answers had none.
func todaySummary(items []wshrpc.StudyTodayItem) string {
	var order []string
	counts := map[string]int{}
	for _, it := range items {
		for _, f := range it.Fixes {
			if strings.TrimSpace(f.Kind) == "" {
				continue
			}
			k := normKind(f.Kind)
			if counts[k] == 0 {
				order = append(order, k)
			}
			counts[k]++
		}
	}
	top, best := "", 0
	for _, k := range order {
		if counts[k] > best {
			top, best = k, counts[k]
		}
	}
	if top == "" {
		return "Done for today."
	}
	return "Done for today. Most common slip: " + KindLabel(top) + "."
}
