// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package blockcontroller

import (
	"bytes"
	"strconv"

	"github.com/wavetermdev/waveterm/pkg/progstatus"
)

// Claude Code asks whether to trust a folder before it loads any hook or reports any OSC 7501 state, so an agent that
// meets the prompt (a restore relaunched it in a folder named with another drive-letter case, 2026-11-17) kept its last
// state, working, while it waited on the person. trustScan finds the prompt in the process's output itself.
//
// Claude Code draws the prompt with escape codes between its words ("Quick\x1b[1Csafety", or by column since 2.1.358:
// "Trust\x1b[8Gthis"), so the scan reads the output as text: a cursor-forward is the spaces it skips, a move to a
// column one space, a cursor move to another row a line break, every other escape sequence nothing. The prompt's Yes and
// one of its headings must show inside one window of that text; the prompt draws them a few rows apart, in one render.
//
// Claude Code 2.1.358 also names the prompt in its OSC 7501 report (trustReport), which outlives its wording.
var (
	trustYes = []byte("Yes, I trust this folder")
	// the heading of 2.1.358, and the text of 2.1.325
	trustHeadings = [][]byte{[]byte("Trust this folder?"), []byte("Quick safety check")}
)

// trustReportMsg is the message Claude Code's blocked report gives for the trust prompt
const trustReportMsg = "trust this folder"

// trustReport is whether a program's report says it waits on Claude Code's folder trust prompt.
func trustReport(r progstatus.Report) bool {
	return r.State == "blocked" && r.Kind == "permission" && r.App == "claude-code" && r.Msg == trustReportMsg
}

// how much of the newest text the scan keeps: the prompt's whole first render, which is about 2 KB
const trustWindow = 8 * 1024

type escState int

const (
	escNone   escState = iota
	escStart           // after ESC
	escCSI             // inside ESC [ … final
	escOSC             // inside ESC ] … BEL or ESC \
	escOSCEsc          // an ESC inside an OSC, which a \ ends
)

type trustScan struct {
	state  escState
	params []byte
	text   []byte
}

// Feed reads one chunk of output and reports whether the text read so far shows the trust prompt.
func (s *trustScan) Feed(chunk []byte) bool {
	for _, b := range chunk {
		s.step(b)
	}
	if len(s.text) > trustWindow {
		s.text = append(s.text[:0], s.text[len(s.text)-trustWindow:]...)
	}
	if !bytes.Contains(s.text, trustYes) {
		return false
	}
	for _, h := range trustHeadings {
		if bytes.Contains(s.text, h) {
			return true
		}
	}
	return false
}

func (s *trustScan) step(b byte) {
	switch s.state {
	case escStart:
		switch b {
		case '[':
			s.state, s.params = escCSI, s.params[:0]
		case ']':
			s.state = escOSC
		default:
			s.state = escNone
		}
	case escCSI:
		// a CSI ends on its final byte, 0x40 to 0x7e
		if b < 0x40 || b > 0x7e {
			s.params = append(s.params, b)
			return
		}
		s.state = escNone
		switch b {
		case 'C':
			n, err := strconv.Atoi(string(s.params))
			if err != nil || n < 1 {
				n = 1
			}
			s.text = append(s.text, bytes.Repeat([]byte{' '}, min(n, 256))...)
		case 'G':
			s.text = append(s.text, ' ')
		case 'H', 'f', 'd', 'E', 'F':
			s.text = append(s.text, '\n')
		}
	case escOSC:
		switch b {
		case 0x07:
			s.state = escNone
		case 0x1b:
			s.state = escOSCEsc
		}
	case escOSCEsc:
		if b == '\\' {
			s.state = escNone
		} else {
			s.state = escOSC
		}
	default:
		switch {
		case b == 0x1b:
			s.state = escStart
		case b == '\n' || b == '\r':
			s.text = append(s.text, '\n')
		case b >= 0x20 || b == '\t':
			s.text = append(s.text, b)
		}
	}
}
