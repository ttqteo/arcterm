// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/wavetermdev/waveterm/pkg/conductor"
	"github.com/wavetermdev/waveterm/pkg/effortstore"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// The terminals a brake or a finish is called from: the conductor's own, a worker it started, a worker's worker, and
// an ordinary agent's. Block ids are UUIDs, as an oref needs.
const (
	actCondBlock   = "a0000000-0000-4000-8000-00000000c001"
	actWorkerBlock = "a0000000-0000-4000-8000-00000000c002"
	actDeepBlock   = "a0000000-0000-4000-8000-00000000c003"
	actPlainBlock  = "a0000000-0000-4000-8000-00000000c004"

	actCondTab = "tab-cond"
)

// actWorld is an initiative holding a conductor record, with the tabs the calls come from scripted: the block each
// source names, the tab that block sits in, and the tab's parent.
type actWorld struct {
	t   *testing.T
	oid string
}

func newActWorld(t *testing.T, c *waveobj.EffortConductor) *actWorld {
	t.Helper()
	w := &actWorld{t: t, oid: conductorTestEffort(t, c)}
	tabs := newTabWorld(t)
	tabs.conductor(actCondTab, w.oid)
	tabs.worker("tab-worker", actCondTab)
	tabs.worker("tab-deep", "tab-worker")
	tabs.metas["tab-plain"] = waveobj.MetaMapType{}
	blocks := map[string]string{
		actCondBlock: actCondTab, actWorkerBlock: "tab-worker", actDeepBlock: "tab-deep", actPlainBlock: "tab-plain",
	}
	swap(t, &conductorBlockTab, func(_ context.Context, blockId string) (string, error) {
		tab, ok := blocks[blockId]
		if !ok {
			return "", errors.New("no such block")
		}
		return tab, nil
	})
	return w
}

// act calls the brake from source ("" is the app, else a block id).
func (w *actWorld) act(action, source string) error {
	w.t.Helper()
	data := wshrpc.CommandEffortConductorActData{EffortOID: w.oid, Action: action}
	if source != "" {
		data.SourceBlock = "block:" + source
	}
	return (&WshServer{}).EffortConductorActCommand(context.Background(), data)
}

func (w *actWorld) finish(report, source string) error {
	w.t.Helper()
	data := wshrpc.CommandEffortFinishData{EffortOID: w.oid, Report: report}
	if source != "" {
		data.SourceBlock = "block:" + source
	}
	return (&WshServer{}).EffortFinishCommand(context.Background(), data)
}

func (w *actWorld) effort() *waveobj.Effort {
	w.t.Helper()
	e, err := effortstore.Get(context.Background(), w.oid)
	if err != nil {
		w.t.Fatal(err)
	}
	if e.Conductor == nil {
		w.t.Fatal("the conductor record is gone")
	}
	return e
}

func wantRefusal(t *testing.T, err error, prefix string) {
	t.Helper()
	if err == nil || !strings.HasPrefix(err.Error(), prefix) {
		t.Fatalf("err = %v, want a refusal starting %q", err, prefix)
	}
}

func driving() *waveobj.EffortConductor {
	return &waveobj.EffortConductor{Tab: actCondTab, HandoffTs: 1700000000000, Landing: "main", Baseline: 2}
}

func TestEffortConductorActPauseStampsTheRecordAndOwesNoLine(t *testing.T) {
	w := newActWorld(t, driving())
	if err := w.act(conductor.ActPause, ""); err != nil {
		t.Fatal(err)
	}
	c := w.effort().Conductor
	if c.PausedTs == 0 {
		t.Fatal("PausedTs was not set")
	}
	if len(c.Pending) != 0 {
		t.Fatalf("a pause owes the conductor no line (the refusal tells it), got %q", c.Pending)
	}
}

// the brake is lifted and the line that wakes the idle conductor are one write: no state has one without the other
func TestEffortConductorActResumeWritesTheBrakeAndItsLineTogether(t *testing.T) {
	c := driving()
	c.PausedTs = 1700000001000
	w := newActWorld(t, c)
	before := w.effort().Version
	if err := w.act(conductor.ActResume, ""); err != nil {
		t.Fatal(err)
	}
	e := w.effort()
	if e.Conductor.PausedTs != 0 {
		t.Errorf("PausedTs = %d, want 0", e.Conductor.PausedTs)
	}
	if want := []string{conductor.Resumed()}; !slices.Equal(e.Conductor.Pending, want) {
		t.Errorf("Pending = %q, want %q", e.Conductor.Pending, want)
	}
	if e.Version != before+1 {
		t.Errorf("Version = %d, want %d: the act and its line are one update", e.Version, before+1)
	}
}

