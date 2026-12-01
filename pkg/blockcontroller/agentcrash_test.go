// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package blockcontroller

import (
	"maps"
	"slices"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

func crashMeta(more waveobj.MetaMapType) waveobj.MetaMapType {
	m := waveobj.MetaMapType{
		waveobj.MetaKey_Controller:          BlockController_Cmd,
		waveobj.MetaKey_Cmd:                 "claude",
		waveobj.MetaKey_CmdArgs:             []any{"--model", "opus", "fix the bug"},
		"agent:baseargs":                    []any{"--model", "opus"},
		waveobj.MetaKey_AgentTranscriptPath: `C:\Users\me\.claude\projects\p\5eeb3482-d3db.jsonl`,
		waveobj.MetaKey_AgentSleepFreed:     int64(9),
		waveobj.MetaKey_AgentWakeFailed:     "old reason",
		waveobj.MetaKey_AgentSleepAsking:    true,
	}
	maps.Copy(m, more)
	return m
}

// an agent whose process crashed (the machine ran out of memory, 2026-12-01 14:19) stays, asleep on its session, instead
// of its tab being deleted with the work it was doing
func TestCrashSleepMarks(t *testing.T) {
	now := time.UnixMilli(1_796_109_597_000)
	marks, ok := crashSleepMarks(crashMeta(nil), 3221226505, true, now)
	if !ok {
		t.Fatal("a crashed claude agent with a transcript sleeps")
	}
	args, _ := marks[waveobj.MetaKey_CmdArgs].([]string)
	if want := []string{"--resume", "5eeb3482-d3db", "--model", "opus"}; !slices.Equal(args, want) {
		t.Errorf("args = %v, want %v", args, want)
	}
	if got := marks[waveobj.MetaKey_AgentSleeping]; got != now.UnixMilli() {
		t.Errorf("sleeping = %v, want %d", got, now.UnixMilli())
	}
	if got := marks[MetaKey_AgentCrashed]; got != 3221226505 {
		t.Errorf("crashed = %v, want the exit code", got)
	}
	if got := marks[MetaKey_AgentCrashedInTurn]; got != true {
		t.Errorf("crashed in turn = %v, want true", got)
	}
	// marks of an earlier sleep do not ride into this one
	for _, k := range []string{waveobj.MetaKey_AgentSleepFreed, waveobj.MetaKey_AgentWakeFailed, waveobj.MetaKey_AgentSleepAsking} {
		if v, has := marks[k]; !has || v != nil {
			t.Errorf("%s = %v (present %v), want deleted", k, v, has)
		}
	}

	idle, ok := crashSleepMarks(crashMeta(nil), 1, false, now)
	if !ok {
		t.Fatal("an idle agent that crashed sleeps too")
	}
	if v, has := idle[MetaKey_AgentCrashedInTurn]; !has || v != nil {
		t.Errorf("crashed in turn of an idle crash = %v (present %v), want deleted", v, has)
	}
}

func TestCrashSleepMarksSession(t *testing.T) {
	now := time.Now()
	// no transcript yet: the session the block's args already resume
	m := crashMeta(waveobj.MetaMapType{
		waveobj.MetaKey_AgentTranscriptPath: nil,
		waveobj.MetaKey_CmdArgs:             []any{"--resume", "abc", "--model", "opus"},
	})
	marks, ok := crashSleepMarks(m, 1, false, now)
	if !ok {
		t.Fatal("args that resume a session are enough")
	}
	if args, _ := marks[waveobj.MetaKey_CmdArgs].([]string); !slices.Equal(args, []string{"--resume", "abc", "--model", "opus"}) {
		t.Errorf("args = %v", args)
	}
	// pi resumes by the transcript path whole
	pi := crashMeta(waveobj.MetaMapType{waveobj.MetaKey_Cmd: "pi", waveobj.MetaKey_AgentTranscriptPath: "/s/pi.jsonl"})
	marks, ok = crashSleepMarks(pi, 1, false, now)
	if !ok {
		t.Fatal("pi sleeps")
	}
	if args, _ := marks[waveobj.MetaKey_CmdArgs].([]string); len(args) < 2 || args[0] != "--session" || args[1] != "/s/pi.jsonl" {
		t.Errorf("pi args = %v", args)
	}
}

func TestCrashSleepMarksRefusals(t *testing.T) {
	now := time.Now()
	tests := []struct {
		name     string
		meta     waveobj.MetaMapType
		exitCode int
	}{
		{"a clean exit closes as before (/exit)", crashMeta(nil), 0},
		{"no session to resume", crashMeta(waveobj.MetaMapType{waveobj.MetaKey_AgentTranscriptPath: nil}), 1},
		{"codex cannot resume a conversation", crashMeta(waveobj.MetaMapType{waveobj.MetaKey_Cmd: "codex"}), 1},
		{"a run's worker is its run's", crashMeta(waveobj.MetaMapType{"agent:runid": "r1"}), 1},
		// a number in the store's meta is a float64, as JSON reads it
		{"already asleep", crashMeta(waveobj.MetaMapType{waveobj.MetaKey_AgentSleeping: float64(5)}), 1},
		{"a plain terminal", crashMeta(waveobj.MetaMapType{waveobj.MetaKey_Controller: BlockController_Shell}), 1},
	}
	for _, tc := range tests {
		if marks, ok := crashSleepMarks(tc.meta, tc.exitCode, true, now); ok {
			t.Errorf("%s: slept with %v", tc.name, marks)
		}
	}
}
