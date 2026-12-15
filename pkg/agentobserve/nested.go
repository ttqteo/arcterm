// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentobserve

import (
	"errors"
	"os"
	"strings"

	"github.com/shirou/gopsutil/v4/process"
)

// A claude session started inside another one (a `claude -p` an agent's Bash tool runs, an interactive claude it
// opens) inherits its terminal's WAVETERM_BLOCKID, so its hooks reported into the agent's block as if they were the
// agent: its state, its transcript path (Chat then showed the nested conversation) and its `wsh agentctl` stream,
// which replaced the agent's own and took it away when the nested session ended. Hooks and agentctl ask
// NestedSession first and leave the block to the session that runs in it.

// maxNestedAncestors bounds the walk: hook → its shell → claude → the Bash tool's shell → the outer claude fits
// with room to spare.
const maxNestedAncestors = 12

// procLink is one process on the way up from the caller: its name and its command line.
type procLink struct {
	name, cmdline string
}

// isClaude reports whether p is a claude process. Its executable name alone misses the native install on a Mac,
// whose ~/.local/bin/claude links to versions/<version>: the process is named "2.1.322" there, and only its
// command line's first word still reads claude.
func (p procLink) isClaude() bool {
	return IsClaude(p.name, p.cmdline)
}

// NestedSession reports whether the calling process (a hook, `wsh agentctl`) belongs to a claude session that runs
// inside another claude session. A session the daemon hosts is not nested: the claude processes above it are the
// daemon's pty host and the daemon itself, which run no conversation.
//
// A print-mode claude (`claude -p`, which exports CLAUDE_CODE_ENTRYPOINT=sdk-cli to its hooks over the agent's cli)
// counts as nested without the walk: it runs no session a person types into, so it is never the block's agent, and
// on Windows the walk loses it. Under Git Bash a pipeline or `timeout` puts an MSYS fork stub between the nested
// claude and the outer shell, and the stub has exited by the time a hook walks up, so the chain ends before it reaches
// the agent's claude. A `timeout 150 claude --resume … --fork-session -p … | node` an agent ran reported into its
// block that way: the agent read idle under the nested session's title, every tool hook of its own turn was dropped
// as out of turn, and Chat showed the nested conversation with your message stuck at Sending… (2026-11-12).
//
// An interactive claude gets no such shortcut, and the same broken chain hides its outer claude. What still tells it
// apart is CLAUDE_CODE_EXECPATH: Claude Code exports it to the commands its tools run, not to its own hooks (2.1.347),
// so a hook that has it runs under a session some claude's tool started. When the walk finds no outer claude, such a
// session is nested if its chain ended on a parent pid that no longer exists (a walk that reached pid 1 or the depth
// limit ended normally, as an orphan does on Unix) and no process in it is wavesrv: an agent's own claude, a run worker
// or one the person starts in a block always has wavesrv above it, and a person's own shell has no EXECPATH, because
// shellenv.rs scrubs it.
func NestedSession() bool {
	return nestedSession(os.Getenv("CLAUDE_CODE_ENTRYPOINT"), os.Getenv("CLAUDE_CODE_EXECPATH"), func() ([]procLink, bool) {
		return ancestors(int32(os.Getppid()), maxNestedAncestors)
	})
}

// nestedSession is NestedSession over the caller's CLAUDE_CODE_ENTRYPOINT and CLAUDE_CODE_EXECPATH and a walk taken
// only when it is needed. The walk returns the chain, nearest first, and whether it ended on a gone parent pid.
func nestedSession(entrypoint, execPath string, walk func() ([]procLink, bool)) bool {
	if IsHeadlessEntrypoint(entrypoint) {
		return true
	}
	chain, gone := walk()
	switch outerOf(chain) {
	case outerAgent:
		return true
	case outerHost:
		return false
	}
	return execPath != "" && gone && !hasWavesrv(chain)
}

// nestedIn is NestedSession over the chain of processes above the caller, nearest first, whatever its environment.
func nestedIn(chain []procLink) bool {
	return outerOf(chain) == outerAgent
}

// outer is what the nearest claude above the session the caller belongs to is.
type outer int

const (
	outerNone  outer = iota // no claude above the session: the chain may still have been cut short
	outerHost               // the daemon or its pty host, which run no conversation
	outerAgent              // another session, whose block this one inherited
)

// outerOf classifies the first claude above the session the caller belongs to, which is the first claude in chain.
func outerOf(chain []procLink) outer {
	inSession := false
	for _, p := range chain {
		if !p.isClaude() {
			continue
		}
		if !inSession {
			inSession = true // the session the caller belongs to
			continue
		}
		if PtyHostKey(p.cmdline) != "" || isDaemon(cmdTokens(p.cmdline)) {
			return outerHost
		}
		return outerAgent
	}
	return outerNone
}

// hasWavesrv reports whether a process in chain is arcterm's backend (wavesrv.x64.exe, wavesrv.arm64): a session whose
// chain passes it runs in an arcterm block as the agent, not under one.
func hasWavesrv(chain []procLink) bool {
	for _, p := range chain {
		if strings.HasPrefix(strings.ToLower(p.name), "wavesrv") {
			return true
		}
	}
	return false
}

// ancestors walks up from pid, nearest first, for at most max processes. gone reports that the walk ended on a pid
// whose process no longer exists, as a Git Bash fork stub's parent does once the stub has exited, and not at pid 1, at
// a process whose parent it could not read, or at the limit.
func ancestors(pid int32, max int) (chain []procLink, gone bool) {
	for range max {
		p, err := process.NewProcess(pid)
		if err != nil {
			gone = errors.Is(err, process.ErrorProcessNotRunning)
			break
		}
		name, _ := p.Name()
		cmdline, _ := p.Cmdline()
		chain = append(chain, procLink{name: name, cmdline: cmdline})
		ppid, err := p.Ppid()
		if err != nil || ppid <= 1 || ppid == pid {
			break
		}
		pid = ppid
	}
	return chain, gone
}
