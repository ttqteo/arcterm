// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package devservers

import (
	"context"
	"fmt"
	"os"

	"github.com/shirou/gopsutil/v4/host"
	"github.com/shirou/gopsutil/v4/net"
	"github.com/shirou/gopsutil/v4/process"

	"github.com/wavetermdev/waveterm/pkg/agentobserve"
	"github.com/wavetermdev/waveterm/pkg/memusage"
)

// List returns the servers listening in the project at cwd, and those started by the agent in block blockId, whose
// process wavesrv started as agentPid (0: none known, and the claude processes are scanned for the one in that block).
// An empty cwd falls back to the agent process's cwd. A process the OS won't describe (another user's, say) is read as
// far as it allows: one whose cwd can't be read just isn't in the project. holders maps arcterm blocks' shell pids to
// their blocks: a server a terminal block holds (and the agent didn't start) carries it as its owner.
func List(ctx context.Context, cwd, blockId string, agentPid int32, holders map[int32]ServerOwner) ([]Server, error) {
	listeners, err := readListeners(ctx)
	if err != nil {
		return nil, err
	}
	if len(listeners) == 0 {
		return []Server{}, nil
	}
	root := cwd
	if blockId != "" && (agentPid == 0 || root == "") {
		// an enumerate error leaves the agent unknown: the listing still goes by cwd
		if agents, err := agentobserve.EnumerateAgents(); err == nil {
			want := agentobserve.NormalizeBlockID(blockId)
			for _, a := range agents {
				if a.BlockID != want {
					continue
				}
				if agentPid == 0 {
					agentPid = a.Pid
				}
				if root == "" {
					root = a.Cwd
				}
				break
			}
		}
	}
	// one process snapshot for every parent the walk asks: gopsutil's Ppid takes a snapshot of every process on
	// Windows for each process it asks about. Without the table each process is asked on its own.
	table, terr := memusage.ReadTable()
	parent := func(ctx context.Context, p *process.Process) (int32, error) {
		if terr == nil {
			if ppid, ok := table.Parent(p.Pid); ok {
				return ppid, nil
			}
		}
		return p.PpidWithContext(ctx)
	}
	procs, err := readProcs(ctx, listeners, parent)
	if err != nil {
		return nil, err
	}
	return Select(root, agentPid, procs, listeners, holders), nil
}

// OSProcProbe is the machine's process list for ListDetached, read once: pids come from one memusage table, and the
// creation time is asked of gopsutil only for a pid the table has (a table per pid would snapshot every process each
// time). When the table can't be read there is no probe: it returns nil and the error, and the caller passes the nil
// to ListDetached, which then stops nothing and migrates nothing. A boot time that can't be read is left 0.
func OSProcProbe(ctx context.Context) (*ProcProbe, error) {
	table, err := memusage.ReadTable()
	if err != nil {
		return nil, err
	}
	var bootMs int64
	if boot, err := host.BootTimeWithContext(ctx); err == nil {
		bootMs = int64(boot) * 1000
	}
	return &ProcProbe{
		BootMs: bootMs,
		Alive:  table.Has,
		CreateMs: func(pid int32) (int64, bool) {
			if !table.Has(pid) {
				return 0, false
			}
			ct, err := (&process.Process{Pid: pid}).CreateTimeWithContext(ctx)
			return ct, err == nil
		},
	}, nil
}

// readListeners is every listening TCP socket with a known pid.
func readListeners(ctx context.Context) ([]Listener, error) {
	conns, err := net.ConnectionsWithContext(ctx, "tcp")
	if err != nil {
		return nil, err
	}
	var listeners []Listener
	for _, c := range conns {
		if c.Status == "LISTEN" && c.Pid > 0 {
			listeners = append(listeners, Listener{Pid: c.Pid, Port: c.Laddr.Port})
		}
	}
	return listeners, nil
}

// machine is ListAll's reader; it keeps its cache between polls
var machine = &machineLister{
	listeners: readListeners,
	table:     memusage.ReadTable,
	createMs: func(ctx context.Context, pid int32) (int64, bool) {
		ct, err := (&process.Process{Pid: pid}).CreateTimeWithContext(ctx)
		return ct, err == nil
	},
	detail: func(ctx context.Context, pid int32) (Proc, bool) {
		p := &process.Process{Pid: pid}
		name, err := p.NameWithContext(ctx)
		if err != nil {
			return Proc{}, false
		}
		out := Proc{Pid: pid, Name: name}
		out.Cmdline, _ = p.CmdlineWithContext(ctx)
		out.Cwd, _ = p.CwdWithContext(ctx)
		// a process started outside arcterm whose output went to a file (a redirect, a Claude background task's
		// .output) has that file as its log
		out.LogFile = stdoutFile(pid)
		return out, true
	},
	repos: newRepoFinder(),
}

