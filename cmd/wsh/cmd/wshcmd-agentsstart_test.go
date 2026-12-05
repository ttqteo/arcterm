// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/wavetermdev/waveterm/pkg/agentworker"
	"github.com/wavetermdev/waveterm/pkg/tokengate"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// startRig scripts what `wsh agents start` reaches outside itself: the Token burn gate, the RPC, the clock and the
// ledger directory. gate, err and rpcErr are what they answer; spawn is what the gate was asked.
type startRig struct {
	dir     string
	now     time.Time
	gate    tokengate.Verdict
	gateErr error
	rpcErr  error
	rtn     *wshrpc.CommandAgentsStartRtnData

	asked []tokengate.Spawn
	sent  []wshrpc.CommandAgentsStartData
	order []string
}

const startCallerTab = "aaaa1111-0000-4000-8000-00000000000a"

func scriptAgentsStart(t *testing.T) *startRig {
	t.Helper()
	rig := &startRig{
		dir:  t.TempDir(),
		now:  time.UnixMilli(1_700_000_000_000),
		gate: tokengate.Verdict{Run: true},
		rtn:  &wshrpc.CommandAgentsStartRtnData{TabId: "bbbb2222-0000-4000-8000-00000000000b"},
	}
	oldGate, oldRPC, oldDir, oldNow, oldTab, oldFrom := agentsStartGate, agentsStartRPC, agentsStartLedgerDir, agentsStartNow, agentsStartTab, agentsStartFrom
	t.Cleanup(func() {
		agentsStartGate, agentsStartRPC, agentsStartLedgerDir, agentsStartNow, agentsStartTab, agentsStartFrom = oldGate, oldRPC, oldDir, oldNow, oldTab, oldFrom
	})
	agentsStartGate = func(_ context.Context, s tokengate.Spawn, transcript string, onHold func(any)) (tokengate.Verdict, error) {
		rig.asked = append(rig.asked, s)
		rig.order = append(rig.order, "gate")
		if transcript != "" {
			t.Errorf("the gate was asked with transcript %q, want none (as the council asks)", transcript)
		}
		onHold(tokengate.Asking(s))
		return rig.gate, rig.gateErr
	}
	agentsStartRPC = func(data wshrpc.CommandAgentsStartData) (*wshrpc.CommandAgentsStartRtnData, error) {
		rig.sent = append(rig.sent, data)
		rig.order = append(rig.order, "start")
		if rig.rpcErr != nil {
			return nil, rig.rpcErr
		}
		return rig.rtn, nil
	}
	agentsStartLedgerDir = func() string { return rig.dir }
	agentsStartNow = func() time.Time { return rig.now }
	agentsStartTab = func() string { return startCallerTab }
	agentsStartFrom = func() (*waveobj.ORef, error) {
		return &waveobj.ORef{OType: waveobj.OType_Block, OID: "a0000000-0000-4000-8000-000000000001"}, nil
	}
	return rig
}

func (rig *startRig) ledger() string {
	return filepath.Join(rig.dir, "workers-"+startCallerTab)
}

func (rig *startRig) writeLedger(t *testing.T, agoMs ...int64) {
	t.Helper()
	var b strings.Builder
	for _, ago := range agoMs {
		fmt.Fprintf(&b, "%d\n", rig.now.UnixMilli()-ago)
	}
	if err := os.WriteFile(rig.ledger(), []byte(b.String()), 0o644); err != nil {
		t.Fatal(err)
	}
}

func runAgentsStart(opts agentsStartOpts) (stdout, stderr string, err error) {
	var out, errOut bytes.Buffer
	err = agentsStartDo(&out, &errOut, opts)
	return out.String(), errOut.String(), err
}

// the person said no on the card: nothing starts, the reason reaches the parent, and the command fails so the parent sees it
func TestAgentsStartGateNotRunStartsNothing(t *testing.T) {
	rig := scriptAgentsStart(t)
	rig.gate = tokengate.Verdict{Run: false, Reason: "Not run: the person chose not to start a worker now. Do the work in this session."}
	stdout, _, err := runAgentsStart(agentsStartOpts{prompt: "find the leak"})
	if err == nil || !strings.Contains(err.Error(), "Not run: the person chose not to start a worker now") {
		t.Fatalf("err = %v, want the gate's reason", err)
	}
	if len(rig.sent) != 0 {
		t.Errorf("the start RPC was called %d times after a refusal", len(rig.sent))
	}
	if _, statErr := os.Stat(rig.ledger()); statErr == nil {
		t.Error("a start that did not happen was written to the ledger")
	}
	if strings.Contains(stdout, rig.rtn.TabId) {
		t.Errorf("stdout %q names a worker that was never started", stdout)
	}
}

