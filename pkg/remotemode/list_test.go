// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package remotemode

import (
	"slices"
	"testing"
)

func listTestListed(tab, project, state string, since int64) ListedAgent {
	return ListedAgent{Tab: tab, Name: "name-" + tab, Project: project, State: state, Since: since, ORef: "block:blk-" + tab}
}

func listTestQuestion(oref, project string, since int64) WaitingQuestion {
	return WaitingQuestion{Key: "ask:" + oref, ORef: oref, AskId: "a-" + oref, Project: project, WaitingSince: since}
}

func listTestRowTabs(rows []ListRow) []string {
	tabs := []string{}
	for _, r := range rows {
		tabs = append(tabs, r.Agent.Tab)
	}
	return tabs
}

func listTestProjectNames(projects []ListProject) []string {
	names := []string{}
	for _, p := range projects {
		names = append(names, p.Project)
	}
	return names
}

func TestBuildListJoinsByORef(t *testing.T) {
	agents := []ListedAgent{listTestListed("h1", "alpha", PhoneAsking, 100), listTestListed("l1", "beta", PhoneAsking, 200)}
	questions := []WaitingQuestion{
		listTestQuestion("block:blk-h1", "channel-x", 100),
		listTestQuestion("block:blk-l1", "channel-y", 200),
		listTestQuestion("block:blk-worker", "run", 300), // no listed agent owns it
		{Key: "ask:", AskId: "a-none", Project: "nowhere", WaitingSince: 400},
	}
	projects, orphans := BuildList(questions, agents)

	if names := listTestProjectNames(projects); !slices.Equal(names, []string{"alpha", "beta"}) {
		t.Fatalf("projects %v, want alpha and beta", names)
	}
	h := projects[0].Rows[0]
	if h.Agent.Tab != "h1" {
		t.Fatalf("alpha row %+v, want h1", h)
	}
	if h.Question == nil || h.Question.Key != "ask:block:blk-h1" {
		t.Errorf("h1's row holds %+v, want the question of its block", h.Question)
	}
	l := projects[1].Rows[0]
	if l.Agent.Tab != "l1" {
		t.Fatalf("beta row %+v, want l1", l)
	}
	if l.Question == nil || l.Question.Key != "ask:block:blk-l1" {
		t.Errorf("l1's row holds %+v, want the question of its block", l.Question)
	}
	// a joined question is the agent's: it takes the agent's project, not its own
	if h.Question.Project != "alpha" || l.Question.Project != "beta" {
		t.Errorf("joined questions are in %q and %q, want the agents' projects alpha and beta", h.Question.Project, l.Question.Project)
	}
	// ...and an orphan keeps its own, in the order it came
	if len(orphans) != 2 || orphans[0].ORef != "block:blk-worker" || orphans[0].Project != "run" || orphans[1].AskId != "a-none" || orphans[1].Project != "nowhere" {
		t.Errorf("orphans %+v, want the worker's ask and the one with no oref, with their own projects", orphans)
	}
	// the join works on copies: the caller's questions keep their own project (the list's questions field is theirs)
	if questions[0].Project != "channel-x" || questions[1].Project != "channel-y" {
		t.Errorf("BuildList changed its input: %+v", questions)
	}
}

func TestBuildListOrphansWithoutAgents(t *testing.T) {
	projects, orphans := BuildList(nil, nil)
	if projects == nil || orphans == nil || len(projects) != 0 || len(orphans) != 0 {
		t.Errorf("no input gave %#v and %#v, want empty non-nil slices (the wire sends arrays)", projects, orphans)
	}
	q := []WaitingQuestion{listTestQuestion("block:blk-a", "p", 1)}
	projects, orphans = BuildList(q, nil)
	if len(projects) != 0 || len(orphans) != 1 {
		t.Errorf("with no agent every question is an orphan, got %+v and %+v", projects, orphans)
	}
	// an agent with no block has no oref and owns no question, even one with no oref either
	noBlock := listTestListed("t", "p", PhoneIdle, 5)
	noBlock.ORef = ""
	projects, orphans = BuildList([]WaitingQuestion{{Key: "ask:", AskId: "x"}}, []ListedAgent{noBlock})
	if len(projects) != 1 || projects[0].Rows[0].Question != nil || len(orphans) != 1 {
		t.Errorf("an agent with no oref took a question: %+v and %+v", projects, orphans)
	}
}

