// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package sysmsg

import (
	"fmt"
	"testing"
	"time"
)

func reset(t *testing.T) *time.Time {
	t.Helper()
	clock := time.Unix(1_700_000_000, 0)
	now = func() time.Time { return clock }
	mem.Lock()
	mem.m = map[string][]sent{}
	mem.Unlock()
	t.Cleanup(func() { now = time.Now })
	return &clock
}

func TestANotedMessageIsKnownOnItsOwnBlockOnly(t *testing.T) {
	reset(t)
	Note("b1", "The app restarted while you were working.\nCarry on.")
	if !Is("b1", "The app restarted while you were working. Carry on.") {
		t.Fatal("the noted message, its line break typed as a space, is not known")
	}
	if Is("b2", "The app restarted while you were working. Carry on.") {
		t.Fatal("another block's agent took the message as arcterm's")
	}
	if Is("b1", "please fix the build for me") {
		t.Fatal("a message the person typed reads as arcterm's")
	}
}

func TestAMessageThatStartsWithANotedOneIsArctermsWhole(t *testing.T) {
	reset(t)
	Note("b1", "Your process crashed mid-turn.")
	if !Is("b1", "Your process crashed mid-turn.\n\ngo on with the tests") {
		t.Fatal("a wake's nudge with a message after it is not known")
	}
	if Is("b1", "go on with the tests") {
		t.Fatal("the message alone reads as arcterm's")
	}
	Note("b1", "brainstorm: guess")
	if Is("b1", "brainstorm: guessing is wrong here") {
		t.Fatal("a message whose first word only begins with a noted one reads as arcterm's")
	}
}

func TestAMessageIsForgottenAfterAWhile(t *testing.T) {
	clock := reset(t)
	Note("b1", "a run ended")
	*clock = clock.Add(keep + time.Second)
	if Is("b1", "a run ended") {
		t.Fatal("a message noted long ago is still known")
	}
}

func TestABlockKeepsOnlyItsNewestMessages(t *testing.T) {
	reset(t)
	for i := 0; i <= perBlock; i++ {
		Note("b1", fmt.Sprintf("line %d", i))
	}
	if Is("b1", "line 0") {
		t.Fatal("the oldest message was kept past the cap")
	}
	if !Is("b1", fmt.Sprintf("line %d", perBlock)) {
		t.Fatal("the newest message was dropped")
	}
}

func TestEmptyInputIsNothing(t *testing.T) {
	reset(t)
	Note("", "text")
	Note("b1", "  ")
	if Is("b1", "") || Is("", "text") {
		t.Fatal("an empty block or text reads as arcterm's")
	}
}