func TestEffortConductorActKeepGoingResetsTheBaselineAndOwesItsLine(t *testing.T) {
	c := driving()
	c.CheckIn = true
	w := newActWorld(t, c)
	// the initiative grew to four counted chunks (and a skipped one that does not count)
	if err := effortstore.Update(context.Background(), w.oid, func(e *waveobj.Effort) error {
		e.Chunks = []waveobj.EffortChunk{
			{Label: "a", Status: "done"}, {Label: "b", Status: "pending"}, {Label: "c", Status: "pending"},
			{Label: "d", Status: "pending"}, {Label: "x", Status: "skipped"},
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if err := w.act(conductor.ActKeepGoing, ""); err != nil {
		t.Fatal(err)
	}
	got := w.effort().Conductor
	if got.CheckIn || got.Baseline != 4 || !slices.Equal(got.Planned, []string{"a", "b", "c", "d"}) {
		t.Errorf("record after keep going = CheckIn %v Baseline %d Planned %q, want cleared, 4, a-d", got.CheckIn, got.Baseline, got.Planned)
	}
	if want := []string{conductor.CheckInKeepGoing()}; !slices.Equal(got.Pending, want) {
		t.Errorf("Pending = %q, want %q", got.Pending, want)
	}
}

func TestEffortConductorActStopMarksTheRecordAndOwesItsLine(t *testing.T) {
	c := driving()
	c.CheckIn = true
	w := newActWorld(t, c)
	if err := w.act(conductor.ActStop, ""); err != nil {
		t.Fatal(err)
	}
	got := w.effort().Conductor
	if got.CheckIn || !got.Stopped {
		t.Errorf("record after stop = CheckIn %v Stopped %v, want cleared and set", got.CheckIn, got.Stopped)
	}
	if want := []string{conductor.CheckInStop()}; !slices.Equal(got.Pending, want) {
		t.Errorf("Pending = %q, want %q", got.Pending, want)
	}
}

// a line already owed is not owed twice
func TestEffortConductorActDoesNotQueueALineTwice(t *testing.T) {
	c := driving()
	c.PausedTs = 1700000001000
	c.Pending = []string{conductor.Resumed()}
	w := newActWorld(t, c)
	if err := w.act(conductor.ActResume, ""); err != nil {
		t.Fatal(err)
	}
	if got := w.effort().Conductor.Pending; len(got) != 1 {
		t.Fatalf("Pending = %q, want the one line", got)
	}
}

// the line goes after what is already owed, in order
func TestEffortConductorActKeepsTheLinesAlreadyOwed(t *testing.T) {
	c := driving()
	c.PausedTs = 1700000001000
	c.Pending = []string{"initiative: chunk unblocked: a"}
	w := newActWorld(t, c)
	if err := w.act(conductor.ActResume, ""); err != nil {
		t.Fatal(err)
	}
	if want := []string{"initiative: chunk unblocked: a", conductor.Resumed()}; !slices.Equal(w.effort().Conductor.Pending, want) {
		t.Fatalf("Pending = %q, want %q", w.effort().Conductor.Pending, want)
	}
}

func finishedMain() *waveobj.EffortConductor {
	c := driving()
	c.Finished, c.Report = true, "all chunks landed"
	return c
}

// Acknowledge closes the initiative through the setStatus op, so the status note and the effort-status event are
// written as for any status change
func TestEffortConductorActAckSetsTheInitiativeDoneWithItsEvent(t *testing.T) {
	w := newActWorld(t, finishedMain())
	if err := w.act(conductor.ActAck, ""); err != nil {
		t.Fatal(err)
	}
	e := w.effort()
	if e.Status != "done" {
		t.Fatalf("Status = %q, want done", e.Status)
	}
	var statusEvents []string
	for _, ev := range e.Events {
		if ev.Kind == "effort-status" {
			statusEvents = append(statusEvents, ev.Text)
		}
	}
	if !slices.Equal(statusEvents, []string{"done"}) {
		t.Errorf("effort-status events = %q, want [done]", statusEvents)
	}
	if n := len(e.Notes); n == 0 || !strings.HasPrefix(e.Notes[n-1].Text, "effort done") {
		t.Errorf("notes = %+v, want the status note %q last", e.Notes, "effort done")
	}
	if !e.Conductor.Finished || e.Conductor.Report != "all chunks landed" {
		t.Errorf("Acknowledge changed what the conductor finished with: %+v", e.Conductor)
	}
	if len(e.Conductor.Pending) != 0 {
		t.Errorf("an acknowledgement owes the conductor no line, got %q", e.Conductor.Pending)
	}
}

// a second Acknowledge succeeds and changes nothing: no second note, no second event
func TestEffortConductorActAckTwiceWritesTheStatusOnce(t *testing.T) {
	w := newActWorld(t, finishedMain())
	if err := w.act(conductor.ActAck, ""); err != nil {
		t.Fatal(err)
	}
	first := w.effort()
	if err := w.act(conductor.ActAck, ""); err != nil {
		t.Fatalf("a second acknowledgement: %v", err)
	}
	second := w.effort()
	if len(second.Notes) != len(first.Notes) || len(second.Events) != len(first.Events) || second.Status != "done" {
		t.Errorf("the second ack wrote again: notes %d→%d, events %d→%d, status %q",
			len(first.Notes), len(second.Notes), len(first.Events), len(second.Events), second.Status)
	}
}

// a refusal from conductor.Act leaves the record as it was, and the caller reads why
func TestEffortConductorActRefusalWritesNothing(t *testing.T) {
	cases := []struct {
		name   string
		c      *waveobj.EffortConductor
		action string
	}{
		{"resume when not paused", driving(), conductor.ActResume},
		{"keep going when not at the check-in", driving(), conductor.ActKeepGoing},
		{"stop when not at the check-in", driving(), conductor.ActStop},
		{"ack when not finished", driving(), conductor.ActAck},
		{"pause twice", func() *waveobj.EffortConductor { c := driving(); c.PausedTs = 5; return c }(), conductor.ActPause},
		{"an unknown action", driving(), "abort"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			w := newActWorld(t, tc.c)
			before := w.effort()
			wantRefusal(t, w.act(tc.action, ""), "EC-CONDUCTOR-ACT:")
			after := w.effort()
			if after.Version != before.Version || after.Conductor.PausedTs != before.Conductor.PausedTs || len(after.Conductor.Pending) != 0 || after.Status != before.Status {
				t.Errorf("a refused act changed the initiative: version %d→%d, record %+v", before.Version, after.Version, after.Conductor)
			}
		})
	}
}

func TestEffortConductorActWithNoConductorIsRefused(t *testing.T) {
	w := newActWorld(t, nil)
	err := w.act(conductor.ActPause, "")
	wantRefusal(t, err, "EC-NO-CONDUCTOR:")
	if !strings.Contains(err.Error(), "wsh effort auto") {
		t.Errorf("err = %v, want it to say how to start one", err)
	}
}

func TestEffortConductorActNamesAnInitiativeThatIsNotThere(t *testing.T) {
	newActWorld(t, driving())
	err := (&WshServer{}).EffortConductorActCommand(context.Background(), wshrpc.CommandEffortConductorActData{EffortOID: "no-such-effort", Action: conductor.ActPause})
	wantRefusal(t, err, "EC-CONDUCTOR-EFFORT:")
	err = (&WshServer{}).EffortConductorActCommand(context.Background(), wshrpc.CommandEffortConductorActData{Action: conductor.ActPause})
	wantRefusal(t, err, "EC-CONDUCTOR-EFFORT:")
}

// the brakes are the person's: the conductor, its workers and their workers cannot lift or set them
func TestEffortConductorActIsRefusedFromTheConductorAndItsWorkers(t *testing.T) {
	for name, block := range map[string]string{
		"the conductor's own tab": actCondBlock,
		"a worker it started":     actWorkerBlock,
		"a worker's worker":       actDeepBlock,
	} {
		t.Run(name, func(t *testing.T) {
			c := driving()
			c.PausedTs = 1700000001000
			w := newActWorld(t, c)
			err := w.act(conductor.ActResume, block)
			wantRefusal(t, err, "EC-CONDUCTOR-ACT: the brakes are the person's")
			if !strings.Contains(err.Error(), conductor.ActResume) {
				t.Errorf("err = %v, want it to name the action", err)
			}
			if got := w.effort().Conductor; got.PausedTs == 0 || len(got.Pending) != 0 {
				t.Errorf("the refused resume lifted the pause: %+v", got)
			}
		})
	}
}

// the person's own terminal (an agent or a shell that is no conductor's) and the app both reach the brakes
func TestEffortConductorActIsAllowedFromAnOrdinaryTerminalAndTheApp(t *testing.T) {
	for name, block := range map[string]string{"an ordinary agent's terminal": actPlainBlock, "the app (no source block)": ""} {
		t.Run(name, func(t *testing.T) {
			w := newActWorld(t, driving())
			if err := w.act(conductor.ActPause, block); err != nil {
				t.Fatal(err)
			}
			if w.effort().Conductor.PausedTs == 0 {
				t.Error("PausedTs was not set")
			}
		})
	}
}

// a caller whose tab cannot be told is refused, not let through
func TestEffortConductorActFailsClosedOnASourceItCannotPlace(t *testing.T) {
	w := newActWorld(t, driving())
	for name, source := range map[string]string{
		"a block that is gone":        "block:a0000000-0000-4000-8000-00000000dead",
		"not an oref":                 "not-an-oref",
		"a tab oref, not a block's":   "tab:" + actCondBlock,
		"a block id with no oftype":   actCondBlock,
		"an oref with a bad block id": "block:nope",
	} {
		t.Run(name, func(t *testing.T) {
			err := (&WshServer{}).EffortConductorActCommand(context.Background(),
				wshrpc.CommandEffortConductorActData{EffortOID: w.oid, Action: conductor.ActPause, SourceBlock: source})
			wantRefusal(t, err, "EC-CONDUCTOR-ACT:")
			if w.effort().Conductor.PausedTs != 0 {
				t.Error("the refused call paused the conductor")
			}
		})
	}
}

func TestEffortConductorActFailsClosedOnAStoreErrorUpTheTabs(t *testing.T) {
	w := newActWorld(t, driving())
	swap(t, &conductorTabRead, func(context.Context, string) (*waveobj.Tab, error) { return nil, errors.New("the store is down") })
	err := w.act(conductor.ActPause, actPlainBlock)
	if err == nil || !strings.Contains(err.Error(), "the store is down") || !strings.HasPrefix(err.Error(), "EC-CONDUCTOR-ACT:") {
		t.Fatalf("err = %v, want an EC-CONDUCTOR-ACT refusal naming the store's failure", err)
	}
	if w.effort().Conductor.PausedTs != 0 {
		t.Error("the call went through with the caller unplaced")
	}
}

func TestEffortFinishFromTheConductorsOwnTabKeepsTheReportAndClearsTheBrakes(t *testing.T) {
	c := driving()
	c.PausedTs, c.CheckIn, c.Stopped = 5, true, true
	w := newActWorld(t, c)
	if err := w.finish("Everything landed.\nSecond line.", actCondBlock); err != nil {
		t.Fatal(err)
	}
	got := w.effort().Conductor
	if !got.Finished || got.Report != "Everything landed.\nSecond line." {
		t.Errorf("record = Finished %v Report %q, want finished with the report", got.Finished, got.Report)
	}
	if got.PausedTs != 0 || got.CheckIn || got.Stopped {
		t.Errorf("finishing left a brake standing: %+v", got)
	}
	if e := w.effort(); e.Status == "done" {
		t.Error("finishing set the initiative done: only the person's Acknowledge does")
	}
}

func TestEffortFinishIsRefusedFromAnyOtherTerminal(t *testing.T) {
	for name, block := range map[string]string{
		"a worker the conductor started": actWorkerBlock,
		"a worker's worker":              actDeepBlock,
		"an ordinary agent's terminal":   actPlainBlock,
		"the app (no source block)":      "",
	} {
		t.Run(name, func(t *testing.T) {
			w := newActWorld(t, driving())
			wantRefusal(t, w.finish("done", block), "EC-CONDUCTOR-FINISH: only the initiative's conductor finishes it, from its own terminal")
			if w.effort().Conductor.Finished {
				t.Error("the refused finish finished the conductor")
			}
		})
	}
}

// the conductor of another initiative cannot finish this one
func TestEffortFinishIsRefusedFromAnotherInitiativesConductor(t *testing.T) {
	w := newActWorld(t, driving())
	swap(t, &conductorBlockTab, func(context.Context, string) (string, error) { return "tab-other-cond", nil })
	wantRefusal(t, w.finish("done", actCondBlock), "EC-CONDUCTOR-FINISH:")
	if w.effort().Conductor.Finished {
		t.Error("another initiative's conductor finished this one")
	}
}

// a conductor whose record names no tab yet (its start died between the claim and the tab) is nobody's terminal
func TestEffortFinishIsRefusedWhenTheRecordNamesNoTab(t *testing.T) {
	c := driving()
	c.Tab = ""
	w := newActWorld(t, c)
	wantRefusal(t, w.finish("done", ""), "EC-CONDUCTOR-FINISH:")
}

func TestEffortFinishRefusalsFromTheConductor(t *testing.T) {
	cases := []struct {
		name string
		c    *waveobj.EffortConductor
	}{
		{"before the hand-off", &waveobj.EffortConductor{Tab: actCondTab}},
		{"a second time", finishedMain()},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			w := newActWorld(t, tc.c)
			before := w.effort()
			wantRefusal(t, w.finish("again", actCondBlock), "EC-CONDUCTOR-FINISH:")
			if after := w.effort(); after.Version != before.Version || after.Conductor.Report != before.Conductor.Report {
				t.Errorf("a refused finish wrote: version %d→%d, report %q→%q", before.Version, after.Version, before.Conductor.Report, after.Conductor.Report)
			}
		})
	}
}

