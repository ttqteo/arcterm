// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package research

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	checkEndFailed    = "failed"
	checkEndStopped   = "stopped"
	checkRestartError = "arcterm restarted while the check ran"
)

// checkRecord is what is kept of one paper's checks. It is replaced and never changed in place, its slices and pointer
// included, so a copy taken under the lock may be read without it.
type checkRecord struct {
	Running   bool         `json:"running,omitempty"`
	StartTs   int64        `json:"startts,omitempty"`
	LastEnd   string       `json:"lastend,omitempty"`
	LastError string       `json:"lasterror,omitempty"`
	LastEndTs int64        `json:"lastendts,omitempty"`
	Result    *checkResult `json:"result,omitempty"`
	Ignored   []string     `json:"ignored,omitempty"` // sentence keys; they outlive a new check
}

// checkResult is the last finished check, with the hashes of what its prompt was built from. Changed, NotRead and each
// sentence's Ignored are not kept: Fill works them out.
type checkResult struct {
	Result   wshrpc.ResearchCheckResult `json:"result"`
	Paper    string                     `json:"paper"`
	Ledger   string                     `json:"ledger"`
	Passages map[string][]string        `json:"passages"`
}

type checkID struct{ root, paper string }

func checkKey(root, paper string) checkID {
	return checkID{filepath.Clean(root), paper}
}

// checkFlight is one check running. done is closed when its session has ended, stopped or not.
type checkFlight struct {
	cancel context.CancelFunc
	done   chan struct{}
}

// Checks runs the paper checks, at most one per paper, and keeps their results in one JSON file, written whole through a
// temp file and a rename. Safe for concurrent use.
type Checks struct {
	path    string
	run     Runner
	timeout time.Duration
	base    uint64 // where versions start, so one from before a restart is not met again

	mu       sync.Mutex
	records  map[string]map[string]checkRecord // by root, then paper
	versions map[string]uint64
	flights  map[checkID]*checkFlight
}

// OpenChecks reads the file at path: a missing file holds no check. A check that was running when the last wavesrv ended
// reads as failed. The Checks is never nil: on a file that cannot be read the error is for the caller to log and it starts
// empty, since a broken file must not stop wavesrv. run is claude when nil and timeout is CheckTimeout when not positive.
func OpenChecks(path string, run Runner, timeout time.Duration) (*Checks, error) {
	if run == nil {
		run = runCheckClaude
	}
	if timeout <= 0 {
		timeout = CheckTimeout
	}
	c := &Checks{path: path, run: run, timeout: timeout, base: uint64(time.Now().UnixNano()),
		records: map[string]map[string]checkRecord{}, versions: map[string]uint64{}, flights: map[checkID]*checkFlight{}}
	raw, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return c, nil
	}
	if err != nil {
		return c, fmt.Errorf("research: reading %s: %w", path, err)
	}
	var records map[string]map[string]checkRecord
	if err := json.Unmarshal(raw, &records); err != nil {
		return c, fmt.Errorf("research: %s is not readable, no check is kept: %w", path, err)
	}
	for root, papers := range records {
		for paper, rec := range papers {
			if rec.Running {
				rec.Running = false
				rec.LastEnd, rec.LastError, rec.LastEndTs = checkEndFailed, checkRestartError, time.Now().UnixMilli()
				papers[paper] = rec
			}
		}
		c.records[root] = papers
	}
	return c, nil
}

