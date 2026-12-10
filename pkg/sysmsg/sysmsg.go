// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package sysmsg remembers the messages arcterm itself sends into an agent's session (a restart's nudge, a wake's, a run's
// outcome, a worker's notice, a brainstorm line), so the agent's prompt hook can tell them from what the person typed. The
// English study check reads it: arcterm's own English is no message of the person's to correct.
package sysmsg

import (
	"strings"
	"sync"
	"time"
)

// keep is how long a sent message is remembered: its prompt reaches the hook within moments, or within a wake's wait for
// the agent to come back (a minute and a half at most), or, as a start's first turn, within the start's own minute.
const keep = 10 * time.Minute

// perBlock caps what one block remembers; the oldest goes first.
const perBlock = 16

type sent struct {
	text string
	at   time.Time
}

var mem = struct {
	sync.Mutex
	m map[string][]sent
}{m: map[string][]sent{}}

// now is the clock; a var so tests can move it.
var now = time.Now

// norm is a text with its runs of white space made one space and its ends trimmed: a typed delivery and a terminal can
// change line breaks.
func norm(text string) string {
	return strings.Join(strings.Fields(text), " ")
}

// Note records text as one arcterm sent to blockId's agent. An empty block or text is ignored.
func Note(blockId, text string) {
	t := norm(text)
	if blockId == "" || t == "" {
		return
	}
	at := now()
	mem.Lock()
	defer mem.Unlock()
	list := fresh(mem.m[blockId], at)
	list = append(list, sent{text: t, at: at})
	if len(list) > perBlock {
		list = list[len(list)-perBlock:]
	}
	mem.m[blockId] = list
}

// Is says whether prompt, which blockId's agent was just given, is a message arcterm sent: it is one it noted, or starts
// with one (a wake puts its nudge first and the person's message after it, and the whole is then arcterm's).
func Is(blockId, prompt string) bool {
	p := norm(prompt)
	if blockId == "" || p == "" {
		return false
	}
	at := now()
	mem.Lock()
	defer mem.Unlock()
	list := fresh(mem.m[blockId], at)
	if len(list) == 0 {
		delete(mem.m, blockId)
		return false
	}
	mem.m[blockId] = list
	for _, s := range list {
		if p == s.text || strings.HasPrefix(p, s.text+" ") {
			return true
		}
	}
	return false
}

// fresh is list without what is older than keep.
func fresh(list []sent, at time.Time) []sent {
	i := 0
	for i < len(list) && at.Sub(list[i].at) > keep {
		i++
	}
	return list[i:]
}
