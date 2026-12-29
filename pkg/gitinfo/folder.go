// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package gitinfo

import (
	"cmp"
	"context"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/wavetermdev/waveterm/pkg/gitexec"
)

// ResolveUnder is the real path of path (relative to cwd, forward slashes, "" for cwd itself), and whether it is there
// and inside cwd: one that leaves it, by .. or through a link, is not.
func ResolveUnder(cwd, path string) (string, bool, error) {
	local := filepath.FromSlash(cmp.Or(path, "."))
	if !filepath.IsLocal(local) {
		return "", false, nil
	}
	root, err := filepath.EvalSymlinks(cwd)
	if err != nil {
		return "", false, err
	}
	real, err := filepath.EvalSymlinks(filepath.Join(root, local))
	if err != nil {
		return "", false, nil
	}
	if rel, err := filepath.Rel(root, real); err != nil || !filepath.IsLocal(rel) {
		return "", false, nil
	}
	return real, true, nil
}

// maxFolderEntries caps the folders and the files of a Folder, each on its own.
const maxFolderEntries = 2000

// Folder is one level of a directory, by name: Folders and Files are bare names, Ignored counts the entries left out
// because git ignores them, and Truncated says a list was cut at the cap. Missing is a path that is no folder inside cwd.
type Folder struct {
	Folders   []string
	Files     []string
	Ignored   int
	Truncated bool
	Missing   bool
}

// ListFolder reads the directory path (relative to cwd, "" for cwd itself) one level deep, without the repository's own
// .git and what git ignores. Outside a repository nothing is ignored.
func ListFolder(ctx context.Context, cwd, path string) (*Folder, error) {
	dir, ok, err := ResolveUnder(cwd, path)
	if err != nil {
		return nil, err
	}
	if info, err := os.Stat(dir); !ok || err != nil || !info.IsDir() {
		return &Folder{Missing: true}, nil
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	names := make([]string, 0, len(entries))
	for _, e := range entries {
		if e.Name() != ".git" {
			names = append(names, e.Name())
		}
	}
	ignored := ignoredNames(ctx, dir, names)
	out := &Folder{Folders: []string{}, Files: []string{}, Ignored: len(ignored)}
	for _, e := range entries {
		name := e.Name()
		if name == ".git" || ignored[name] {
			continue
		}
		isDir := e.IsDir()
		if !isDir && !e.Type().IsRegular() {
			// a link is what it leads to
			info, err := os.Stat(filepath.Join(dir, name))
			isDir = err == nil && info.IsDir()
		}
		if isDir {
			out.Folders = append(out.Folders, name)
		} else {
			out.Files = append(out.Files, name)
		}
	}
	for _, list := range []*[]string{&out.Folders, &out.Files} {
		slices.SortFunc(*list, func(a, b string) int {
			return cmp.Or(strings.Compare(strings.ToLower(a), strings.ToLower(b)), strings.Compare(a, b))
		})
		if len(*list) > maxFolderEntries {
			*list, out.Truncated = (*list)[:maxFolderEntries], true
		}
	}
	return out, nil
}

// ignoredNames is which entries of dir git ignores. git exits non-zero when it ignores none and outside a repository,
// and prints nothing then.
func ignoredNames(ctx context.Context, dir string, names []string) map[string]bool {
	if len(names) == 0 {
		return nil
	}
	ctx, cancel := context.WithTimeout(ctx, gitTimeout)
	defer cancel()
	cmd := gitexec.Command(ctx, "-C", dir, "check-ignore", "-z", "--stdin")
	cmd.Stdin = strings.NewReader(strings.Join(names, "\x00") + "\x00")
	raw, _ := cmd.Output()
	ignored := map[string]bool{}
	for _, name := range splitNul(string(raw)) {
		ignored[name] = true
	}
	return ignored
}
