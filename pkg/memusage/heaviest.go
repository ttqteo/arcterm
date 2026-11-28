// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package memusage

import (
	"path/filepath"
	"slices"
	"strings"
)

const shortCommandRunes = 60

// Heaviest is root's descendant (root left out) with the largest footprint: what the tray's Free up offers to stop
// (spec 2026-10-15-tray-popover-design.md). ok is false when no descendant has a reading.
func Heaviest(t Table, root int32, footprint func(pid int32) (uint64, bool)) (pid int32, bytes uint64, ok bool) {
	for _, p := range t.Tree(root) {
		if p == root {
			continue
		}
		b, read := footprint(p)
		if !read {
			continue
		}
		if !ok || b > bytes {
			pid, bytes, ok = p, b, true
		}
	}
	return pid, bytes, ok
}

// IsDescendant says whether pid is still under root now: never root itself, so a stop cannot end the agent.
func IsDescendant(t Table, root, pid int32) bool {
	return pid != root && slices.Contains(t.Tree(root), pid)
}

// Proc is what AgentPid reads of one process: its executable's name and its command line.
type Proc struct {
	Name string
	Args []string
}

// maxWrapperDepth bounds AgentPid's walk. The longest real chain seen is five wrappers (sh, npx, sh, a node launcher,
// then the agent); a cycle in a bad table cannot keep it going.
const maxWrapperDepth = 8

// AgentPid is the agent's own process under its block's root. An agent block runs `$SHELL -c <cmd>`
// (pkg/shellexec/shellexec.go): bash and zsh exec the command, so the root can be the agent, but fish and pwsh keep
// the shell, and a wrapper agent adds more: a .cmd shim runs under cmd.exe, npx runs the package bin through another
// shell, and npm-installed codex is a node launcher that spawns the native binary. The walk steps from the root to its
// one child while the process wraps it (Wraps), at most maxWrapperDepth times. Heaviest and IsDescendant take this
// pid, so Free up never offers the agent itself and a stop never ends it. proc is asked only about the walked chain.
func AgentPid(t Table, root int32, proc func(pid int32) Proc) int32 {
	agent := root
	for range maxWrapperDepth {
		kids := t.children[agent]
		if len(kids) != 1 || !Wraps(proc(agent), proc(kids[0])) {
			break
		}
		agent = kids[0]
	}
	return agent
}

// wrapperShells are the shells (and cmd.exe) an agent can sit under; npm and npx are named for a platform that shows
// them by their own name rather than as node.
var wrapperShells = map[string]bool{
	"sh": true, "bash": true, "zsh": true, "dash": true, "ksh": true, "fish": true, "nu": true,
	"pwsh": true, "powershell": true, "cmd": true, "npm": true, "npx": true,
}

// Wraps says whether p, whose one child is child, only launches it: a shell, npm or npx, or a node launcher. node is a
// launcher when it runs npm or npx, or a script named after the program it spawned (codex.js spawning codex, or
// codex-x86_64-…); node running any other script (claude's cli.js) is an agent itself.
func Wraps(p, child Proc) bool {
	name := progName(p.Name)
	if wrapperShells[name] {
		return true
	}
	if name != "node" && name != "nodejs" {
		return false
	}
	script := nodeScript(p.Args)
	if script == "" {
		return false
	}
	if script == "npm" || script == "npx" || script == "npm-cli" || script == "npx-cli" {
		return true
	}
	kid := progName(child.Name)
	return kid == script || strings.HasPrefix(kid, script+"-")
}

// progName is an executable's file name, lower case, without a directory or .exe
func progName(s string) string {
	if i := strings.LastIndexAny(s, `/\`); i >= 0 {
		s = s[i+1:]
	}
	return strings.TrimSuffix(strings.ToLower(s), ".exe")
}

// nodeScript is the script a node command line runs, as a program name without .js/.cjs/.mjs: its first argument
// after the flags; "" when it runs none.
func nodeScript(args []string) string {
	for _, a := range args[min(1, len(args)):] {
		if strings.HasPrefix(a, "-") {
			continue
		}
		s := progName(a)
		for _, ext := range []string{".js", ".cjs", ".mjs"} {
			s = strings.TrimSuffix(s, ext)
		}
		return s
	}
	return ""
}

// ShortCommand is a command line as a row shows it: the program's file name, then its arguments, cut to 60 runes.
func ShortCommand(args []string) string {
	if len(args) == 0 {
		return ""
	}
	// filepath.Base does not split a Windows path on a Mac or the other way round
	prog := args[0]
	if i := strings.LastIndexAny(prog, `/\`); i >= 0 {
		prog = prog[i+1:]
	}
	s := strings.Join(append([]string{filepath.Clean(prog)}, args[1:]...), " ")
	if r := []rune(s); len(r) > shortCommandRunes {
		return string(r[:shortCommandRunes-1]) + "…"
	}
	return s
}
