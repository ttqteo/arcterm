// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package jobmeter measures how much memory each Bash-tool command of an agent peaks at. One poll finds the
// shell each agent's Bash tool started, adds up its process tree on every poll while it runs, and reports the
// largest sum once it has gone, so the heavy-job queue can plan with what a command really took.
package jobmeter

import (
	"context"
	"log"
	"maps"
	"runtime"
	"slices"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/memusage"
	"github.com/wavetermdev/waveterm/pkg/resmon"
)

const (
	defaultPoll = 2 * time.Second

	imageBash = "bash.exe"
)

// Agent is one agent to watch: the block it runs in and the agent's own process.
type Agent struct {
	BlockId string
	Pid     int32 // the agent's own process (memusage.AgentPid), not the block's root
}

// Done is one measured command that has ended. Peak is the largest sum, in bytes, of its process tree over the
// polls it was seen in.
type Done struct {
	BlockId string
	Command string
	Peak    uint64
	// Docker: a Docker client ran in its tree (dockerClients). What its containers, image loads and builds took is
	// in Docker's daemon, on Windows and macOS a VM, outside the tree, so Peak is only the clients' share of it.
	Docker bool
}

// Config wires the meter to its surroundings.
type Config struct {
	Agents func(t memusage.Table) []Agent // the agents to watch, given this poll's table
	OnDone func(Done)                     // a measured command ended; called outside any lock
	Poll   time.Duration                  // 0 is 2 s
	// Wants says whether a command's peak is worth measuring; a command it refuses is never sampled and never reported.
	// It is asked once per shell, when the shell is first found under an agent, with the command Done.Command would
	// carry. nil measures every command.
	Wants func(command string) bool
}

// seams is everything one poll reads from the machine besides the process table, so a test scripts a poll with no
// real processes.
type seams struct {
	argv      func(pid int32) []string
	footprint func(pid int32) (uint64, bool)
	// Windows only (both nil elsewhere): Git Bash starts a task's real work outside the bash's Windows tree, and
	// only MSYS process groups tie it back. psBeside is the ps.exe beside an MSYS bash ("" when none), and msys
	// reads that install's process table with it.
	psBeside func(bashExe string) string
	msys     func(ps string) []resmon.MsysProc
}

func liveSeams(ctx context.Context) seams {
	s := seams{
		argv:      func(pid int32) []string { return resmon.ReadArgv(int(pid)) },
		footprint: memusage.JobFootprint,
	}
	if runtime.GOOS == "windows" {
		s.psBeside = resmon.MsysPsBeside
		lastErr := ""
		s.msys = func(ps string) []resmon.MsysProc {
			procs, err := resmon.ReadMsysProcs(ctx, ps)
			if err != nil {
				if msg := err.Error(); msg != lastErr && ctx.Err() == nil {
					log.Printf("jobmeter: reading the msys process table with %s: %v", ps, err)
					lastErr = msg
				}
				return nil
			}
			lastErr = ""
			return procs
		}
	}
	return s
}

// shell is a Bash-tool command being measured: the shell claude code started for it, a child of its agent.
type shell struct {
	block   string
	agent   int32 // the agent pid the shell was found under
	command string
	peak    uint64
	docker  bool   // a Docker client was seen in its tree
	sampled bool   // a footprint was read at least once
	ps      string // the MSYS install's ps.exe, once a bash in the shell's tree has one beside it
}

// meter is the state kept between polls. One goroutine (Run) uses it.
type meter struct {
	shells map[int32]*shell
	// refused are the Bash-tool shells wants turned away, by pid, each with the agent it was found under: never
	// sampled and never reported, and kept so wants is not asked about the same shell on every poll.
	refused map[int32]int32
	argvs   map[int32][]string        // each process's argv, read once
	wants   func(command string) bool // Config.Wants; nil wants every command
}

func newMeter() *meter {
	return &meter{shells: map[int32]*shell{}, refused: map[int32]int32{}, argvs: map[int32][]string{}}
}

// argvOf is pid's argv. It is read once and kept until pid leaves the process table; a read that found nothing (the
// process was just starting, or is not ours) is tried again on the next poll.
func (m *meter) argvOf(pid int32, s seams) []string {
	if argv, ok := m.argvs[pid]; ok {
		return argv
	}
	argv := s.argv(pid)
	if len(argv) > 0 {
		m.argvs[pid] = argv
	}
	return argv
}

