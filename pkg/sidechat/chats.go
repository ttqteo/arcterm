// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package sidechat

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

	"github.com/google/uuid"

	"github.com/wavetermdev/waveterm/pkg/consult"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// Runner is one question's call: the prompt and the call's env in, the model's whole answer and the call's token total
// out. It calls onText with each few words of the answer as they arrive (the deltas, never the whole so far), and stops
// when ctx ends.
type Runner func(ctx context.Context, prompt string, env []string, onText func(string)) (text string, tokens int, err error)

// ResumedRunner is the "Ask the whole session" call: a headless fork of a sleeping agent's own session file, run in the
// agent's folder. It is a Runner that also names the agent's block, so it can find the session, the folder and the model.
type ResumedRunner func(ctx context.Context, blockID, prompt string, env []string, onText func(string)) (text string, tokens int, err error)

// Forker is the live session's fork, which the arc mod runs: Has says whether blockID has a mod stream, and Send hands it
// one side question (key is the message id, prompt the whole text to fork) and says whether the stream took it. The
// answer comes back through Chats.End. agentctl is the one in wavesrv.
type Forker interface {
	Has(blockID string) bool
	Send(blockID, key, prompt string) bool
}

// WorkDir is the call's working folder: empty, so claude finds no CLAUDE.md and no auto memory for it (about 1.9k
// tokens before the reply against 10-15k with a project's, measured for chatsuggest 2026-11-18). The account therefore
// cannot come from the cwd, and the call carries its own env.
var WorkDir = sync.OnceValues(func() (string, error) {
	dir := filepath.Join(os.TempDir(), "arc-sidechat")
	return dir, os.MkdirAll(dir, 0o700)
})

// RunSonnet is the production Runner: claude on sonnet in WorkDir with no tools, no MCP servers, no settings (so no
// hooks and no plugins, the arc mod among them), SystemPrompt as its system prompt, no slash commands and no session
// left behind, streaming the answer through onText. "--setting-sources=" is one argument: an empty one is lost through
// cmd on Windows and the next flag would become its value.
func RunSonnet(ctx context.Context, prompt string, env []string, onText func(string)) (string, int, error) {
	dir, err := WorkDir()
	if err != nil {
		return "", 0, err
	}
	text, usage, err := consult.RunClaude(ctx, dir, prompt, consult.CallOpts{
		Model:     Model,
		Env:       env,
		OnText:    onText,
		ExtraArgs: []string{"--setting-sources=", "--system-prompt", SystemPrompt, "--no-session-persistence", "--disable-slash-commands"},
	}, nil)
	return text, usage.TotalTokens, err
}

// Chats runs the questions: each is its own turn on its own clock, answered by the live session's fork where the block
// has one and by a sonnet call where it has not, at most Parallel sonnet (or resumed) calls at once across every side
// chat, and each state change is kept in the store and published.
type Chats struct {
	store   *Store
	run     Runner
	timeout time.Duration
	publish func(wshrpc.SideChatUpdateData)
	sem     chan struct{}
	every   time.Duration // PublishEvery; a test makes it shorter
	forker  Forker
	asleep  func(blockID string) bool

	// Resumed runs an ask whose Engine is SideChatEngine_Resumed, on one of sonnet's slots. While it is nil such an ask is
	// refused.
	Resumed ResumedRunner

	fmu   sync.Mutex
	forks map[string]*fork // the side questions waiting for their fork's End, by message id (the SideKey)
}

// fork is a side question sent to the session's mod and not yet answered: what End needs to finish it, and what the
// sonnet call that takes its place needs if it fails.
type fork struct {
	blockID  string
	chatID   string
	msgID    string
	fallback string   // the prompt of the sonnet turn that replaces the fork
	env      []string // the account of that turn
	start    time.Time
	ended    chan struct{} // closed when End, the wait running out or a refused send has taken the fork
}

// NewChats makes the side chats over store. run is RunSonnet when nil and timeout is Timeout when not positive; the
// timeout is the ceiling of a sonnet call and the fork's wait both. publish gets every update: wavesrv sends it as
// Event_SideChatUpdate. forker (nil for none) is the live session's fork, and asleep (nil for never) says whether a block
// that has no fork sleeps, which is only the reason sonnet answers in its place.
func NewChats(store *Store, run Runner, timeout time.Duration, publish func(wshrpc.SideChatUpdateData), forker Forker, asleep func(blockID string) bool) *Chats {
	if run == nil {
		run = RunSonnet
	}
	if timeout <= 0 {
		timeout = Timeout
	}
	if publish == nil {
		publish = func(wshrpc.SideChatUpdateData) {}
	}
	return &Chats{
		store: store, run: run, timeout: timeout, publish: publish, sem: make(chan struct{}, Parallel), every: PublishEvery,
		forker: forker, asleep: asleep, forks: map[string]*fork{},
	}
}

