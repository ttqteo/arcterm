// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestClaudeSessionSetRefusesWithNoBlock(t *testing.T) {
	old := RpcContext
	RpcContext = wshrpc.RpcContext{}
	t.Cleanup(func() { RpcContext = old })
	err := claudeSessionSetRun(nil, nil)
	if err == nil || !strings.Contains(err.Error(), "needs a block") {
		t.Fatalf("err = %v, want the block requirement named", err)
	}
}
