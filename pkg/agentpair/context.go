// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentpair

import (
	"fmt"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// itemLineOf is a Decided item as the working agent writes it in a block: `D2 text — note [a | b]`.
func itemLineOf(letter string, it wshrpc.PairItem) string {
	line := fmt.Sprintf("%s%d %s", letter, it.Num, it.Text)
	if it.Note != "" {
		line += " — " + it.Note
	}
	if len(it.Chips) > 0 {
		line += " [" + strings.Join(it.Chips, " | ") + "]"
	}
	return line
}

// listLines is the pair's list as arcterm holds it (Decided), one item a line in the block's own form: what waits on
// the person, then what is open (a D item a judge reopened says so, a judge's new point has no number), then what is
// agreed. Nil when the list is empty.
func listLines(p *Pair) []string {
	d := Decided(p)
	var lines []string
	for _, it := range d.Asks {
		line := itemLineOf("A", it)
		if it.Answer != "" {
			line += fmt.Sprintf(" (the person answered: %s)", it.Answer)
		}
		lines = append(lines, line)
	}
	for _, it := range d.Open {
		switch {
		case it.NewBy != "":
			lines = append(lines, "new: "+it.Text+" (a judge's point the list does not hold yet)")
		case it.ReopenedBy != "":
			lines = append(lines, itemLineOf("D", it)+" (a judge reopened it)")
		default:
			lines = append(lines, itemLineOf("O", it))
		}
	}
	for _, it := range d.Agreed {
		lines = append(lines, itemLineOf("D", it))
	}
	return lines
}

// CompactContext is what a paired agent gets back after its session is compacted: a compaction drops the earlier
// replies, and with them the blocks the working agent writes only changes in, so the list as arcterm folds them comes
// back with the rules for marking it. worker says the agent is the pair's working agent, else one of its judges.
func CompactContext(p *Pair, worker bool) string {
	var b strings.Builder
	lines := listLines(p)
	if worker {
		b.WriteString("arcterm pair: you are still paired with " + judgesOf(p) + ". A compaction dropped your earlier replies, " +
			"so here is your list as arcterm holds it, your `arc-pair` blocks folded:\n\n")
	} else {
		fmt.Fprintf(&b, "arcterm pair: you are still the judge of %q. A compaction dropped the earlier messages, "+
			"so here is the agent's list as arcterm holds it, its `arc-pair` blocks folded:\n\n", p.Worker.Name)
	}
	if len(lines) == 0 {
		b.WriteString("(no item yet)\n")
	} else {
		b.WriteString(strings.Join(lines, "\n") + "\n")
	}
	b.WriteString("\n")
	if worker {
		b.WriteString("Keep these numbers and never reuse one. End a reply that changes the list with an `arc-pair` block of only what changed: " +
			"an item that is new or changed (another kind, other words), `drop <n>: why` to take one off. An item you leave out stays as it is here. " +
			"Answer a judge's marks by number, in your reply: it is relayed to them, so never use wsh agents send.")
	} else {
		b.WriteString("Mark items by their number in an `arc-judge` block at the end of your reply: `reopen D2: why`, `new: point`, " +
			"or `no new points` with a `summary:` line above it. Answer in your reply: it is relayed to the agent, so never use wsh agents send.")
	}
	return b.String()
}

// judgesOf names the pair's live judges for a sentence (judgesPhrase).
func judgesOf(p *Pair) string {
	var names []string
	for _, j := range liveJudges(p) {
		names = append(names, j.Name)
	}
	return judgesPhrase(names)
}

// CompactContext is the text a tab gets back after a compaction: "" when the tab is in no pair that is not ended.
func (m *Manager) CompactContext(tab string) string {
	m.lock()
	defer m.mu.Unlock()
	p, worker := m.pairOf(tab)
	if p == nil {
		return ""
	}
	return CompactContext(p, worker)
}
