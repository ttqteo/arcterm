// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package jobpeaks keeps the RAM peaks wavesrv measured for each heavy shell command, per command pattern and per
// project, and turns them into the figure the heavy-job queue admits the command's next run on: the largest of the
// last few peaks × 1.2. A command memgate's table knows always has a key; one it does not know is kept only while
// it reads heavy, and the patterns that do are written to the learned file (memgate.WriteLearned) so wsh sends them
// to the queue like any command in the table.
//
// A max, not an average: overestimating costs some waiting, underestimating lets the machine swap, which the queue
// exists to prevent.
package jobpeaks

import (
	"cmp"
	"encoding/json"
	"errors"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/jobqueue"
	"github.com/wavetermdev/waveterm/pkg/memgate"
)

const (
	// Threshold is the peak an unknown command must reach to be learned, and below which a learned pattern whose
	// kept peaks are all under it, in every project, goes back to light.
	Threshold = memgate.LearnedBytes
	// Expiry is how long a key may go without a run before it is dropped.
	Expiry = 30 * 24 * time.Hour
	// LightPeak is the peak under which a learned pattern runs with no slot in a project where every kept run stayed
	// under it (LightHere).
	LightPeak = Threshold / 2
	// RunFree is the measured figure (Estimate, the largest peak × 1.2) under which a heavy command runs with no slot,
	// a table job included: the person asked that a job the popover shows under 0.5 GB never wait (2026-12-16). The
	// meter still measures it, so a heavy run lifts the figure and the command queues again.
	RunFree = memgate.LearnedBytes / 2

	// keep is how many runs' peaks a key holds; jobqueue.Basis defines it once.
	keep = len(jobqueue.Basis{}.Peaks)
)

// Default is wavesrv's store. nil means no measurement (tests, wsh): a nil *Store answers every call as an empty one.
var Default *Store

// key is a command pattern in a project. The project is "" for the "no project" key.
type key struct{ pattern, project string }

// entry is one key's kept peaks.
type entry struct {
	Pattern string `json:"pattern"`
	Project string `json:"project"`
	// Known: the pattern is a memgate table job, which always queues; false is an unknown command that read heavy.
	Known bool `json:"known,omitempty"`
	// Peaks are the last runs' peaks in bytes, newest first, at most keep of them, none zero.
	Peaks []uint64  `json:"peaks"`
	Last  time.Time `json:"last"` // the last run
	// Durs are how long the last agent runs held their queue slot, in whole seconds, newest first, at most keep of
	// them, none zero. They ride along with the peaks (a key without a peak keeps none) and never decide anything:
	// the cockpit tells a running job's usual time from them.
	Durs []uint32 `json:"durs,omitempty"`
}

// file is jobpeaks.json.
type file struct {
	// Version is the keying the file was written with. Version 0 keyed an unknown command's flag value as its
	// operand (`git -C D:/repo push` as `git D:/repo`): load drops those files' unknown keys, which relearn at
	// their next heavy run.
	Version int     `json:"version,omitempty"`
	Keys    []entry `json:"keys"`
}

// version is the keying this build writes (file.Version).
const version = 1

// Store is the peak store. It is safe for concurrent use. Record holds the lock across its (small) file writes on
// purpose: writes then go out in the order the records came, and the learned file never lags the keys it is derived
// from. A record is at most one per finished command, so nothing waits on it for long.
type Store struct {
	mu          sync.Mutex
	path        string // jobpeaks.json; "" keeps the store in memory only
	learnedPath string // "" never writes the learned file
	now         func() time.Time
	keys        map[key]*entry
	// learnedOut is the set the learned file last held, written by this store: nil until a write succeeded, so a
	// failed write is tried again at the next record rather than assumed done.
	learnedOut []string
	// stale: load dropped keys of an older file version, so Open writes the file back at once
	stale bool
	// ram is the machine's physical RAM (SetRAM), which caps a measured figure; 0 caps nothing
	ram uint64
}

// RAMShare caps a measured figure at the RAM / RAMShare. Past what is free Windows pages out idle memory, which this
// SSD box takes without a stall (jobqueue.PressureFromCommit), so one mis-measured peak must not hold a job back for
// hours: verify.mjs's 10.3 GB (runs of 1.1-4.5 GB) made 12.3 GB, and the queue waited 11 h with 8-10 GB free on
// 31.8 GB (2026-12-06). A quarter is still above every real peak measured here (4.5 GB the most).
const RAMShare = 4

