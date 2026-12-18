// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package wshserver

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/jarvis"
	"github.com/wavetermdev/waveterm/pkg/jobmeter"
	"github.com/wavetermdev/waveterm/pkg/jobpeaks"
	"github.com/wavetermdev/waveterm/pkg/memgate"
	"github.com/wavetermdev/waveterm/pkg/memusage"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

// meterRosterEvery is how often the meter's agent list is rebuilt from the roster: the roster reads every tab and run
// from the store, which a 2 s poll should not do. An agent started in between is picked up at the next read; one that
// ended drops out at once, because its shell's pid is looked up on every poll.
const meterRosterEvery = 10 * time.Second

// meterProc is procOf, a seam so a test needs no real process.
var meterProc = procOf

// JobMeterConfig wires pkg/jobmeter to wavesrv: it watches the agents the roster lists, and records each measured
// command's peak in jobpeaks.Default under its pattern and its project. It measures only a command recordJobPeak can
// keep: memgate.Pattern depends on the command string alone, so a compound command, a `wsh protect` line or a program
// memgate rules light is known at discovery to be thrown away, and sampling it on every poll would be work whose result
// is discarded.
func JobMeterConfig() jobmeter.Config {
	return jobmeter.Config{
		Agents: newMeterAgents(time.Now),
		OnDone: recordJobPeak,
		Wants:  meterWants,
	}
}

// meterWants is the meter's Wants: the commands memgate.Pattern gives a pattern. recordJobPeak keeps its own checks,
// since the peak-dependent one (jobpeaks.Ran) cannot be decided ahead.
func meterWants(command string) bool {
	_, _, ok := memgate.Pattern(command)
	return ok
}

// newMeterAgents is the meter's Agents: the live agent blocks as GetConsumersCommand finds them (the roster's rows, each
// block's shell from its controller, the agent under it from the poll's table). The meter calls it from its one
// goroutine, so the roster it keeps needs no lock. A roster that cannot be read is logged, the agents known before it
// are kept, and it is tried again after the same interval.
func newMeterAgents(now func() time.Time) func(t memusage.Table) []jobmeter.Agent {
	var readAt time.Time
	var blocks []string
	return func(t memusage.Table) []jobmeter.Agent {
		if at := now(); readAt.IsZero() || at.Sub(readAt) >= meterRosterEvery {
			readAt = at
			if facts, err := loadAgentRosterFacts(context.Background()); err != nil {
				log.Printf("jobmeter: reading the agent roster: %v", err)
			} else {
				blocks = nil
				for _, row := range buildAgentRoster(facts) {
					blocks = append(blocks, row.blockId)
				}
			}
		}
		var agents []jobmeter.Agent
		for _, blockId := range blocks {
			if root := consumerBlockPid(blockId); root > 0 {
				agents = append(agents, jobmeter.Agent{BlockId: blockId, Pid: memusage.AgentPid(t, int32(root), meterProc)})
			}
		}
		return agents
	}
}

// recordJobPeak is what the meter calls when a command it measured has ended. The pattern is the command's own, as
// memgate takes it; a compound command that did more than one thing has none, and nothing is recorded. Nor is a
// known command whose peak says it never ran (jobpeaks.Ran).
func recordJobPeak(d jobmeter.Done) {
	if jobpeaks.Default == nil {
		return
	}
	pattern, known, ok := memgate.Pattern(d.Command)
	if !ok {
		return
	}
	job, _ := memgate.Classify(d.Command)
	if known && !jobpeaks.Ran(d.Peak, job.Bytes) {
		return
	}
	jobpeaks.Default.Record(pattern, jobProject(context.Background(), d.BlockId), known, recordedPeak(d, job))
}

// recordedPeak is the peak a run is kept at: the measured one, except for a run that drove Docker, whose containers
// took their RAM in the daemon, outside the tree the meter summed. That run is kept at no less than a Docker job's
// figure, or job's (the table's) when that is higher, so its next run is admitted on more than the clients' share,
// and a script that drives Docker is learned heavy. In run 40bd8364's project the e2e scripts kept 1.2-1.3 GB peaks
// against the table's 4 GB, and its kind-e2e.sh, which loads images into kind, was stopped for low memory (2026-11-28).
func recordedPeak(d jobmeter.Done, job memgate.Job) uint64 {
	if !d.Docker {
		return d.Peak
	}
	return max(d.Peak, memgate.DockerBytes, job.Bytes)
}

