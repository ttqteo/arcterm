// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package council

// BriefSummaryRunes is how much of a summary's text a brief council keeps: its first 1,000 runes, which is the most any
// list reader draws of it. No reader depends on the cut text being enough: the council-ended toast takes summary.answer,
// else the first meaningful line of summary.text, and reads the whole council when the row has no answer and the line may
// lie past the cut (councilnotify.ts noticeNeedsWhole). Keep it small: it is paid for in every council of every list.
const BriefSummaryRunes = 1000

// Brief is the council as a list row carries it: the same Council type with the bodies cut, so a list of every council
// costs a few KB each instead of the whole discussion (spec 2026-12-09-large-launch-answers, decision 6). It builds new
// values and never modifies c: council.List returns councils that are shared, which no caller may change. What it
// copies is the council itself, the proposals, the replies, the summary and its directions; the maps and slices it keeps
// (experts, activity, failed, memory...) are shared with c and are only to be read.
//
// What it keeps, from the readers of the frontend's council list (councilListAtom, useCouncils):
//   - the council's own fields, with the experts (the tree's seat pictures, the Brief's seat counts, the agent seats of
//     jarvisroutestore), state, round, pinned, queuedafter, sessionid (the rail and Conversations), created, updated,
//     started and the question (Councils' search, the project history), activity (the row's working dot, the queued
//     line) and failed (its failed dot): agentsidebarmodel.ts, councilhistory.ts, councilmodel.ts treeMeta,
//     briefcouncils.ts, railcouncil.ts, conversationrows.ts, projectoverviewmodel.ts, refmention.ts;
//   - each proposal's and reply's id, author, ts, round, stance, label, flags and draft (councilLastAt reads the times,
//     heldDrafts the drafts), but not their text, evidence, figures, runs, asks, attachments or revision;
//   - the summary's at, answer (whole), outcomes and its text cut to BriefSummaryRunes (councilopened.ts endedAt,
//     councilsummarymodel.ts reopenView; councilnotify.ts endedNotice reads the answer and the cut text, and the toast
//     reads the whole council when the cut text may not hold its line), and each direction's rank, title, from, stances,
//     agreed and kind (projectoverviewmodel.ts councilPeek), but not their reasoning, first step, task, why or files, nor
//     the summary's kept ideas and asks.
//
// What it drops: timeline, figures, figurerelations, zones and repeatdoc. A reader that needs one of them, or a body,
// reads the whole council (CouncilGet; useCouncil in the frontend): the rail's Council tab does, the Discussion and the
// Report do. TestCouncilBriefCarriesTheListFields pins the fields a brief carries: a new field on Council, CouncilProposal,
// CouncilReply, CouncilSummary or CouncilDirection fails it until its author decides here.
func Brief(c *Council) *Council {
	if c == nil {
		return nil
	}
	out := *c
	out.Timeline = nil
	out.Figures = nil
	out.FigureRelations = nil
	out.Zones = nil
	out.RepeatDoc = ""
	out.Proposals = briefProposals(c.Proposals)
	out.Replies = briefReplies(c.Replies)
	out.Summary = briefSummary(c.Summary)
	return &out
}

func briefProposals(src []CouncilProposal) []CouncilProposal {
	if src == nil {
		return nil
	}
	out := make([]CouncilProposal, len(src))
	for i, p := range src {
		out[i] = CouncilProposal{
			Id: p.Id, Author: p.Author, Ts: p.Ts, Withdrawn: p.Withdrawn, Cut: p.Cut, Wild: p.Wild, Draft: p.Draft,
			Edited: p.Edited, Thumb: p.Thumb, Label: p.Label, Checker: p.Checker, Zone: p.Zone,
		}
	}
	return out
}

func briefReplies(src []CouncilReply) []CouncilReply {
	if src == nil {
		return nil
	}
	out := make([]CouncilReply, len(src))
	for i, r := range src {
		out[i] = CouncilReply{
			Id: r.Id, ProposalId: r.ProposalId, ParentId: r.ParentId, Author: r.Author, Stance: r.Stance,
			Revised: r.Revised, Withdraws: r.Withdraws, Builds: r.Builds, To: r.To, Tools: r.Tools, Answered: r.Answered,
			Round: r.Round, Ts: r.Ts, Draft: r.Draft, Edited: r.Edited, Thumb: r.Thumb, Routed: r.Routed, Label: r.Label,
		}
	}
	return out
}

func briefSummary(s *CouncilSummary) *CouncilSummary {
	if s == nil {
		return nil
	}
	out := &CouncilSummary{Text: firstRunes(s.Text, BriefSummaryRunes), Outcomes: s.Outcomes, Answer: s.Answer, At: s.At}
	if s.Directions != nil {
		// not nil: `directions` has no omitempty, and a nil slice would encode as null for a reader that maps over it
		out.Directions = make([]CouncilDirection, len(s.Directions))
		for i, d := range s.Directions {
			out.Directions[i] = CouncilDirection{
				Rank: d.Rank, Title: d.Title, From: d.From, Stances: d.Stances, Agreed: d.Agreed, Kind: d.Kind,
			}
		}
	}
	return out
}

// firstRunes is the first n runes of s, never cutting inside one.
func firstRunes(s string, n int) string {
	if len(s) <= n { // n bytes hold at most n runes
		return s
	}
	i := 0
	for at := range s {
		if i == n {
			return s[:at]
		}
		i++
	}
	return s
}
