// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package chatsuggest

// Hooks: the replies a Claude agent's own claude works out at the end of its turn (the arc mod,
// claude/arc-mod/hooks/register.ts suggestReplies), so Chat's ask is answered without starting a claude of its own
// (RunClaude: a claude of its own, 3-4 s to start, where the mod's completion runs in a process already up).
//
// Begin gives the mod the call to make (this file's prompt and the person's habits, so the prompt stays in one place)
// and marks the block's turn as on its way; End brings back what the model answered, read by ParseAnswer; Await lets Chat's
// ask (ChatSuggestCommand) take that answer. An ask whose turn the mod did not begin, or whose answer did not come in
// time, runs the headless call as before: the mod is not loaded, its hook failed, or the agent is not claude.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

const (
	// how long an ask for a Claude agent waits for its mod to begin the turn: the mod's begin and Chat's ask both start
	// at the turn's end, and either can arrive first
	hookAppear = 2 * time.Second
	// how long after Begin an ask waits for End before it runs the headless call: the completion takes 1-4 s
	hookMax = 10 * time.Second
	// the end of a reply that names its turn: Chat's transcript entry and the mod's answer can differ in spacing only
	replyKeyRunes = 400
	// the end of a reply waveapp.log shows when the mod's turn and Chat's ask name different replies
	logTailRunes = 48
)

// what joins a begin key's reply key to its call's own (Begin). Both halves are hex, so any other printable character
// tells them apart; the key travels back as `wsh chatsuggest end --key`, and a process argument cannot hold a NUL (a
// NUL here made every end fail to spawn, so no mod answer was ever taken)
const keySep = "."

// HookCall is what Begin gives the mod: the completion to run, and the key End hands back.
type HookCall struct {
	Key      string
	System   string
	Prompt   string
	Question bool
}

type hookEntry struct {
	key      string
	tail     string // logTail of the reply begun, for the log line of an ask that does not match it
	question bool
	started  time.Time
	done     chan struct{}
	ended    bool
	out      Answer
	ok       bool
}

// Hooks keeps each block's latest turn the mod began, and its answer once it ends.
type Hooks struct {
	appear time.Duration
	max    time.Duration

	mu      sync.Mutex
	byBlock map[string]*hookEntry
	// closed and replaced at each Begin, so an Await waiting for its turn to begin wakes
	changed chan struct{}
}

// NewHooks makes an empty Hooks.
func NewHooks() *Hooks {
	return &Hooks{appear: hookAppear, max: hookMax, byBlock: map[string]*hookEntry{}, changed: make(chan struct{})}
}

// Begin marks block's turn, the one that ended on req.Reply, as on its way, and answers the call the mod makes for it.
// The question is worked out here, as Chat works it out (EndsWithQuestion), so both ask the same.
func (h *Hooks) Begin(block string, req Request) HookCall {
	req.Question = EndsWithQuestion(req.Reply)
	prompt := BuildPrompt(req)
	// the reply's key first, which Await matches on; then the call's own, so an End for an older Begin of the same
	// reply (the person sent nothing new and the turn ran again) is told apart
	sum := sha256.Sum256([]byte(prompt + "\x00" + time.Now().String()))
	e := &hookEntry{
		key:      ReplyKey(req.Reply) + keySep + hex.EncodeToString(sum[:8]),
		question: req.Question,
		tail:     logTail(req.Reply),
		started:  time.Now(),
		done:     make(chan struct{}),
	}
	h.mu.Lock()
	h.byBlock[block] = e
	close(h.changed)
	h.changed = make(chan struct{})
	h.mu.Unlock()
	return HookCall{Key: e.key, System: systemPrompt, Prompt: prompt, Question: req.Question}
}

// End brings back the model's answer to the turn Begin keyed `key`; failed says the mod got none. An end for a turn a
// newer Begin replaced, or one already ended, is dropped. It answers what became of the end, for waveapp.log: "taken",
// or why it was dropped.
func (h *Hooks) End(block, key, text string, failed bool) string {
	h.mu.Lock()
	defer h.mu.Unlock()
	e := h.byBlock[block]
	switch {
	case e == nil:
		return "dropped: no turn begun for the block"
	case e.key != key:
		return "dropped: a newer begin replaced its turn"
	case e.ended:
		return "dropped: the turn already ended"
	}
	e.ended = true
	if !failed {
		e.out = ParseAnswer(text, e.question)
		e.ok = true
	}
	close(e.done)
	if failed {
		return "taken: the mod got no answer"
	}
	return fmt.Sprintf("taken: %d chips, %dms after begin", len(e.out.Replies), time.Since(e.started).Milliseconds())
}

// Await answers what the mod worked out for block's turn that ended on reply (the replies, their descriptions and its
// pick), and whether it did: false when the mod did not begin that turn within the wait (expect: the agent is a Claude
// agent, which has a mod; otherwise no wait), began it for another kind of reply, failed, or did not end it in time.
// False means: run the headless call.
func (h *Hooks) Await(ctx context.Context, block, reply string, question, expect bool) (Answer, bool) {
	out, ok, _, _ := h.AwaitWhy(ctx, block, reply, question, expect)
	return out, ok
}

