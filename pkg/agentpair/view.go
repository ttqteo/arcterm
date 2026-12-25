// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentpair

import (
	"slices"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// newestWorker is the index of the working agent's newest message, -1 when it has none.
func newestWorker(p *Pair) int {
	for i := len(p.Messages) - 1; i >= 0; i-- {
		if p.Messages[i].From == FromWorker {
			return i
		}
	}
	return -1
}

func liveJudges(p *Pair) []Side {
	var live []Side
	for _, j := range p.Judges {
		if !j.Gone {
			live = append(live, j)
		}
	}
	return live
}

// repliesSince is what one judge said after the message at index after, oldest first.
func repliesSince(p *Pair, judgeTab string, after int) []Message {
	var out []Message
	for _, m := range p.Messages[after+1:] {
		if m.From == FromJudge && m.Tab == judgeTab {
			out = append(out, m)
		}
	}
	return out
}

// OwedBy is the tabs of the live judges that owe the working agent an answer: none of their replies since its newest
// message answers it (answersSince). A gone judge owes nothing, and neither does anyone in an ended pair.
func OwedBy(p *Pair) []string {
	w := newestWorker(p)
	if w < 0 || p.State == StateEnded {
		return nil
	}
	var owing []string
	for _, j := range liveJudges(p) {
		if !answersSince(p, j.Tab, w) {
			owing = append(owing, j.Tab)
		}
	}
	return owing
}

// answersSince reports whether one of a judge's replies after the message at index w answers it or a later one. A reply
// can come after a message it never read: the judge was still writing on an older one while the newer waited in its
// queue (pair fa6fa459: m30 answered m28 while m29 waited), and its ReplyTo says so. A reply with no ReplyTo (a turn of
// the judge's own, or one saved before the field) is taken by its place, as it always was.
func answersSince(p *Pair, judgeTab string, w int) bool {
	for _, r := range repliesSince(p, judgeTab, w) {
		if r.ReplyTo == "" || messageIndex(p, r.ReplyTo) >= w {
			return true
		}
	}
	return false
}

// waitsOnJudgeRead reports whether the working agent's queue waits for a judge to read its newest message: a live judge
// has replied since that message but not to it (answersSince), and every message waiting for the agent that calls for an
// answer is a judge's closing word (an arc-judge fence that raises nothing). Such a word, written before the judge read
// the agent's newest, may be the last of the round, and a stop withholds it (Manager.stop); handed over now, the agent
// would answer it and the two would trade agreements. Anything else waiting (a raised point, a person's message) goes at
// once.
func waitsOnJudgeRead(p *Pair) bool {
	w := newestWorker(p)
	if w < 0 || !slices.ContainsFunc(liveJudges(p), func(j Side) bool {
		return len(repliesSince(p, j.Tab, w)) > 0 && !answersSince(p, j.Tab, w)
	}) {
		return false
	}
	closing := false
	for _, id := range p.Pending[p.Worker.Tab] {
		i := messageIndex(p, id)
		if i < 0 || !callsFor(p, p.Worker.Tab, p.Messages[i]) {
			continue
		}
		msg := p.Messages[i]
		if msg.From != FromJudge {
			return false
		}
		if marks, ok := JudgeMarks(msg.Raw); !ok || marks.raises() {
			return false
		}
		closing = true
	}
	return closing
}

// Owed reports whether any live judge owes the working agent an answer.
func Owed(p *Pair) bool { return len(OwedBy(p)) > 0 }

// listItem is an item of the working agent's list as its blocks fold: the newest words written for it, the message
// index of the block that wrote them, and the one from which it has been agreed without a break (-1 while it is not).
type listItem struct {
	BlockItem
	at    int
	since int
}

// workerList folds every block of the conversation, oldest first, into the list as it stands. A block writes only what
// changed: an item it lists replaces the one of that number, a drop line takes one off, and an item it leaves out stays
// as it was. Items keep the order they were first written in. newest is the message index of the newest block, -1 when
// the working agent has written none.
func workerList(p *Pair) (list []listItem, newest int) {
	newest = -1
	pos := map[int]int{} // item number -> index in list
	for i, m := range p.Messages {
		if m.From != FromWorker {
			continue
		}
		items, drops, ok := workerChange(m.Raw)
		if !ok {
			continue
		}
		newest = i
		for _, num := range drops {
			if at, had := pos[num]; had {
				list = append(list[:at], list[at+1:]...)
				delete(pos, num)
				for n, j := range pos {
					if j > at {
						pos[n] = j - 1
					}
				}
			}
		}
		for _, it := range items {
			at, had := pos[it.Num]
			since := -1
			if it.Kind == KindAgreed {
				since = i
				if had && list[at].Kind == KindAgreed {
					since = list[at].since
				}
			}
			li := listItem{BlockItem: it, at: i, since: since}
			if had {
				list[at] = li
			} else {
				pos[it.Num] = len(list)
				list = append(list, li)
			}
		}
	}
	return list, newest
}

// Decided is what the Decided tab draws: the working agent's list as its blocks fold (workerList). A judge's reopen of a
// D item counts when it is newer than the block that last wrote the item (a block written after a mark is the working
// agent's answer to it), and moves the item to Open; a person's answer to an A item shows with it on the same terms. A
// judge's `new:` point joins Open with no number until the working agent's next block. Every list and every chips
// slice is non-nil, so the wire carries [] and not null.
func Decided(p *Pair) wshrpc.PairDecided {
	d := wshrpc.PairDecided{Asks: []wshrpc.PairItem{}, Agreed: []wshrpc.PairItem{}, Open: []wshrpc.PairItem{}}
	list, newest := workerList(p)
	if newest < 0 {
		return d
	}

	type reopen struct {
		idx int
		tab string
	}
	type reply struct {
		idx  int
		text string
	}
	reopens := map[int][]reopen{} // item number -> each judge's reopen, oldest first
	answers := map[int]reply{}    // A item number -> the person's newest answer
	var newPoints []wshrpc.PairItem
	for i, m := range p.Messages {
		switch m.From {
		case FromJudge:
			marks, ok := JudgeMarks(m.Raw)
			if !ok {
				continue
			}
			for _, r := range marks.Reopen {
				reopens[r.Num] = append(reopens[r.Num], reopen{idx: i, tab: m.Tab})
			}
			if i > newest {
				for _, point := range marks.New {
					newPoints = append(newPoints, wshrpc.PairItem{Kind: KindOpen, Text: point, Chips: []string{}, MsgId: m.Id, NewBy: m.Tab})
				}
			}
		case FromPerson:
			if m.Item > 0 {
				answers[m.Item] = reply{idx: i, text: strings.TrimSpace(m.Raw)}
			}
		}
	}
	// the first judge to reopen an item since the block that last wrote it
	reopenedBy := func(it listItem) string {
		for _, r := range reopens[it.Num] {
			if r.idx > it.at {
				return r.tab
			}
		}
		return ""
	}

	for _, it := range list {
		item := wshrpc.PairItem{Num: it.Num, Kind: it.Kind, Text: it.Text, Note: it.Note, Chips: chipsOf(it.Chips), MsgId: p.Messages[it.at].Id}
		switch it.Kind {
		case KindAgreed:
			if tab := reopenedBy(it); tab != "" {
				item.Kind, item.ReopenedBy = KindOpen, tab
				d.Open = append(d.Open, item)
				continue
			}
			item.MsgId = p.Messages[it.since].Id
			d.Agreed = append(d.Agreed, item)
		case KindOpen:
			d.Open = append(d.Open, item)
		case KindAsks:
			if a, ok := answers[it.Num]; ok && a.idx > it.at {
				item.Answer = a.text
			}
			d.Asks = append(d.Asks, item)
		}
	}
	d.Open = append(d.Open, newPoints...)
	return d
}

func chipsOf(chips []string) []string {
	return append([]string{}, chips...)
}

// StopVerdict says why the exchange stops now, "" when it goes on. It is read when the last owed judge has answered.
//   - StopJudgesGone: no judge is live.
//   - StopNoNewPoints: every live judge's replies since the working agent's newest message raise nothing (no reopen,
//     no `new:`) and its newest says `no new points`.
//   - StopSettled: the working agent's list (its blocks folded) holds no O item, and every live judge's replies since its
//     newest message carry an arc-judge fence that raises nothing. A judge reply without the fence is no word on the
//     list, so it never settles.
//
// The token cap is the manager's: it needs counts.
func StopVerdict(p *Pair) string {
	live := liveJudges(p)
	if len(live) == 0 {
		return StopJudgesGone
	}
	w := newestWorker(p)
	if w < 0 || Owed(p) {
		return ""
	}
	if noNewPoints(p, live, w) {
		return StopNoNewPoints
	}
	if settled(p, live, w) {
		return StopSettled
	}
	return ""
}

func noNewPoints(p *Pair, live []Side, w int) bool {
	for _, j := range live {
		replies := repliesSince(p, j.Tab, w)
		if len(replies) == 0 {
			return false
		}
		for _, r := range replies {
			if marks, _ := JudgeMarks(r.Raw); marks.raises() {
				return false
			}
		}
		if marks, _ := JudgeMarks(replies[len(replies)-1].Raw); !marks.NoNewPoints {
			return false
		}
	}
	return true
}

func settled(p *Pair, live []Side, w int) bool {
	list, newest := workerList(p)
	if newest < 0 {
		return false
	}
	for _, it := range list {
		if it.Kind == KindOpen {
			return false
		}
	}
	for _, j := range live {
		replies := repliesSince(p, j.Tab, w)
		if len(replies) == 0 {
			return false
		}
		for _, r := range replies {
			if marks, ok := JudgeMarks(r.Raw); !ok || marks.raises() {
				return false
			}
		}
	}
	return true
}

func sideInfo(s Side) wshrpc.PairSide {
	return wshrpc.PairSide{Tab: s.Tab, Name: s.Name, Harness: s.Harness, Session: s.Session, Gone: s.Gone, Launched: s.Launched}
}

// Info is the pair as the list shows it.
func Info(p *Pair) wshrpc.PairInfo {
	judges := make([]wshrpc.PairSide, 0, len(p.Judges))
	for _, j := range p.Judges {
		judges = append(judges, sideInfo(j))
	}
	last := p.CreatedTs
	if n := len(p.Messages); n > 0 {
		last = p.Messages[n-1].Ts
	}
	// a file saved before the updated time existed lists by its last message's time
	updated := p.UpdatedTs
	if updated == 0 {
		updated = last
	}
	return wshrpc.PairInfo{
		Id:           p.Id,
		Project:      p.Project,
		Worker:       sideInfo(p.Worker),
		Judges:       judges,
		State:        p.State,
		StopReason:   p.StopReason,
		Owed:         Owed(p),
		MessageCount: len(p.Messages),
		LastTs:       last,
		UpdatedTs:    updated,
		AskPick:      p.AskPick,
	}
}

// shownOf is a message's text and quote as the conversation shows them. Only an agent's reply carries fences and a
// quote line; the person's text and the system's lines are shown as they are.
func shownOf(m Message) (text, quote string) {
	if m.From == FromWorker || m.From == FromJudge {
		return Body(m.Raw)
	}
	return m.Raw, ""
}

func firstLine(s string) string {
	for _, line := range splitLines(s) {
		if line = strings.TrimSpace(line); line != "" {
			return line
		}
	}
	return ""
}

// View is the pair in full, as the frontend draws it. A message with no quote line of its own, but that answers
// another, quotes the first line of the one it answers. A pause message carries its snapshot through as it is stored.
func View(p *Pair) *wshrpc.PairView {
	texts := make(map[string]string, len(p.Messages))
	for _, m := range p.Messages {
		texts[m.Id], _ = shownOf(m)
	}
	messages := make([]wshrpc.PairMessage, 0, len(p.Messages))
	for _, m := range p.Messages {
		text, quote := shownOf(m)
		if quote == "" && m.ReplyTo != "" {
			quote = firstLine(texts[m.ReplyTo])
		}
		to := m.To
		if m.From == FromPerson && to == "" {
			to = ToBoth
		}
		messages = append(messages, wshrpc.PairMessage{
			Id:       m.Id,
			From:     m.From,
			Tab:      m.Tab,
			Ts:       m.Ts,
			Text:     text,
			Quote:    quote,
			ReplyTo:  m.ReplyTo,
			To:       to,
			Held:     append([]wshrpc.PairHeld{}, m.Held...),
			Pause:    m.Pause,
			Withheld: m.Withheld,
		})
	}
	return &wshrpc.PairView{
		PairInfo:    Info(p),
		HoldHeavy:   p.HoldHeavy,
		TokenCap:    p.TokenCap,
		Tokens:      p.Tokens,
		JudgeTokens: p.JudgeTokens,
		Note:        p.Note,
		CreatedTs:   p.CreatedTs,
		Messages:    messages,
		Decided:     Decided(p),
		CanResume:   canResume(p),
	}
}
