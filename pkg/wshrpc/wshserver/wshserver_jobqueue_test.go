// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/baseds"
	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/jobpeaks"
	"github.com/wavetermdev/waveterm/pkg/jobqueue"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wshutil"
)

const testGB = uint64(1) << 30

// installQueue swaps in a queue with the given slots and plenty of RAM, restoring the default when the test ends.
func installQueue(t *testing.T, slots int) *jobqueue.Queue {
	t.Helper()
	saved := jobqueue.Default
	q := jobqueue.New(jobqueue.Config{
		Slots:     func() int { return slots },
		Available: func(context.Context) (uint64, error) { return 64 * testGB, nil },
	})
	jobqueue.Default = q
	t.Cleanup(func() { jobqueue.Default = saved })
	return q
}

func openJobSlot(ctx context.Context, command string) chan wshrpc.RespOrErrorUnion[wshrpc.JobSlotUpdate] {
	return (&WshServer{}).JobSlotCommand(ctx, wshrpc.CommandJobSlotData{Command: command})
}

func nextSlotUpdate(t *testing.T, ch chan wshrpc.RespOrErrorUnion[wshrpc.JobSlotUpdate]) wshrpc.JobSlotUpdate {
	t.Helper()
	select {
	case msg, open := <-ch:
		if !open {
			t.Fatal("the stream closed before the next update")
		}
		if msg.Error != nil {
			t.Fatalf("stream error: %v", msg.Error)
		}
		return msg.Response
	case <-time.After(2 * time.Second):
		t.Fatal("no update within 2s")
	}
	return wshrpc.JobSlotUpdate{}
}

func requireRun(t *testing.T, u wshrpc.JobSlotUpdate) {
	t.Helper()
	if u.Run == nil || !*u.Run || u.Reason != "" {
		t.Fatalf("update = %+v, want run true", u)
	}
}

