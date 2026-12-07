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

// Chats runs the questions: each is its own call on its own clock, at most Parallel at once across every side chat, and
// each state change is kept in the store and published.
type Chats struct {
	store   *Store
	run     Runner
	timeout time.Duration
	publish func(wshrpc.SideChatUpdateData)
	sem     chan struct{}
	every   time.Duration // PublishEvery; a test makes it shorter
}

// NewChats makes the side chats over store. run is RunSonnet when nil and timeout is Timeout when not positive. publish
// gets every update: wavesrv sends it as Event_SideChatUpdate.
func NewChats(store *Store, run Runner, timeout time.Duration, publish func(wshrpc.SideChatUpdateData)) *Chats {
	if run == nil {
		run = RunSonnet
	}
	if timeout <= 0 {
		timeout = Timeout
	}
	if publish == nil {
		publish = func(wshrpc.SideChatUpdateData) {}
	}
	return &Chats{store: store, run: run, timeout: timeout, publish: publish, sem: make(chan struct{}, Parallel), every: PublishEvery}
}

// Ask puts the question in blockID's thread as queued and answers the thread at once; the turn runs on its own clock
// (the call's Timeout starts when it has a slot, not when it is asked). turns is the agent's recent turns as Chat draws
// them, oldest first; Ask caps them and the passage, and the thread keeps the cut passage so the pane shows what was
// sent. env is the call's own environment, which names the agent's Claude account. The prompt is built here, from the
// thread as it is before the question, so the turn needs nothing else. A question with no block id or no text is an
// error. A write error from the store is logged by it and not an error here: the question is in memory and its turn
// runs.
func (c *Chats) Ask(blockID, quote, question string, turns []string, env []string) (wshrpc.SideChatThread, error) {
	question = strings.TrimSpace(question)
	if blockID == "" {
		return wshrpc.SideChatThread{}, errors.New("sidechat: an ask needs the agent's block id")
	}
	if question == "" {
		return wshrpc.SideChatThread{}, errors.New("sidechat: an ask needs a question")
	}
	quote = CapQuote(strings.TrimSpace(quote))
	var earlier []wshrpc.SideChatMessage
	if th, ok := c.store.Get(blockID); ok {
		earlier = th.Messages
	}
	prompt := BuildPrompt(turns, earlier, quote, question)
	msg := wshrpc.SideChatMessage{
		Id:       uuid.NewString(),
		Question: question,
		Quote:    quote,
		Model:    Model,
		State:    wshrpc.SideChatState_Queued,
		Ts:       time.Now().UnixMilli(),
	}
	th, err := c.store.Append(blockID, msg)
	if th.BlockId == "" {
		return th, err // refused: nothing was kept
	}
	c.publish(updateOf(blockID, msg))
	go c.turn(blockID, msg.Id, prompt, env)
	return th, nil
}

// turn is one question's life after Ask: a wait for a slot, the call, and the end.
//
// The call's onText runs on consult's read loop, which a slow callback stalls, so it only buffers the delta and wakes a
// publisher goroutine; that goroutine writes the whole answer so far to the store and publishes it at most once per
// c.every. The goroutine is done before the end is written, so the last publish of a turn is its end and carries the
// final text.
func (c *Chats) turn(blockID, msgID, prompt string, env []string) {
	c.sem <- struct{}{}
	defer func() { <-c.sem }()
	start := time.Now()
	c.set(blockID, msgID, func(m *wshrpc.SideChatMessage) {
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
			c.set(blockID, msgID, func(m *wshrpc.SideChatMessage) { m.Answer = text })
			pause := time.NewTimer(c.every)
			select {
			case <-pause.C:
			case <-stop:
				pause.Stop()
				return
			}
		}
	}()
	text, tokens, err := c.run(ctx, prompt, env, func(delta string) {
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
	c.set(blockID, msgID, func(m *wshrpc.SideChatMessage) {
		m.State, m.Answer, m.Error, m.EndTs, m.Tokens = state, answer, failure, end.UnixMilli(), tokens
	})
	log.Println(logLine(blockID, state, tokens, end.Sub(start)))
}

// set changes one message in the store and publishes it as it now is. A thread pruned while its turn ran (its agent
// closed) is gone: nothing is kept or published then, and the turn runs on to its end, where its cost is logged.
func (c *Chats) set(blockID, msgID string, fn func(*wshrpc.SideChatMessage)) {
	th, _ := c.store.Update(blockID, msgID, fn) // a failed write is logged by the store and the change holds in memory
	for _, m := range th.Messages {
		if m.Id == msgID {
			c.publish(updateOf(blockID, m))
			return
		}
	}
}

// updateOf is the event for a message as it is: the whole answer so far, never a delta.
func updateOf(blockID string, m wshrpc.SideChatMessage) wshrpc.SideChatUpdateData {
	return wshrpc.SideChatUpdateData{
		BlockId: blockID,
		MsgId:   m.Id,
		State:   m.State,
		Answer:  m.Answer,
		Error:   m.Error,
		StartTs: m.StartTs,
		EndTs:   m.EndTs,
	}
}

// logLine is the one line waveapp.log gets for each turn, the way chatjudge's judgeLogLine does: the call keeps no
// transcript for usagestats to read, and the role names the cost of the side chat apart from the others. took is the
// call's own time, from the slot to the end, which is what the pane's "Answering" clock counts.
func logLine(blockID, state string, tokens int, took time.Duration) string {
	return fmt.Sprintf("sidechat: block=%s role=%s state=%s model=%s tokens=%d took=%s",
		blockID[:min(len(blockID), 8)], Role, state, Model, tokens, took.Round(100*time.Millisecond))
}
