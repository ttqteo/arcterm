// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package zed opens what a file link names in the Zed editor: the file at its line in the window of the agent's
// folder, that folder, or the file's change in Zed's diff view
// (docs/superpowers/specs/2026-12-14-zed-file-view-design.md). Zed is started outside arcterm's job, so it stays open
// when arcterm quits.
package zed

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/wavetermdev/waveterm/pkg/gitinfo"
	"github.com/wavetermdev/waveterm/pkg/util/jobobject"
)

// What a request opens.
const (
	KindFile   = "file"   // the file at its line, with the agent's folder
	KindFolder = "folder" // the agent's folder
	KindChange = "change" // the file's change, in Zed's diff view
)

// Request is one of the three opens. Folder and Path are absolute.
type Request struct {
	Kind   string
	Folder string // the agent's folder; may be "" for KindFile, which then opens the file alone
	Path   string
	Line   int // 0: no line
}

// Result is an open that did not start Zed for a reason the person is told, not an error.
type Result struct {
	NotRepo bool // KindChange of a file outside any git repository
	Refused bool // another app's job holds arcterm and refuses breakaway: Zed would close with arcterm
}

// ErrNotFound is an open asked of a machine with no Zed.
var ErrNotFound = errors.New("Zed is not installed")

var (
	binOnce sync.Once
	bin     string
)

// Bin is Zed's CLI, or "" when Zed is not installed: looked up once per wavesrv, so the menu never waits on it.
func Bin() string {
	binOnce.Do(func() {
		bin = find(runtime.GOOS, exec.LookPath, isFile, os.Getenv)
	})
	return bin
}

// find looks on PATH first, then where Zed's installer puts its CLI: the running arcterm's PATH may lack Zed's bin even
// when the user's PATH has it. On Windows only an .exe is taken: a .cmd would run through cmd.exe, and arguments never
// go through a shell.
func find(goos string, lookPath func(string) (string, error), isFile func(string) bool, getenv func(string) string) string {
	if p, err := lookPath("zed"); err == nil && (goos != "windows" || strings.EqualFold(filepath.Ext(p), ".exe")) {
		return p
	}
	for _, p := range installedPaths(goos, getenv) {
		if isFile(p) {
			return p
		}
	}
	return ""
}

func installedPaths(goos string, getenv func(string) string) []string {
	var out []string
	switch goos {
	case "windows":
		if la := getenv("LOCALAPPDATA"); la != "" {
			out = append(out, filepath.Join(la, "Programs", "Zed", "bin", "zed.exe"))
		}
	case "darwin":
		out = append(out, "/Applications/Zed.app/Contents/MacOS/cli")
		if home := getenv("HOME"); home != "" {
			out = append(out, filepath.Join(home, "Applications", "Zed.app", "Contents", "MacOS", "cli"))
		}
	}
	return out
}

func isFile(p string) bool {
	st, err := os.Stat(p)
	return err == nil && st.Mode().IsRegular()
}

// FileArgs opens the file at its line together with its folder, so Zed reuses the window that has the folder open.
func FileArgs(folder, file string, line int) []string {
	at := file
	if line > 0 {
		at += ":" + strconv.Itoa(line)
	}
	if folder == "" {
		return []string{at}
	}
	return []string{folder, at}
}

// FolderArgs opens the folder: the same window a file of it opens in.
func FolderArgs(folder string) []string {
	return []string{folder}
}

// DiffArgs shows the change from old to file in Zed's diff view.
func DiffArgs(old, file string) []string {
	return []string{"--diff", old, file}
}

// start runs Zed's CLI outside arcterm's job; a var so a test sees the arguments instead of a Zed starting.
var start = startDetached

func startDetached(bin string, args []string) error {
	cmd := exec.Command(bin, args...)
	if err := jobobject.StartDetached(cmd); err != nil {
		return err
	}
	// the CLI hands the paths to Zed and exits; reap it, and say when it failed
	go func() {
		if err := cmd.Wait(); err != nil {
			log.Printf("zed %q: %v", args, err)
		}
	}()
	return nil
}

// Open starts Zed for one request.
func Open(ctx context.Context, req Request) (Result, error) {
	b := Bin()
	if b == "" {
		return Result{}, ErrNotFound
	}
	args, res, err := argsFor(ctx, req, oldSideRoot())
	if err != nil || res.NotRepo {
		return res, err
	}
	err = start(b, args)
	if errors.Is(err, jobobject.ErrBreakawayDenied) {
		return Result{Refused: true}, nil
	}
	if err != nil {
		return Result{}, fmt.Errorf("starting Zed: %w", err)
	}
	return Result{}, nil
}

