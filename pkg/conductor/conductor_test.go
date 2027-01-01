// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package conductor

import (
	"slices"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

func TestPhase(t *testing.T) {
	cases := []struct {
		name string
		c    *waveobj.EffortConductor
		want string
	}{
		{"no conductor", nil, ""},
		{"not handed off yet", &waveobj.EffortConductor{}, "kickoff"},
		{"kickoff beats every later flag", &waveobj.EffortConductor{PausedTs: 5, CheckIn: true, Finished: true}, "kickoff"},
		{"handed off", &waveobj.EffortConductor{HandoffTs: 9}, "driving"},
		{"paused", &waveobj.EffortConductor{HandoffTs: 9, PausedTs: 12}, "paused"},
		{"paused beats the check-in", &waveobj.EffortConductor{HandoffTs: 9, PausedTs: 12, CheckIn: true}, "paused"},
		{"paused beats finished", &waveobj.EffortConductor{HandoffTs: 9, PausedTs: 12, Finished: true}, "paused"},
		{"at its check-in", &waveobj.EffortConductor{HandoffTs: 9, CheckIn: true}, "checkin"},
		{"the check-in beats finished", &waveobj.EffortConductor{HandoffTs: 9, CheckIn: true, Finished: true}, "checkin"},
		{"finished", &waveobj.EffortConductor{HandoffTs: 9, Finished: true}, "finished"},
		{"stopping: the person chose Stop at the check-in", &waveobj.EffortConductor{HandoffTs: 9, Stopped: true}, "stopping"},
		{"finished beats stopping", &waveobj.EffortConductor{HandoffTs: 9, Stopped: true, Finished: true}, "finished"},
		{"the check-in beats stopping", &waveobj.EffortConductor{HandoffTs: 9, Stopped: true, CheckIn: true}, "checkin"},
		{"paused beats stopping", &waveobj.EffortConductor{HandoffTs: 9, Stopped: true, PausedTs: 12}, "paused"},
		{"kickoff beats stopping", &waveobj.EffortConductor{Stopped: true}, "kickoff"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := Phase(tc.c); got != tc.want {
				t.Fatalf("Phase = %q, want %q", got, tc.want)
			}
		})
	}
}

// A finished conductor on the branch landing, with its branch still on the record and its initiative not done, is the
// initiative waiting for its Merge. Any other record is not.
func TestReviewing(t *testing.T) {
	// the words the kickoff's answer carries
	if LandingBranch != "branch" || LandingMain != "main" {
		t.Fatalf("landings = %q, %q, want branch, main", LandingBranch, LandingMain)
	}
	finished := func(mut func(c *waveobj.EffortConductor)) *waveobj.EffortConductor {
		c := &waveobj.EffortConductor{HandoffTs: 9, Finished: true, Landing: LandingBranch, Branch: "wave/init-e6cc6bed"}
		if mut != nil {
			mut(c)
		}
		return c
	}
	cases := []struct {
		name   string
		c      *waveobj.EffortConductor
		status string
		want   bool
	}{
		{"finished on the branch", finished(nil), "active", true},
		{"a status that is not done", finished(nil), "", true},
		{"no conductor", nil, "active", false},
		{"initiative done: the Merge landed", finished(nil), "done", false},
		{"still driving", finished(func(c *waveobj.EffortConductor) { c.Finished = false }), "active", false},
		{"landing main", finished(func(c *waveobj.EffortConductor) { c.Landing = LandingMain }), "active", false},
		{"no landing answer", finished(func(c *waveobj.EffortConductor) { c.Landing = "" }), "active", false},
		{"the branch is gone from the record", finished(func(c *waveobj.EffortConductor) { c.Branch = "" }), "active", false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := Reviewing(tc.c, tc.status); got != tc.want {
				t.Fatalf("Reviewing = %v, want %v", got, tc.want)
			}
		})
	}
}

func TestActionConstants(t *testing.T) {
	// the words `wsh effort conductor` takes and the RPC carries
	for want, got := range map[string]string{"pause": ActPause, "resume": ActResume, "keep-going": ActKeepGoing, "stop": ActStop, "ack": ActAck} {
		if got != want {
			t.Fatalf("action constant = %q, want %q", got, want)
		}
	}
}