// Ask puts the question in a chat as queued (or, for the session's fork, answering) and answers that chat at once; the
// turn runs on its own clock (a sonnet call's Timeout starts when it has a slot, not when it is asked). data.ChatId names
// the chat it goes into, which must be blockID's; "" starts a new one, with data.Btw and data.Anchor. data.Turns is the
// agent's recent turns as Chat draws them, oldest first, for the sonnet prompt: Ask caps them and the passage, and the
// chat keeps the cut passage so the pane shows what was sent. env is the call's own environment, which names the agent's
// Claude account. The earlier exchanges of the prompt are the asked chat's own and no other's.
//
// Who answers: data.Engine "resumed" runs Resumed (refused while there is none); "" sends the question to the block's
// fork when the block has a mod stream (the message is session) and otherwise runs sonnet, with Fallback asleep when the
// block sleeps and nomod when it has no stream. A fork that fails or does not answer within the timeout becomes a sonnet
// turn on the same message. A question with no block id or no text, an engine that is neither, or a chat that is not there,
// is an error. A write error from the store is logged by it and not an error here: the question is in memory and its turn
// runs.
func (c *Chats) Ask(data wshrpc.CommandSideChatAskData, env []string) (wshrpc.SideChatThread, error) {
	blockID, question := data.BlockId, strings.TrimSpace(data.Question)
	if blockID == "" {
		return wshrpc.SideChatThread{}, errors.New("sidechat: an ask needs the agent's block id")
	}
	if question == "" {
		return wshrpc.SideChatThread{}, errors.New("sidechat: an ask needs a question")
	}
	switch data.Engine {
	case "":
	case wshrpc.SideChatEngine_Resumed:
		if c.Resumed == nil {
			return wshrpc.SideChatThread{}, errors.New("sidechat: asking the whole session of a sleeping agent is not available")
		}
	default:
		return wshrpc.SideChatThread{}, fmt.Errorf("sidechat: an ask cannot choose the engine %q", data.Engine)
	}
	quote := CapQuote(strings.TrimSpace(data.Quote))
	var earlier []wshrpc.SideChatMessage
	if data.ChatId != "" {
		chat, ok := c.store.Chat(data.ChatId)
		if !ok {
			return wshrpc.SideChatThread{}, fmt.Errorf("sidechat: there is no chat %q", data.ChatId)
		}
		if chat.BlockId != blockID {
			return wshrpc.SideChatThread{}, fmt.Errorf("sidechat: chat %q is not block %q's", data.ChatId, blockID)
		}
		earlier = chat.Messages
	}

	now := time.Now()
	msg := wshrpc.SideChatMessage{
		Id:       uuid.NewString(),
		Question: question,
		Quote:    quote,
		State:    wshrpc.SideChatState_Queued,
		Ts:       now.UnixMilli(),
	}
	run, prompt, forked := c.run, "", false
	switch {
	case data.Engine == wshrpc.SideChatEngine_Resumed:
		msg.Model, prompt = wshrpc.SideChatEngine_Resumed, ForkPrompt(earlier, quote, question)
		resumed := c.Resumed
		run = func(ctx context.Context, p string, env []string, onText func(string)) (string, int, error) {
			return resumed(ctx, blockID, p, env, onText)
		}
	case c.forker != nil && c.forker.Has(blockID):
		msg.Model, forked = wshrpc.SideChatEngine_Session, true
		msg.State, msg.StartTs = wshrpc.SideChatState_Answering, now.UnixMilli()
	default:
		msg.Model, prompt = wshrpc.SideChatEngine_Sonnet, BuildPrompt(data.Turns, earlier, quote, question)
		msg.Fallback = wshrpc.SideChatFallback_NoMod
		if c.asleep != nil && c.asleep(blockID) {
			msg.Fallback = wshrpc.SideChatFallback_Asleep
		}
	}

	var th wshrpc.SideChatThread
	var err error
	if data.ChatId == "" {
		th, err = c.store.Start(blockID, data.Btw, data.Anchor, msg)
	} else {
		th, err = c.store.Append(blockID, data.ChatId, msg)
	}
	if th.Id == "" {
		return th, err // refused: nothing was kept
	}
	chatID := th.Id
	c.publish(updateOf(blockID, chatID, msg))

	if forked {
		f := &fork{
			blockID: blockID, chatID: chatID, msgID: msg.Id, env: env, start: now, ended: make(chan struct{}),
			fallback: BuildPrompt(data.Turns, earlier, quote, question),
		}
		if !c.sendFork(f, ForkPrompt(earlier, quote, question)) {
			th, _ = c.store.Chat(chatID) // the fallback has already changed the message
		}
		return th, nil
	}
	go c.turn(blockID, chatID, msg.Id, prompt, env, msg.Model, run)
	return th, nil
}

