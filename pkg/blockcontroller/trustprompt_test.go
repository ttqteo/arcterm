// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package blockcontroller

import (
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/baseds"
)

// the trust prompt's first render as Claude Code 2.1.325 wrote it (2026-11-17, a restored agent's stored output): words
// apart by cursor-forwards, rows placed by cursor moves, a link in OSC 8, the probe inside it. The permission list is
// left out.
var trustRender = strings.Join([]string{
	"\x1b[?25l\x1b[?2004h\x1b[38;2;255;193;7m\r\n" + strings.Repeat("─", 120),
	"\x1b[3;2H\x1b[1mAccessing\x1b[1Cworkspace:\x1b[m\x1b[1m\x1b[5;2Hd:\\projects\\mit\\lab-report\x1b[22m",
	"\x1b[7;2HQuick\x1b[1Csafety\x1b[1Ccheck:\x1b[1CIs\x1b[1Cthis\x1b[1Ca\x1b[1Cproject\x1b[1Cyou\x1b[1Ccreated?",
	"\x1b[22;2H\x1b]8;;https://code.claude.com/docs/en/security\x1b\\Security guide\x1b]8;;\x1b\\",
	"\x1b[28;2HEnter\x1b[1Cto\x1b[1Cconfirm\x1b]7501;?\x07\x1b[m",
	"\x1b[25;2H \x1b[1CNo, exit\x1b[38;2;177;185;249m\x1b[26;2H❯\x1b[1CYes, I trust this folder\x1b[m",
}, "")

// the same prompt as Claude Code 2.1.358 writes it (2027-01-01, a resumed agent's stored output): another title, and
// words placed by column (CSI n G) where 2.1.325 moved the cursor forward
var trustRender358 = strings.Join([]string{
	"\x1b[?25l\x1b[?2004h\x1b[?2031h\x1b[?1004h\r\r\n\x1b[38;2;255;193;7m" + strings.Repeat("─", 80) + "\x1b[39m\r\r\n",
	"\x1b[2G\x1b[38;2;255;193;7m\x1b[1mTrust\x1b[8Gthis\x1b[13Gfolder?\x1b[22m\x1b[39m\r\r\n\r\r\n",
	"\x1b[2G\x1b[1m/Users/x/lab-report\x1b[22m\r\r\n\r\r\n",
	"\x1b[2GFiles\x1b[8Ghere\x1b[13Gcan\x1b[17Grun\x1b[21Gcode\x1b[26Gwithout\x1b[34Gasking.\r\r\n",
	"\x1b[2G\x1b]8;id=tq3bj3;https://code.claude.com/docs/en/permissions\x07Learn more\x1b]8;;\x07\r\r\n\r\r\n",
	"\x1b[2G\x1b[38;2;177;185;249m❯\x1b[4GNo,\x1b[8Gexit\x1b[39m\r\r\n\x1b[4GYes,\x1b[9GI\x1b[11Gtrust\x1b[17Gthis\x1b[22Gfolder\r\r\n\r\r\n",
	"\x1b[2Genter\x1b[8Gto\x1b[11Gconfirm\x1b[19G·\x1b[21Gesc\x1b[25Gto\x1b[28Gcancel\r\r\n\x1b[1C\x1b[4A\x1b[>0q\x1b[?u\x1b]7501;?\x07\x1b[c",
}, "")

// what 2.1.358 reports once its probe is answered, the prompt still up: msg is "trust this folder"
const trustReport358 = "\x1b]7501;state=blocked:app=claude-code:kind=permission:msg=dHJ1c3QgdGhpcyBmb2xkZXI=\x07"

func TestTrustScanFindsThePromptThroughItsEscapes(t *testing.T) {
	var s trustScan
	if !s.Feed([]byte(trustRender)) {
		t.Fatalf("the prompt was not found; text read: %q", s.text)
	}
}

func TestTrustScanFindsThePromptPlacedByColumn(t *testing.T) {
	var s trustScan
	if !s.Feed([]byte(trustRender358)) {
		t.Fatalf("2.1.358's prompt was not found; text read: %q", s.text)
	}
}

