// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentpair

import (
	"strings"
	"testing"
)

// after a compaction the working agent gets its list back as the blocks fold, in the block's own line form, with the
// rule that a block writes only changes
func TestCompactContextGivesTheWorkerItsFoldedList(t *testing.T) {
	p := newPair("j1")
	worker(p, pairBlock("D1 one — why", "O2 two", "A3 three? [Yes | No]", "O4 four"))
	worker(p, pairBlock("D2 two", "drop O4"))
	judge(p, "j1", judgeBlock("reopen D1: not yet", "new: a fifth point"))
	got := CompactContext(p, true)
	for _, want := range []string{
		`still paired with a judge, "judge j1"`,
		"A3 three? [Yes | No]\n",
		"D1 one — why (a judge reopened it)\n",
		"new: a fifth point (a judge's point the list does not hold yet)\n",
		"D2 two\n",
		"only what changed",
		"`drop <n>: why`",
		"An item you leave out stays as it is here",
	} {
		if !strings.Contains(got, want) {
			t.Errorf("the worker's context does not hold %q:\n%s", want, got)
		}
	}
	if strings.Contains(got, "four") {
		t.Errorf("a dropped item came back:\n%s", got)
	}
	// what waits on the person first, then what is open, then what is agreed
	if a, o, d := strings.Index(got, "A3 "), strings.Index(got, "D1 one"), strings.Index(got, "D2 two"); !(a < o && o < d) {
		t.Errorf("order: asks %d, open %d, agreed %d:\n%s", a, o, d, got)
	}
}

func TestCompactContextGivesAJudgeTheListAndHowToMarkIt(t *testing.T) {
	p := newPair("j1")
	worker(p, pairBlock("D1 one"))
	answer(p, 0, "go on")
	got := CompactContext(p, false)
	for _, want := range []string{`judge of "Plan oracle"`, "D1 one\n", "`reopen D2: why`", "`no new points`", "`summary:`"} {
		if !strings.Contains(got, want) {
			t.Errorf("the judge's context does not hold %q:\n%s", want, got)
		}
	}
	if strings.Contains(got, "drop <n>") {
		t.Errorf("a judge was told how to write the list:\n%s", got)
	}
}

func TestCompactContextBeforeAnyBlock(t *testing.T) {
	if got := CompactContext(newPair("j1"), true); !strings.Contains(got, "(no item yet)") {
		t.Fatalf("an empty list:\n%s", got)
	}
}