// JobPeaksForgetCommand drops the largest kept peak of a command in the project holding data.Cwd (every one with All),
// so a run the meter measured wrong stops holding the command's next runs back. data.Command is the pattern the Jobs
// popover shows ("scripts/verify.mjs", "task check:ts"), or a command line that has that pattern.
func (ws *WshServer) JobPeaksForgetCommand(ctx context.Context, data wshrpc.CommandJobPeaksForgetData) (*wshrpc.JobPeaksForgetResult, error) {
	if jobpeaks.Default == nil {
		return nil, errors.New("this wavesrv keeps no measured peaks")
	}
	project := dirProject(data.Cwd)
	pattern := strings.TrimSpace(data.Command)
	if !jobpeaks.Default.Has(pattern, project) {
		p, _, ok := memgate.Pattern(pattern)
		if !ok {
			return nil, fmt.Errorf("%q is not one command the queue measures", data.Command)
		}
		pattern = p
	}
	dropped, left, ok := jobpeaks.Default.Forget(pattern, project, data.All)
	if !ok {
		where := "outside any repository"
		if project != "" {
			where = "in " + project
		}
		return nil, fmt.Errorf("no measured peaks for %q %s", pattern, where)
	}
	log.Printf("[jobpeaks] forgot %q (%s): dropped %v, kept %v", pattern, project, dropped, left)
	// the table's figure is not known from a pattern alone: 0, and Measured false, says the next run falls back to it
	bytes, basis := jobpeaks.Default.Estimate(pattern, project, 0)
	return &wshrpc.JobPeaksForgetResult{
		Pattern: pattern, Project: project, Dropped: dropped, Left: left, Bytes: bytes, Measured: basis.Measured,
	}, nil
}

// jobProjects keeps jobProject's answer for each working directory (string → string): the answer reads a few files,
// and every heavy command asks. It is kept until wavesrv restarts, so a folder given a repository after its first look
// reads as the no-project key until then.
var jobProjects sync.Map

// jobProject is the project a heavy command's peak is kept under: the main checkout of the repository holding the
// block's working directory (its `cmd:cwd`). A linked worktree, where a run's workers work, is its main checkout's
// project, so what one run measures is there for the next. It reads the file system and starts no git process. "" is
// the "no project" key: no block, no working directory, or one outside any repository.
func jobProject(ctx context.Context, blockId string) string {
	if blockId == "" {
		return ""
	}
	block, err := wstore.DBGet[*waveobj.Block](ctx, blockId)
	if err != nil || block == nil {
		return ""
	}
	return dirProject(block.Meta.GetString(waveobj.MetaKey_CmdCwd, ""))
}

// dirProject is jobProject for a working directory: the main checkout of the repository holding cwd, "" outside any.
func dirProject(cwd string) string {
	if cwd == "" {
		return "" // expanded, "" would read as ".": wavesrv's own working directory
	}
	cwd = upperDrive(wavebase.ExpandHomeDirSafe(cwd))
	if !filepath.IsAbs(cwd) {
		return ""
	}
	if v, ok := jobProjects.Load(cwd); ok {
		return v.(string)
	}
	project := ""
	if root := nearestGitRoot(cwd); root != "" {
		project = upperDrive(jarvis.MainCheckout(root))
	}
	jobProjects.Store(cwd, project)
	return project
}

// upperDrive writes a Windows path's drive letter in upper case. The letter comes either way (a block's cwd typed
// "d:\…", a worktree's gitdir file written "d:/…" while the main checkout's block reads "D:\…"), and the project is a
// key, so one checkout would otherwise keep its peaks under two. Elsewhere a path has no volume name and is unchanged.
func upperDrive(p string) string {
	if v := filepath.VolumeName(p); len(v) == 2 && v[1] == ':' {
		return strings.ToUpper(v) + p[2:]
	}
	return p
}

// nearestGitRoot is the nearest folder from dir up that holds a `.git` (a directory, or the file of a linked worktree);
// "" when there is none.
func nearestGitRoot(dir string) string {
	for cur := filepath.Clean(dir); ; {
		if _, err := os.Lstat(filepath.Join(cur, ".git")); err == nil {
			return cur
		}
		parent := filepath.Dir(cur)
		if parent == cur {
			return ""
		}
		cur = parent
	}
}
