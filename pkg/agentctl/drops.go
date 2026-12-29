// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentctl

import "sync"

// dropWait is one sender waiting to hear that a session refused its prompt.
type dropWait struct {
	text string
	ch   chan string
}

var (
	dropsMu sync.Mutex
	drops   = map[string][]*dropWait{}
)

// WatchDrop returns a channel that gets the reason if blockId's session refuses text as a prompt, and the call that
// stops watching. Watch before sending. Claude Code refuses every prompt a mod submits after the person stopped the
// session, until they send input themselves, and says so only to the mod (NoteDrop).
func WatchDrop(blockId, text string) (<-chan string, func()) {
	w := &dropWait{text: text, ch: make(chan string, 1)}
	dropsMu.Lock()
	drops[blockId] = append(drops[blockId], w)
	dropsMu.Unlock()
	return w.ch, func() {
		dropsMu.Lock()
		defer dropsMu.Unlock()
		removeWait(blockId, w)
	}
}

// NoteDrop hands reason to the oldest sender watching for text on blockId, and reports whether there was one.
func NoteDrop(blockId, text, reason string) bool {
	dropsMu.Lock()
	defer dropsMu.Unlock()
	for _, w := range drops[blockId] {
		if w.text == text {
			w.ch <- reason
			removeWait(blockId, w)
			return true
		}
	}
	return false
}

// removeWait takes w off blockId's waits. The caller holds dropsMu.
func removeWait(blockId string, w *dropWait) {
	kept := make([]*dropWait, 0, len(drops[blockId]))
	for _, other := range drops[blockId] {
		if other != w {
			kept = append(kept, other)
		}
	}
	if len(kept) == 0 {
		delete(drops, blockId)
		return
	}
	drops[blockId] = kept
}
