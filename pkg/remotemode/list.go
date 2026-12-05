// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remotemode

import (
	"slices"
	"strings"
)

// the kinds of an agent row in the phone's project list
const (
	// ListKindHanded is an agent handed to the phone: its row opens its chat and answers its permission prompt.
	ListKindHanded = "handed"
	// ListKindTakeable is a listed agent a tap can take to the phone.
	ListKindTakeable = "takeable"
	// ListKindListed is a listed agent the phone can only show.
	ListKindListed = "listed"
)

// ListProject is one project's group of agent rows in the phone's list.
type ListProject struct {
	Project string    `json:"project"`
	Rows    []ListRow `json:"rows"`
}

// ListRow is one agent of a ListProject with the question it is asking, if any. Handed is set on a handed row and Agent
// on the other two kinds; absent fields are left out of the JSON.
type ListRow struct {
	Kind     string           `json:"kind"`
	Handed   *HandedAgent     `json:"handed,omitempty"`
	Agent    *ListedAgent     `json:"agent,omitempty"`
	Question *WaitingQuestion `json:"question,omitempty"`
}

// listEntry is a row with the fields that order it.
type listEntry struct {
	row                ListRow
	project, tab, name string
	state              string
	since              int64
}

// BuildList puts every agent in its project's group and the question it is asking in its row. A question is joined to an
// agent by the block oref both carry; the joined copy takes the agent's project, which can differ from the channel or
// block folder the question was named for. A question no agent owns (a run worker's, or one whose tab is not listed) is
// an orphan and keeps its own project. An agent that is both handed and listed (the same tab) is one handed row.
//
// Rows of a group are ordered as the Agents list always was (listedStateOrder, the longest wait, the name); the group
// whose first row comes first leads, a tie going to the project name. Both results are never nil.
func BuildList(questions []WaitingQuestion, handed []HandedAgent, agents []ListedAgent) (projects []ListProject, orphans []WaitingQuestion) {
	byORef := map[string]int{}
	for i, q := range questions {
		if _, dup := byORef[q.ORef]; q.ORef != "" && !dup {
			byORef[q.ORef] = i
		}
	}
	claimed := make([]bool, len(questions))
	join := func(e *listEntry, oref string) {
		i, ok := byORef[oref]
		if !ok || claimed[i] {
			return
		}
		claimed[i] = true
		q := questions[i] // a copy: the question list the page reads as `questions` keeps its own project
		q.Project = e.project
		e.row.Question = &q
	}

	entries := make([]listEntry, 0, len(handed)+len(agents))
	listedSince := make(map[string]int64, len(agents))
	for _, a := range agents {
		listedSince[a.Tab] = a.Since
	}
	handedTabs := make(map[string]bool, len(handed))
	for _, h := range handed {
		handedTabs[h.Tab] = true
		// a handed agent's Since is when it was handed over; its row waits as its listed entry does (0 while it works),
		// so a handed working agent does not sort above its group's working agents
		since, listed := listedSince[h.Tab]
		if !listed {
			since = h.Since
			if h.State == PhoneWorking {
				since = 0
			}
		}
		e := listEntry{row: ListRow{Kind: ListKindHanded, Handed: &h}, project: h.Project, tab: h.Tab, name: h.Name, state: h.State, since: since}
		join(&e, h.ORef)
		entries = append(entries, e)
	}
	for _, a := range agents {
		if handedTabs[a.Tab] {
			continue
		}
		kind := ListKindListed
		if a.Takeable {
			kind = ListKindTakeable
		}
		e := listEntry{row: ListRow{Kind: kind, Agent: &a}, project: a.Project, tab: a.Tab, name: a.Name, state: a.State, since: a.Since}
		join(&e, a.ORef)
		entries = append(entries, e)
	}

	slices.SortStableFunc(entries, func(x, y listEntry) int {
		if d := compareListed(x.state, y.state, x.since, y.since, x.name, y.name); d != 0 {
			return d
		}
		return strings.Compare(x.tab, y.tab)
	})
	// the entries are in row order, so each group's rows are too, and its first entry is its first row
	groups := map[string][]listEntry{}
	for _, e := range entries {
		groups[e.project] = append(groups[e.project], e)
	}
	order := make([]string, 0, len(groups))
	for project := range groups {
		order = append(order, project)
	}
	slices.SortFunc(order, func(x, y string) int {
		fx, fy := groups[x][0], groups[y][0]
		// the agents' names do not order groups: two groups that wait alike are ordered by their own names
		if d := compareListed(fx.state, fy.state, fx.since, fy.since, "", ""); d != 0 {
			return d
		}
		return strings.Compare(x, y)
	})

	projects = make([]ListProject, 0, len(order))
	for _, project := range order {
		rows := make([]ListRow, len(groups[project]))
		for i, e := range groups[project] {
			rows[i] = e.row
		}
		projects = append(projects, ListProject{Project: project, Rows: rows})
	}
	orphans = []WaitingQuestion{}
	for i, q := range questions {
		if !claimed[i] {
			orphans = append(orphans, q)
		}
	}
	return projects, orphans
}
