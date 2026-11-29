// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package resmon

import (
	"cmp"
	"context"
	"errors"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/wavetermdev/waveterm/pkg/util/jobobject"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	imageClaude = "claude.exe"
	// on a Mac the native binary is named for its version, and readTable names it by its argv[0]
	nameClaude  = "claude"
	imageCmd    = "cmd.exe"
	imageBash   = "bash.exe"
	msysPsImage = "ps.exe"
	msysPsWait  = 5 * time.Second

	// claude code runs a Bash-tool command as `bash -c "... && eval '<command>' < /dev/null && pwd -P >| ..."`
	evalPrefix = "eval "
	evalSuffix = " < /dev/null"
	// and a PowerShell-tool one as `cmd /c "... pwsh ... > "<dir>\tasks\<task id>.output" 2>&1"`
	outputDir    = `\tasks\`
	outputSuffix = `.output" 2>&1`
)

// unquoteEval reads the command out of the quoting claude code gives `eval`: single-quoted runs, with a quote
// itself written `"'"` (shQuote's form) or `\'` (the arc mod's). It returns what follows the quoted command; ok is
// false when s does not start with one quoted word.
func unquoteEval(s string) (command, rest string, ok bool) {
	var b strings.Builder
	i := 0
	for i < len(s) {
		switch {
		case s[i] == '\'':
			end := strings.IndexByte(s[i+1:], '\'')
			if end < 0 {
				return "", "", false
			}
			b.WriteString(s[i+1 : i+1+end])
			i += end + 2
		case strings.HasPrefix(s[i:], `"'"`):
			b.WriteByte('\'')
			i += 3
		case strings.HasPrefix(s[i:], `\'`):
			b.WriteByte('\'')
			i += 2
		default:
			return b.String(), s[i:], i > 0
		}
	}
	return b.String(), "", i > 0
}

// EvalCommand is the command a Bash-tool shell evals: claude code starts it as `<shell> -c "<script>"` (Windows) or
// `<shell> -c -l <script>` (macOS, Linux), where the script ends in `eval '<command>' < /dev/null && pwd -P ...`.
// The script is the first operand after -c, short flags such as -l skipped. ok is false for any other process.
func EvalCommand(argv []string) (command string, ok bool) {
	for i := 1; i < len(argv); i++ {
		if argv[i] != "-c" {
			continue
		}
		j := i + 1
		for j < len(argv) && strings.HasPrefix(argv[j], "-") {
			j++
		}
		if j >= len(argv) {
			return "", false
		}
		return evalIn(argv[j])
	}
	return "", false
}

// evalIn finds the `eval '<command>' < /dev/null` in script. The outermost one comes first, so a command that
// quotes another eval of its own is read whole.
func evalIn(script string) (string, bool) {
	for from := 0; ; {
		at := strings.Index(script[from:], evalPrefix+"'")
		if at < 0 {
			return "", false
		}
		start := from + at + len(evalPrefix)
		if command, rest, ok := unquoteEval(script[start:]); ok && strings.HasPrefix(rest, evalSuffix) {
			return command, true
		}
		from = start
	}
}

// isClaudeImage reports whether a process is Claude Code: claude.exe on Windows, claude on a Mac.
func isClaudeImage(name string) bool {
	return strings.EqualFold(name, imageClaude) || name == nameClaude
}

// isTaskProcess reports whether a child of claude runs the background task. A PowerShell-tool task's cmd.exe
// redirects into the output file its id names; a Bash-tool task's bash evals the command in its -c script.
func isTaskProcess(name, cmdline string, argv []string, taskId, command string) bool {
	if strings.EqualFold(name, imageCmd) {
		return taskId != "" && strings.Contains(cmdline, outputDir+taskId+outputSuffix)
	}
	if command == "" {
		return false
	}
	got, ok := EvalCommand(argv)
	return ok && got == command
}

