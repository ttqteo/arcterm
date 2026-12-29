// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentctl

import "testing"

func TestNoteDropReachesTheSenderOfThatText(t *testing.T) {
	a, doneA := WatchDrop("drop-block", "a")
	defer doneA()
	b, doneB := WatchDrop("drop-block", "b")
	if NoteDrop("drop-block", "c", "stopped") || NoteDrop("other-block", "a", "stopped") {
		t.Fatal("a drop nobody watches for was taken")
	}
	if !NoteDrop("drop-block", "a", "stopped") {
		t.Fatal("the watched drop was not taken")
	}
	if got := <-a; got != "stopped" {
		t.Errorf("reason = %q", got)
	}
	select {
	case r := <-b:
		t.Errorf("the other sender heard %q", r)
	default:
	}
	doneB()
	if NoteDrop("drop-block", "b", "stopped") {
		t.Error("a sender that stopped watching was still told")
	}
}
