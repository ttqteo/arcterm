package main

import (
	"testing"
	"time"
)

// fakeClock returns t0 first, then t0 plus each step in turn.
func fakeClock(steps ...time.Duration) func() time.Time {
	t := time.UnixMilli(1_000_000)
	i := -1
	return func() time.Time {
		if i >= 0 && i < len(steps) {
			t = t.Add(steps[i])
		}
		i++
		return t
	}
}

func TestStartupStepsLine(t *testing.T) {
	ms := time.Millisecond
	s := newStartupSteps(fakeClock(31*ms, 2*ms, 153*ms, 1*ms, 432*ms))
	for _, name := range []string{"db", "migrate", "mainserver", "configwatcher", "runs"} {
		s.mark(name)
	}
	want := "startup: 619 ms from main to listening; db=31 mainserver=153 runs=432 (2 shorter steps, 3 ms)"
	if got := s.line(); got != want {
		t.Fatalf("got  %q\nwant %q", got, want)
	}
}

func TestStartupStepsAllShort(t *testing.T) {
	s := newStartupSteps(fakeClock(time.Millisecond, 2*time.Millisecond))
	s.mark("a")
	s.mark("b")
	want := "startup: 3 ms from main to listening (2 shorter steps, 3 ms)"
	if got := s.line(); got != want {
		t.Fatalf("got  %q\nwant %q", got, want)
	}
}

func TestStartupStepsFormatUnderAnotherHead(t *testing.T) {
	ms := time.Millisecond
	s := newStartupSteps(fakeClock(214*ms, 138*ms, 3*ms))
	for _, name := range []string{"cleanupdebt", "interruptedruns", "watchdog"} {
		s.mark(name)
	}
	want := "run recovery: 355 ms, beside the startup; cleanupdebt=214 interruptedruns=138 (1 shorter steps, 3 ms)"
	if got := s.format("run recovery: %d ms, beside the startup"); got != want {
		t.Fatalf("got  %q\nwant %q", got, want)
	}
}

func TestStartupStepsNoMarks(t *testing.T) {
	s := newStartupSteps(fakeClock())
	if got, want := s.line(), "startup: 0 ms from main to listening"; got != want {
		t.Fatalf("got %q, want %q", got, want)
	}
}