func TestTrustScanReadsAPromptSplitAcrossChunks(t *testing.T) {
	var s trustScan
	b := []byte(trustRender)
	found := false
	// three bytes at a time cut escape sequences and the ❯ apart
	for i := 0; i < len(b); i += 3 {
		found = s.Feed(b[i:min(i+3, len(b))]) || found
	}
	if !found {
		t.Fatalf("the prompt split across chunks was not found; text read: %q", s.text)
	}
}

func TestTrustScanNeedsBothMarkers(t *testing.T) {
	var s trustScan
	if s.Feed([]byte("a reply that quotes \x1b[1mYes, I trust this folder\x1b[m and nothing else")) {
		t.Fatal("one marker alone read as the prompt")
	}
	var far trustScan
	far.Feed([]byte("Quick safety check"))
	far.Feed([]byte(strings.Repeat("x", trustWindow+10)))
	if far.Feed([]byte("Yes, I trust this folder")) {
		t.Fatal("markers a window apart read as the prompt")
	}
}

func newTrustWorld() *progWorld {
	pw := newProgWorld()
	pw.w.trust = &trustScan{}
	pw.w.startMs = pw.clock.UnixMilli()
	return pw
}

func TestProgWatchReadsTheTrustPromptAsking(t *testing.T) {
	pw := newTrustWorld()
	// the restored agent's last state, from before this process started
	pw.latest = baseds.AgentStatusData{State: baseds.AgentState_Working, Agent: "claude", Ts: pw.w.startMs - 60_000}
	pw.w.output([]byte(trustRender))
	if len(pw.published) != 1 || pw.published[0] != "asking/claude" {
		t.Fatalf("published %v, want the agent asking", pw.published)
	}
	// it asks once: a redraw of the prompt says nothing new
	pw.w.output([]byte(trustRender))
	if len(pw.published) != 1 {
		t.Fatalf("published %v, want one asking", pw.published)
	}
}

func TestProgWatchLeavesTheMarkersAloneOnceAHookReported(t *testing.T) {
	pw := newTrustWorld()
	// SessionStart reported after the process started: Claude Code is past its prompt, and the words are in a
	// conversation it shows
	pw.latest = baseds.AgentStatusData{State: baseds.AgentState_Idle, Agent: "claude", Ts: pw.w.startMs + 2_000}
	pw.w.output([]byte(trustRender))
	if len(pw.published) != 0 {
		t.Fatalf("published %v after a hook reported", pw.published)
	}
}

func TestProgWatchStopsLookingForTheTrustPromptOnAReport(t *testing.T) {
	pw := newTrustWorld()
	pw.latest = baseds.AgentStatusData{State: baseds.AgentState_Working, Agent: "claude", Ts: pw.w.startMs - 60_000}
	pw.w.output([]byte("\x1b]7501;state=idle:app=claude-code\x1b\\"))
	pw.w.output([]byte(trustRender))
	if len(pw.published) != 0 {
		t.Fatalf("published %v after the program reported its state", pw.published)
	}
}

// a resumed agent in a folder not trusted yet has no status at all: it had no row to ask on for the eight minutes its
// prompt waited (2027-01-01)
func TestProgWatchReadsANewAgentsTrustPromptAsking(t *testing.T) {
	pw := newTrustWorld()
	pw.w.output([]byte(trustRender358))
	if len(pw.published) != 1 || pw.published[0] != "asking/claude" {
		t.Fatalf("published %v, want the agent asking", pw.published)
	}
}

// Claude Code names the prompt in its own report, whatever words its screen uses
func TestProgWatchTakesTheReportedTrustPrompt(t *testing.T) {
	pw := newTrustWorld()
	pw.w.output([]byte("a prompt in words no marker knows"))
	pw.w.output([]byte(trustReport358))
	if len(pw.published) != 1 || pw.published[0] != "asking/claude" {
		t.Fatalf("published %v, want the agent asking", pw.published)
	}
}

func TestProgWatchLeavesAnotherReportedBlockToTheFallback(t *testing.T) {
	pw := newTrustWorld()
	// a plain terminal's program that waits on a permission of its own never becomes an agent
	pw.w.output([]byte("\x1b]7501;state=blocked:app=other:kind=permission:msg=cnVuIGl0\x07"))
	pw.fire()
	if len(pw.published) != 0 {
		t.Fatalf("published %v for a block that is no trust prompt", pw.published)
	}
}