// Start begins the check of one paper against ledger and returns once it runs. The paper and the ledger file are read
// here, so what was checked and what is compared later are one text.
func (c *Checks) Start(ledger *wshrpc.ResearchLedger, paper string) error {
	if ledger.Error != "" {
		msg := ledger.Error
		if ledger.ErrorLine > 0 {
			msg = fmt.Sprintf("line %d: %s", ledger.ErrorLine, msg)
		}
		return fmt.Errorf("the ledger does not parse, fix it first: %s", msg)
	}
	i := slices.IndexFunc(ledger.Papers, func(p wshrpc.ResearchPaper) bool { return p.Path == paper })
	if i < 0 {
		return fmt.Errorf("%s is not listed under `papers` in the ledger", paper)
	}
	if msg := ledger.Papers[i].Error; msg != "" {
		return fmt.Errorf("%s: %s", paper, msg)
	}
	abs := ledger.Papers[i].Abs
	kind, ok := KindOf(abs)
	if !ok {
		return fmt.Errorf("%s: a paper is .html, .htm, .tex or .md", paper)
	}
	src, err := os.ReadFile(abs)
	if err != nil {
		return fmt.Errorf("reading the paper: %w", err)
	}
	file, err := os.ReadFile(ledger.File)
	if err != nil {
		return fmt.Errorf("reading the ledger: %w", err)
	}
	plain := StripMarkup(kind, string(src))
	prompt, given := checkPrompt(ledger, paper, plain.Text())
	if len(given.entries) == 0 {
		return errors.New("the ledger has no entry to check against: add one, or fix the errors it shows")
	}
	kept := &checkResult{
		Result:   wshrpc.ResearchCheckResult{Model: checkModel, Skipped: given.skipped},
		Paper:    checkHash(string(src)),
		Ledger:   checkHash(string(file)),
		Passages: passageHashes(ledger),
	}

	key := checkKey(ledger.Root, paper)
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.flights[key] != nil {
		return fmt.Errorf("%s is already being checked", paper)
	}
	ctx, cancel := context.WithTimeout(context.Background(), c.timeout)
	f := &checkFlight{cancel: cancel, done: make(chan struct{})}
	c.flights[key] = f
	rec := c.records[key.root][paper]
	rec.Running, rec.StartTs = true, time.Now().UnixMilli()
	kept.Result.StartTs = rec.StartTs
	// a failed write is logged, and the check runs all the same
	_ = c.put(key, rec)
	go c.read(ctx, f, key, filepath.Clean(ledger.Root), prompt, plain, given, kept)
	return nil
}

// read is one check's session and its end, kept unless Stop got there first.
func (c *Checks) read(ctx context.Context, f *checkFlight, key checkID, cwd, prompt string, plain *Plain, given *checkGiven, kept *checkResult) {
	defer close(f.done)
	defer f.cancel()
	reply, err := c.run(ctx, cwd, prompt)
	if err != nil && errors.Is(ctx.Err(), context.DeadlineExceeded) {
		err = fmt.Errorf("timed out after %s", c.timeout)
	}
	if err == nil {
		kept.Result.Sentences, kept.Result.LeftOut, err = parseCheck(reply, key.paper, plain, given)
	}

	c.mu.Lock()
	defer c.mu.Unlock()
	if c.flights[key] != f {
		return
	}
	delete(c.flights, key)
	rec := c.records[key.root][key.paper]
	rec.Running, rec.StartTs = false, 0
	if err != nil {
		rec.LastEnd, rec.LastError, rec.LastEndTs = checkEndFailed, err.Error(), time.Now().UnixMilli()
		log.Printf("research: checking %s failed: %v", key.paper, err)
	} else {
		kept.Result.EndTs = time.Now().UnixMilli()
		rec.LastEnd, rec.LastError, rec.LastEndTs = "", "", 0
		rec.Result = kept
	}
	_ = c.put(key, rec)
}

// Stop ends the check of a paper; with none running it does nothing.
func (c *Checks) Stop(root, paper string) {
	key := checkKey(root, paper)
	c.mu.Lock()
	defer c.mu.Unlock()
	f := c.flights[key]
	if f == nil {
		return
	}
	delete(c.flights, key)
	rec := c.records[key.root][paper]
	rec.Running, rec.StartTs = false, 0
	rec.LastEnd, rec.LastError, rec.LastEndTs = checkEndStopped, "", time.Now().UnixMilli()
	_ = c.put(key, rec)
	f.cancel()
}

// Ignore hides a reported sentence, by its Key, or shows it again. One that cannot be written leaves the sentence as it
// was, so what is shown agrees with the error.
func (c *Checks) Ignore(root, paper, sentence string, ignore bool) error {
	key := checkKey(root, paper)
	c.mu.Lock()
	defer c.mu.Unlock()
	rec, ok := c.records[key.root][paper]
	if !ok || rec.Result == nil {
		return fmt.Errorf("%s has no check to ignore a sentence of", paper)
	}
	ignored := slices.DeleteFunc(slices.Clone(rec.Ignored), func(k string) bool { return k == sentence })
	if ignore {
		ignored = append(ignored, sentence)
	}
	before := rec
	rec.Ignored = ignored
	if err := c.put(key, rec); err != nil {
		c.records[key.root][paper] = before
		c.versions[key.root]++
		return err
	}
	return nil
}

