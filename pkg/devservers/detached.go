// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package devservers

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"

	"github.com/wavetermdev/waveterm/pkg/util/fileutil"
)

// `wsh detach` starts a command outside arcterm's process tree, so walking a server's parents ends at a process whose
// parent is gone and the server reads as no one's. wsh tells wavesrv each launch instead, and the launch's root pid
// stands in for the block that ran it (DetachedHolder), the way a block's shell pid does. The same record lets the
// cockpit list what an agent detached, whether or not it listens on a port (ListDetached).

// detachedKeep bounds the file: past it the oldest launches that are done with go, a running one never does
const detachedKeep = 64

// detachedStoppedShowMs is how long a stopped launch stays listed after it was first seen stopped: long enough to see
// that it ended and the last line of its log, after which its row goes by itself
const detachedStoppedShowMs = 5 * 60 * 1000

// detachStartSlackMs is how far the root process's creation time may sit from the launch time wsh recorded: wsh
// stamps the launch just after the process starts, so a pid created further off is another process that reused it
const detachStartSlackMs = 5000

// detachBootSlackMs is how far before the machine's boot a launch must sit to count as ended by it: the boot time is
// the clock less the uptime, so it moves a little whenever the clock is corrected
const detachBootSlackMs = 60 * 1000

// what a stopped launch keeps of its log, read once when it is first seen stopped: the end of the file, cut to the
// last lines that have text
const (
	detachedTailBytes = 64 << 10
	detachedTailLines = 20
	detachedTailWidth = 500
)

// detachedVersion is the format `detached.json` is written in: {"v":2,"launches":[…]}. Version 1 is the bare array
// the file held before launches had a stop time; its stopped launches are dismissed on the first ListDetached.
const detachedVersion = 2

// DetachedLaunch is one `wsh detach`: the process it started and what ran it, as arcterm named that block then. A
// launch is keyed by (Pid, StartMs). It runs while StopMs is 0; StopMs is when wavesrv first saw it stopped, and Tail
// the end of its log read then. Dismissed hides a stopped launch for good.
type DetachedLaunch struct {
	Pid       int32       `json:"pid"`
	StartMs   int64       `json:"startms"`
	Cmd       string      `json:"cmd,omitempty"`
	Cwd       string      `json:"cwd,omitempty"`
	Log       string      `json:"log,omitempty"`
	Owner     ServerOwner `json:"owner"`
	StopMs    int64       `json:"stopms,omitempty"`
	Tail      []string    `json:"tail,omitempty"`
	Dismissed bool        `json:"dismissed,omitempty"`
}

// ProcProbe is what ListDetached asks the process list: whether a pid runs, and when its process was created (false
// when that can't be read). A nil func reads as "runs" and "can't be read", so a half-built probe stops nothing.
// BootMs is when the machine started, 0 when that can't be read. A process list that could not be read at all is no
// probe: ListDetached takes a nil *ProcProbe for it.
type ProcProbe struct {
	Alive    func(int32) bool
	CreateMs func(int32) (int64, bool)
	BootMs   int64
}

var detachedMu sync.Mutex

type detachedFile struct {
	V        int              `json:"v"`
	Launches []DetachedLaunch `json:"launches"`
}

// readDetached is the file's format version and its launches; a missing file reads as version 2 with none, and a bare
// array as version 1.
func readDetached(path string) (int, []DetachedLaunch, error) {
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return detachedVersion, nil, nil
	}
	if err != nil {
		return 0, nil, err
	}
	if bytes.HasPrefix(bytes.TrimSpace(data), []byte("[")) {
		var out []DetachedLaunch
		if err := json.Unmarshal(data, &out); err != nil {
			return 0, nil, err
		}
		return 1, out, nil
	}
	var f detachedFile
	if err := json.Unmarshal(data, &f); err != nil {
		return 0, nil, err
	}
	if f.V < detachedVersion {
		f.V = detachedVersion
	}
	return f.V, f.Launches, nil
}

// writeDetached writes the launches in the format version they were read in.
func writeDetached(path string, version int, launches []DetachedLaunch) error {
	if launches == nil {
		launches = []DetachedLaunch{}
	}
	var data []byte
	var err error
	if version < detachedVersion {
		data, err = json.Marshal(launches)
	} else {
		data, err = json.Marshal(detachedFile{V: version, Launches: launches})
	}
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	return fileutil.AtomicWriteFile(path, data, 0o644)
}