func requireStreamClosed(t *testing.T, ch chan wshrpc.RespOrErrorUnion[wshrpc.JobSlotUpdate]) {
	t.Helper()
	select {
	case msg, open := <-ch:
		if open {
			t.Fatalf("a further update %+v", msg)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("the stream stayed open")
	}
}

func TestJobSlotRunsALightCommandAtOnce(t *testing.T) {
	installQueue(t, 1)
	ch := openJobSlot(context.Background(), "echo hi")
	requireRun(t, nextSlotUpdate(t, ch))
	requireStreamClosed(t, ch)
}

func TestJobSlotNeverQueuesALongRunningCommand(t *testing.T) {
	q := installQueue(t, 1)
	ch := openJobSlot(context.Background(), "task dev")
	requireRun(t, nextSlotUpdate(t, ch))
	requireStreamClosed(t, ch)
	if n := len(q.Snapshot().Jobs); n != 0 {
		t.Fatalf("%d jobs queued for a dev server", n)
	}
}

func TestJobSlotQueuesBehindTheHolderAndStartsWhenItLeaves(t *testing.T) {
	q := installQueue(t, 1)
	ctx1, cancel1 := context.WithCancel(context.Background())
	defer cancel1()
	first := openJobSlot(ctx1, "task check:ts")
	requireRun(t, nextSlotUpdate(t, first))

	second := openJobSlot(context.Background(), "task check:ts")
	got := nextSlotUpdate(t, second)
	if got.Queued != 1 || got.Behind != "task check:ts" || got.For != "" || got.Run != nil {
		t.Fatalf("queued line = %+v, want position 1 behind task check:ts with no for", got)
	}
	if n := len(q.Snapshot().Jobs); n != 2 {
		t.Fatalf("%d jobs, want the holder and the waiter", n)
	}

	cancel1()
	requireRun(t, nextSlotUpdate(t, second))
}

// a fake process table for a slot handed to a pid: alive until the test ends it
func fakePids(t *testing.T) func(pid int32) {
	t.Helper()
	var mu sync.Mutex
	gone := map[int32]bool{}
	savedAlive, savedPoll := pidAlive, pidPoll
	pidAlive = func(pid int32) bool {
		mu.Lock()
		defer mu.Unlock()
		return !gone[pid]
	}
	pidPoll = 5 * time.Millisecond
	t.Cleanup(func() { pidAlive, pidPoll = savedAlive, savedPoll })
	return func(pid int32) {
		mu.Lock()
		defer mu.Unlock()
		gone[pid] = true
	}
}

func TestJobSlotHandedToAProcessHoldsUntilItExits(t *testing.T) {
	installQueue(t, 1)
	exit := fakePids(t)
	ctx1, cancel1 := context.WithCancel(context.Background())
	defer cancel1()
	first := (&WshServer{}).JobSlotCommand(ctx1, wshrpc.CommandJobSlotData{Command: "task check:ts", HoldPid: 4242})
	requireRun(t, nextSlotUpdate(t, first))
	cancel1() // `wsh jobslot --hold-parent` exits as soon as its command may start

	second := openJobSlot(context.Background(), "task check:ts")
	if got := nextSlotUpdate(t, second); got.Queued != 1 || got.Run != nil {
		t.Fatalf("second's first line = %+v, want queued behind the background command", got)
	}
	select {
	case msg := <-second:
		t.Fatalf("second got %+v while the background command still ran", msg.Response)
	case <-time.After(50 * time.Millisecond):
	}
	exit(4242)
	requireRun(t, nextSlotUpdate(t, second))
}

func TestJobSlotHandedToAGoneProcessFreesAtOnce(t *testing.T) {
	q := installQueue(t, 1)
	exit := fakePids(t)
	exit(4243)
	ctx, cancel := context.WithCancel(context.Background())
	ch := (&WshServer{}).JobSlotCommand(ctx, wshrpc.CommandJobSlotData{Command: "task check:ts", HoldPid: 4243})
	requireRun(t, nextSlotUpdate(t, ch))
	cancel()
	deadline := time.Now().Add(time.Second)
	for len(q.Snapshot().Jobs) != 0 {
		if time.Now().After(deadline) {
			t.Fatal("the slot outlived a process that had already exited")
		}
		time.Sleep(5 * time.Millisecond)
	}
}

func TestJobSlotNamesTheRunWhenAnEngineStepHoldsTheSlot(t *testing.T) {
	q := installQueue(t, 1)
	step, err := q.Acquire(context.Background(), jobqueue.Request{
		Name: "scripts/verify.mjs", Bytes: testGB, Engine: true,
		Source: jobqueue.Source{RunId: "700db4a1-xx", Label: "Verify"},
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer step.Release()
	ch := openJobSlot(context.Background(), "task check:ts")
	got := nextSlotUpdate(t, ch)
	if got.Queued != 1 || got.Behind != "scripts/verify.mjs" || got.For != "run 700db4" {
		t.Fatalf("queued line = %+v", got)
	}
}

func TestJobSlotSkippedStreamRefusesTheCommand(t *testing.T) {
	q := installQueue(t, 1)
	held, err := q.Acquire(context.Background(), jobqueue.Request{Name: "scripts/verify.mjs", Bytes: testGB, Engine: true}, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer held.Release()
	ch := openJobSlot(context.Background(), "task check:ts")
	nextSlotUpdate(t, ch) // queued
	var id string
	for _, j := range q.Snapshot().Jobs {
		if !j.Running {
			id = j.Id
		}
	}
	if err := (&WshServer{}).JobQueueSkipCommand(context.Background(), wshrpc.CommandJobQueueActData{Id: id}); err != nil {
		t.Fatal(err)
	}
	got := nextSlotUpdate(t, ch)
	if got.Run == nil || *got.Run || !strings.Contains(got.Reason, "Do not retry") {
		t.Fatalf("update = %+v, want run false with a do-not-retry reason", got)
	}
	requireStreamClosed(t, ch)
}

func TestJobQueueActionsNameAnUnknownId(t *testing.T) {
	installQueue(t, 1)
	ws := &WshServer{}
	data := wshrpc.CommandJobQueueActData{Id: "j99"}
	if err := ws.JobQueueSkipCommand(context.Background(), data); err == nil || !strings.Contains(err.Error(), "j99") {
		t.Fatalf("skip err = %v", err)
	}
	if err := ws.JobQueueRunNowCommand(context.Background(), data); err == nil || !strings.Contains(err.Error(), "j99") {
		t.Fatalf("run now err = %v", err)
	}
}

func TestJobQueueRunNowStartsAQueuedJobPastTheSlot(t *testing.T) {
	q := installQueue(t, 1)
	held, err := q.Acquire(context.Background(), jobqueue.Request{Name: "scripts/verify.mjs", Bytes: testGB, Engine: true}, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer held.Release()
	ch := openJobSlot(context.Background(), "task check:ts")
	nextSlotUpdate(t, ch) // queued
	var id string
	for _, j := range q.Snapshot().Jobs {
		if !j.Running {
			id = j.Id
		}
	}
	if err := (&WshServer{}).JobQueueRunNowCommand(context.Background(), wshrpc.CommandJobQueueActData{Id: id}); err != nil {
		t.Fatal(err)
	}
	requireRun(t, nextSlotUpdate(t, ch))
}

func TestGetJobQueueListsJobsWithUnixMillisecondTimes(t *testing.T) {
	q := installQueue(t, 1)
	empty, err := (&WshServer{}).GetJobQueueCommand(context.Background())
	if err != nil || empty.Slots != 1 || empty.Mode != jobqueue.ModeSlots || empty.Jobs == nil || len(empty.Jobs) != 0 {
		t.Fatalf("empty queue = %+v, %v; want slots 1, mode slots and a non-nil empty list", empty, err)
	}
	before := time.Now().UnixMilli()
	held, err := q.Acquire(context.Background(), jobqueue.Request{
		Name: "scripts/verify.mjs", Bytes: testGB, Engine: true,
		Source: jobqueue.Source{RunId: "700db4a1-xx", Label: "Verify · Task 3"},
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer held.Release()
	ch := openJobSlot(context.Background(), "task check:ts")
	nextSlotUpdate(t, ch) // queued
	data, err := (&WshServer{}).GetJobQueueCommand(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(data.Jobs) != 2 {
		t.Fatalf("jobs = %+v", data.Jobs)
	}
	running, queued := data.Jobs[0], data.Jobs[1]
	if !running.Running || !running.Engine || running.RunId != "700db4a1-xx" || running.Label != "Verify · Task 3" ||
		running.StartedTs < before || running.QueuedTs < before {
		t.Fatalf("running job = %+v", running)
	}
	if queued.Running || queued.Position != 1 || queued.Reason != "slot busy" || queued.Name != "task check:ts" ||
		queued.QueuedTs < before || queued.StartedTs != 0 {
		t.Fatalf("queued job = %+v", queued)
	}
}

// the figure's basis crosses the wire as three plain fields: whether it is measured, whether only in another project,
// and the non-zero peaks newest first; a job with no basis leaves all three empty
func TestJobQueueDataBasis(t *testing.T) {
	data := JobQueueData(jobqueue.Snapshot{Jobs: []jobqueue.Job{
		{Id: "j1", Running: true, Request: jobqueue.Request{
			Name: "task check:ts", Bytes: 3 * testGB,
			Basis: jobqueue.Basis{Measured: true, Peaks: [5]uint64{3, 2}},
		}},
		{Id: "j2", Request: jobqueue.Request{
			Name: "make build", Bytes: 2 * testGB,
			Basis: jobqueue.Basis{Measured: true, Elsewhere: true, Peaks: [5]uint64{5, 0, 4}},
		}},
		{Id: "j3", Request: jobqueue.Request{Name: "npm test", Bytes: testGB}},
	}})
	if len(data.Jobs) != 3 {
		t.Fatalf("jobs = %+v", data.Jobs)
	}
	measured, elsewhere, none := data.Jobs[0], data.Jobs[1], data.Jobs[2]
	if !measured.Measured || measured.Elsewhere || !slices.Equal(measured.Peaks, []uint64{3, 2}) {
		t.Fatalf("measured job = %+v, want Measured with peaks [3 2]", measured)
	}
	if !elsewhere.Measured || !elsewhere.Elsewhere || !slices.Equal(elsewhere.Peaks, []uint64{5, 4}) {
		t.Fatalf("elsewhere job = %+v, want Measured and Elsewhere with peaks [5 4]", elsewhere)
	}
	if none.Measured || none.Elsewhere || len(none.Peaks) != 0 {
		t.Fatalf("job with no basis = %+v, want all three empty", none)
	}
	// omitempty: an estimate adds nothing to the wire
	raw, err := json.Marshal(none)
	if err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{"measured", "elsewhere", "peaks"} {
		if strings.Contains(string(raw), key) {
			t.Fatalf("an estimate's JSON %s carries %q", raw, key)
		}
	}
}

func TestGetJobQueueCarriesTheMode(t *testing.T) {
	saved := jobqueue.Default
	t.Cleanup(func() { jobqueue.Default = saved })
	jobqueue.Default = nil
	none, err := (&WshServer{}).GetJobQueueCommand(context.Background())
	if err != nil || none.Mode != jobqueue.ModeAuto {
		t.Fatalf("no queue = %+v, %v; want the setting's default, auto", none, err)
	}
	jobqueue.Default = jobqueue.New(jobqueue.Config{Mode: func() string { return jobqueue.ModeOff }})
	off, err := (&WshServer{}).GetJobQueueCommand(context.Background())
	if err != nil || off.Mode != jobqueue.ModeOff {
		t.Fatalf("queue = %+v, %v; want mode off", off, err)
	}
}

func TestGetJobQueueCarriesThePause(t *testing.T) {
	saved := jobqueue.Default
	t.Cleanup(func() { jobqueue.Default = saved })
	until := time.Now().Add(time.Hour).Truncate(time.Millisecond)
	jobqueue.Default = jobqueue.New(jobqueue.Config{PausedUntil: func() time.Time { return until }})
	data, err := (&WshServer{}).GetJobQueueCommand(context.Background())
	if err != nil || data.PausedUntil != until.UnixMilli() {
		t.Fatalf("queue = %+v, %v; want paused until %d", data, err, until.UnixMilli())
	}
}

// the wire framing of one stream response: the update sits in Data of a message answering ResId
type streamReader struct {
	t       *testing.T
	updates map[string]chan wshrpc.JobSlotUpdate
}

func newStreamReader(t *testing.T, w *wshutil.WshRpc, reqIds ...string) *streamReader {
	r := &streamReader{t: t, updates: map[string]chan wshrpc.JobSlotUpdate{}}
	for _, id := range reqIds {
		r.updates[id] = make(chan wshrpc.JobSlotUpdate, 16)
	}
	go func() {
		for raw := range w.OutputCh {
			var msg wshutil.RpcMessage
			if json.Unmarshal(raw, &msg) != nil || msg.Data == nil {
				continue
			}
			ch := r.updates[msg.ResId]
			if ch == nil {
				continue
			}
			var u wshrpc.JobSlotUpdate
			if b, err := json.Marshal(msg.Data); err == nil && json.Unmarshal(b, &u) == nil {
				ch <- u
			}
		}
	}()
	return r
}

// next is reqId's next update. It crosses the rpc's input loop, its handler, JobSlotCommand's goroutine, the stream's
// sender and the reader's goroutine, and under a merge Verify's load that trip took over a second (run 42892a14): the
// wait gives up only at the test's hang deadline.
func (r *streamReader) next(reqId string) wshrpc.JobSlotUpdate {
	r.t.Helper()
	select {
	case u := <-r.updates[reqId]:
		return u
	case <-time.After(time.Until(hangDeadline(r.t))):
		r.t.Fatalf("no update for %s by the test's deadline", reqId)
	}
	return wshrpc.JobSlotUpdate{}
}

func TestJobSlotFreedWhenItsLinkCloses(t *testing.T) {
	q := installQueue(t, 1)
	w := wshutil.MakeWshRpc(wshrpc.RpcContext{}, &WshServer{}, "jobqueue-test")
	reader := newStreamReader(t, w, "r1", "r2")
	send := func(reqId string, link baseds.LinkId) {
		b, err := json.Marshal(wshutil.RpcMessage{
			Command: "jobslot", ReqId: reqId, Timeout: 60000,
			Data: wshrpc.CommandJobSlotData{Command: "task check:ts"},
		})
		if err != nil {
			t.Fatal(err)
		}
		if !w.SendRpcMessage(b, link, "test") {
			t.Fatal("the rpc refused the request")
		}
	}

	send("r1", baseds.LinkId(7))
	requireRun(t, reader.next("r1"))
	send("r2", baseds.LinkId(8))
	if got := reader.next("r2"); got.Queued != 1 || got.Run != nil {
		t.Fatalf("r2's first line = %+v, want queued 1", got)
	}

	// what wavesrv does when a domain-socket link closes
	w.CancelRequestsForLink(baseds.LinkId(7))
	requireRun(t, reader.next("r2"))
	jobs := q.Snapshot().Jobs
	if len(jobs) != 1 || !jobs[0].Running {
		t.Fatalf("jobs after the link closed = %+v, want r2 running alone", jobs)
	}

	w.CancelRequestsForLink(baseds.LinkId(8))
	deadline := hangDeadline(t)
	for len(q.Snapshot().Jobs) != 0 {
		if time.Now().After(deadline) {
			t.Fatal("r2's slot outlived its link")
		}
		time.Sleep(5 * time.Millisecond)
	}
}

// a request read after its wsh jobslot stopped waiting: that command already runs without a slot, so it takes no
// place in the queue and counts as a bypass the cockpit shows
func TestJobSlotPastItsGiveUpTimeCountsABypass(t *testing.T) {
	q := installQueue(t, 1)
	before := time.Now().UnixMilli()
	ch := (&WshServer{}).JobSlotCommand(context.Background(), wshrpc.CommandJobSlotData{
		Command: "task check:ts", BlockId: "", GiveUpTs: time.Now().Add(-time.Second).UnixMilli(),
	})
	requireStreamClosed(t, ch)
	if n := len(q.Snapshot().Jobs); n != 0 {
		t.Fatalf("%d jobs queued for a command that already ran", n)
	}
	data, err := (&WshServer{}).GetJobQueueCommand(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if data.Bypassed != 1 || data.LastBypass == nil || data.LastBypass.Name != "task check:ts" || data.LastBypass.Ts < before {
		t.Fatalf("queue = %+v, want one bypass of task check:ts", data)
	}
	// still in time: it queues as before
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	ok := (&WshServer{}).JobSlotCommand(ctx, wshrpc.CommandJobSlotData{
		Command: "task check:ts", GiveUpTs: time.Now().Add(time.Minute).UnixMilli(),
	})
	requireRun(t, nextSlotUpdate(t, ok))
	if got := q.Snapshot().Bypassed; got != 1 {
		t.Fatalf("bypassed = %d after an answer in time, want 1", got)
	}
}

func openJobSlotIn(ctx context.Context, command, blockId string) chan wshrpc.RespOrErrorUnion[wshrpc.JobSlotUpdate] {
	return (&WshServer{}).JobSlotCommand(ctx, wshrpc.CommandJobSlotData{Command: command, BlockId: blockId})
}

// holdJobSlot opens a slot for command from blockId, waits for its go, and returns the one job it holds in the queue;
// the slot is released when the test ends
func holdJobSlot(t *testing.T, q *jobqueue.Queue, command, blockId string) jobqueue.Job {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	requireRun(t, nextSlotUpdate(t, openJobSlotIn(ctx, command, blockId)))
	jobs := q.Snapshot().Jobs
	if len(jobs) != 1 {
		t.Fatalf("jobs = %+v, want the one for %q", jobs, command)
	}
	return jobs[0]
}

// the measured figure replaces the table's number: the largest kept peak of the command in the block's project × 1.2
func TestJobSlotMeasuredFigureReplacesTheTable(t *testing.T) {
	q := installQueue(t, 4)
	store := installPeaks(t)
	projectP := repoAt(t)
	store.Record("task check:ts", projectP, true, testGB)

	inP := holdJobSlot(t, q, "task check:ts", blockWithCwd(t, projectP))
	if want := testGB + testGB/5; inP.Name != "task check:ts" || inP.Bytes != want || !inP.Basis.Measured || inP.Basis.Elsewhere || inP.Basis.Peaks[0] != testGB {
		t.Fatalf("job in the measured project = %+v, want 1.2 GB measured from a 1 GB peak", inP)
	}
}

// no entry for the command in this project, or no store at all: the table's number, not measured
func TestJobSlotMeasuredFallsBackToTheTable(t *testing.T) {
	q := installQueue(t, 4)
	store := installPeaks(t)
	projectP, projectQ := repoAt(t), repoAt(t)
	store.Record("task check:ts", projectP, true, testGB)

	// a known command measured elsewhere still gets the table's figure here
	inQ := holdJobSlot(t, q, "task check:ts", blockWithCwd(t, projectQ))
	if inQ.Bytes != 3*testGB || inQ.Basis.Measured || inQ.Basis.Elsewhere {
		t.Fatalf("job in a project with no entry = %+v, want the table's 3 GB, not measured", inQ)
	}
}

func TestJobSlotMeasuredWithoutAStoreIsTheTable(t *testing.T) {
	q := installQueue(t, 4)
	saved := jobpeaks.Default
	jobpeaks.Default = nil
	t.Cleanup(func() { jobpeaks.Default = saved })

	job := holdJobSlot(t, q, "task check:ts", blockWithCwd(t, repoAt(t)))
	if job.Bytes != 3*testGB || job.Basis.Measured {
		t.Fatalf("job with no store = %+v, want the table's 3 GB, not measured", job)
	}
	// and a command the table calls light stays light
	ch := openJobSlot(context.Background(), "make build")
	requireRun(t, nextSlotUpdate(t, ch))
	requireStreamClosed(t, ch)
}

// a caller that sent no block, and so no project, reads the no-project key
func TestJobSlotMeasuredWithNoBlockUsesTheNoProjectKey(t *testing.T) {
	q := installQueue(t, 4)
	store := installPeaks(t)
	store.Record("task check:ts", "", true, 2*testGB)
	job := holdJobSlot(t, q, "task check:ts", "")
	if want := 2*testGB + 2*testGB/5; job.Bytes != want || !job.Basis.Measured {
		t.Fatalf("job with no block = %+v, want %d measured", job, want)
	}
}

// a pattern learned from the store gets a slot like a command in the table; one that is not learned runs at once
func TestJobSlotMeasuredLearnedUnknownPatternQueues(t *testing.T) {
	q := installQueue(t, 4)
	store := installPeaks(t)
	projectP := repoAt(t)
	store.Record("make build", projectP, false, 2*testGB)

	// not learned: no slot, no job
	ch := openJobSlotIn(context.Background(), "make test", blockWithCwd(t, projectP))
	requireRun(t, nextSlotUpdate(t, ch))
	requireStreamClosed(t, ch)
	if n := len(q.Snapshot().Jobs); n != 0 {
		t.Fatalf("%d jobs queued for make test, which was never learned", n)
	}

	// learned, in the project that measured it: its own figure
	job := holdJobSlot(t, q, "make build", blockWithCwd(t, projectP))
	if want := 2*testGB + 2*testGB/5; job.Name != "make build" || job.Bytes != want || !job.Basis.Measured || job.Basis.Elsewhere {
		t.Fatalf("learned job = %+v, want make build at %d measured", job, want)
	}
}

// a learned pattern that never ran in this project estimates from the project that did, and the row says so
func TestJobSlotMeasuredLearnedPatternElsewhere(t *testing.T) {
	q := installQueue(t, 4)
	store := installPeaks(t)
	projectP, projectQ := repoAt(t), repoAt(t)
	store.Record("make build", projectP, false, 2*testGB)

	job := holdJobSlot(t, q, "make build", blockWithCwd(t, projectQ))
	if want := 2*testGB + 2*testGB/5; job.Bytes != want || !job.Basis.Measured || !job.Basis.Elsewhere {
		t.Fatalf("job in another project = %+v, want %d measured elsewhere", job, want)
	}
}

// the learned check is looser than the pattern: any step of a compound that is learned makes the whole command heavy
func TestJobSlotMeasuredLearnedStepInACompoundQueues(t *testing.T) {
	q := installQueue(t, 4)
	store := installPeaks(t)
	store.Record("make build", "", false, 2*testGB)
	job := holdJobSlot(t, q, "make build && make test", "")
	if job.Name != "make build" || !job.Basis.Measured {
		t.Fatalf("job = %+v, want the learned step make build", job)
	}
}

// a command the table calls light keeps its verdict whatever the store holds
func TestJobSlotMeasuredLightProgramStaysLight(t *testing.T) {
	q := installQueue(t, 4)
	store := installPeaks(t)
	store.Record("make build", "", false, 2*testGB)
	ch := openJobSlot(context.Background(), "go test -run TestX ./pkg/x")
	requireRun(t, nextSlotUpdate(t, ch))
	requireStreamClosed(t, ch)
	if n := len(q.Snapshot().Jobs); n != 0 {
		t.Fatalf("%d jobs queued for a go test of one test", n)
	}
}

// a pattern learned from one bad reading in another project runs at once where its own runs stayed light, and
// queues again once a run here reads past jobpeaks.LightPeak
func TestJobSlotLearnedPatternLightHereRunsAtOnce(t *testing.T) {
	q := installQueue(t, 4)
	store := installPeaks(t)
	thesis, arc := repoAt(t), repoAt(t)
	store.Record("sed 1,60p", thesis, false, 11*testGB)
	store.Record("sed 1,60p", arc, false, 10<<20)

	ch := openJobSlotIn(context.Background(), "sed -n 1,60p frontend/app/x.ts", blockWithCwd(t, arc))
	requireRun(t, nextSlotUpdate(t, ch))
	requireStreamClosed(t, ch)
	if n := len(q.Snapshot().Jobs); n != 0 {
		t.Fatalf("%d jobs queued for a sed that ran light here", n)
	}

	// still a slot where it read heavy, and where it never ran
	if job := holdJobSlot(t, q, "sed -n 1,60p x.tex", blockWithCwd(t, thesis)); job.Name != "sed 1,60p" {
		t.Fatalf("job in the heavy project = %+v, want sed 1,60p", job)
	}
}

// the light-here check reads each step, not only a command of one step: `sed -n 1,25p f | cut -c1-220` and
// `sed -n 125,175p f; sed -n 1,25p f | head -25` waited behind two check:ts runs in a project where sed 1,25p never
// read past 9 MB (2026-12-16). A step still heavy here keeps the compound queued.
func TestJobSlotLearnedPatternLightHereRunsAtOnceInACompound(t *testing.T) {
	q := installQueue(t, 4)
	store := installPeaks(t)
	cv, arc := repoAt(t), repoAt(t)
	store.Record("sed 1,25p", cv, false, 2*testGB)
	store.Record("sed 1,25p", arc, false, 9<<20)
	store.Record("make build", arc, false, 2*testGB)

	for _, cmd := range []string{
		"sed -n 1,25p docs/hand-checks.md | cut -c1-220",
		"sed -n 125,175p a.ts; sed -n 1,25p a.ts | head -25",
	} {
		ch := openJobSlotIn(context.Background(), cmd, blockWithCwd(t, arc))
		requireRun(t, nextSlotUpdate(t, ch))
		requireStreamClosed(t, ch)
		if n := len(q.Snapshot().Jobs); n != 0 {
			t.Fatalf("%d jobs queued for %q, whose only learned step ran light here", n, cmd)
		}
	}
	if job := holdJobSlot(t, q, "sed -n 1,25p a.ts && make build", blockWithCwd(t, arc)); job.Name != "make build" {
		t.Fatalf("job = %+v, want make build, the step still heavy here", job)
	}
}

// a heavy command whose measured figure here is under jobpeaks.RunFree runs at once, a table job included: the person
// asked that a job the popover shows under 0.5 GB never wait (2026-12-16). A figure at the line, or a table figure
// nothing measured (the other tests' table jobs), still queues.
func TestJobSlotMeasuredUnderRunFreeRunsAtOnce(t *testing.T) {
	q := installQueue(t, 4)
	store := installPeaks(t)
	small, big := repoAt(t), repoAt(t)
	store.Record("task check:ts", small, true, 300<<20) // 360 MB with the margin
	store.Record("task check:ts", big, true, jobpeaks.RunFree)

	ch := openJobSlotIn(context.Background(), "task check:ts", blockWithCwd(t, small))
	requireRun(t, nextSlotUpdate(t, ch))
	requireStreamClosed(t, ch)
	if n := len(q.Snapshot().Jobs); n != 0 {
		t.Fatalf("%d jobs queued for a check:ts measured at 360 MB", n)
	}
	if job := holdJobSlot(t, q, "task check:ts", blockWithCwd(t, big)); job.Name != "task check:ts" {
		t.Fatalf("job = %+v, want task check:ts queued at its 0.6 GB figure", job)
	}
}

func TestJobSlotLearnedPatternQueuesAfterAHeavyRunHere(t *testing.T) {
	q := installQueue(t, 4)
	store := installPeaks(t)
	thesis, arc := repoAt(t), repoAt(t)
	store.Record("sed 1,60p", thesis, false, 11*testGB)
	store.Record("sed 1,60p", arc, false, 10<<20)
	store.Record("sed 1,60p", arc, false, jobpeaks.LightPeak+1)
	if job := holdJobSlot(t, q, "sed -n 1,60p x.ts", blockWithCwd(t, arc)); job.Name != "sed 1,60p" || !job.Basis.Measured {
		t.Fatalf("job = %+v, want sed 1,60p measured here", job)
	}
}

// commands that never reached wavesrv come with the next request and count, whatever that request is
func TestJobSlotCountsTheMissedItCarries(t *testing.T) {
	q := installQueue(t, 1)
	at := time.Now().Add(-10 * time.Minute).Truncate(time.Millisecond)
	ch := (&WshServer{}).JobSlotCommand(context.Background(), wshrpc.CommandJobSlotData{
		Command: "echo hi",
		Missed:  []wshrpc.JobSlotMissed{{Name: "task check:ts", Ts: at.UnixMilli()}, {Name: "npm test", Ts: at.UnixMilli()}},
	})
	requireRun(t, nextSlotUpdate(t, ch))
	requireStreamClosed(t, ch)
	s := q.Snapshot()
	if s.Bypassed != 2 || s.LastBypass.Name != "npm test" || !s.LastBypass.At.Equal(at) {
		t.Fatalf("snapshot = %+v, want 2 bypasses, the latest npm test at %v", s, at)
	}
}

// A job short of RAM with no heavy job running waits only for work outside its own run (jobqueue.AloneWait): an agent
// of another run, or of none, that is working and has nothing waiting in the queue. Its own run's lead and workers
// wait on it, and an agent with a job waiting waits with it, so neither gives RAM back.
func TestJobQueueOutsideCountsOnlyWorkBeyondTheHeadsRun(t *testing.T) {
	const (
		lead, worker, sibling, other = "lead-tab", "worker-tab", "sibling-tab", "other-tab"
	)
	now := time.Now().UnixMilli()
	tab := func(id, state string, ts int64) agentTabFacts {
		f := agentFacts(id, id, id+"-block", "claude", state)
		f.Status.Ts = ts
		return f
	}
	child := func(id, tabId string) *waveobj.Run {
		return &waveobj.Run{OID: id, DagORef: "dag-own", Phases: []waveobj.RunPhase{{WorkerOrefs: []string{"tab:" + tabId}}}}
	}
	runs := []*waveobj.Run{
		{OID: "run-own", Mode: jarvis.RunMode_Orchestrator, Phases: []waveobj.RunPhase{{WorkerOrefs: []string{"tab:" + lead}}}},
		child("run-w", worker), child("run-s", sibling),
	}
	oldDag := consumerLoadDag
	consumerLoadDag = func(_ context.Context, dagId string) (*waveobj.TaskGroup, error) {
		return &waveobj.TaskGroup{OID: dagId, RunID: "run-own"}, nil
	}
	t.Cleanup(func() { consumerLoadDag = oldDag })
	head := jobqueue.Source{BlockId: worker + "-block", TabId: worker}
	working, idle := baseds.AgentState_Working, baseds.AgentState_Idle
	stale := now - (31 * time.Minute).Milliseconds()
	gone := tab(other, working, now)
	gone.ShellRunning = false
	cases := []struct {
		name    string
		tabs    []agentTabFacts
		waiting []jobqueue.Source
		want    bool
	}{
		{"its own run's lead and workers are not outside", []agentTabFacts{tab(lead, working, now), tab(worker, working, now), tab(sibling, working, now)}, nil, false},
		{"another agent working is", []agentTabFacts{tab(lead, working, now), tab(other, working, now)}, nil, true},
		{"an idle one is not", []agentTabFacts{tab(other, idle, now)}, nil, false},
		{"one with a job waiting waits with the head", []agentTabFacts{tab(other, working, now)}, []jobqueue.Source{head, {TabId: other}}, false},
		{"one whose shell has exited is not", []agentTabFacts{gone}, nil, false},
		{"a working status gone stale is not", []agentTabFacts{tab(other, working, stale)}, nil, false},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			scriptAgents(t, &agentRosterFacts{Tabs: c.tabs, Runs: runs})
			if got := JobQueueOutside(context.Background(), head, c.waiting); got != c.want {
				t.Fatalf("JobQueueOutside = %v, want %v", got, c.want)
			}
		})
	}
	// a head whose agent's tab is not known cannot tell its own run from the rest: it starts at once
	scriptAgents(t, &agentRosterFacts{Tabs: []agentTabFacts{tab(other, working, now)}, Runs: runs})
	if JobQueueOutside(context.Background(), jobqueue.Source{BlockId: "x"}, nil) {
		t.Fatal("a head with no tab waited on outside work")
	}
}
