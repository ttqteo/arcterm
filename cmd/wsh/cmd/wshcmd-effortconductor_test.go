// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"bytes"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// scriptEffortAuto scripts what the RPC answers and records what it was sent.
func scriptEffortAuto(t *testing.T, rtn *wshrpc.CommandEffortAutoRtnData, rpcErr error) *[]wshrpc.CommandEffortAutoData {
	t.Helper()
	old := effortAutoRPC
	t.Cleanup(func() { effortAutoRPC = old })
	sent := &[]wshrpc.CommandEffortAutoData{}
	effortAutoRPC = func(data wshrpc.CommandEffortAutoData) (*wshrpc.CommandEffortAutoRtnData, error) {
		*sent = append(*sent, data)
		return rtn, rpcErr
	}
	return sent
}

func TestEffortAutoNamesTheStartedTab(t *testing.T) {
	sent := scriptEffortAuto(t, &wshrpc.CommandEffortAutoRtnData{TabId: "aaaa1111-2222-4333-8444-555555555555"}, nil)
	var out bytes.Buffer
	if err := effortAutoDo(&out, "e1", "ship the importer"); err != nil {
		t.Fatal(err)
	}
	if want := "started the conductor in tab aaaa1111\n"; out.String() != want {
		t.Errorf("printed %q, want %q", out.String(), want)
	}
	want := wshrpc.CommandEffortAutoData{EffortOID: "e1", Goal: "ship the importer"}
	if len(*sent) != 1 || (*sent)[0] != want {
		t.Errorf("sent %+v, want [%+v]", *sent, want)
	}
}

func TestEffortAutoNamesTheReopenedTab(t *testing.T) {
	scriptEffortAuto(t, &wshrpc.CommandEffortAutoRtnData{TabId: "bbbb2222-2222-4333-8444-555555555555", Reopened: true}, nil)
	var out bytes.Buffer
	if err := effortAutoDo(&out, "e1", ""); err != nil {
		t.Fatal(err)
	}
	if want := "reopened the conductor in tab bbbb2222\n"; out.String() != want {
		t.Errorf("printed %q, want %q", out.String(), want)
	}
}

// a refusal is the command's error, so it exits non-zero and the caller reads why; nothing is printed as started
func TestEffortAutoReturnsARefusal(t *testing.T) {
	scriptEffortAuto(t, nil, errors.New("EC-CONDUCTOR-LIVE: the initiative has a live conductor in tab aaaa1111; go to it"))
	var out bytes.Buffer
	err := effortAutoDo(&out, "e1", "")
	if err == nil || !strings.HasPrefix(err.Error(), "EC-CONDUCTOR-LIVE") {
		t.Fatalf("err = %v, want the server's refusal", err)
	}
	if out.Len() != 0 {
		t.Errorf("printed %q after a refusal", out.String())
	}
}

// a short tab id is printed whole, not sliced out of range
func TestEffortAutoKeepsAShortTabIdWhole(t *testing.T) {
	scriptEffortAuto(t, &wshrpc.CommandEffortAutoRtnData{TabId: "t1"}, nil)
	var out bytes.Buffer
	if err := effortAutoDo(&out, "e1", ""); err != nil {
		t.Fatal(err)
	}
	if want := "started the conductor in tab t1\n"; out.String() != want {
		t.Errorf("printed %q, want %q", out.String(), want)
	}
}

func TestEffortAutoCommandShape(t *testing.T) {
	if !hasSub(effortCmd, "auto") {
		t.Fatal("`effort auto` is not registered")
	}
	if effortAutoCmd.Flags().Lookup("goal") == nil {
		t.Fatal("`effort auto` has no --goal flag")
	}
	if err := effortAutoCmd.Args(effortAutoCmd, nil); err == nil {
		t.Error("`effort auto` with no initiative must be refused")
	}
	if err := effortAutoCmd.Args(effortAutoCmd, []string{"e1"}); err != nil {
		t.Errorf("`effort auto e1` refused: %v", err)
	}
}

// `wsh effort conductor` and `wsh effort finish` are registered, with the arguments their implementations will take
func TestEffortBrakeCommandsAreRegistered(t *testing.T) {
	for _, name := range []string{"conductor", "finish"} {
		if !hasSub(effortCmd, name) {
			t.Fatalf("`effort %s` is not registered", name)
		}
	}
	if err := effortConductorCmd.Args(effortConductorCmd, []string{"e1"}); err == nil {
		t.Error("`effort conductor e1` with no action must be refused")
	}
	if err := effortConductorCmd.Args(effortConductorCmd, []string{"e1", "pause"}); err != nil {
		t.Errorf("`effort conductor e1 pause` refused: %v", err)
	}
	if effortFinishCmd.Flags().Lookup("report") == nil {
		t.Fatal("`effort finish` has no --report flag")
	}
	if err := effortFinishCmd.Args(effortFinishCmd, nil); err == nil {
		t.Error("`effort finish` with no initiative must be refused")
	}
	if err := effortFinishCmd.Args(effortFinishCmd, []string{"e1"}); err != nil {
		t.Errorf("`effort finish e1` refused: %v", err)
	}
}

func kickoffEffort() *waveobj.Effort {
	return &waveobj.Effort{OID: "e1", Title: "Importer", Conductor: &waveobj.EffortConductor{
		Tab: "t1", HandoffTs: 1700000000000,
		Done: "the importer reads a 1 GB CSV in under a minute", NotDoing: "no new file formats", FailedIf: "it loses a row", Landing: "main",
	}}
}

