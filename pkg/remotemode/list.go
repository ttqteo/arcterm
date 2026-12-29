// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remotemode

import (
	"slices"
	"strings"
)

// ListProject is one project's group of agent rows in the phone's list. Asleep are its sleeping agents, which the page
// folds under one line; one that sleeps with its question still open is a row, so the question is not hidden.
type ListProject struct {
	Project string    `json:"project"`
	Rows    []ListRow `json:"rows"`
	Asleep  []ListRow `json:"asleep"`
}

// ListRow is one agent of a ListProject with the question it is asking, if any.
type ListRow struct {
	Agent    ListedAgent      `json:"agent"`
	Question *WaitingQuestion `json:"question,omitempty"`
}

// listEntry is a row with the state that orders it.
type listEntry struct {
	row   ListRow
	state string
}

// BuildList puts every agent in its project's group and the question it is asking in its row. A question is joined to an
// agent by the block oref both carry; the joined copy takes the agent's project, which can differ from the channel or
// block folder the question was named for. A question no agent owns (a run worker's, or one whose tab is not listed) is
// an orphan and keeps its own project.
//
// Rows of a group are ordered as the Agents list always was (listedStateOrder, the longest wait, the name); the group
// whose first row comes first leads, a tie going to the project name. Both results are never nil.
func BuildList(questions []WaitingQuestion, agents []ListedAgent) (projects []ListProject, orphans []WaitingQuestion) {
	byORef := map[string]int{}
	for i, q := range questions {
		if _, dup := byORef[q.ORef]; q.ORef != "" && !dup {
			byORef[q.ORef] = i
		}
	}
	claimed := make([]bool, len(questions))
	entries := make([]listEntry, 0, len(agents))
	for _, a := range agents {
		e := listEntry{row: ListRow{Agent: a}, state: a.State}
		if i, ok := byORef[a.ORef]; ok && !claimed[i] {
			claimed[i] = true
			q := questions[i] // a copy: the question list the page reads as `questions` keeps its own project
			q.Project = a.Project
			e.row.Question = &q
			if a.State == PhoneAsleep {
				e.state = PhoneAsking
			}
		}
		entries = append(entries, e)
	}

	slices.SortStableFunc(entries, func(x, y listEntry) int {
		if d := compareListed(x.state, y.state, x.row.Agent.Since, y.row.Agent.Since, x.row.Agent.Name, y.row.Agent.Name); d != 0 {
			return d
		}
		return strings.Compare(x.row.Agent.Tab, y.row.Agent.Tab)
	})
	// the entries are in row order, so each group's rows are too, and its first entry is its first row
	groups := map[string][]listEntry{}
	for _, e := range entries {
		groups[e.row.Agent.Project] = append(groups[e.row.Agent.Project], e)
	}
	order := make([]string, 0, len(groups))
	for project := range groups {
		order = append(order, project)
	}
	slices.SortFunc(order, func(x, y string) int {
		fx, fy := groups[x][0], groups[y][0]
		// the agents' names do not order groups: two groups that wait alike are ordered by their own names
		if d := compareListed(fx.state, fy.state, fx.row.Agent.Since, fy.row.Agent.Since, "", ""); d != 0 {
			return d
		}
		return strings.Compare(x, y)
	})

	projects = make([]ListProject, 0, len(order))
	for _, project := range order {
		group := ListProject{Project: project, Rows: []ListRow{}, Asleep: []ListRow{}}
		for _, e := range groups[project] {
			if e.state == PhoneAsleep {
				group.Asleep = append(group.Asleep, e.row)
			} else {
				group.Rows = append(group.Rows, e.row)
			}
		}
		projects = append(projects, group)
	}
	orphans = []WaitingQuestion{}
	for i, q := range questions {
		if !claimed[i] {
			orphans = append(orphans, q)
		}
	}
	return projects, orphans
}