func TestChunkTotal(t *testing.T) {
	later := waveobj.EffortChunk{Label: "later", Status: "pending", Later: true}
	cases := []struct {
		name   string
		chunks []waveobj.EffortChunk
		want   []string
	}{
		{"none", nil, nil},
		{"every open status counts", []waveobj.EffortChunk{chunk("a", "pending", ""), chunk("b", "active", ""), chunk("c", "done", ""),
			chunk("d", "deferred", ""), chunk("e", "blocked", "")}, []string{"a", "b", "c", "d", "e"}},
		{"skipped is left out", []waveobj.EffortChunk{chunk("a", "pending", ""), chunk("b", "skipped", "")}, []string{"a"}},
		{"proposed is left out", []waveobj.EffortChunk{chunk("a", "proposed", ""), chunk("b", "done", "")}, []string{"b"}},
		{"saved for later is left out", []waveobj.EffortChunk{later, chunk("b", "pending", "")}, []string{"b"}},
		{"a done chunk saved for later is left out too", []waveobj.EffortChunk{{Label: "x", Status: "done", Later: true}, chunk("b", "pending", "")}, []string{"b"}},
		{"plan order is kept", []waveobj.EffortChunk{chunk("z", "pending", ""), chunk("m", "done", ""), chunk("a", "active", "")}, []string{"z", "m", "a"}},
		{"nothing left", []waveobj.EffortChunk{chunk("a", "skipped", ""), chunk("b", "proposed", ""), later}, nil},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := ChunkTotal(tc.chunks); !slices.Equal(got, tc.want) {
				t.Fatalf("ChunkTotal = %v, want %v", got, tc.want)
			}
		})
	}
}

func TestAdded(t *testing.T) {
	chunks := []waveobj.EffortChunk{chunk("a", "done", ""), chunk("b", "pending", ""), chunk("c", "pending", ""), chunk("d", "skipped", ""), chunk("e", "proposed", "")}
	cases := []struct {
		name string
		c    *waveobj.EffortConductor
		want []string
	}{
		{"no conductor", nil, nil},
		{"a hand-off before Planned was kept", &waveobj.EffortConductor{HandoffTs: 9, Baseline: 2}, nil},
		{"nothing added", &waveobj.EffortConductor{Planned: []string{"a", "b", "c"}}, nil},
		{"the labels counted and not planned", &waveobj.EffortConductor{Planned: []string{"a"}}, []string{"b", "c"}},
		{"a skipped or proposed chunk is never added", &waveobj.EffortConductor{Planned: []string{"a", "b"}}, []string{"c"}},
		{"a planned label that is gone is no matter", &waveobj.EffortConductor{Planned: []string{"a", "gone"}}, []string{"b", "c"}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := Added(tc.c, chunks); !slices.Equal(got, tc.want) {
				t.Fatalf("Added = %v, want %v", got, tc.want)
			}
		})
	}
}

func TestFirstLine(t *testing.T) {
	long := strings.Repeat("é", 250)
	cases := []struct {
		name   string
		report string
		want   string
	}{
		{"empty", "", ""},
		{"only blank lines", "\n  \n\t\n", ""},
		{"one line", "Shipped the shaper.", "Shipped the shaper."},
		{"the first non-empty line, trimmed", "\n\n  Report  \nsecond line\n", "Report"},
		{"a heading without its marker", "\n# Shaper: final report\n\nShipped.", "Shaper: final report"},
		{"a deeper heading too", "### What landed\n", "What landed"},
		{"a # that is no heading stays", "#12 is closed", "#12 is closed"},
		{"windows line ends", "first\r\nsecond\r\n", "first"},
		{"cut at 200 runes, not bytes", long, strings.Repeat("é", 200)},
		{"exactly 200 runes stays whole", strings.Repeat("x", 200), strings.Repeat("x", 200)},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := FirstLine(tc.report); got != tc.want {
				t.Fatalf("FirstLine = %q, want %q", got, tc.want)
			}
		})
	}
}