// a broken gate never blocks an agent: the worker starts, and the parent is told the gate was unavailable
func TestAgentsStartGateErrorStartsTheWorkerAnyway(t *testing.T) {
	rig := scriptAgentsStart(t)
	rig.gateErr = errors.New("reading settings: timeout")
	stdout, stderr, err := runAgentsStart(agentsStartOpts{prompt: "find the leak"})
	if err != nil {
		t.Fatal(err)
	}
	if want := "token gate unavailable (reading settings: timeout); starting the worker anyway\n"; stderr != want {
		t.Errorf("stderr = %q, want %q", stderr, want)
	}
	if len(rig.sent) != 1 || !strings.Contains(stdout, rig.rtn.TabId) {
		t.Errorf("sent %d starts, stdout %q: want the worker started and its tab printed", len(rig.sent), stdout)
	}
}

// every start asks the gate first, as one agent, and the card's wait is shown to the person who runs wsh
func TestAgentsStartAsksTheGateBeforeAnythingOpens(t *testing.T) {
	rig := scriptAgentsStart(t)
	stdout, _, err := runAgentsStart(agentsStartOpts{prompt: "go"})
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"gate", "start"}; fmt.Sprint(rig.order) != fmt.Sprint(want) {
		t.Fatalf("order = %v, want %v", rig.order, want)
	}
	if got := rig.asked[0]; got.Tool != "Worker" || got.Agents != 1 || got.Earlier != 0 {
		t.Errorf("the gate was asked %+v, want one Worker and no earlier start", got)
	}
	if !strings.Contains(stdout, "start a worker") {
		t.Errorf("stdout %q does not show the card's wait", stdout)
	}
}

// the starts the same parent made in the burst window before this one are the gate's Earlier; older ones are not
func TestAgentsStartCountsTheBurstAsEarlier(t *testing.T) {
	window := agentworker.BurstWindow.Milliseconds()
	rig := scriptAgentsStart(t)
	rig.writeLedger(t, 1_000, window-1, window+1, 60_000)
	if _, _, err := runAgentsStart(agentsStartOpts{prompt: "go"}); err != nil {
		t.Fatal(err)
	}
	if got := rig.asked[0].Earlier; got != 2 {
		t.Errorf("Earlier = %d, want the 2 starts inside the %s window", got, agentworker.BurstWindow)
	}
}

// a start that went through is a line in the ledger; the lines older than the window go when one is written
func TestAgentsStartWritesTheLedgerAndDropsStaleLines(t *testing.T) {
	window := agentworker.BurstWindow.Milliseconds()
	rig := scriptAgentsStart(t)
	rig.writeLedger(t, 2_000, window+5_000, 3_600_000)
	if _, _, err := runAgentsStart(agentsStartOpts{prompt: "go"}); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(rig.ledger())
	if err != nil {
		t.Fatal(err)
	}
	now := rig.now.UnixMilli()
	want := fmt.Sprintf("%d\n%d\n", now-2_000, now)
	if string(data) != want {
		t.Errorf("ledger = %q, want %q", data, want)
	}
	// and the next start in the burst sees both
	rig.now = rig.now.Add(time.Second)
	if _, _, err := runAgentsStart(agentsStartOpts{prompt: "go"}); err != nil {
		t.Fatal(err)
	}
	if got := rig.asked[1].Earlier; got != 2 {
		t.Errorf("second start: Earlier = %d, want 2", got)
	}
}

// a ledger that cannot be read counts 0 and never blocks; neither does one that cannot be written
func TestAgentsStartLedgerTroubleNeverBlocks(t *testing.T) {
	rig := scriptAgentsStart(t)
	// the ledger's path is a directory: unreadable and unwritable
	if err := os.Mkdir(rig.ledger(), 0o755); err != nil {
		t.Fatal(err)
	}
	if _, _, err := runAgentsStart(agentsStartOpts{prompt: "go"}); err != nil {
		t.Fatalf("a broken ledger blocked the start: %v", err)
	}
	if got := rig.asked[0].Earlier; got != 0 {
		t.Errorf("Earlier = %d, want 0 from an unreadable ledger", got)
	}
	if len(rig.sent) != 1 {
		t.Errorf("sent %d starts, want 1", len(rig.sent))
	}
}

