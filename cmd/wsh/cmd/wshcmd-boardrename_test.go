// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

func TestBoardByRefOrName(t *testing.T) {
	boards := []wshrpc.BoardInfo{
		{ID: "11111111", Name: "auth-flow-draft", Project: "notes"},
		{ID: "22222222", Name: "Flow", Project: "arcterm"},
		{ID: "33333333", Name: "flow ", Project: "docs"},
	}
	cases := []struct {
		arg, id, err string
	}{
		{arg: "board:22222222", id: "22222222"},
		{arg: "BOARD:33333333", id: "33333333"},
		{arg: " Auth-Flow-Draft ", id: "11111111"},
		{arg: "board:44444444", err: "no board has the id 44444444"},
		{arg: "nope", err: `no board is named "nope"`},
		{arg: "FLOW", err: "2 boards are named \"FLOW\"; pass one by its id:\n  board:22222222 (arcterm)\n  board:33333333 (docs)"},
	}
	for _, c := range cases {
		got, err := boardByRefOrName(boards, c.arg)
		if c.err != "" {
			if err == nil || !strings.Contains(err.Error(), c.err) {
				t.Errorf("%q: err %v, want %q", c.arg, err, c.err)
			}
			continue
		}
		if err != nil || got.ID != c.id {
			t.Errorf("%q: got %+v %v, want %s", c.arg, got, err, c.id)
		}
	}
}