func TestIsConductorTab(t *testing.T) {
	cases := []struct {
		name    string
		meta    waveobj.MetaMapType
		wantOID string
		wantOK  bool
	}{
		{"a conductor", waveobj.MetaMapType{"session:conductor": true, "session:effort": "effort:abc-123"}, "abc-123", true},
		{"the oid already bare", waveobj.MetaMapType{"session:conductor": true, "session:effort": "abc-123"}, "abc-123", true},
		{"flag without an initiative", waveobj.MetaMapType{"session:conductor": true}, "", true},
		{"flag false", waveobj.MetaMapType{"session:conductor": false, "session:effort": "effort:abc-123"}, "", false},
		{"an ordinary agent on an initiative", waveobj.MetaMapType{"session:effort": "effort:abc-123"}, "", false},
		{"flag is not a bool", waveobj.MetaMapType{"session:conductor": "true", "session:effort": "effort:abc-123"}, "", false},
		{"no meta", nil, "", false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			oid, ok := IsConductorTab(tc.meta)
			if oid != tc.wantOID || ok != tc.wantOK {
				t.Fatalf("IsConductorTab = (%q, %v), want (%q, %v)", oid, ok, tc.wantOID, tc.wantOK)
			}
		})
	}
}

func TestLineBuilders(t *testing.T) {
	cases := []struct {
		name string
		got  string
		want string
	}{
		{"unblocked", ChunkUnblocked("Phase 2"), "initiative: chunk unblocked: Phase 2"},
		{"due", ChunkDue("Re-measure RAM"), "initiative: chunk due: Re-measure RAM"},
		{"restarted", Restarted(), "initiative: restarted"},
		{"ask with options", AskFromWorker("1a2b3c4d5e6f", "Which db?", []string{"sqlite", "postgres"}),
			`initiative: ask from worker 1a2b3c4d: Which db? (0) sqlite, 1) postgres). Answer: wsh agents answer 1a2b3c4d '[{"selectedindexes":[0]}]'`},
		{"ask with one option", AskFromWorker("1a2b3c4d", "Go on?", []string{"yes"}),
			`initiative: ask from worker 1a2b3c4d: Go on? (0) yes). Answer: wsh agents answer 1a2b3c4d '[{"selectedindexes":[0]}]'`},
		{"ask without options", AskFromWorker("1a2b3c4d", "What name?", nil),
			`initiative: ask from worker 1a2b3c4d: What name? Answer: wsh agents answer 1a2b3c4d '[{"text":"..."}]'`},
		{"ask on a short tab id", AskFromWorker("ab", "Q?", nil),
			`initiative: ask from worker ab: Q? Answer: wsh agents answer ab '[{"text":"..."}]'`},
		{"ask stays one line", AskFromWorker("1a2b3c4d", "Which\ndb?\n\n  Be brief.", []string{"sql\nite", "post  gres"}),
			`initiative: ask from worker 1a2b3c4d: Which db? Be brief. (0) sql ite, 1) post gres). Answer: wsh agents answer 1a2b3c4d '[{"selectedindexes":[0]}]'`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if tc.got != tc.want {
				t.Fatalf("got  %q\nwant %q", tc.got, tc.want)
			}
		})
	}
}

func TestLinesStartWithThePrefix(t *testing.T) {
	for _, line := range []string{ChunkUnblocked("a"), ChunkDue("a"), Restarted(), AskFromWorker("t", "q", nil),
		Resumed(), CheckInKeepGoing(), CheckInStop(), UsageLimitReset()} {
		if len(line) <= len(LinePrefix) || line[:len(LinePrefix)] != LinePrefix {
			t.Fatalf("%q does not start with %q", line, LinePrefix)
		}
	}
}

func TestJoin(t *testing.T) {
	cases := []struct {
		name  string
		lines []string
		want  string
	}{
		{"none", nil, ""},
		{"one", []string{"initiative: a"}, "initiative: a"},
		{"many", []string{"initiative: a", "initiative: b", "initiative: c"}, "initiative: a\ninitiative: b\ninitiative: c"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := Join(tc.lines); got != tc.want {
				t.Fatalf("Join = %q, want %q", got, tc.want)
			}
		})
	}
}
