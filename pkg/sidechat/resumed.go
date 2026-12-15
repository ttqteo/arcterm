// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package sidechat

// ResumedArgs is the claude flags of the "Ask the whole session" call, which a sleeping agent's side chat runs in place of
// a wake: one headless fork of the agent's own session file. They go in consult.CallOpts.ExtraArgs, and consult adds the
// rest: `--tools ""` and `--strict-mcp-config` (so no tools and no MCP servers) when Tools is empty, and
// `--include-partial-messages` when OnText is set.
//
//   - `--resume <session> --fork-session` reads the whole session into a new one of its own, so the agent's file is never
//     written to;
//   - `--no-session-persistence` keeps even that new one off the disk;
//   - `--setting-sources=` (one argument: an empty one is lost through cmd on Windows and the next flag would become its
//     value) loads no settings, so no hooks, plugins or arc mod run in the fork, and `--disable-slash-commands` no skills.
//
// There is no `--system-prompt`, unlike RunSonnet's: the session keeps its own, and the rules of a /btw reach it in the
// prompt (ForkPrompt). model is the agent's own, when its command line named one, and then goes last as `--model <model>`;
// "" leaves the choice to claude. A call with no session has nothing to fork, so ResumedArgs answers nil for it, rather than
// a `--resume` whose value would be the next flag.
//
// The set was run against a throwaway session on 2026-12-15 (claude 2.1.347): the session had run one tool, and the fork
// named that tool call, streamed its text and left no session file behind.
func ResumedArgs(session, model string) []string {
	if session == "" {
		return nil
	}
	args := []string{"--resume", session, "--fork-session", "--no-session-persistence", "--setting-sources=", "--disable-slash-commands"}
	if model != "" {
		args = append(args, "--model", model)
	}
	return args
}
