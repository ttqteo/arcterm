// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentctl

import (
	"testing"
	"time"
)

func TestSendReachesTheOpenStream(t *testing.T) {
	ch, done := Register("b1")
	defer done()
	if !Has("b1") || !Send("b1", Msg{Text: "wake"}) {
		t.Fatalf("an open stream did not take the text")
	}
	if got := <-ch; got.Text != "wake" {
		t.Fatalf("got %+v", got)
	}
}

func TestSendWithNoStreamIsRefused(t *testing.T) {
	if Has("none") || Send("none", Msg{Text: "wake"}) {
		t.Fatalf("a block with no stream took the text")
	}
	_, done := Register("b2")
	done()
	if Has("b2") || Send("b2", Msg{Text: "wake"}) {
		t.Fatalf("a closed stream took the text")
	}
}

func TestSendPastTheQueueIsRefused(t *testing.T) {
	_, done := Register("b3")
	defer done()
	for i := 0; i < queueSize; i++ {
		if !Send("b3", Msg{Text: "wake"}) {
			t.Fatalf("send %d refused under the queue size", i)
		}
	}
	if Send("b3", Msg{Text: "wake"}) {
		t.Fatalf("a full stream took the text")
	}
}

// a reload's new stream registers before the old process is gone; the old close must not drop it.
func TestAnOlderStreamsCloseKeepsTheNewer(t *testing.T) {
	_, oldDone := Register("b4")
	ch, done := Register("b4")
	defer done()
	oldDone()
	if !Send("b4", Msg{Text: "wake"}) {
		t.Fatalf("the newer stream was dropped by the older one's close")
	}
	if got := <-ch; got.Text != "wake" {
		t.Fatalf("got %+v", got)
	}
}

func TestAPromptOverTheStreamIsASubmit(t *testing.T) {
	_, done := Register("b5")
	defer done()
	defer ForgetSubmits(nil)
	before := time.Now()
	if !Send("b5", Msg{Text: "go on"}) {
		t.Fatalf("an open stream did not take the text")
	}
	if at := LastSubmit("b5"); at.Before(before) {
		t.Fatalf("last submit %v, want the send's time (after %v)", at, before)
	}
}

// what the cockpit asks for that is no prompt of the person's leaves no submit: a compaction (whose message carries the
// /compact text for older mods), a side question (Btw, or a side chat's fork by SideKey), a snapshot, an MCP toggle; nor a
// send the stream refused
func TestWhatIsNoPromptIsNoSubmit(t *testing.T) {
	_, done := Register("b6")
	defer done()
	defer ForgetSubmits(nil)
	for _, msg := range []Msg{
		{Text: "/compact Keep: the task.", Compact: "Keep: the task."},
		{Btw: "why?"},
		{SideKey: "m1", SidePrompt: "why?"},
		{Text: "why?", SideKey: "m2", SidePrompt: "why?"}, // a side key wins over a text that rides with it
		{Measure: true},
		{McpServer: "vnstock", McpEnable: true},
	} {
		Send("b6", msg)
	}
	Send("none", Msg{Text: "go on"})
	if at := LastSubmit("b6"); !at.IsZero() {
		t.Errorf("last submit of b6 %v, want none", at)
	}
	if at := LastSubmit("none"); !at.IsZero() {
		t.Errorf("last submit of a block with no stream %v, want none", at)
	}
}

func TestNoteSubmitKeepsTheLatest(t *testing.T) {
	defer ForgetSubmits(nil)
	t0 := time.Date(2026, 12, 15, 11, 25, 49, 0, time.UTC)
	NoteSubmit("b7", t0)
	NoteSubmit("b7", t0.Add(-time.Minute)) // a late note of an older submit
	if at := LastSubmit("b7"); !at.Equal(t0) {
		t.Fatalf("last submit %v, want %v", at, t0)
	}
	ForgetSubmits(map[string]bool{"other": true})
	if at := LastSubmit("b7"); !at.IsZero() {
		t.Fatalf("last submit %v after it was forgotten, want none", at)
	}
}
