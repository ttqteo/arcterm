// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package cmd

import (
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// sideChatNoStdin fails the test that reads it: --error must not touch stdin, which may never close
type sideChatNoStdin struct{}

func (sideChatNoStdin) Read([]byte) (int, error) { panic("stdin was read") }

func TestSideChatEndDataReadsTheAnswerFromStdin(t *testing.T) {
	answer := "Because the TTL is read once.\nSee `ttl.go`.\n"
	data, err := buildSideChatEndData("blk-1", "msg-9", "", 4321, strings.NewReader(answer))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := wshrpc.CommandSideChatEndData{BlockId: "blk-1", Key: "msg-9", Text: answer, Tokens: 4321}
	if data != want {
		t.Fatalf("data = %+v, want %+v (the answer whole, newlines and all)", data, want)
	}
}

// --error means the fork gave no answer: stdin is not read (it may never close) and no text is sent
func TestSideChatEndDataWithAnErrorReadsNoStdin(t *testing.T) {
	data, err := buildSideChatEndData("blk-1", "msg-9", "this session has not finished a turn", 0, sideChatNoStdin{})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	want := wshrpc.CommandSideChatEndData{BlockId: "blk-1", Key: "msg-9", Error: "this session has not finished a turn"}
	if data != want {
		t.Fatalf("data = %+v, want %+v", data, want)
	}
}

func TestSideChatEndDataKeepsTheTokensOfAFailedFork(t *testing.T) {
	data, err := buildSideChatEndData("blk-1", "msg-9", "the API answered an error (529)", 120, sideChatNoStdin{})
	if err != nil || data.Tokens != 120 || data.Error == "" {
		t.Fatalf("data = %+v, error %v, want the error and the 120 tokens", data, err)
	}
}

func TestSideChatEndDataRefuses(t *testing.T) {
	if _, err := buildSideChatEndData("", "k", "", 0, strings.NewReader("x")); err == nil || !strings.Contains(err.Error(), "block") {
		t.Errorf("no block: want an error naming the block, got %v", err)
	}
	if _, err := buildSideChatEndData("blk", "", "", 0, strings.NewReader("x")); err == nil || !strings.Contains(err.Error(), "--key") {
		t.Errorf("no key: want an error naming --key, got %v", err)
	}
	if _, err := buildSideChatEndData("blk", "k", "", -1, strings.NewReader("x")); err == nil || !strings.Contains(err.Error(), "--tokens") {
		t.Errorf("negative tokens: want an error naming --tokens, got %v", err)
	}
	over := strings.NewReader(strings.Repeat("a", chatSuggestMaxStdinBytes+1))
	if _, err := buildSideChatEndData("blk", "k", "", 0, over); err == nil || !strings.Contains(err.Error(), "over") {
		t.Errorf("stdin over the cap: want an error, got %v", err)
	}
	// a refusal for no block comes before stdin is read
	if _, err := buildSideChatEndData("", "k", "", 0, sideChatNoStdin{}); err == nil {
		t.Error("no block: want an error")
	}
}

// the command is registered, hidden, and takes the three flags the mod passes
func TestSideChatEndCommandIsRegisteredAndHidden(t *testing.T) {
	found, _, err := rootCmd.Find([]string{"sidechat", "end"})
	if err != nil || found != sideChatEndCmd {
		t.Fatalf("rootCmd.Find(sidechat end) = %v, %v, want the end command", found, err)
	}
	if !sideChatCmd.Hidden || !sideChatEndCmd.Hidden {
		t.Error("the sidechat commands are meant for the mod, not for the person's --help")
	}
	for _, flag := range []string{"key", "error", "tokens"} {
		if sideChatEndCmd.Flags().Lookup(flag) == nil {
			t.Errorf("sidechat end has no --%s", flag)
		}
	}
}