// AwaitWhy is Await, with why it took no answer from the mod, for waveapp.log ("" when it took one), and whether the
// headless call is worth running for the ask (headless). It is not when the block's mod is at work and its latest
// begin is another reply's: the ask is for a reply that is no turn's end. Either the mod has begun a newer reply (Chat
// read the transcript late), or the reply is a line the agent wrote mid-turn, which the mod never begins: of 27 such
// asks in waveapp.log (2026-11-19), the mod began none, and each ran a headless claude for chips nobody read. Nor is it
// for a Claude agent's reply that does not end in a question: the mod alone answers those. Of 78 headless calls for
// such turns (waveapp.log, 2026-11-19 to 11-26) 74 made no chip and none was picked, while the mod's chips for them were
// picked 14 times. An agent with no mod (expect false) keeps the headless call for every reply: nothing measured it.
func (h *Hooks) AwaitWhy(ctx context.Context, block, reply string, question, expect bool) (out Answer, ok bool, why string, headless bool) {
	out, ok, why = h.awaitWhy(ctx, block, reply, question, expect)
	if ok {
		return out, true, "", false
	}
	if expect && !question {
		return out, false, why, false
	}
	h.mu.Lock()
	e := h.byBlock[block]
	h.mu.Unlock()
	other := expect && e != nil && !strings.HasPrefix(e.key, ReplyKey(reply)+keySep)
	return out, false, why, !other
}

func (h *Hooks) awaitWhy(ctx context.Context, block, reply string, question, expect bool) (Answer, bool, string) {
	if block == "" {
		return Answer{}, false, "no block"
	}
	key := ReplyKey(reply)
	var appearBy time.Time
	if expect {
		appearBy = time.Now().Add(h.appear)
	}
	for {
		h.mu.Lock()
		e := h.byBlock[block]
		changed := h.changed
		h.mu.Unlock()
		if e != nil && strings.HasPrefix(e.key, key+keySep) {
			if e.question != question {
				return Answer{}, false, fmt.Sprintf("question differs: mod %v, chat %v", e.question, question)
			}
			return h.wait(ctx, e)
		}
		left := time.Until(appearBy)
		if left <= 0 {
			return Answer{}, false, h.missWhy(block, key, reply, expect)
		}
		timer := time.NewTimer(left)
		select {
		case <-changed:
			timer.Stop()
		case <-timer.C:
			return Answer{}, false, h.missWhy(block, key, reply, expect)
		case <-ctx.Done():
			timer.Stop()
			return Answer{}, false, "the ask ended before the mod began"
		}
	}
}

// missWhy says why no begin matched the ask's reply: none came for the block, or the latest one is another reply's,
// with both keys and the end of each reply, so a mismatch shows where the two texts part.
func (h *Hooks) missWhy(block, key, reply string, expect bool) string {
	h.mu.Lock()
	e := h.byBlock[block]
	h.mu.Unlock()
	if !expect && e == nil {
		return "not a Claude agent: no wait for a mod"
	}
	if e == nil {
		return fmt.Sprintf("no begin within %s", h.appear)
	}
	modKey, _, _ := strings.Cut(e.key, keySep)
	return fmt.Sprintf("the latest begin (%dms ago) is another reply's: mod key %s %q, chat key %s %q",
		time.Since(e.started).Milliseconds(), modKey[:8], e.tail, key[:8], logTail(reply))
}

func (h *Hooks) wait(ctx context.Context, e *hookEntry) (Answer, bool, string) {
	answer := func() (Answer, bool, string) {
		h.mu.Lock()
		defer h.mu.Unlock()
		if !e.ok {
			return e.out, false, "the mod got no answer"
		}
		return e.out, true, ""
	}
	select {
	case <-e.done:
		return answer()
	default:
	}
	left := time.Until(e.started.Add(h.max))
	if left <= 0 {
		return Answer{}, false, fmt.Sprintf("the mod's turn began %s ago and has not ended", time.Since(e.started).Round(time.Millisecond))
	}
	timer := time.NewTimer(left)
	defer timer.Stop()
	select {
	case <-e.done:
		return answer()
	case <-timer.C:
		return Answer{}, false, fmt.Sprintf("the mod did not end its turn within %s of begin", h.max)
	case <-ctx.Done():
		return Answer{}, false, "the ask ended while the mod worked"
	}
}

// logTail is the end of a reply as ReplyKey reads it (the spacing folded), short enough for a log line.
func logTail(reply string) string {
	s := strings.Join(strings.Fields(reply), " ")
	if n := utf8.RuneCountInString(s); n > logTailRunes {
		s = string([]rune(s)[n-logTailRunes:])
	}
	return s
}

// ReplyKey is what names a turn by its reply: its last replyKeyRunes runes with the spacing folded, so Chat's
// transcript entry and the mod's answer of the same turn meet.
func ReplyKey(reply string) string {
	s := strings.Join(strings.Fields(reply), " ")
	if n := utf8.RuneCountInString(s); n > replyKeyRunes {
		s = string([]rune(s)[n-replyKeyRunes:])
	}
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:12])
}