// ListAll is every listening process the account can read, with its repo and owner. holders maps arcterm blocks'
// shell pids to their blocks.
func ListAll(ctx context.Context, holders map[int32]ServerOwner) ([]Server, error) {
	return machine.list(ctx, holders)
}

// readProcs reads every listener's process and its ancestors, up to maxAncestorHops above each. A process is read
// once however many chains pass through it; one that can't be opened is left out.
func readProcs(ctx context.Context, listeners []Listener, parent parentReader) (map[int32]Proc, error) {
	procs := map[int32]Proc{}
	unreadable := map[int32]bool{}
	for _, l := range listeners {
		pid := l.Pid
		for hops := 0; hops <= maxAncestorHops && pid > 0; hops++ {
			if err := ctx.Err(); err != nil {
				return nil, err
			}
			p, ok := procs[pid]
			if !ok {
				if unreadable[pid] {
					break
				}
				if p, ok = readProc(ctx, pid, parent); !ok {
					unreadable[pid] = true
					break
				}
				procs[pid] = p
			}
			pid = p.Ppid
		}
	}
	return procs, nil
}

// parentReader is a process's parent pid.
type parentReader func(ctx context.Context, p *process.Process) (int32, error)

// readProc reads one process; false when it can't be opened. A field that fails to read stays empty.
func readProc(ctx context.Context, pid int32, parent parentReader) (Proc, bool) {
	p, err := process.NewProcessWithContext(ctx, pid)
	if err != nil {
		return Proc{}, false
	}
	out := Proc{Pid: pid}
	out.Name, _ = p.NameWithContext(ctx)
	out.Cmdline, _ = p.CmdlineWithContext(ctx)
	out.Cwd, _ = p.CwdWithContext(ctx)
	out.CreateMs, _ = p.CreateTimeWithContext(ctx)
	out.Ppid, _ = parent(ctx, p)
	return out, true
}

// Stop kills the server at pid and everything it started: the process and every descendant, deepest first and the
// listener last. createMs is the create time the listing showed; a PID the OS has since given to another process is
// refused. The listener's kill error is the result; an ancestor is never touched.
func Stop(ctx context.Context, pid int32, createMs int64) error {
	root, err := process.NewProcessWithContext(ctx, pid)
	if err != nil {
		return fmt.Errorf("process %d is not running", pid)
	}
	actual, err := root.CreateTimeWithContext(ctx)
	if err != nil {
		return fmt.Errorf("cannot read when process %d started: %w", pid, err)
	}
	if err := CheckStop(createMs, actual); err != nil {
		return err
	}
	tree := processTree(ctx, root)
	pids := make([]int32, len(tree))
	for i, p := range tree {
		pids[i] = p.Pid
	}
	if err := CheckNotProtected(pids, protectedPids(ctx)); err != nil {
		return err
	}
	for i := len(tree) - 1; i > 0; i-- {
		_ = tree[i].KillWithContext(ctx)
	}
	return root.KillWithContext(ctx)
}

// protectedPids is this process (wavesrv) and every process above it, which a Stop must never kill: a listed PID
// can name one of them, and a tree rooted above wavesrv holds wavesrv. The walk stops at a parent it cannot read,
// at a loop a reused PID makes, and after 64 levels.
func protectedPids(ctx context.Context) map[int32]bool {
	self := int32(os.Getpid())
	out := map[int32]bool{self: true, int32(os.Getppid()): true}
	seen := map[int32]bool{self: true}
	p, err := process.NewProcessWithContext(ctx, self)
	for i := 0; err == nil && i < 64; i++ {
		parent, perr := p.ParentWithContext(ctx)
		if perr != nil || parent.Pid <= 0 || seen[parent.Pid] {
			break
		}
		seen[parent.Pid] = true
		out[parent.Pid] = true
		p = parent
	}
	return out
}

// processTree is root and every descendant in breadth-first order, so the reverse is deepest first. gopsutil lists
// only direct children. A process met twice is kept once: a reused PID can make a tree loop.
func processTree(ctx context.Context, root *process.Process) []*process.Process {
	tree := []*process.Process{root}
	seen := map[int32]bool{root.Pid: true}
	for i := 0; i < len(tree); i++ {
		children, err := tree[i].ChildrenWithContext(ctx)
		if err != nil {
			continue
		}
		for _, c := range children {
			if !seen[c.Pid] {
				seen[c.Pid] = true
				tree = append(tree, c)
			}
		}
	}
	return tree
}