// sendFork hands the side question to the block's mod and watches for its End; it reports whether the stream took it.
// A stream that did not (it closed since Has, or its queue is full) is a fork that failed: sonnet answers at once.
func (c *Chats) sendFork(f *fork, prompt string) bool {
	c.fmu.Lock()
	c.forks[f.msgID] = f
	c.fmu.Unlock()
	if !c.forker.Send(f.blockID, f.msgID, prompt) {
		if c.claim(f.msgID) != nil {
			c.fallback(f, "the session's mod did not take the question")
		}
		return false
	}
	go c.watch(f)
	return true
}

// watch gives a fork its wait: when it runs out, and End has not taken the fork, sonnet answers in its place.
func (c *Chats) watch(f *fork) {
	timer := time.NewTimer(c.timeout)
	defer timer.Stop()
	select {
	case <-f.ended:
	case <-timer.C:
		if c.claim(f.msgID) != nil {
			c.fallback(f, fmt.Sprintf("no answer after %s", c.timeout))
		}
	}
}

// claim takes the fork waiting under key out of the waiting list, and answers it (nil when none waits: its End or its
// timeout came first, or it never was). Whoever claims a fork finishes it, so a late End changes nothing.
func (c *Chats) claim(key string) *fork {
	c.fmu.Lock()
	f := c.forks[key]
	delete(c.forks, key)
	c.fmu.Unlock()
	if f != nil {
		close(f.ended)
	}
	return f
}

// End is the mod handing back a fork's answer: the side question key of blockID's ends with text, the fork's tokens kept;
// or, when errText is not empty (or the answer is blank), the fork failed and sonnet answers the same message, with
// "fork: <errText>" as its Fallback. A key that nothing waits for (never sent, ended already, or taken by the fallback
// after the wait ran out) and a key of another block are errors, and change nothing.
func (c *Chats) End(blockID, key, text, errText string, tokens int) error {
	c.fmu.Lock()
	f := c.forks[key]
	switch {
	case f == nil:
		c.fmu.Unlock()
		return fmt.Errorf("sidechat: no side question %q is waiting for an answer (it was never asked, it ended already, or sonnet took it when the wait ran out)", key)
	case f.blockID != blockID:
		c.fmu.Unlock()
		return fmt.Errorf("sidechat: side question %q is not block %q's", key, blockID)
	}
	delete(c.forks, key)
	c.fmu.Unlock()
	close(f.ended)

	answer, why := strings.TrimSpace(text), strings.TrimSpace(errText)
	if why == "" && answer == "" {
		why = "the fork gave no answer"
	}
	if why != "" {
		c.fallback(f, why)
		return nil
	}
	end := time.Now()
	c.set(f.chatID, f.blockID, f.msgID, func(m *wshrpc.SideChatMessage) {
		m.State, m.Answer, m.Error, m.EndTs, m.Tokens = wshrpc.SideChatState_Done, answer, "", end.UnixMilli(), tokens
	})
	log.Println(logLine(f.blockID, wshrpc.SideChatEngine_Session, wshrpc.SideChatState_Done, tokens, end.Sub(f.start)))
	return nil
}

// fallback turns a fork that did not answer into a sonnet turn on the same message: queued for a slot, its Model sonnet
// and its Fallback the fork's reason. The turn is skipped when the chat was pruned meanwhile (its agent closed).
func (c *Chats) fallback(f *fork, why string) {
	why = oneLine(why)
	log.Printf("sidechat: block=%s the fork did not answer, sonnet takes the question: %s\n", f.blockID[:min(len(f.blockID), 8)], why)
	if _, ok := c.store.Chat(f.chatID); !ok {
		return
	}
	c.set(f.chatID, f.blockID, f.msgID, func(m *wshrpc.SideChatMessage) {
		m.Model, m.Fallback = wshrpc.SideChatEngine_Sonnet, wshrpc.SideChatFallback_Fork+": "+why
		m.State, m.StartTs, m.Answer, m.Error = wshrpc.SideChatState_Queued, 0, "", ""
	})
	go c.turn(f.blockID, f.chatID, f.msgID, f.fallback, f.env, wshrpc.SideChatEngine_Sonnet, c.run)
}

// oneLine is s on one line: a reason goes in a label and a log line.
func oneLine(s string) string {
	return strings.Join(strings.Fields(s), " ")
}