var (
	fenceRe        = regexp.MustCompile("(?s)```.*?(```|$)")
	trailingMarkRe = regexp.MustCompile("[=*_`\"'”’)\\]\\s]+$")
	// where a sentence ends: one of . ! ? ？ 。 : and the space after it. The set the frontend splits the last sentence
	// on (chatsuggest.ts lastSentenceWords, /[.!?？。:]\s+/): a colon ends one, an ellipsis does not
	sentenceEndRe = regexp.MustCompile(`[.!?？。:][\s\p{Z}]+`)
	// a question mark that ends a sentence inside a line, with the marks that may close it and the space after it
	questionInLineRe = regexp.MustCompile("([?？])[=*_`\"'”’)\\]]*[\\s\\p{Z}]+")
	// where a sentence ends in a question's tail, the tail's own end included
	tailSentenceRe = regexp.MustCompile(`[.!。:](?:[\s\p{Z}]+|$)`)
	// a tail that opens with an answer: the agent answered its own question ("Is it fixed? Yes, it is.")
	selfAnswerRe = regexp.MustCompile(`(?i)^(yes|no|có|không|vâng|đúng)(?:[\s\p{P}]|$)`)
)

// the tail a question may have after it on its line and still close the reply: at most questionTailSentences
// sentences and questionTailRunes runes. Of 665 turns (2026-11-20..26), 42 asked a question with words after it on the
// last line; under these limits 35 count, and the person answered 13 of those in a word or two.
const (
	questionTailSentences = 2
	questionTailRunes     = 200
)

// cutToQuestion is the line ending at its question when a short tail follows the question ("Muốn tôi chạy không? Mất
// khoảng 5 phút." gives "Muốn tôi chạy không?"), and the line as it is otherwise: one that ends on its question, has
// none, or whose tail is long, asks again, or answers the question itself. Chat cuts the line the same way
// (frontend/app/view/agents/chatsuggest.ts cutToQuestion).
func cutToQuestion(line string) string {
	if endsInQuestionMark(line) {
		return line
	}
	all := questionInLineRe.FindAllStringSubmatchIndex(line, -1)
	if len(all) == 0 {
		return line
	}
	m := all[len(all)-1]
	tail := strings.TrimSpace(line[m[1]:])
	if tail == "" || strings.ContainsAny(tail, "?？") || utf8.RuneCountInString(tail) > questionTailRunes ||
		selfAnswerRe.MatchString(tail) {
		return line
	}
	if n := len(tailSentenceRe.FindAllStringIndex(tail, -1)); n > questionTailSentences {
		return line
	}
	return line[:m[3]]
}

// lastProseBare is the reply's last line of prose with the emphasis and highlight marks closing it taken off, and cut
// back to its question when a short tail follows it (cutToQuestion), "" when the reply has none: fenced code (a card
// block written after the question) is not prose.
func lastProseBare(reply string) string {
	prose := fenceRe.ReplaceAllString(reply, "")
	lines := strings.Split(prose, "\n")
	for i := len(lines) - 1; i >= 0; i-- {
		line := strings.TrimSpace(lines[i])
		if line == "" {
			continue
		}
		return cutToQuestion(trailingMarkRe.ReplaceAllString(line, ""))
	}
	return ""
}

func endsInQuestionMark(bare string) bool {
	return strings.HasSuffix(bare, "?") || strings.HasSuffix(bare, "？")
}

// EndsWithQuestion reports whether the reply's last line of prose ends with a question mark, or with a question and a
// short tail after it (cutToQuestion): fenced code (a card block
// written after the question) is not prose, and the emphasis and highlight marks around a sentence do not count. Chat
// works it out the same way (frontend/app/view/agents/chatsuggest.ts endsWithQuestion); the two must agree, or the
// mod's answer is set aside for the headless call.
func EndsWithQuestion(reply string) bool {
	return endsInQuestionMark(lastProseBare(reply))
}

// QuestionSentence is the last sentence of the reply's last line of prose when that line ends with a question mark (as
// EndsWithQuestion reads it), with its own question mark and without the highlight or emphasis marks around it; "" when
// the reply does not end in a question. Sentences split where the frontend splits them (sentenceEndRe). Never the
// sentences before the last: they may hold the agent's lean ("Mình nghiêng A. A hay B?" gives "A hay B?"), and the
// deep judge, which reads this, must not see it.
func QuestionSentence(reply string) string {
	bare := lastProseBare(reply)
	if !endsInQuestionMark(bare) {
		return ""
	}
	sentence := bare
	// the question marks that close the last sentence are not where the sentence before it ends
	if ends := sentenceEndRe.FindAllStringIndex(strings.TrimRight(bare, "?？"), -1); len(ends) > 0 {
		sentence = bare[ends[len(ends)-1][1]:]
	}
	return strings.TrimSpace(strings.TrimLeft(sentence, "=*"))
}
