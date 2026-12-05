// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package conductor

import (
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
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := Phase(tc.c); got != tc.want {
				t.Fatalf("Phase = %q, want %q", got, tc.want)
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
	for _, line := range []string{ChunkUnblocked("a"), ChunkDue("a"), Restarted(), AskFromWorker("t", "q", nil)} {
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