func TestBuildListOrder(t *testing.T) {
	// rows: state first (asking, permission, input, working, idle), then the longest wait, then the name
	agents := []ListedAgent{
		listTestListed("perm", "alpha", PhonePermission, 300),
		listTestListed("idle-new", "alpha", PhoneIdle, 200),
		listTestListed("work-b", "alpha", PhoneWorking, 0),
		listTestListed("idle-old", "alpha", PhoneIdle, 100),
		listTestListed("input", "alpha", PhoneInput, 400),
		listTestListed("work-a", "alpha", PhoneWorking, 0),
		listTestListed("ask-late", "alpha", PhoneAsking, 500),
		listTestListed("ask-early", "alpha", PhoneAsking, 50),
	}
	projects, _ := BuildList(nil, agents)
	want := []string{"ask-early", "ask-late", "perm", "input", "work-a", "work-b", "idle-old", "idle-new"}
	if got := listTestRowTabs(projects[0].Rows); !slices.Equal(got, want) {
		t.Errorf("rows %v, want %v", got, want)
	}

	// groups: the one whose first row comes first leads, a tie goes to the project name
	agents = []ListedAgent{
		listTestListed("z-ask", "zeta", PhoneAsking, 100),
		listTestListed("a-ask", "alpha", PhoneAsking, 100),
		listTestListed("m-ask", "mid", PhoneAsking, 50),
		listTestListed("p-perm", "perm", PhonePermission, 10),
		listTestListed("w-work", "work", PhoneWorking, 0),
		listTestListed("i-idle", "idle", PhoneIdle, 5),
		listTestListed("z-late", "zeta", PhoneIdle, 1), // a later row does not move its group
	}
	projects, _ = BuildList(nil, agents)
	wantProjects := []string{"mid", "alpha", "zeta", "perm", "work", "idle"}
	if got := listTestProjectNames(projects); !slices.Equal(got, wantProjects) {
		t.Errorf("projects %v, want %v", got, wantProjects)
	}
	if got := listTestRowTabs(projects[2].Rows); !slices.Equal(got, []string{"z-ask", "z-late"}) {
		t.Errorf("zeta rows %v, want its asking row first", got)
	}

	// groups that wait alike (working agents all report since 0) go by their project names, not their agents' names
	projects, _ = BuildList(nil, []ListedAgent{
		listTestListed("a-agent", "zulu", PhoneWorking, 0),
		listTestListed("z-agent", "alfa", PhoneWorking, 0),
	})
	if got := listTestProjectNames(projects); !slices.Equal(got, []string{"alfa", "zulu"}) {
		t.Errorf("projects %v, want alfa then zulu", got)
	}
}

// Sleeping agents are apart from the rows, in a group of their own when a project has no other. One that sleeps with its
// question open is a row, so the question is not folded away.
func TestBuildListAsleep(t *testing.T) {
	agents := []ListedAgent{
		listTestListed("s-old", "alpha", PhoneAsleep, 100),
		listTestListed("idle", "alpha", PhoneIdle, 500),
		listTestListed("s-new", "alpha", PhoneAsleep, 200),
		listTestListed("s-only", "beta", PhoneAsleep, 300),
		listTestListed("s-ask", "gamma", PhoneAsleep, 400),
	}
	projects, orphans := BuildList([]WaitingQuestion{listTestQuestion("block:blk-s-ask", "gamma", 400)}, agents)
	if got := listTestProjectNames(projects); !slices.Equal(got, []string{"gamma", "alpha", "beta"}) {
		t.Fatalf("projects %v, want the asking one first and the sleeping one last", got)
	}
	if rows, asleep := listTestRowTabs(projects[1].Rows), listTestRowTabs(projects[1].Asleep); !slices.Equal(rows, []string{"idle"}) || !slices.Equal(asleep, []string{"s-new", "s-old"}) {
		t.Errorf("alpha rows %v, asleep %v; want idle, then the last to sleep first", rows, asleep)
	}
	if b := projects[2]; b.Rows == nil || len(b.Rows) != 0 || len(b.Asleep) != 1 {
		t.Errorf("beta %+v, want an empty array of rows and one asleep", b)
	}
	if g := projects[0]; len(g.Rows) != 1 || g.Rows[0].Question == nil || len(g.Asleep) != 0 || len(orphans) != 0 {
		t.Errorf("gamma %+v (orphans %v), want its question in a row", g, orphans)
	}
}