// RecordDetached adds a launch to the file at path. A record of the same pid and start time is the same launch
// recorded again: it takes the new facts and keeps what the file knows of its stop. A record of the same pid with
// another start time stays, as the launch that held the pid before; it is stopped by definition. Past detachedKeep the
// oldest launches that are done with go (see capDetached). The file is written in the version it was read in, so a
// version-1 file stays pending for ListDetached, which alone probes processes.
func RecordDetached(path string, l DetachedLaunch) error {
	detachedMu.Lock()
	defer detachedMu.Unlock()
	version, cur, err := readDetached(path)
	if err != nil {
		// a file that can't be read is replaced: it only names owners, and a fresh one is better than none
		version, cur = detachedVersion, nil
	}
	next := make([]DetachedLaunch, 0, len(cur)+1)
	for _, r := range cur {
		if r.Pid == l.Pid && r.StartMs == l.StartMs {
			l.StopMs, l.Tail, l.Dismissed = r.StopMs, r.Tail, r.Dismissed
			continue
		}
		next = append(next, r)
	}
	next = append(next, l)
	sort.SliceStable(next, func(i, j int) bool { return next[i].StartMs < next[j].StartMs })
	return writeDetached(path, version, capDetached(next))
}

// capDetached keeps the file at detachedKeep launches, oldest first in and out. When it is over, the launches go
// dismissed first and then stopped, each oldest first. A launch not yet seen stopped counts as running and is never
// dropped: when all are running the file passes detachedKeep rather than lose one.
func capDetached(ls []DetachedLaunch) []DetachedLaunch {
	over := len(ls) - detachedKeep
	if over <= 0 {
		return ls
	}
	drop := make([]bool, len(ls))
	for _, done := range []func(DetachedLaunch) bool{
		func(l DetachedLaunch) bool { return l.Dismissed },
		func(l DetachedLaunch) bool { return l.StopMs != 0 },
	} {
		for i := 0; i < len(ls) && over > 0; i++ {
			if !drop[i] && done(ls[i]) {
				drop[i] = true
				over--
			}
		}
	}
	out := make([]DetachedLaunch, 0, len(ls))
	for i, l := range ls {
		if !drop[i] {
			out = append(out, l)
		}
	}
	return out
}

// DetachedLaunches reads every launch recorded at path, oldest first (stopped and dismissed ones too); none when
// there is no file yet. It reads both file versions and changes nothing.
func DetachedLaunches(path string) ([]DetachedLaunch, error) {
	detachedMu.Lock()
	defer detachedMu.Unlock()
	_, ls, err := readDetached(path)
	return ls, err
}

// stoppedDetached says whether launch l's process is gone: its pid is absent from the process list, or it is there
// with a creation time that was read and lies outside the slack (another process reused the pid). When the creation time
// can't be read (Windows denies it for a service), a launch from before the machine's boot is gone, since no process
// outlives a restart, and any other stays as it was. The boot time only stands in for a creation time: that one is
// exact, while a boot time shifts with the clock.
func stoppedDetached(l DetachedLaunch, probe ProcProbe) bool {
	if probe.Alive != nil && !probe.Alive(l.Pid) {
		return true
	}
	var ct int64
	var ok bool
	if probe.CreateMs != nil {
		ct, ok = probe.CreateMs(l.Pid)
	}
	if !ok || ct <= 0 {
		return probe.BootMs > 0 && l.StartMs < probe.BootMs-detachBootSlackMs
	}
	d := ct - l.StartMs
	return d < -detachStartSlackMs || d > detachStartSlackMs
}