func TestEffortFinishWithNoConductorIsRefused(t *testing.T) {
	w := newActWorld(t, nil)
	wantRefusal(t, w.finish("done", actCondBlock), "EC-CONDUCTOR-FINISH:")
}

func TestEffortFinishNamesAnInitiativeThatIsNotThere(t *testing.T) {
	newActWorld(t, driving())
	err := (&WshServer{}).EffortFinishCommand(context.Background(), wshrpc.CommandEffortFinishData{EffortOID: "no-such-effort", Report: "x", SourceBlock: "block:" + actCondBlock})
	wantRefusal(t, err, "EC-CONDUCTOR-EFFORT:")
}

func TestEffortFinishFailsClosedOnASourceItCannotPlace(t *testing.T) {
	w := newActWorld(t, driving())
	for _, source := range []string{"not-an-oref", "tab:" + actCondBlock, "block:a0000000-0000-4000-8000-00000000dead"} {
		err := (&WshServer{}).EffortFinishCommand(context.Background(), wshrpc.CommandEffortFinishData{EffortOID: w.oid, Report: "x", SourceBlock: source})
		wantRefusal(t, err, "EC-CONDUCTOR-FINISH:")
	}
	if w.effort().Conductor.Finished {
		t.Error("a finish from an unplaced caller went through")
	}
}

