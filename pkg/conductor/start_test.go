// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package conductor

import (
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

func TestLaunchPrompt(t *testing.T) {
	const head = `You are the conductor of the autonomous initiative "Ship the sync" (effort e1).`
	const tail = "Load the arc:conductor skill now and follow it."
	chunks := func(status ...string) []waveobj.EffortChunk {
		var cs []waveobj.EffortChunk
		for i, s := range status {
			cs = append(cs, waveobj.EffortChunk{Label: string(rune('a'+i)) + "-chunk", Status: s})
		}
		return cs
	}
	cases := []struct {
		name  string
		e     *waveobj.Effort
		extra []string
		want  string
	}{
		{
			name: "nothing planned: a fresh kickoff",
			e:    &waveobj.Effort{OID: "e1", Title: "Ship the sync", Conductor: &waveobj.EffortConductor{}},
			want: head + "\nNothing is planned yet: run a fresh kickoff.\n" + tail,
		},
		{
			name: "the goal comes before the plan",
			e:    &waveobj.Effort{OID: "e1", Title: "Ship the sync", Conductor: &waveobj.EffortConductor{Goal: "  land the sync by Friday \n"}},
			want: head + "\nWhat it should achieve: land the sync by Friday\nNothing is planned yet: run a fresh kickoff.\n" + tail,
		},
		{
			name: "open chunks: a kickoff for what is left, done and skipped ones left out",
			e: &waveobj.Effort{OID: "e1", Title: "Ship the sync", Conductor: &waveobj.EffortConductor{},
				Chunks: chunks("done", "pending", "skipped", "blocked")},
			want: head + "\nIt already has a plan: run the kickoff for what is left, the chunks not done: b-chunk, d-chunk.\n" + tail,
		},
		{
			name: "every chunk done or skipped",
			e: &waveobj.Effort{OID: "e1", Title: "Ship the sync", Conductor: &waveobj.EffortConductor{},
				Chunks: chunks("done", "skipped")},
			want: head + "\nEvery chunk of its plan is done: run the kickoff for what is left, if anything.\n" + tail,
		},
		{
			name: "a handed-off kickoff is read, not run again, whatever the chunks say",
			e: &waveobj.Effort{OID: "e1", Title: "Ship the sync", Conductor: &waveobj.EffortConductor{HandoffTs: 5},
				Chunks: chunks("pending")},
			want: head + "\nIts kickoff is done: read it with `wsh effort show e1 --kickoff`.\n" + tail,
		},
		{
			name:  "owed lines follow after a blank line, in order",
			e:     &waveobj.Effort{OID: "e1", Title: "Ship the sync", Conductor: &waveobj.EffortConductor{HandoffTs: 5}},
			extra: []string{"initiative: chunk due: a", "initiative: restarted"},
			want: head + "\nIts kickoff is done: read it with `wsh effort show e1 --kickoff`.\n" + tail +
				"\n\ninitiative: chunk due: a\ninitiative: restarted",
		},
		{
			name: "a record with no conductor still reads (no goal, no handoff)",
			e:    &waveobj.Effort{OID: "e1", Title: "Ship the sync"},
			want: head + "\nNothing is planned yet: run a fresh kickoff.\n" + tail,
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := LaunchPrompt(tc.e, tc.extra); got != tc.want {
				t.Fatalf("LaunchPrompt =\n%q\nwant\n%q", got, tc.want)
			}
		})
	}
}

func TestLaunchPromptNamesTheSkillLast(t *testing.T) {
	e := &waveobj.Effort{OID: "e1", Title: "t", Conductor: &waveobj.EffortConductor{HandoffTs: 1}}
	if got := LaunchPrompt(e, nil); !strings.HasSuffix(got, "Load the "+Skill+" skill now and follow it.") {
		t.Fatalf("without owed lines the prompt ends with the skill line, got %q", got)
	}
}