// ListDetached is the launches at path that are not dismissed and did not stop more than detachedStoppedShowMs ago,
// oldest first, with those that have stopped marked: the
// first time one is seen stopped its stop time (nowMs) and the tail of its log are written to the file, and they stay
// as written, so a launch never reads running again. A version-1 file migrates here, once: the launches already
// stopped are written dismissed (they were done with before this existed), the rest list as usual, and the file
// becomes version 2. The file is written only when something changed.
//
// A nil probe means the process list could not be read, so nothing is known to have stopped: no launch is marked
// stopped, a version-1 file is neither migrated nor written, and the launches list as stored. The next list with a
// real probe does that work.
func ListDetached(path string, probe *ProcProbe, nowMs int64) ([]DetachedLaunch, error) {
	detachedMu.Lock()
	defer detachedMu.Unlock()
	version, cur, err := readDetached(path)
	if err != nil {
		return nil, err
	}
	changed := false
	if probe != nil && version < detachedVersion {
		for i := range cur {
			if stoppedDetached(cur[i], *probe) {
				cur[i].StopMs, cur[i].Dismissed = nowMs, true
			}
		}
		version, changed = detachedVersion, true
	} else if probe != nil {
		for i := range cur {
			if cur[i].StopMs == 0 && !cur[i].Dismissed && stoppedDetached(cur[i], *probe) {
				cur[i].StopMs, cur[i].Tail = nowMs, readLogTail(cur[i].Log)
				changed = true
			}
		}
	}
	if changed {
		if err := writeDetached(path, version, cur); err != nil {
			return nil, err
		}
	}
	out := make([]DetachedLaunch, 0, len(cur))
	for _, l := range cur {
		if !l.Dismissed && (l.StopMs == 0 || nowMs-l.StopMs < detachedStoppedShowMs) {
			out = append(out, l)
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].StartMs < out[j].StartMs })
	return out, nil
}

// DismissDetached hides the stopped launch (pid, startMs) for good. A launch that still runs is refused, so a running
// command can't vanish from the cockpit. A launch the file no longer has returns nil: the caller wanted it gone.
func DismissDetached(path string, pid int32, startMs int64) error {
	detachedMu.Lock()
	defer detachedMu.Unlock()
	version, cur, err := readDetached(path)
	if err != nil {
		return err
	}
	for i := range cur {
		if cur[i].Pid != pid || cur[i].StartMs != startMs {
			continue
		}
		if cur[i].Dismissed {
			return nil
		}
		if cur[i].StopMs == 0 {
			return fmt.Errorf("detached command %d is still running", pid)
		}
		cur[i].Dismissed = true
		return writeDetached(path, version, cur)
	}
	return nil
}

// readLogTail is the last detachedTailLines lines with text of the log at path, read from its last detachedTailBytes,
// each cut to detachedTailWidth characters. A carriage return ends a line as a newline does, so a progress meter that
// redraws one line reads as its latest state. Nothing when path is empty or can't be read.
func readLogTail(path string) []string {
	if path == "" {
		return nil
	}
	f, err := os.Open(path)
	if err != nil {
		return nil
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil {
		return nil
	}
	off := max(st.Size()-detachedTailBytes, 0)
	if _, err := f.Seek(off, io.SeekStart); err != nil {
		return nil
	}
	data, err := io.ReadAll(io.LimitReader(f, detachedTailBytes))
	if err != nil && len(data) == 0 {
		return nil
	}
	segs := strings.FieldsFunc(strings.ToValidUTF8(string(data), "�"), func(r rune) bool { return r == '\n' || r == '\r' })
	// the window began inside a line: its first piece is the end of that line, not a line
	if off > 0 && len(segs) > 1 {
		segs = segs[1:]
	}
	var lines []string
	for _, s := range segs {
		if s = strings.TrimRight(s, " \t"); strings.TrimSpace(s) == "" {
			continue
		}
		if r := []rune(s); len(r) > detachedTailWidth {
			s = string(r[:detachedTailWidth])
		}
		lines = append(lines, s)
	}
	if len(lines) > detachedTailLines {
		lines = lines[len(lines)-detachedTailLines:]
	}
	return lines
}

// DetachedHolder is the holder a launch's root pid stands for: its block's owner, marked detached and held to the
// launch time, so OwnerOf passes over a pid some other process reused.
func DetachedHolder(o ServerOwner, startMs int64) ServerOwner {
	o.Detached = true
	o.startMs = startMs
	return o
}

func hasProc(procs map[int32]Proc, pid int32) bool {
	_, ok := procs[pid]
	return ok
}

// holds says whether holder h stands for the process p at its pid: always for a block's shell, and for a detached
// launch only while the pid's process was created when the launch was
func holds(h ServerOwner, p Proc, read bool) bool {
	if h.startMs == 0 {
		return true
	}
	if !read || p.CreateMs == 0 {
		return false
	}
	d := p.CreateMs - h.startMs
	return d >= -detachStartSlackMs && d <= detachStartSlackMs
}