// the report is kept whole up to 20 kB; a longer one is cut on a rune boundary and says so
func TestEffortFinishCutsTheReportAt20kB(t *testing.T) {
	w := newActWorld(t, driving())
	long := strings.Repeat("é", 15*1024) // 30 kB: every rune is two bytes, so a byte cut can land inside one
	if err := w.finish(long, actCondBlock); err != nil {
		t.Fatal(err)
	}
	got := w.effort().Conductor.Report
	if len(got) > 20*1024 {
		t.Errorf("report is %d bytes, want at most %d", len(got), 20*1024)
	}
	if !utf8.ValidString(got) {
		t.Error("the cut landed inside a rune")
	}
	if !strings.HasSuffix(got, "(cut at 20 kB)") {
		t.Errorf("a cut report must say so, ends %q", got[max(0, len(got)-30):])
	}
	if !strings.HasPrefix(got, "éééé") {
		t.Errorf("the cut report lost its start: %q", got[:10])
	}
}

func TestEffortFinishKeepsAReportUnderTheCapWhole(t *testing.T) {
	w := newActWorld(t, driving())
	report := strings.Repeat("x", 20*1024)
	if err := w.finish(report, actCondBlock); err != nil {
		t.Fatal(err)
	}
	if got := w.effort().Conductor.Report; got != report {
		t.Errorf("a report of exactly 20 kB was changed (%d bytes kept)", len(got))
	}
}
