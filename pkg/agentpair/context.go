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
			"Answer a judge's marks by number, in your reply: it is relayed to them, so never answer them with wsh agents send (it still reaches any other agent).")
	} else {
		b.WriteString("End your reply with an `arc-judge` block of your edits to the items by number: `keep D1`, `change D2: what it should say — why`, " +
			"`drop D2 — why`, `add: a step — why`, each with the claims you checked under it (`held:`, `wrong:`, `unverified:` the claim — evidence), " +
			"or `no new points` with a `summary:` line above it. Answer in your reply: it is relayed to the agent, so never answer it with wsh agents send (it still reaches any other agent).")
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

// EndedContext is what an agent whose newest pair has ended gets back after a compaction. The summary can still say it
// is paired and that every reply ends with a block, and with no example left it writes one in a form of its own (an
// `<arc-pair judge="…">` tag Chat cannot read): it is told the pair is over. A pair that ends on no new points tells the
// working agent nothing at the time. worker says the agent was the pair's working agent, else one of its judges.
func EndedContext(worker bool) string {
	block := "`arc-judge`"
	if worker {
		block = "`arc-pair`"
	}
	return "arcterm pair: the pair you were in has ended, so no one reads your replies as a pair any more, whatever the summary says. " +
		"Write no " + block + " block, in any form, until arcterm pairs you again: a new pair tells you how."
}

// CompactContext is the text a tab gets back after a compaction: its pair's list when it is in a pair that is not ended,
// a line that its pair ended when its newest pair has, else "".
func (m *Manager) CompactContext(tab string) string {
	m.lock()
	defer m.mu.Unlock()
	if p, worker := m.pairOf(tab); p != nil {
		return CompactContext(p, worker)
	}
	if l, ok := m.last[tab]; ok && l.ended {
		return EndedContext(l.workerTab == tab)
	}
	return ""
}
