// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Serving the ledger: what each root's last read found, the stamp that says whether it still holds, and the checks.

package research

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	checksFile = "research-checks.json"
	stubFile   = "research-check-stub.json"
	// errorRereadAfter is how long an answer with an entry in error is held: a git call that failed can succeed later with
	// no file changed, so it is asked again.
	errorRereadAfter = 30 * time.Second
)

// Service answers the research commands. Reads of one root wait for each other; different roots do not.
type Service struct {
	read       func(ctx context.Context, root string) (*wshrpc.ResearchLedger, []string, error)
	checks     *Checks
	retryAfter time.Duration

	mu    sync.Mutex
	roots map[string]*serviceRoot
}

// serviceRoot is the last read of one root. ledger is nil when none is held, and carries no check state.
type serviceRoot struct {
	mu       sync.Mutex
	ledger   *wshrpc.ResearchLedger
	files    []string
	filesSum string
	errSum   string // of the entries' errors, "" with none
	readAt   time.Time
}

// OpenService keeps the checks in dataDir. The Service is never nil: the error is for the caller to log (OpenChecks).
func OpenService(dataDir string) (*Service, error) {
	checks, err := OpenChecks(filepath.Join(dataDir, checksFile), checkRunner(dataDir, runCheckClaude), 0)
	return &Service{read: NewReader().Read, checks: checks, retryAfter: errorRereadAfter, roots: map[string]*serviceRoot{}}, err
}

// checkStub replaces a check's session in a dev app, so a scenario runs the whole check with no model.
type checkStub struct {
	Reply   string `json:"reply"`
	DelayMs int    `json:"delayms"`
	Error   string `json:"error"`
}

// checkRunner is session, unless this is a dev app with a stub file in dataDir. The file is read at each start.
func checkRunner(dataDir string, session Runner) Runner {
	path := filepath.Join(dataDir, stubFile)
	return func(ctx context.Context, cwd, prompt string) (string, error) {
		if !wavebase.IsDevApp() {
			return session(ctx, cwd, prompt)
		}
		raw, err := os.ReadFile(path)
		if errors.Is(err, fs.ErrNotExist) {
			return session(ctx, cwd, prompt)
		}
		if err != nil {
			return "", fmt.Errorf("reading %s: %w", path, err)
		}
		var stub checkStub
		if err := json.Unmarshal(raw, &stub); err != nil {
			return "", fmt.Errorf("reading %s: %w", path, err)
		}
		select {
		case <-ctx.Done():
			return "", ctx.Err()
		case <-time.After(time.Duration(stub.DelayMs) * time.Millisecond):
		}
		if stub.Error != "" {
			return "", errors.New(stub.Error)
		}
		return stub.Reply, nil
	}
}

func (s *Service) root(root string) *serviceRoot {
	s.mu.Lock()
	defer s.mu.Unlock()
	st := s.roots[root]
	if st == nil {
		st = &serviceRoot{}
		s.roots[root] = st
	}
	return st
}

// Ledger answers the ledger of the project at root with each paper's check, or only Unchanged when since still holds.
func (s *Service) Ledger(ctx context.Context, root, since string) (*wshrpc.ResearchLedger, error) {
	root = filepath.Clean(root)
	st := s.root(root)
	st.mu.Lock()
	defer st.mu.Unlock()

	// taken before anything is read, so a check that moves on meanwhile is seen at the next ask
	version := s.checks.Version(root)
	held := st.ledger != nil && fileSum(st.files, statFiles(st.files)) == st.filesSum &&
		(st.errSum == "" || time.Since(st.readAt) < s.retryAfter)
	if !held {
		if err := s.readInto(ctx, st, root); err != nil {
			return nil, err
		}
	}
	// a root read again for its errors that answers the same keeps its stamp
	stamp := fmt.Sprintf("%s-%d-%s", st.filesSum, version, st.errSum)
	if since == stamp {
		return &wshrpc.ResearchLedger{Root: root, File: st.ledger.File, Unchanged: true, Stamp: stamp}, nil
	}
	out := *st.ledger
	out.Papers = slices.Clone(st.ledger.Papers)
	out.Stamp = stamp
	s.checks.Fill(&out)
	return &out, nil
}

// readInto reads the ledger and holds it with the stat of each file taken before the read, so an edit made during the
// read is seen at the next ask. The files are known only from a read, so one that names new files is made again.
func (s *Service) readInto(ctx context.Context, st *serviceRoot, root string) error {
	known := st.files
	if known == nil {
		known = []string{filepath.Join(root, filepath.FromSlash(ledgerRel))}
	}
	st.ledger, st.files = nil, nil
	for again := false; ; again = true {
		stats := statFiles(known)
		ledger, files, err := s.read(ctx, root)
		if err != nil {
			return err
		}
		unseen := slices.DeleteFunc(slices.Clone(files), func(f string) bool {
			_, ok := stats[f]
			return ok
		})
		if len(unseen) > 0 && !again {
			known = files
			continue
		}
		// still unseen means the ledger changed between the two reads, and its own stat shows that
		maps.Copy(stats, statFiles(unseen))
		st.ledger, st.files, st.readAt = ledger, files, time.Now()
		st.filesSum, st.errSum = fileSum(files, stats), errorSum(ledger)
		return nil
	}
}

// statFiles is each file's size and modtime, or why there is none.
func statFiles(files []string) map[string]string {
	out := make(map[string]string, len(files))
	for _, f := range files {
		info, err := os.Stat(f)
		switch {
		case errors.Is(err, fs.ErrNotExist):
			out[f] = "missing"
		case err != nil:
			out[f] = err.Error()
		default:
			out[f] = fmt.Sprintf("%d %d", info.Size(), info.ModTime().UnixNano())
		}
	}
	return out
}

func fileSum(files []string, stats map[string]string) string {
	var b strings.Builder
	for _, f := range files {
		fmt.Fprintf(&b, "%s\x00%s\x00", f, stats[f])
	}
	return checkHash(b.String())[:16]
}

func errorSum(ledger *wshrpc.ResearchLedger) string {
	var b strings.Builder
	for _, e := range ledger.Experiments {
		for _, msg := range e.Errors {
			fmt.Fprintf(&b, "%s\x00%s\x00", e.Id, msg)
		}
	}
	if b.Len() == 0 {
		return ""
	}
	return checkHash(b.String())[:16]
}

// Start reads the ledger again and begins the check of one of its papers. An error says what to put right.
func (s *Service) Start(ctx context.Context, root, paper string) error {
	root = filepath.Clean(root)
	st := s.root(root)
	st.mu.Lock()
	defer st.mu.Unlock()
	ledger, _, err := s.read(ctx, root)
	if err != nil {
		return err
	}
	if ledger.Missing {
		return fmt.Errorf("there is no ledger at %s: add one first", ledger.File)
	}
	// right after the read: Checks.Start hashes the ledger file from its own read
	return s.checks.Start(ledger, paper)
}

// Stop ends the check of a paper; with none running it does nothing.
func (s *Service) Stop(root, paper string) {
	s.checks.Stop(root, paper)
}

// Ignore hides a reported sentence, by its Key, or shows it again.
func (s *Service) Ignore(root, paper, key string, ignore bool) error {
	return s.checks.Ignore(root, paper, key, ignore)
}
