package main

import (
	"fmt"
	"strings"
	"time"
)

// startupStepFloor is the shortest step the startup line names; the rest are summed into one figure.
const startupStepFloor = 5 * time.Millisecond

// startupSteps times wavesrv's startup up to WAVESRV-ESTART. The frontend waits on that line before its first render,
// so every step before it delays the first frame too. A mark names the work done since the previous mark.
type startupSteps struct {
	now   func() time.Time
	start time.Time
	last  time.Time
	steps []startupStep
}

type startupStep struct {
	name string
	d    time.Duration
}

func newStartupSteps(now func() time.Time) *startupSteps {
	t := now()
	return &startupSteps{now: now, start: t, last: t}
}

// mark closes the step that ran since the previous mark under name.
func (s *startupSteps) mark(name string) {
	t := s.now()
	s.steps = append(s.steps, startupStep{name, t.Sub(s.last)})
	s.last = t
}

// line is the "startup:" log line: the time from main to the last mark, then the steps at or over the floor in the
// order they ran, then how much the shorter steps add up to.
func (s *startupSteps) line() string {
	return s.format("startup: %d ms from main to listening")
}

// format is line under another head, whose %d is the ms from the start to the last mark.
func (s *startupSteps) format(head string) string {
	var named []string
	var short time.Duration
	var nshort int
	for _, st := range s.steps {
		if st.d < startupStepFloor {
			short += st.d
			nshort++
			continue
		}
		named = append(named, fmt.Sprintf("%s=%d", st.name, st.d.Milliseconds()))
	}
	out := fmt.Sprintf(head, s.last.Sub(s.start).Milliseconds())
	if len(named) > 0 {
		out += "; " + strings.Join(named, " ")
	}
	if nshort > 0 {
		out += fmt.Sprintf(" (%d shorter steps, %d ms)", nshort, short.Milliseconds())
	}
	return out
}