func TestEffortShowKickoffPrintsTheFourAnswers(t *testing.T) {
	var out bytes.Buffer
	if err := effortShowKickoffDo(&out, kickoffEffort(), false); err != nil {
		t.Fatal(err)
	}
	want := "done: the importer reads a 1 GB CSV in under a minute\n" +
		"not doing: no new file formats\n" +
		"failed if: it loses a row\n" +
		"landing: main\n"
	if out.String() != want {
		t.Errorf("printed %q, want %q", out.String(), want)
	}
}

// an answer the person left empty says so, instead of printing a label with nothing after it
func TestEffortShowKickoffNamesAnEmptyAnswer(t *testing.T) {
	e := kickoffEffort()
	e.Conductor.NotDoing, e.Conductor.FailedIf = "", ""
	var out bytes.Buffer
	if err := effortShowKickoffDo(&out, e, false); err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"not doing: (none)\n", "failed if: (none)\n"} {
		if !strings.Contains(out.String(), want) {
			t.Errorf("printed %q, missing %q", out.String(), want)
		}
	}
}

// before the hand-off (or with no conductor at all) the command still exits 0, saying so
func TestEffortShowKickoffBeforeTheHandoff(t *testing.T) {
	for name, c := range map[string]*waveobj.EffortConductor{
		"no conductor":     nil,
		"still in kickoff": {Tab: "t1", Done: "half typed"},
	} {
		var out bytes.Buffer
		e := &waveobj.Effort{OID: "e1", Conductor: c}
		if err := effortShowKickoffDo(&out, e, false); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if want := "no kickoff handed off yet\n"; out.String() != want {
			t.Errorf("%s: printed %q, want %q", name, out.String(), want)
		}
	}
}

// --json prints the Conductor object, whatever it holds
func TestEffortShowKickoffJSONIsTheConductorObject(t *testing.T) {
	e := kickoffEffort()
	var out bytes.Buffer
	if err := effortShowKickoffDo(&out, e, true); err != nil {
		t.Fatal(err)
	}
	var got waveobj.EffortConductor
	if err := json.Unmarshal(out.Bytes(), &got); err != nil {
		t.Fatalf("not JSON: %v\n%s", err, out.String())
	}
	if got.Done != e.Conductor.Done || got.Landing != "main" || got.Tab != "t1" || got.HandoffTs != e.Conductor.HandoffTs {
		t.Errorf("JSON = %+v, want the Conductor %+v", got, *e.Conductor)
	}

	out.Reset()
	if err := effortShowKickoffDo(&out, &waveobj.Effort{OID: "e1"}, true); err != nil {
		t.Fatal(err)
	}
	if strings.TrimSpace(out.String()) != "null" {
		t.Errorf("--json with no conductor printed %q, want null", out.String())
	}
}

func TestEffortShowKickoffFlagAndPlainShowUnchanged(t *testing.T) {
	if effortShowCmd.Flags().Lookup("kickoff") == nil {
		t.Fatal("`effort show` has no --kickoff flag")
	}
	// the plain show does not print the kickoff: formatEffortShowWith is unchanged
	if strings.Contains(formatEffortShowWith(kickoffEffort(), nil), "the importer reads a 1 GB CSV") {
		t.Error("formatEffortShowWith prints the kickoff")
	}
}

// scriptEffortReground scripts the RPC the hook calls
func scriptEffortReground(t *testing.T, text string, rpcErr error) {
	t.Helper()
	old := effortRegroundRPC
	t.Cleanup(func() { effortRegroundRPC = old })
	effortRegroundRPC = func() (string, error) { return text, rpcErr }
}

func TestEffortRegroundCmdInjectWrapsTheTextAsAHookInjection(t *testing.T) {
	scriptEffortReground(t, "You are the conductor.", nil)
	var out bytes.Buffer
	effortRegroundDo(&out, true)
	var got struct {
		Hook struct {
			Event   string `json:"hookEventName"`
			Context string `json:"additionalContext"`
		} `json:"hookSpecificOutput"`
	}
	if err := json.Unmarshal(out.Bytes(), &got); err != nil {
		t.Fatalf("not JSON: %v\n%s", err, out.String())
	}
	if got.Hook.Event != "SessionStart" || got.Hook.Context != "You are the conductor." {
		t.Errorf("injection = %+v", got.Hook)
	}
}

func TestEffortRegroundCmdPrintsNothingForAnEmptyText(t *testing.T) {
	scriptEffortReground(t, "", nil)
	var out bytes.Buffer
	effortRegroundDo(&out, true)
	effortRegroundDo(&out, false)
	if out.Len() != 0 {
		t.Errorf("printed %q for a terminal that is no conductor's", out.String())
	}
}

// the hook never fails a session: an RPC error prints nothing
func TestEffortRegroundCmdSwallowsAnRPCError(t *testing.T) {
	scriptEffortReground(t, "stale text", errors.New("wavesrv is down"))
	var out bytes.Buffer
	effortRegroundDo(&out, true)
	if out.Len() != 0 {
		t.Errorf("printed %q after an RPC error", out.String())
	}
}

func TestEffortRegroundCmdWithoutInjectPrintsThePlainText(t *testing.T) {
	scriptEffortReground(t, "You are the conductor.", nil)
	var out bytes.Buffer
	effortRegroundDo(&out, false)
	if want := "You are the conductor.\n"; out.String() != want {
		t.Errorf("printed %q, want %q", out.String(), want)
	}
}

func TestEffortRegroundCmdIsHiddenAndTakesInject(t *testing.T) {
	if !effortRegroundCmd.Hidden {
		t.Error("`effort reground` is a hook, not a command people type: it must be hidden")
	}
	if effortRegroundCmd.Flags().Lookup("inject") == nil {
		t.Error("`effort reground` has no --inject flag")
	}
}
