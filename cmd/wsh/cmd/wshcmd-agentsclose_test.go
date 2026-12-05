// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"bytes"
	"errors"
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// scriptAgentsClose scripts who is calling and what the RPC answers, and records what it was sent.
func scriptAgentsClose(t *testing.T, rpcErr error) *[]wshrpc.CommandAgentsCloseData {
	t.Helper()
	oldFrom, oldRPC := agentsCloseFrom, agentsCloseRPC
	t.Cleanup(func() { agentsCloseFrom, agentsCloseRPC = oldFrom, oldRPC })
	sent := &[]wshrpc.CommandAgentsCloseData{}
	agentsCloseFrom = func() (*waveobj.ORef, error) {
		oref := waveobj.MakeORef(waveobj.OType_Block, "a0000000-0000-4000-8000-000000000001")
		return &oref, nil
	}
	agentsCloseRPC = func(data wshrpc.CommandAgentsCloseData) error {
		*sent = append(*sent, data)
		return rpcErr
	}
	return sent
}

func TestAgentsCloseNamesTheClosedWorker(t *testing.T) {
	sent := scriptAgentsClose(t, nil)
	var out bytes.Buffer
	if err := agentsCloseDo(&out, "bbbb2222"); err != nil {
		t.Fatal(err)
	}
	if out.String() != "closed worker bbbb2222\n" {
		t.Errorf("printed %q, want %q", out.String(), "closed worker bbbb2222\n")
	}
	want := wshrpc.CommandAgentsCloseData{Tab: "bbbb2222", FromORef: "block:a0000000-0000-4000-8000-000000000001"}
	if len(*sent) != 1 || (*sent)[0] != want {
		t.Errorf("sent %+v, want [%+v]", *sent, want)
	}
}

// a refusal is the command's error, so it exits non-zero and the caller reads why; nothing is printed as closed
func TestAgentsCloseReturnsARefusal(t *testing.T) {
	scriptAgentsClose(t, errors.New("worker bbbb2222 is working: wait for its turn to end"))
	var out bytes.Buffer
	err := agentsCloseDo(&out, "bbbb2222")
	if err == nil || !strings.Contains(err.Error(), "is working") {
		t.Fatalf("err = %v, want the server's refusal", err)
	}
	if out.Len() != 0 {
		t.Errorf("printed %q after a refusal", out.String())
	}
}

func TestAgentsCloseNeedsAnAgentsTerminal(t *testing.T) {
	sent := scriptAgentsClose(t, nil)
	agentsCloseFrom = func() (*waveobj.ORef, error) { return nil, errors.New("resolving blockid: no block") }
	var out bytes.Buffer
	if err := agentsCloseDo(&out, "bbbb2222"); err == nil || len(*sent) != 0 {
		t.Fatalf("err = %v, sent %v: want an error and no call", err, *sent)
	}
}
