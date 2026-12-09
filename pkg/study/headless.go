// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

// The headless runner: haiku in a claude of wavesrv's own, for what no agent's mod answers (a note Chat is looking at
// that the mod did not make, the daily practice's questions and checks, the interview index's tags). The way of
// chatsuggest.RunClaude: no tools, no MCP servers, no settings (so no hooks and no plugins), its own system prompt, an
// empty working folder (no project CLAUDE.md, no auto memory). It takes 3-5 s and holds ~470 MB while it runs
// (measured 2026-11-18 for chatsuggest), so at most two run at once.

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/consult"
)

const (
	// HeadlessModel is the alias the call runs on: a correction or a summary of a few lines is no work for a bigger model
	HeadlessModel = "haiku"
	// HeadlessEffort is how hard it thinks first: low, as the answers are short tagged lines
	HeadlessEffort = "low"
	// the calls let run at once
	headlessParallel = 2
	// a call that has not answered by then is dropped
	headlessTimeout = 60 * time.Second
)

// Runner makes one model call: the system prompt and the prompt in, the model's whole answer out. Every function of this
// package that runs a model takes one, so a test stubs it; RunHeadless is the production one.
type Runner func(ctx context.Context, system, prompt string) (string, error)

var _ Runner = RunHeadless

// the slots of RunHeadless, shared by every caller in the process
var headlessSlots = make(chan struct{}, headlessParallel)

// headlessWorkDir is the call's working folder: empty, so claude finds no CLAUDE.md and no auto memory for it.
var headlessWorkDir = sync.OnceValues(func() (string, error) {
	dir := filepath.Join(os.TempDir(), "arc-study")
	return dir, os.MkdirAll(dir, 0o700)
})

// the claude call itself, a variable so a test can stand in for the process
var execHeadless = func(ctx context.Context, system, prompt string) (string, error) {
	spec, ok := consult.SpecFor("claude")
	if !ok {
		return "", errors.New("study: claude has no headless spec")
	}
	dir, err := headlessWorkDir()
	if err != nil {
		return "", err
	}
	spec.BaseArgs = append(consult.ClaudeArgs(consult.CallOpts{Model: HeadlessModel}),
		"--setting-sources", "", "--system-prompt", system, "--no-session-persistence", "--disable-slash-commands",
		"--effort", HeadlessEffort)
	out, err := consult.Run(ctx, spec, dir, prompt, func(string) {})
	return strings.TrimSpace(out), err
}

// RunHeadless runs claude on haiku with system as its system prompt and prompt as the message, and answers its text.
// At most two calls run at once; one that waits for a slot or runs past a minute is dropped with ctx's error. A prompt
// from BuildCall opens with its own line, so a message that starts with "-" is no flag for claude.
func RunHeadless(ctx context.Context, system, prompt string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, headlessTimeout)
	defer cancel()
	select {
	case headlessSlots <- struct{}{}:
	case <-ctx.Done():
		return "", ctx.Err()
	}
	defer func() { <-headlessSlots }()
	return execHeadless(ctx, system, prompt)
}
