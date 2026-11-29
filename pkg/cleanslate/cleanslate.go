// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package cleanslate keeps what a Clean Slate stopped (the runs it paused, the agents it slept, whether it held the
// job queue, and the report), in cleanslate.json in the data dir, so it survives a restart and one Resume can bring
// back exactly that, in the order it was stopped. wshserver does the stopping; this package only keeps the record.
package cleanslate

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"

	"github.com/wavetermdev/waveterm/pkg/util/fileutil"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

// storePath is the record's file. A var so tests use a temp dir.
var storePath = func() string { return filepath.Join(wavebase.GetWaveDataDir(), "cleanslate.json") }

// mu serializes reads and writes of the file: a stop's merge reads, then writes.
var mu sync.Mutex

// Load is the Clean Slate in force, nil when none is.
func Load() (*wshrpc.CleanSlateData, error) {
	mu.Lock()
	defer mu.Unlock()
	return load()
}

func load() (*wshrpc.CleanSlateData, error) {
	raw, err := os.ReadFile(storePath())
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("reading %s: %w", storePath(), err)
	}
	var d wshrpc.CleanSlateData
	if err := json.Unmarshal(raw, &d); err != nil {
		return nil, fmt.Errorf("reading %s: %w", storePath(), err)
	}
	return &d, nil
}

// Record adds what one stop did to the Clean Slate in force, or starts one, and returns the record as stored. Runs and
// agents are appended (a run or a tab already listed keeps its first entry, so the Resume order stays the stop
// order); the queue counts as held by the Clean Slate if either stop held it; Trees, Left and Failed are this stop's.
func Record(stop wshrpc.CleanSlateData) (*wshrpc.CleanSlateData, error) {
	mu.Lock()
	defer mu.Unlock()
	cur, err := load()
	if err != nil {
		return nil, err
	}
	merged := Merge(cur, stop)
	if err := save(merged); err != nil {
		return nil, err
	}
	return merged, nil
}

// Replace stores d as the Clean Slate in force: a Resume that could not bring everything back keeps only what is left
// for the next one.
func Replace(d wshrpc.CleanSlateData) error {
	mu.Lock()
	defer mu.Unlock()
	return save(&d)
}

func save(d *wshrpc.CleanSlateData) error {
	raw, err := json.MarshalIndent(d, "", "  ")
	if err != nil {
		return err
	}
	if err := fileutil.AtomicWriteFile(storePath(), raw, 0600); err != nil {
		return fmt.Errorf("writing %s: %w", storePath(), err)
	}
	return nil
}

// Merge is Record's rule, without the file: stop added to cur (nil for none).
func Merge(cur *wshrpc.CleanSlateData, stop wshrpc.CleanSlateData) *wshrpc.CleanSlateData {
	if cur == nil {
		out := stop
		return &out
	}
	out := *cur
	out.Runs = append([]wshrpc.CleanSlateRun(nil), cur.Runs...)
	for _, r := range stop.Runs {
		if !hasRun(out.Runs, r.RunId) {
			out.Runs = append(out.Runs, r)
		}
	}
	out.Agents = append([]wshrpc.CleanSlateAgent(nil), cur.Agents...)
	for _, a := range stop.Agents {
		if !hasAgent(out.Agents, a.TabId) {
			out.Agents = append(out.Agents, a)
		}
	}
	out.HeldQueue = cur.HeldQueue || stop.HeldQueue
	out.QueuedJobs = stop.QueuedJobs
	out.Trees, out.Left, out.Failed = stop.Trees, stop.Left, stop.Failed
	return &out
}

// Clear ends the Clean Slate in force: its Resume is done. No record is no error.
func Clear() error {
	mu.Lock()
	defer mu.Unlock()
	if err := os.Remove(storePath()); err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("removing %s: %w", storePath(), err)
	}
	return nil
}

func hasRun(runs []wshrpc.CleanSlateRun, id string) bool {
	for _, r := range runs {
		if r.RunId == id {
			return true
		}
	}
	return false
}

func hasAgent(agents []wshrpc.CleanSlateAgent, tabId string) bool {
	for _, a := range agents {
		if a.TabId == tabId {
			return true
		}
	}
	return false
}
