// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

// Hooks: the corrections and summaries a Claude agent's own claude works out (the arc mod, `wsh study begin/end`), so
// Chat's ask for a note is answered without starting a claude of its own (RunHeadless: ~4-7 s and ~60 MB private,
// ~185 MB working set a note, measured 2026-12-18 in docs/open-issues.md's RAM watch; the mod's completion runs in a
// process already up). The pattern of pkg/chatsuggest/hook.go, smaller: a call is named by its
// message's (session, key) and keeps one slot, so two blocks that send the same text never share a call.
//
// Begin registers the call the mod is about to make and answers the key it ends it with; End brings back what the model
// answered (the caller parses it: ParseNote); Await lets Chat's ask take that answer, whichever of the two comes first.
// An ask whose call the mod did not begin, or whose answer did not come in time, runs the headless call as before: the
// mod is not loaded, its hook failed, or the agent is not claude.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"sync"
	"sync/atomic"
	"time"
)

const (
	// how long an ask waits for the mod to begin a message's call: the mod's begin and Chat's ask both come soon after the
	// message, and either can arrive first
	HookAppear = 2 * time.Second
	// how long after Begin an ask waits for End before it runs the headless call: the completion takes 1-4 s
	HookMax = 10 * time.Second
	// how long a call stays known after it began, ended or not, so a table of them does not grow for ever
	hookKeep = 30 * time.Minute
	// what joins a call key's message key to its call's own. Both halves are hex, so any other printable character tells
	// them apart; the key travels back as `wsh study end --key`, and a process argument holds no NUL or space
	hookKeySep = "."
)

type hookSlot struct{ session, key string }

type hookCall struct {
	callKey  string
	slot     hookSlot
	started  time.Time
	done     chan struct{} // closed when the call ends or a newer Begin of its slot replaces it
	ended    bool
	replaced bool
	ok       bool // the mod brought an answer (it did not fail)
	text     string
}

// Hooks keeps the calls the mod began, and the answers once they end.
type Hooks struct {
	mu     sync.Mutex
	byCall map[string]*hookCall
	bySlot map[hookSlot]*hookCall
	// closed and replaced at each Begin, so an Await waiting for its call to begin wakes
	changed chan struct{}
	nonce   atomic.Uint64
}

// NewHooks makes an empty Hooks.
func NewHooks() *Hooks {
	return &Hooks{byCall: map[string]*hookCall{}, bySlot: map[hookSlot]*hookCall{}, changed: make(chan struct{})}
}

// Begin registers the call the mod makes for the message (session, key) of this kind and answers the call key to end it
// with: the message key, a separator and a hash of the session, the key, the kind, the prompts and a nonce, so an End for
// an older Begin of the same message is told apart. A message already begun and not yet ended has its older call
// replaced: that call's End is dropped and a waiting Await moves on to this one. A call is kept for 30 minutes.
func (h *Hooks) Begin(session, kind, key, system, prompt string) string {
	sum := sha256.New()
	for _, part := range []string{session, key, kind, system, prompt, time.Now().String()} {
		sum.Write([]byte(part))
		sum.Write([]byte{0})
	}
	n := h.nonce.Add(1)
	sum.Write([]byte{byte(n), byte(n >> 8), byte(n >> 16), byte(n >> 24)})
	c := &hookCall{
		callKey: key + hookKeySep + hex.EncodeToString(sum.Sum(nil)[:8]),
		slot:    hookSlot{session, key},
		started: time.Now(),
		done:    make(chan struct{}),
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	h.pruneLocked(c.started)
	if old := h.bySlot[c.slot]; old != nil {
		if !old.ended {
			old.ended, old.replaced = true, true
			close(old.done)
		}
		delete(h.byCall, old.callKey)
	}
	h.byCall[c.callKey] = c
	h.bySlot[c.slot] = c
	close(h.changed)
	h.changed = make(chan struct{})
	return c.callKey
}

// pruneLocked forgets the calls that began more than hookKeep ago. The caller holds mu.
func (h *Hooks) pruneLocked(now time.Time) {
	for k, c := range h.byCall {
		if now.Sub(c.started) <= hookKeep {
			continue
		}
		if !c.ended {
			c.ended, c.replaced = true, true
			close(c.done)
		}
		delete(h.byCall, k)
		if h.bySlot[c.slot] == c {
			delete(h.bySlot, c.slot)
		}
	}
}

// End brings back the model's text for the call Begin keyed callKey (failed says the mod got none) and answers the
// message it is for, so the caller can parse the text into that message's note. ok is false when the end is dropped: no
// such call (wavesrv restarted since, or it is more than 30 minutes old), a newer Begin replaced it, or it already ended.
func (h *Hooks) End(callKey, text string, failed bool) (session, key string, ok bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	c := h.byCall[callKey]
	if c == nil || c.ended {
		return "", "", false
	}
	c.ended = true
	c.ok = !failed
	if !failed {
		c.text = text
	}
	close(c.done)
	return c.slot.session, c.slot.key, true
}

// Await answers what the mod worked out for the message (session, key), and whether it did: false when the mod did not
// begin it within appear (0 for an agent with no mod: no wait), failed, or did not end it within max of its begin. False
// means: run the headless call. A call that already ended answers at once, whichever came first.
func (h *Hooks) Await(ctx context.Context, session, key string, appear, max time.Duration) (string, bool) {
	slot := hookSlot{session, key}
	appearBy := time.Now().Add(appear)
	for {
		h.mu.Lock()
		c := h.bySlot[slot]
		changed := h.changed
		h.mu.Unlock()
		if c != nil {
			text, ok, replaced := h.waitFor(ctx, c, max)
			if replaced {
				continue
			}
			return text, ok
		}
		left := time.Until(appearBy)
		if left <= 0 {
			return "", false
		}
		timer := time.NewTimer(left)
		select {
		case <-changed:
			timer.Stop()
		case <-timer.C:
			return "", false
		case <-ctx.Done():
			timer.Stop()
			return "", false
		}
	}
}

// waitFor waits for c to end, until max after it began. replaced says a newer Begin took its slot, so the ask turns to
// that one.
func (h *Hooks) waitFor(ctx context.Context, c *hookCall, max time.Duration) (text string, ok, replaced bool) {
	read := func() (string, bool, bool) {
		h.mu.Lock()
		defer h.mu.Unlock()
		return c.text, c.ok, c.replaced
	}
	select {
	case <-c.done:
		return read()
	default:
	}
	left := time.Until(c.started.Add(max))
	if left <= 0 {
		return "", false, false
	}
	timer := time.NewTimer(left)
	defer timer.Stop()
	select {
	case <-c.done:
		return read()
	case <-timer.C:
		return "", false, false
	case <-ctx.Done():
		return "", false, false
	}
}