func argsFor(ctx context.Context, req Request, root string) ([]string, Result, error) {
	for _, p := range []*string{&req.Folder, &req.Path} {
		if *p == "" {
			continue
		}
		if !filepath.IsAbs(*p) {
			return nil, Result{}, fmt.Errorf("not an absolute path: %q", *p)
		}
		// the page's paths use forward slashes (pathlinks.ts resolvePath): Zed gets the OS's own
		*p = filepath.Clean(*p)
	}
	switch req.Kind {
	case KindFile:
		if req.Path == "" {
			return nil, Result{}, errors.New("no file to open")
		}
		return FileArgs(req.Folder, req.Path, req.Line), Result{}, nil
	case KindFolder:
		if req.Folder == "" {
			return nil, Result{}, errors.New("no folder to open")
		}
		return FolderArgs(req.Folder), Result{}, nil
	case KindChange:
		if req.Path == "" {
			return nil, Result{}, errors.New("no file to compare")
		}
		old, err := ReadOldSide(ctx, req.Path)
		if err != nil {
			return nil, Result{}, err
		}
		if old.NotRepo {
			return nil, Result{NotRepo: true}, nil
		}
		oldPath, err := writeOldSide(root, filepath.Base(req.Path), old)
		if err != nil {
			return nil, Result{}, err
		}
		return DiffArgs(oldPath, req.Path), Result{}, nil
	}
	return nil, Result{}, fmt.Errorf("unknown kind %q", req.Kind)
}

// the most of the old side read into wavesrv to write out
const maxOldBytes = 32 << 20

// OldSide is the side a file's change starts from, read as the File tab's Diff reads it (filetabdiff.tsx).
type OldSide struct {
	NotRepo bool
	// HEAD for a file changed since the last commit, <hash>^ for one that matches HEAD (the newest commit that changed
	// it), "new" for a file HEAD does not have
	Label string
	Data  []byte // nil: an empty file
}

// ReadOldSide reads the old side of the file at abs, in its own repository: HEAD's copy when it changed since the last
// commit; when it matches HEAD (the agent committed it), its copy before the newest commit that changed it, empty when
// that commit added it; empty for a file HEAD does not have (new, untracked).
func ReadOldSide(ctx context.Context, abs string) (*OldSide, error) {
	dir, name := filepath.Dir(abs), filepath.Base(abs)
	head, err := gitinfo.FileAtRef(ctx, dir, "HEAD", name, maxOldBytes)
	if err != nil {
		return nil, err
	}
	if !head.IsRepo {
		return &OldSide{NotRepo: true}, nil
	}
	if head.Missing {
		return &OldSide{Label: "new"}, nil
	}
	if head.TooLarge {
		return nil, fmt.Errorf("%s is larger than %d MB at HEAD", name, maxOldBytes>>20)
	}
	changed, err := gitinfo.FileChanged(ctx, dir, name)
	if err != nil {
		return nil, err
	}
	if changed {
		return &OldSide{Label: "HEAD", Data: blobBytes(head)}, nil
	}
	commit, _, err := gitinfo.LastChange(ctx, dir, name)
	if err != nil {
		return nil, err
	}
	if commit == "" {
		// HEAD has the file, so some commit changed it; a log that found none leaves the change empty
		return &OldSide{Label: "HEAD", Data: blobBytes(head)}, nil
	}
	label := shortHash(commit) + "^"
	before, err := gitinfo.FileAtRef(ctx, dir, commit+"^", name, maxOldBytes)
	if err != nil {
		return nil, err
	}
	if before.TooLarge {
		return nil, fmt.Errorf("%s is larger than %d MB before %s", name, maxOldBytes>>20, shortHash(commit))
	}
	// Missing: the commit added the file (a root commit has no parent either)
	return &OldSide{Label: label, Data: blobBytes(before)}, nil
}

func blobBytes(fc *gitinfo.FileContent) []byte {
	if fc.Missing {
		return nil
	}
	if fc.Binary {
		return fc.Data
	}
	return []byte(fc.Content)
}

func shortHash(h string) string {
	if len(h) > 7 {
		return h[:7]
	}
	return h
}

// where the old sides are written: a folder of wavesrv's in the temp folder
func oldSideRoot() string {
	return filepath.Join(os.TempDir(), "arcterm-zed")
}

// writeOldSide writes the old side under the file's own name, in a folder of its own named for the side, so Zed colors
// it as it colors the file (by its extension, or by its whole name: Makefile, .gitignore).
func writeOldSide(root, name string, old *OldSide) (string, error) {
	if err := os.MkdirAll(root, 0o700); err != nil {
		return "", err
	}
	dir, err := os.MkdirTemp(root, old.Label+"-")
	if err != nil {
		return "", err
	}
	p := filepath.Join(dir, name)
	if err := os.WriteFile(p, old.Data, 0o600); err != nil {
		return "", err
	}
	return p, nil
}

// a day old: a sweep never takes the old side of a diff another arcterm (the dev app beside the installed one) just
// opened, and still clears every one an earlier session left
const oldSideRetention = 24 * time.Hour

// SweepOldSides removes the old sides written more than a day ago. Run when wavesrv starts and with its other sweeps.
func SweepOldSides(now time.Time) {
	sweepOldSides(oldSideRoot(), now.Add(-oldSideRetention))
}

func sweepOldSides(root string, cutoff time.Time) {
	entries, err := os.ReadDir(root)
	if err != nil {
		if !os.IsNotExist(err) {
			log.Printf("zed: reading %s: %v", root, err)
		}
		return
	}
	for _, e := range entries {
		info, err := e.Info()
		if err != nil || !info.ModTime().Before(cutoff) {
			continue
		}
		if err := os.RemoveAll(filepath.Join(root, e.Name())); err != nil {
			log.Printf("zed: removing %s: %v", e.Name(), err)
		}
	}
}