// a start the server refused is no start: it is not counted toward the burst, and its reason reaches the parent
func TestAgentsStartServerRefusalIsNotCounted(t *testing.T) {
	rig := scriptAgentsStart(t)
	rig.rpcErr = errors.New("not enough free memory to start a worker: 0.5 GB free, a worker needs about 1 GB")
	_, _, err := runAgentsStart(agentsStartOpts{prompt: "go"})
	if err == nil || !strings.Contains(err.Error(), "0.5 GB free") {
		t.Fatalf("err = %v, want the server's refusal", err)
	}
	if _, statErr := os.Stat(rig.ledger()); statErr == nil {
		t.Error("a refused start was written to the ledger")
	}
}

// the flags go to the server as asked, the caller as its block, and --cwd as an absolute path
func TestAgentsStartSendsTheFlags(t *testing.T) {
	rig := scriptAgentsStart(t)
	rel := filepath.Join("some", "dir")
	abs, err := filepath.Abs(rel)
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := runAgentsStart(agentsStartOpts{
		prompt: "go", harness: "pi", model: "opencode/x", effort: "high", permissionMode: "ask", cwd: rel, worktree: true,
	}); err != nil {
		t.Fatal(err)
	}
	want := wshrpc.CommandAgentsStartData{
		Prompt: "go", Harness: "pi", Model: "opencode/x", Effort: "high", PermissionMode: "ask", Cwd: abs, Worktree: true,
		FromORef: "block:a0000000-0000-4000-8000-000000000001",
	}
	if len(rig.sent) != 1 || rig.sent[0] != want {
		t.Errorf("sent %+v, want %+v", rig.sent, want)
	}
}

// the worker's tab id is the first line; with --worktree the second says where it works
func TestAgentsStartPrintsTheWorker(t *testing.T) {
	rig := scriptAgentsStart(t)
	stdout, _, err := runAgentsStart(agentsStartOpts{prompt: "go"})
	if err != nil {
		t.Fatal(err)
	}
	if lines := strings.Split(strings.TrimSpace(strings.ReplaceAll(stdout, "\r\n", "\n")), "\n"); lines[len(lines)-1] != rig.rtn.TabId {
		t.Errorf("stdout = %q, want it to end on the tab id", stdout)
	}
	rig.rtn = &wshrpc.CommandAgentsStartRtnData{TabId: "cccc3333-tab", Cwd: "/trees/aaaa1111-1", Branch: "worker/aaaa1111-1"}
	stdout, _, err = runAgentsStart(agentsStartOpts{prompt: "go", worktree: true})
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(stdout, "cccc3333-tab") || !strings.Contains(stdout, "worker/aaaa1111-1") || !strings.Contains(stdout, "/trees/aaaa1111-1") {
		t.Errorf("stdout = %q, want the tab, the branch and the tree", stdout)
	}
}

func TestAgentsStartPromptFromAnArgumentOrAFile(t *testing.T) {
	brief := filepath.Join(t.TempDir(), "brief.md")
	if err := os.WriteFile(brief, []byte("  read the brief  \n"), 0o644); err != nil {
		t.Fatal(err)
	}
	cases := []struct {
		name    string
		args    []string
		file    string
		want    string
		wantErr string
	}{
		{"an argument", []string{"find the leak"}, "", "find the leak", ""},
		{"a file", nil, brief, "  read the brief  \n", ""},
		{"both", []string{"x"}, brief, "", "one of them"},
		{"neither", nil, "", "", "one of them"},
		{"a blank argument", []string{"  "}, "", "", "empty"},
	}
	for _, c := range cases {
		got, err := agentsStartPrompt(c.args, c.file)
		if c.wantErr != "" {
			if err == nil || !strings.Contains(err.Error(), c.wantErr) {
				t.Errorf("%s: err = %v, want one naming %q", c.name, err, c.wantErr)
			}
			continue
		}
		if err != nil || got != c.want {
			t.Errorf("%s: got %q, %v, want %q", c.name, got, err, c.want)
		}
	}
}

// the help says what a worker is, how its answer comes back and how to end it
func TestAgentsStartHelpExplainsTheWorker(t *testing.T) {
	for _, want := range []string{"worker", "wsh agents read", "wsh agents wait", "wsh agents close", "idle", "Token burn"} {
		if !strings.Contains(agentsStartCmd.Long, want) {
			t.Errorf("wsh agents start's help does not mention %q", want)
		}
	}
}