// Version moves on whenever Fill would answer otherwise for the same ledger and files.
func (c *Checks) Version(root string) uint64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.base + c.versions[filepath.Clean(root)]
}

// Fill puts each paper's check state and last result on the ledger, comparing what the check read with what is there now.
func (c *Checks) Fill(ledger *wshrpc.ResearchLedger) {
	c.mu.Lock()
	records := maps.Clone(c.records[filepath.Clean(ledger.Root)])
	c.mu.Unlock()

	checked := map[string]bool{} // the files with a finished check of their own
	for _, p := range ledger.Papers {
		if records[p.Path].Result != nil {
			checked[filepath.Clean(p.Abs)] = true
		}
	}
	for i := range ledger.Papers {
		p := &ledger.Papers[i]
		rec := records[p.Path]
		p.Running, p.StartTs = rec.Running, 0
		if rec.Running {
			p.StartTs = rec.StartTs
		}
		p.LastEnd, p.LastError, p.LastEndTs = rec.LastEnd, rec.LastError, rec.LastEndTs
		p.Result = nil
		if rec.Result != nil {
			p.Result = filledResult(ledger, *p, rec, checked)
		}
	}
}

func filledResult(ledger *wshrpc.ResearchLedger, paper wshrpc.ResearchPaper, rec checkRecord, checked map[string]bool) *wshrpc.ResearchCheckResult {
	kept := rec.Result
	out := kept.Result
	out.Changed, out.NotRead = []string{}, []string{}
	out.Skipped = append([]string{}, out.Skipped...)
	out.Sentences = append([]wshrpc.ResearchSentence{}, out.Sentences...)
	for i := range out.Sentences {
		out.Sentences[i].Ignored = slices.Contains(rec.Ignored, out.Sentences[i].Key)
	}

	// a file that cannot be read differs from what was read
	src, err := os.ReadFile(paper.Abs)
	if err != nil || checkHash(string(src)) != kept.Paper {
		out.Changed = append(out.Changed, "the paper")
	}
	file, ferr := os.ReadFile(ledger.File)
	if ferr != nil || checkHash(string(file)) != kept.Ledger {
		out.Changed = append(out.Changed, "the ledger")
	}
	now := passageHashes(ledger)
	all := maps.Clone(now)
	maps.Copy(all, kept.Passages)
	for _, where := range slices.Sorted(maps.Keys(all)) {
		if !slices.Equal(now[where], kept.Passages[where]) {
			out.Changed = append(out.Changed, where)
		}
	}

	if kind, ok := KindOf(paper.Abs); ok && kind == KindTex && err == nil {
		for _, name := range TexLoads(string(src)) {
			loaded := filepath.Join(filepath.Dir(paper.Abs), name)
			if !checked[loaded] && !checked[loaded+".tex"] {
				out.NotRead = append(out.NotRead, name)
			}
		}
	}
	return &out
}

// put keeps a paper's record, moves the root's version on and writes the file. The record is held in memory even when the
// write fails: the error is logged, where waveapp.log is, and returned. The caller holds mu.
func (c *Checks) put(key checkID, rec checkRecord) error {
	if c.records[key.root] == nil {
		c.records[key.root] = map[string]checkRecord{}
	}
	c.records[key.root][key.paper] = rec
	c.versions[key.root]++
	if err := c.write(); err != nil {
		log.Printf("research: writing %s failed: %v", c.path, err)
		return fmt.Errorf("research: writing %s: %w", c.path, err)
	}
	return nil
}

func (c *Checks) write() error {
	raw, err := json.Marshal(c.records)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(c.path), 0o755); err != nil {
		return err
	}
	tmp := c.path + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return err
	}
	if err := os.Rename(tmp, c.path); err != nil {
		os.Remove(tmp)
		return err
	}
	return nil
}