// turn is one question's life after Ask, for a call of sonnet's kind: a wait for a slot, the call, and the end.
//
// The call's onText runs on consult's read loop, which a slow callback stalls, so it only buffers the delta and wakes a
// publisher goroutine; that goroutine writes the whole answer so far to the store and publishes it at most once per
// c.every. The goroutine is done before the end is written, so the last publish of a turn is its end and carries the
// final text.
func (c *Chats) turn(blockID, chatID, msgID, prompt string, env []string, engine string, run Runner) {
	c.sem <- struct{}{}
	defer func() { <-c.sem }()
	start := time.Now()
	c.set(chatID, blockID, msgID, func(m *wshrpc.SideChatMessage) {
		m.State, m.StartTs = wshrpc.SideChatState_Answering, start.UnixMilli()
	})

	ctx, cancel := context.WithTimeout(context.Background(), c.timeout)
	defer cancel()

	var (
		mu     sync.Mutex
		sofar  strings.Builder
		wake   = make(chan struct{}, 1)
		stop   = make(chan struct{})
		exited = make(chan struct{})
	)
	go func() {
		defer close(exited)
		for {
			select {
			case <-wake:
			case <-stop:
				return
			}
			mu.Lock()
			text := sofar.String()
			mu.Unlock()
			c.set(chatID, blockID, msgID, func(m *wshrpc.SideChatMessage) { m.Answer = text })
			pause := time.NewTimer(c.every)
			select {
			case <-pause.C:
			case <-stop:
				pause.Stop()
				return
			}
		}
	}()
	text, tokens, err := run(ctx, prompt, env, func(delta string) {
		mu.Lock()
		sofar.WriteString(delta)
		mu.Unlock()
		select {
		case wake <- struct{}{}:
		default:
		}
	})
	close(stop)
	<-exited

	end := time.Now()
	state, answer, failure := wshrpc.SideChatState_Done, strings.TrimSpace(text), ""
	switch {
	case err != nil && errors.Is(ctx.Err(), context.DeadlineExceeded):
		state, failure = wshrpc.SideChatState_Failed, fmt.Sprintf("timed out after %s", c.timeout)
	case err != nil:
		state, failure = wshrpc.SideChatState_Failed, err.Error()
	case answer == "":
		state, failure = wshrpc.SideChatState_Failed, "the model gave no answer"
	}
	if state == wshrpc.SideChatState_Failed {
		answer = "" // the failure line replaces whatever had streamed
	}
	c.set(chatID, blockID, msgID, func(m *wshrpc.SideChatMessage) {
		m.State, m.Answer, m.Error, m.EndTs, m.Tokens = state, answer, failure, end.UnixMilli(), tokens
	})
	log.Println(logLine(blockID, engine, state, tokens, end.Sub(start)))
}

// set changes one message in the store and publishes it as it now is. A chat pruned while its turn ran (its agent
// closed) is gone: nothing is kept or published then, and the turn runs on to its end, where its cost is logged.
func (c *Chats) set(chatID, blockID, msgID string, fn func(*wshrpc.SideChatMessage)) {
	th, _ := c.store.Update(chatID, msgID, fn) // a failed write is logged by the store and the change holds in memory
	for _, m := range th.Messages {
		if m.Id == msgID {
			c.publish(updateOf(blockID, chatID, m))
			return
		}
	}
}

// updateOf is the event for a message as it is: the whole answer so far, never a delta, and who is answering.
func updateOf(blockID, chatID string, m wshrpc.SideChatMessage) wshrpc.SideChatUpdateData {
	return wshrpc.SideChatUpdateData{
		BlockId:  blockID,
		ChatId:   chatID,
		MsgId:    m.Id,
		State:    m.State,
		Answer:   m.Answer,
		Error:    m.Error,
		Model:    m.Model,
		Fallback: m.Fallback,
		StartTs:  m.StartTs,
		EndTs:    m.EndTs,
		Tokens:   m.Tokens,
	}
}

// logLine is the one line waveapp.log gets for each turn, the way chatjudge's judgeLogLine does: the call keeps no
// transcript for usagestats to read, and the role names the cost of the side chat apart from the others, the engine which
// of the three answered. took is the turn's own time, from the slot (or the send, for a fork) to the end, which is what
// the pane's "Answering" clock counts.
func logLine(blockID, engine, state string, tokens int, took time.Duration) string {
	return fmt.Sprintf("sidechat: block=%s role=%s state=%s engine=%s tokens=%d took=%s",
		blockID[:min(len(blockID), 8)], Role, state, engine, tokens, took.Round(100*time.Millisecond))
}
