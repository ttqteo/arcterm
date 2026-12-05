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

func listTestHanded(tab, project, state string, since int64) HandedAgent {
	return HandedAgent{Tab: tab, Name: "name-" + tab, Project: project, State: state, Since: since, ORef: "block:blk-" + tab}
}

func listTestQuestion(oref, project string, since int64) WaitingQuestion {
	return WaitingQuestion{Key: "ask:" + oref, ORef: oref, AskId: "a-" + oref, Project: project, WaitingSince: since}
}

// listTestRowTabs is a row's agent tab: the handed agent's, else the listed one's.
func listTestRowTabs(rows []ListRow) []string {
	tabs := []string{}
	for _, r := range rows {
		switch {
		case r.Handed != nil:
			tabs = append(tabs, r.Handed.Tab)
		case r.Agent != nil:
			tabs = append(tabs, r.Agent.Tab)
		default:
			tabs = append(tabs, "?")
		}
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
	handed := []HandedAgent{listTestHanded("h1", "alpha", PhoneAsking, 100)}
	agents := []ListedAgent{listTestListed("l1", "beta", PhoneAsking, 200)}
	agents[0].Takeable = true
	questions := []WaitingQuestion{
		listTestQuestion("block:blk-h1", "channel-x", 100),
		listTestQuestion("block:blk-l1", "channel-y", 200),
		listTestQuestion("block:blk-worker", "run", 300), // no listed agent owns it
		{Key: "ask:", AskId: "a-none", Project: "nowhere", WaitingSince: 400},
	}
	projects, orphans := BuildList(questions, handed, agents)

	if names := listTestProjectNames(projects); !slices.Equal(names, []string{"alpha", "beta"}) {
		t.Fatalf("projects %v, want alpha and beta", names)
	}
	h := projects[0].Rows[0]
	if h.Kind != "handed" || h.Handed == nil || h.Agent != nil || h.Handed.Tab != "h1" {
		t.Fatalf("alpha row %+v, want one handed row for h1", h)
	}
	if h.Question == nil || h.Question.Key != "ask:block:blk-h1" {
		t.Errorf("the handed agent's row holds %+v, want the question of its block", h.Question)
	}
	l := projects[1].Rows[0]
	if l.Kind != "takeable" || l.Agent == nil || l.Handed != nil || l.Agent.Tab != "l1" {
		t.Fatalf("beta row %+v, want one takeable row for l1", l)
	}
	if l.Question == nil || l.Question.Key != "ask:block:blk-l1" {
		t.Errorf("the listed agent's row holds %+v, want the question of its block", l.Question)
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
	projects, orphans := BuildList(nil, nil, nil)
	if projects == nil || orphans == nil || len(projects) != 0 || len(orphans) != 0 {
		t.Errorf("no input gave %#v and %#v, want empty non-nil slices (the wire sends arrays)", projects, orphans)
	}
	q := []WaitingQuestion{listTestQuestion("block:blk-a", "p", 1)}
	projects, orphans = BuildList(q, nil, nil)
	if len(projects) != 0 || len(orphans) != 1 {
		t.Errorf("with no agent every question is an orphan, got %+v and %+v", projects, orphans)
	}
	// an agent with no block has no oref and owns no question, even one with no oref either
	noBlock := listTestListed("t", "p", PhoneIdle, 5)
	noBlock.ORef = ""
	projects, orphans = BuildList([]WaitingQuestion{{Key: "ask:", AskId: "x"}}, nil, []ListedAgent{noBlock})
	if len(projects) != 1 || projects[0].Rows[0].Question != nil || len(orphans) != 1 {
		t.Errorf("an agent with no oref took a question: %+v and %+v", projects, orphans)
	}
}

func TestBuildListHandedWinsOverListed(t *testing.T) {
	handed := []HandedAgent{listTestHanded("t1", "alpha", PhoneWorking, 0)}
	agents := []ListedAgent{
		listTestListed("t1", "alpha", PhoneWorking, 0), // the same tab, as the roster lists it
		listTestListed("t2", "alpha", PhoneIdle, 50),
	}
	agents[0].Handed, agents[0].Takeable = true, true
	projects, _ := BuildList([]WaitingQuestion{listTestQuestion("block:blk-t1", "alpha", 9)}, handed, agents)
	if len(projects) != 1 {
		t.Fatalf("projects %+v, want alpha only", projects)
	}
	rows := projects[0].Rows
	if tabs := listTestRowTabs(rows); !slices.Equal(tabs, []string{"t1", "t2"}) {
		t.Fatalf("rows %v, want t1 once and t2", tabs)
	}
	if rows[0].Kind != "handed" || rows[0].Handed == nil || rows[0].Agent != nil {
		t.Errorf("t1 is %+v, want a handed row and no listed agent", rows[0])
	}
	if rows[0].Question == nil || rows[1].Question != nil {
		t.Errorf("the question belongs to t1 alone: %+v and %+v", rows[0].Question, rows[1].Question)
	}
}

func TestBuildListKind(t *testing.T) {
	takeable := listTestListed("take", "p", PhoneIdle, 1)
	takeable.Takeable = true
	muted := listTestListed("muted", "p", PhoneIdle, 2)
	projects, _ := BuildList(nil, []HandedAgent{listTestHanded("hand", "p", PhoneIdle, 3)}, []ListedAgent{takeable, muted})
	got := map[string]string{}
	for _, r := range projects[0].Rows {
		switch {
		case r.Handed != nil:
			got[r.Handed.Tab] = r.Kind
		case r.Agent != nil:
			got[r.Agent.Tab] = r.Kind
		}
	}
	want := map[string]string{"hand": "handed", "take": "takeable", "muted": "listed"}
	if len(got) != 3 || got["hand"] != want["hand"] || got["take"] != want["take"] || got["muted"] != want["muted"] {
		t.Errorf("kinds %v, want %v", got, want)
	}
}

func TestBuildListOrder(t *testing.T) {
	// rows: state first (asking, permission, input, working, idle), then the longest wait, then the name
	handed := []HandedAgent{
		listTestHanded("perm", "alpha", PhonePermission, 300),
		listTestHanded("idle-new", "alpha", PhoneIdle, 200),
	}
	agents := []ListedAgent{
		listTestListed("work-b", "alpha", PhoneWorking, 0),
		listTestListed("idle-old", "alpha", PhoneIdle, 100),
		listTestListed("input", "alpha", PhoneInput, 400),
		listTestListed("work-a", "alpha", PhoneWorking, 0),
		listTestListed("ask-late", "alpha", PhoneAsking, 500),
		listTestListed("ask-early", "alpha", PhoneAsking, 50),
	}
	projects, _ := BuildList(nil, handed, agents)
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
	projects, _ = BuildList(nil, nil, agents)
	wantProjects := []string{"mid", "alpha", "zeta", "perm", "work", "idle"}
	if got := listTestProjectNames(projects); !slices.Equal(got, wantProjects) {
		t.Errorf("projects %v, want %v", got, wantProjects)
	}
	if got := listTestRowTabs(projects[2].Rows); !slices.Equal(got, []string{"z-ask", "z-late"}) {
		t.Errorf("zeta rows %v, want its asking row first", got)
	}

	// groups that wait alike (working agents all report since 0) go by their project names, not their agents' names
	projects, _ = BuildList(nil, nil, []ListedAgent{
		listTestListed("a-agent", "zulu", PhoneWorking, 0),
		listTestListed("z-agent", "alfa", PhoneWorking, 0),
	})
	if got := listTestProjectNames(projects); !slices.Equal(got, []string{"alfa", "zulu"}) {
		t.Errorf("projects %v, want alfa then zulu", got)
	}

	// a handed row leads its group as any other does
	projects, _ = BuildList(nil, []HandedAgent{listTestHanded("h", "later", PhoneAsking, 10)}, []ListedAgent{listTestListed("l", "earlier", PhoneAsking, 20)})
	if got := listTestProjectNames(projects); !slices.Equal(got, []string{"later", "earlier"}) {
		t.Errorf("projects %v, want the handed agent's group (waiting longer) first", got)
	}
}

func TestBuildListHandedWaitsAsListed(t *testing.T) {
	// a handed agent's Since is its hand-over time; its row orders by its listed entry's since, which is 0 while it
	// works, so a handed working agent sits among its group's working agents by name, not above them
	handed := []HandedAgent{listTestHanded("w-phone", "alpha", PhoneWorking, 900)}
	agents := []ListedAgent{
		listTestListed("w-phone", "alpha", PhoneWorking, 0),
		listTestListed("w-bench", "alpha", PhoneWorking, 0),
		listTestListed("w-zed", "alpha", PhoneWorking, 0),
	}
	projects, _ := BuildList(nil, handed, agents)
	if got := listTestRowTabs(projects[0].Rows); !slices.Equal(got, []string{"w-bench", "w-phone", "w-zed"}) {
		t.Errorf("rows %v, want the working rows by name", got)
	}

	// an idle handed agent waits from its last report (its listed since), not from its hand-over
	handed = []HandedAgent{listTestHanded("i-phone", "alpha", PhoneIdle, 50)}
	agents = []ListedAgent{listTestListed("i-phone", "alpha", PhoneIdle, 300), listTestListed("i-desk", "alpha", PhoneIdle, 200)}
	projects, _ = BuildList(nil, handed, agents)
	if got := listTestRowTabs(projects[0].Rows); !slices.Equal(got, []string{"i-desk", "i-phone"}) {
		t.Errorf("rows %v, want the longer-idle desk agent first", got)
	}

	// a handed agent the roster does not list keeps its own since, 0 while it works
	projects, _ = BuildList(nil, []HandedAgent{listTestHanded("h-only", "alpha", PhoneWorking, 900)}, []ListedAgent{listTestListed("w-a", "alpha", PhoneWorking, 0)})
	if got := listTestRowTabs(projects[0].Rows); !slices.Equal(got, []string{"h-only", "w-a"}) {
		t.Errorf("rows %v, want the working rows by name", got)
	}
}