// findTaskRoot is the job member, a child of claude, that runs the task. The same command can run twice, so
// of several matches the one created nearest the task's start wins.
func findTaskRoot(table map[int]proc, members []int, data wshrpc.CommandResMonKillShellTaskData) (int, bool) {
	in := make(map[int]bool, len(members))
	for _, m := range members {
		in[m] = true
	}
	best, bestDist := 0, int64(-1)
	for _, m := range members {
		p, ok := table[m]
		if !ok || !in[p.Ppid] || !isClaudeImage(table[p.Ppid].Name) {
			continue
		}
		cmdline := readCmdline(m)
		if !isTaskProcess(p.Name, cmdline, taskArgv(m, cmdline), data.TaskId, data.Command) {
			continue
		}
		dist := readStat(m).createTs - data.StartedTs
		if dist < 0 {
			dist = -dist
		}
		if bestDist < 0 || dist < bestDist {
			best, bestDist = m, dist
		}
	}
	return best, bestDist >= 0
}

// MsysProc is one row of an MSYS install's process table: its own pid, its process group and its Windows pid.
type MsysProc struct {
	Pid, Pgid, Winpid int
}

// ParseMsysPs reads `ps -l` rows: PID PPID PGID WINPID TTY UID STIME COMMAND, each optionally led by a
// one-letter status.
func ParseMsysPs(out string) []MsysProc {
	var procs []MsysProc
	for _, line := range strings.Split(out, "\n") {
		f := strings.Fields(line)
		if len(f) > 0 && len(f[0]) == 1 && !unicode.IsDigit(rune(f[0][0])) {
			f = f[1:]
		}
		if len(f) < 4 {
			continue
		}
		pid, err1 := strconv.Atoi(f[0])
		pgid, err2 := strconv.Atoi(f[2])
		winpid, err3 := strconv.Atoi(f[3])
		if err1 != nil || err2 != nil || err3 != nil {
			continue // the header
		}
		procs = append(procs, MsysProc{Pid: pid, Pgid: pgid, Winpid: winpid})
	}
	return procs
}

// MsysGroupPids is the Windows pids of every MSYS process in a group led by one of pids. Only a group its
// leader is in pids counts, so a group the task merely joined is never taken.
func MsysGroupPids(procs []MsysProc, pids []int) []int {
	in := make(map[int]bool, len(pids))
	for _, p := range pids {
		in[p] = true
	}
	leaders := map[int]bool{}
	for _, p := range procs {
		if in[p.Winpid] && p.Pid == p.Pgid {
			leaders[p.Pgid] = true
		}
	}
	var out []int
	for _, p := range procs {
		if leaders[p.Pgid] {
			out = append(out, p.Winpid)
		}
	}
	return out
}

// MsysPsBeside is the ps.exe in the folder of an MSYS bash, which reads that install's process table; "" when
// there is none, as beside Git for Windows' bin\bash.exe launcher (usr\bin\bash.exe, its child, has one).
func MsysPsBeside(bashExe string) string {
	if bashExe == "" {
		return ""
	}
	if cand := filepath.Join(filepath.Dir(bashExe), msysPsImage); fileExists(cand) {
		return cand
	}
	return ""
}

// ReadMsysProcs reads an MSYS install's process table with its ps (`ps -l`), waiting at most msysPsWait.
func ReadMsysProcs(ctx context.Context, ps string) ([]MsysProc, error) {
	ctx, cancel := context.WithTimeout(ctx, msysPsWait)
	defer cancel()
	out, err := exec.CommandContext(ctx, ps, "-l").Output()
	if err != nil {
		return nil, err
	}
	return ParseMsysPs(string(out)), nil
}

// msysGroup is what Git Bash runs for the task outside its Windows tree: its fork exits once the command
// starts, so the command's Windows parent is gone and only MSYS's process groups still link it to its shell.
// ps is the one beside the task's MSYS bash, which reads that install's process table.
func msysGroup(ctx context.Context, table map[int]proc, pids []int) []int {
	ps := ""
	for _, pid := range pids {
		if !strings.EqualFold(table[pid].Name, imageBash) {
			continue
		}
		argv := splitCmdline(readCmdline(pid))
		if len(argv) == 0 {
			continue
		}
		if ps = MsysPsBeside(argv[0]); ps != "" {
			break
		}
	}
	if ps == "" {
		return nil
	}
	procs, err := ReadMsysProcs(ctx, ps)
	if err != nil {
		log.Printf("resmon: reading the msys process table with %s: %v", ps, err)
		return nil
	}
	return MsysGroupPids(procs, pids)
}