// SetRAM gives the store the machine's physical RAM, which caps every measured figure Estimate returns.
func (s *Store) SetRAM(total uint64) {
	if s == nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ram = total
}

// capped is a measured figure held to the cap: the RAM / RAMShare, never under table, the figure memgate gives the
// command when nothing is measured. No RAM reading caps nothing.
func (s *Store) capped(bytes, table uint64, b jobqueue.Basis) (uint64, jobqueue.Basis) {
	if s.ram == 0 {
		return bytes, b
	}
	if limit := max(s.ram/RAMShare, table); bytes > limit {
		b.Capped = true
		return limit, b
	}
	return bytes, b
}

// Open reads the store at path (jobpeaks.json) and drops the keys idle for more than Expiry. A missing file is an
// empty store; a broken one is logged and read as empty. Unless learnedPath is "", the learned file is written once
// here and again whenever the set of learned patterns changes. now is time.Now when nil.
func Open(path, learnedPath string, now func() time.Time) *Store {
	if now == nil {
		now = time.Now
	}
	s := &Store{path: path, learnedPath: learnedPath, now: now, keys: map[key]*entry{}}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.load()
	if s.tidy(now()) || s.stale {
		s.save()
	}
	s.syncLearned()
	return s
}

// Record adds one finished run's peak, in bytes, to the key (pattern, project). known is whether pattern is a memgate
// table job: such a run is always kept. An unknown pattern's run is kept only at Threshold or more, or when the
// pattern is already stored; an unknown pattern whose kept peaks are all under Threshold, in every project, leaves
// the store. A zero peak is no measurement and is ignored.
func (s *Store) Record(pattern, project string, known bool, peak uint64) {
	if s == nil || peak == 0 || pattern == "" {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.now()
	changed := s.tidy(now) // what the decision below reads is what is still current
	k := key{pattern, project}
	e := s.keys[k]
	if e == nil && (known || peak >= Threshold || s.hasPattern(pattern)) {
		e = &entry{Pattern: pattern, Project: project}
		s.keys[k] = e
	}
	if e != nil {
		e.Known = known
		e.Peaks = append([]uint64{peak}, e.Peaks...)
		if len(e.Peaks) > keep {
			e.Peaks = e.Peaks[:keep]
		}
		e.Last = now
		changed = true
	}
	if s.tidy(now) {
		changed = true
	}
	if changed {
		s.save()
	}
	s.syncLearned()
}

// RecordDuration adds how long one agent run of pattern held its slot in project. Only a key that already keeps peaks
// takes it, so a command's first run has none until the meter has measured it; under a second is a run that did not
// really run (refused, or failed as it started) and is ignored, as is a key that is not there.
func (s *Store) RecordDuration(pattern, project string, d time.Duration) {
	secs := d / time.Second
	if s == nil || secs < 1 || pattern == "" {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	e := s.keys[key{pattern, project}]
	if e == nil {
		return
	}
	e.Durs = append([]uint32{uint32(secs)}, e.Durs...) // a slot is reclaimed past jobqueue.MaxHold, an hour
	if len(e.Durs) > keep {
		e.Durs = e.Durs[:keep]
	}
	s.save()
}

// Estimate is the figure to admit pattern's next run in project on, and what it rests on: the key's largest kept
// peak × 1.2; else, for a learned unknown pattern, the largest peak over its other projects × 1.2 (Basis.Elsewhere,
// Basis.Peaks those of the project holding it, the lowest project name on a tie); else table, the zero Basis. A
// measured figure stops at the cap (capped, Basis.Capped).
func (s *Store) Estimate(pattern, project string, table uint64) (uint64, jobqueue.Basis) {
	if s == nil {
		return table, jobqueue.Basis{}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if e := s.keys[key{pattern, project}]; e != nil {
		return s.capped(figure(e.Peaks), table, basisOf(e, false))
	}
	var best *entry
	var bestMax uint64
	for k, e := range s.keys {
		if k.pattern != pattern || e.Known {
			continue
		}
		m := slices.Max(e.Peaks)
		if best == nil || m > bestMax || (m == bestMax && e.Project < best.Project) {
			best, bestMax = e, m
		}
	}
	if best == nil {
		return table, jobqueue.Basis{}
	}
	return s.capped(figure(best.Peaks), table, basisOf(best, true))
}

// Has reports whether the store keeps peaks for the key (pattern, project).
func (s *Store) Has(pattern, project string) bool {
	if s == nil {
		return false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.keys[key{pattern, project}] != nil
}

// LightHere reports whether an unknown pattern, learned from a peak in some project, ran light in this one: the key
// (pattern, project) keeps peaks and all of them are under LightPeak. The learned set is shared by every project, so
// one mis-measured run elsewhere (`sed 1,60p` read 11.3 GB in one repo and 0.01 GB in another, 2026-12) would
// otherwise queue the command everywhere. A table job (Known) never answers true: its light peaks can be skipped
// runs, and it queues for the CPU as well. A heavy run here later makes the pattern queue here again.
func (s *Store) LightHere(pattern, project string) bool {
	if s == nil {
		return false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.lightHere(pattern, project)
}

// lightHere is LightHere with s.mu held.
func (s *Store) lightHere(pattern, project string) bool {
	e := s.keys[key{pattern, project}]
	return e != nil && !e.Known && len(e.Peaks) > 0 && slices.Max(e.Peaks) < LightPeak
}

// LearnedIn is Learned less the patterns that ran light in project (LightHere): the set a command run there is
// classified with, so a light-here step reads light in a pipeline or compound too, not only as a command of its own
// (`sed -n 1,25p f | cut -c1-220` queued behind two check:ts runs, 2026-12-16).
func (s *Store) LearnedIn(project string) map[string]bool {
	set := s.Learned()
	if s == nil {
		return set
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for pattern := range set {
		if s.lightHere(pattern, project) {
			delete(set, pattern)
		}
	}
	return set
}

// Forget drops kept peaks of the key (pattern, project), for `wsh jobslot forget`: the largest one, the peak the
// estimate rests on (a run the meter measured wrong, or one that will not come again), or every one when all is set.
// A key left with no peak leaves the store, and an unknown pattern left with no heavy peak in any project goes back to
// light (tidy). dropped are the peaks taken out, left the ones kept, newest first; ok is false when there is no such
// key. The file is written at once, so a wavesrv that restarts keeps the change.
func (s *Store) Forget(pattern, project string, all bool) (dropped, left []uint64, ok bool) {
	if s == nil {
		return nil, nil, false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	k := key{pattern, project}
	e := s.keys[k]
	if e == nil {
		return nil, nil, false
	}
	if all {
		dropped = slices.Clone(e.Peaks)
		e.Peaks = nil
	} else {
		i := slices.Index(e.Peaks, slices.Max(e.Peaks))
		dropped = []uint64{e.Peaks[i]}
		e.Peaks = slices.Delete(slices.Clone(e.Peaks), i, i+1)
	}
	left = slices.Clone(e.Peaks)
	if len(e.Peaks) == 0 {
		delete(s.keys, k) // before tidy, which reads every kept key's largest peak
	}
	s.tidy(s.now())
	s.save()
	s.syncLearned()
	return dropped, left, true
}

// Learned is the set of unknown patterns that read heavy now. The map is the caller's to keep.
func (s *Store) Learned() map[string]bool {
	set := map[string]bool{}
	if s == nil {
		return set
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for k, e := range s.keys {
		if !e.Known {
			set[k.pattern] = true
		}
	}
	return set
}

// Ran reports whether a known command's measured peak is a run of it: at least a tenth of table, the figure memgate's
// table gives it. Below that the command did not run: it was skipped from the Jobs popover, refused, or failed as it
// started, and the meter measured little more than its bash (a skipped task check:ts read 14 MB). Recorded, such a
// peak would read as a run, and a few in a row would pull the estimate toward zero. An unknown pattern needs no such
// floor: its light runs are what return it to light.
func Ran(peak, table uint64) bool {
	return peak >= table/10
}

// figure is the largest of the peaks × 1.2.
func figure(peaks []uint64) uint64 {
	m := slices.Max(peaks)
	return m + m/5
}

func basisOf(e *entry, elsewhere bool) jobqueue.Basis {
	b := jobqueue.Basis{Measured: true, Elsewhere: elsewhere}
	copy(b.Peaks[:], e.Peaks)
	copy(b.Durs[:], e.Durs)
	return b
}

// hasPattern reports whether any project holds a key of the unknown pattern.
func (s *Store) hasPattern(pattern string) bool {
	for k, e := range s.keys {
		if k.pattern == pattern && !e.Known {
			return true
		}
	}
	return false
}

// tidy drops the keys idle for more than Expiry, then the unknown patterns whose kept peaks are all under Threshold
// in every project, and reports whether it dropped anything. Called with s.mu held.
func (s *Store) tidy(now time.Time) bool {
	changed := false
	for k, e := range s.keys {
		if now.Sub(e.Last) > Expiry {
			delete(s.keys, k)
			changed = true
		}
	}
	heavy := map[string]bool{}
	for k, e := range s.keys {
		if !e.Known && slices.Max(e.Peaks) >= Threshold {
			heavy[k.pattern] = true
		}
	}
	for k, e := range s.keys {
		if !e.Known && !heavy[k.pattern] {
			delete(s.keys, k)
			changed = true
		}
	}
	return changed
}

// load reads path into s.keys, keeping only what an estimate can trust: no zero peak, no more than keep peaks, no
// key left without a peak. Called with s.mu held.
func (s *Store) load() {
	if s.path == "" {
		return
	}
	data, err := os.ReadFile(s.path)
	if err != nil {
		if !errors.Is(err, fs.ErrNotExist) {
			log.Printf("[jobpeaks] cannot read %s, starting empty: %v", s.path, err)
		}
		return
	}
	var f file
	if err := json.Unmarshal(data, &f); err != nil {
		log.Printf("[jobpeaks] %s is broken, starting empty: %v", s.path, err)
		return
	}
	for _, e := range f.Keys {
		if f.Version < 1 && !e.Known {
			log.Printf("[jobpeaks] dropped %q (%s): keyed the old way", e.Pattern, e.Project)
			s.stale = true
			continue
		}
		e.Peaks = slices.DeleteFunc(slices.Clone(e.Peaks), func(p uint64) bool { return p == 0 })
		if len(e.Peaks) > keep {
			e.Peaks = e.Peaks[:keep]
		}
		e.Durs = slices.DeleteFunc(slices.Clone(e.Durs), func(d uint32) bool { return d == 0 })
		if len(e.Durs) > keep {
			e.Durs = e.Durs[:keep]
		}
		if e.Pattern == "" || len(e.Peaks) == 0 {
			continue
		}
		s.keys[key{e.Pattern, e.Project}] = &e
	}
}

// save writes jobpeaks.json: a temp file in its directory, renamed over it. A failure is logged and the store
// carries on in memory. Called with s.mu held.
func (s *Store) save() {
	if s.path == "" {
		return
	}
	f := file{Version: version, Keys: make([]entry, 0, len(s.keys))}
	for _, e := range s.keys {
		f.Keys = append(f.Keys, *e)
	}
	slices.SortFunc(f.Keys, func(a, b entry) int {
		return cmp.Or(cmp.Compare(a.Pattern, b.Pattern), cmp.Compare(a.Project, b.Project))
	})
	data, err := json.Marshal(f)
	if err == nil {
		err = writeFile(s.path, append(data, '\n'))
	}
	if err != nil {
		log.Printf("[jobpeaks] cannot write %s: %v", s.path, err)
	}
}

// syncLearned writes the learned file when the set of learned patterns is not what it last held (or it was never
// written). A failure is logged and tried again at the next record. Called with s.mu held.
func (s *Store) syncLearned() {
	if s.learnedPath == "" {
		return
	}
	patterns := []string{}
	for k, e := range s.keys {
		if !e.Known {
			patterns = append(patterns, k.pattern)
		}
	}
	slices.Sort(patterns)
	patterns = slices.Compact(patterns)
	if s.learnedOut != nil && slices.Equal(s.learnedOut, patterns) {
		return
	}
	if err := memgate.WriteLearned(s.learnedPath, patterns); err != nil {
		log.Printf("[jobpeaks] cannot write %s: %v", s.learnedPath, err)
		return
	}
	s.learnedOut = patterns
}

// writeFile writes data to a temp file beside path (the directory is created if missing), then renames it over path,
// so a reader sees the old file or the new one, never half of either.
func writeFile(path string, data []byte) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, filepath.Base(path)+".*.tmp")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	_, err = tmp.Write(data)
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = os.Rename(tmpName, path)
	}
	if err != nil {
		os.Remove(tmpName)
		return err
	}
	return nil
}