// step is one poll over the process table t: it finds the Bash-tool shells newly under agents, adds up each
// shell's tree, and returns the commands whose shell has gone since the last poll, in shell pid order. A command
// that was never sampled is not returned. A shell whose command m.wants turns away is asked about once, when it is
// found, and then left alone: no footprint, no MSYS table, no Done.
func (m *meter) step(t memusage.Table, agents []Agent, s seams) []Done {
	for pid := range m.argvs {
		if !t.Has(pid) {
			delete(m.argvs, pid)
		}
	}

	// a shell that left the table, or whose parent is no longer its agent (its pid is someone else's now), is over
	var done []Done
	for _, pid := range slices.Sorted(maps.Keys(m.shells)) {
		sh := m.shells[pid]
		if parent, ok := t.Parent(pid); ok && parent == sh.agent {
			continue
		}
		delete(m.shells, pid)
		if sh.sampled {
			done = append(done, Done{BlockId: sh.block, Command: sh.command, Peak: sh.peak, Docker: sh.docker})
		}
	}
	// a refused shell ends by the same rule, and reports nothing
	for pid, agent := range m.refused {
		if parent, ok := t.Parent(pid); !ok || parent != agent {
			delete(m.refused, pid)
		}
	}

	for _, a := range agents {
		for _, kid := range t.Children(a.Pid) {
			if _, ok := m.shells[kid]; ok {
				continue
			}
			if _, ok := m.refused[kid]; ok {
				continue
			}
			argv := m.argvOf(kid, s)
			command, ok := resmon.EvalCommand(argv)
			if !ok {
				continue
			}
			command = resmon.HeldOriginal(command)
			if strings.TrimSpace(command) == "" {
				continue
			}
			if m.wants != nil && !m.wants(command) {
				m.refused[kid] = a.Pid
				continue
			}
			m.shells[kid] = &shell{block: a.BlockId, agent: a.Pid, command: command}
		}
	}

	msysTables := map[string][]resmon.MsysProc{} // each install's table, read at most once this poll
	for _, pid := range slices.Sorted(maps.Keys(m.shells)) {
		sh := m.shells[pid]
		var sum uint64
		read := false
		for _, p := range m.treeOf(t, pid, sh, s, msysTables) {
			if n, ok := s.footprint(p); ok {
				sum += n
				read = true
			}
			if !sh.docker {
				sh.docker = isDockerClient(m.argvOf(p, s))
			}
		}
		if read {
			sh.sampled = true
			sh.peak = max(sh.peak, sum)
		}
	}
	return done
}

// treeOf is the shell and its Windows descendants, then, where Git Bash runs, each MSYS group member's tree: the
// process groups the shell's tree leads hold what the command really runs.
func (m *meter) treeOf(t memusage.Table, root int32, sh *shell, s seams, tables map[string][]resmon.MsysProc) []int32 {
	tree := t.Tree(root)
	if s.msys == nil || s.psBeside == nil {
		return tree
	}
	if sh.ps == "" {
		for _, p := range tree {
			argv := m.argvOf(p, s)
			if len(argv) == 0 || !isBash(argv[0]) {
				continue
			}
			if sh.ps = s.psBeside(argv[0]); sh.ps != "" {
				break
			}
		}
	}
	if sh.ps == "" {
		return tree
	}
	procs, ok := tables[sh.ps]
	if !ok {
		procs = s.msys(sh.ps)
		tables[sh.ps] = procs
	}
	pids := make([]int, len(tree))
	seen := make(map[int32]bool, len(tree))
	for i, p := range tree {
		pids[i] = int(p)
		seen[p] = true
	}
	for _, w := range resmon.MsysGroupPids(procs, pids) {
		for _, p := range t.Tree(int32(w)) {
			if !seen[p] {
				seen[p] = true
				tree = append(tree, p)
			}
		}
	}
	return tree
}

// dockerClients are the programs whose work runs in Docker's daemon rather than in their own process: kind's nodes
// are containers too. Run 40bd8364's kind-e2e.sh (2026-11-28) loaded images into kind until Claude Code stopped it for
// low memory, while its tree held little more than the clients.
var dockerClients = map[string]bool{"docker": true, "docker-compose": true, "kind": true}

// isDockerClient reports whether argv runs one of dockerClients, by any path, with or without .exe.
func isDockerClient(argv []string) bool {
	if len(argv) == 0 {
		return false
	}
	name := argv[0]
	if i := strings.LastIndexAny(name, `\/`); i >= 0 {
		name = name[i+1:]
	}
	name = strings.ToLower(name)
	return dockerClients[strings.TrimSuffix(name, ".exe")]
}

// isBash reports whether argv0 is a bash.exe, whichever way its path is written.
func isBash(argv0 string) bool {
	if i := strings.LastIndexAny(argv0, `\/`); i >= 0 {
		argv0 = argv0[i+1:]
	}
	return strings.EqualFold(argv0, imageBash)
}

// poll reads the process table once and reports the commands that ended.
func (m *meter) poll(cfg Config, s seams, lastErr *string) {
	if cfg.Agents == nil && len(m.shells) == 0 {
		return
	}
	t, err := memusage.ReadTable()
	if err != nil {
		if msg := err.Error(); msg != *lastErr {
			log.Printf("jobmeter: reading the process table: %v", err)
			*lastErr = msg
		}
		return
	}
	*lastErr = ""
	var agents []Agent
	if cfg.Agents != nil {
		agents = cfg.Agents(t)
	}
	for _, d := range m.step(t, agents, s) {
		if cfg.OnDone != nil {
			cfg.OnDone(d)
		}
	}
}

// Run polls until ctx ends.
func Run(ctx context.Context, cfg Config) {
	every := cfg.Poll
	if every <= 0 {
		every = defaultPoll
	}
	m := newMeter()
	m.wants = cfg.Wants
	s := liveSeams(ctx)
	tick := time.NewTicker(every)
	defer tick.Stop()
	lastErr := ""
	for ctx.Err() == nil {
		m.poll(cfg, s, &lastErr)
		select {
		case <-ctx.Done():
		case <-tick.C:
		}
	}
}