func fileExists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}

// taskKillSet is the task's root and its tree, then each MSYS group member and its tree, each pid once, in
// that order: a shell goes before what it runs, so it cannot start the next command.
func taskKillSet(rows []treeRow, root int, group []int) []int {
	seen := map[int]bool{}
	var out []int
	add := func(pid int) {
		for _, p := range append([]int{pid}, rowPids(subtree(rows, pid))...) {
			if !seen[p] {
				seen[p] = true
				out = append(out, p)
			}
		}
	}
	add(root)
	for _, pid := range group {
		add(pid)
	}
	return out
}

// terminateOutside kills a process with no job check. A var so tests kill nothing real.
var terminateOutside = jobobject.TerminateOutside

func pidSet(pids []int) map[int]bool {
	out := make(map[int]bool, len(pids))
	for _, p := range pids {
		out[p] = true
	}
	return out
}

func rowPids(rows []treeRow) []int {
	out := make([]int, len(rows))
	for i, r := range rows {
		out[i] = r.Pid
	}
	return out
}

// KillShellTask terminates one background shell task of a killable claude agent: the process claude started
// for it and everything that process runs inside the agent's job. A task no live process matches is gone.
func KillShellTask(ctx context.Context, resolve Resolver, data wshrpc.CommandResMonKillShellTaskData) wshrpc.ResMonKillRtnData {
	jobs, info, ok := ownerJobs(ctx, resolve, data.OwnerId)
	if !ok {
		return refused
	}
	table, err := readTable()
	if err != nil {
		return wshrpc.ResMonKillRtnData{Outcome: wshrpc.ResMonKill_Failed, Error: err.Error()}
	}
	for _, j := range jobs {
		root, found := findTaskRoot(table, j.Members, data)
		if !found {
			continue
		}
		layout := readLayout(table, j, info.Agent)
		tree := append([]int{root}, rowPids(subtree(layout.rows, root))...)
		group := msysGroup(ctx, table, tree)
		return terminateTask(j.Owner, taskKillSet(layout.rows, root, group), layout.core, pidSet(group))
	}
	return wshrpc.ResMonKillRtnData{Outcome: wshrpc.ResMonKill_Gone}
}

// terminateTask terminates pids that are not core, in order. A pid outside the job or already exited is passed
// over, except one in msys: a member of an MSYS process group the task's own shell leads. Git Bash starts what a
// task runs out of the agent's job (jobobject.TerminateOutside), so the job check alone left a task's forked sleep
// running after Stop (2026-11-03); the group, read from MSYS's own table moments ago, ties it to the task.
func terminateTask(o jobobject.Owner, pids []int, core map[int]string, msys map[int]bool) wshrpc.ResMonKillRtnData {
	killed := 0
	var failure error
	for _, pid := range pids {
		if core[pid] != "" {
			continue
		}
		err := jobobject.TerminateMember(o, pid)
		if errors.Is(err, jobobject.ErrNotMember) && msys[pid] {
			err = terminateOutside(pid)
		}
		switch {
		case err == nil:
			killed++
		case errors.Is(err, jobobject.ErrGone), errors.Is(err, jobobject.ErrNotMember):
		default:
			log.Printf("resmon: terminating pid %d of a shell task in %s %s: %v", pid, o.Kind, o.Id, err)
			failure = cmp.Or(failure, err)
		}
	}
	switch {
	case killed > 0:
		return wshrpc.ResMonKillRtnData{Outcome: wshrpc.ResMonKill_Killed, Killed: killed}
	case failure != nil:
		return wshrpc.ResMonKillRtnData{Outcome: wshrpc.ResMonKill_Failed, Error: osText(failure)}
	}
	return wshrpc.ResMonKillRtnData{Outcome: wshrpc.ResMonKill_Gone}
}
