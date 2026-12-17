// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package effortstore keeps efforts as <vault>/efforts/<oid>.json files, so the vault's git sync
// carries them between machines. Only wavesrv writes them (wsh goes through RPC), so in-process locks
// suffice.
package effortstore

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/wavetermdev/waveterm/pkg/memroots"
	"github.com/wavetermdev/waveterm/pkg/waveobj"
	"github.com/wavetermdev/waveterm/pkg/wavevault"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

const (
	effortExt     = ".json"
	defaultStatus = "active"
)

type cacheEntry struct {
	modTime time.Time
	size    int64
	effort  *waveobj.Effort // never modified once cached: Get and GetAll hand out clones, GetAllShared the object itself
}

var (
	stateMu      sync.Mutex // guards rootOverride and cache
	rootOverride string
	cache        = map[string]cacheEntry{} // keyed by file path

	pathLocksMu sync.Mutex
	pathLocks   = map[string]*sync.Mutex{}
)

// UseRootForTest points the store at a temp vault root and returns the restore func.
func UseRootForTest(root string) (restore func()) {
	stateMu.Lock()
	prev := rootOverride
	rootOverride = root
	clear(cache)
	stateMu.Unlock()
	return func() {
		stateMu.Lock()
		rootOverride = prev
		clear(cache)
		stateMu.Unlock()
	}
}

func vaultRoot() string {
	stateMu.Lock()
	override := rootOverride
	stateMu.Unlock()
	if override != "" {
		return override
	}
	return memroots.VaultRoot()
}

// BareOID strips the oref prefix from an effort id. Ids arrive in the oref form too, since that is what
// `wsh effort list` prints, but they are stored and compared bare.
func BareOID(oid string) string {
	return strings.TrimPrefix(oid, waveobj.OType_Effort+":")
}

// effortPath rejects an oid that would name a file outside efforts/ (oids arrive over RPC). It takes the
// oref form too.
func effortPath(root, oid string) (string, error) {
	oid = BareOID(oid)
	if oid == "" || oid == "." || oid == ".." || strings.ContainsAny(oid, `/\:`) {
		return "", fmt.Errorf("invalid effort oid %q", oid)
	}
	return filepath.Join(root, wavevault.EffortsDir, oid+effortExt), nil
}

// lockPath serializes reads and writes of one effort file: a write is read-modify-rename, and on
// Windows a rename over a file another handle has open fails. Not reentrant: an Update fn must not
// call back into the store for the same oid.
func lockPath(path string) (unlock func()) {
	pathLocksMu.Lock()
	m, ok := pathLocks[path]
	if !ok {
		m = &sync.Mutex{}
		pathLocks[path] = m
	}
	pathLocksMu.Unlock()
	m.Lock()
	return m.Unlock
}

func notFound(oid string) error {
	return fmt.Errorf("effort %s: %w", oid, wstore.ErrNotFound)
}

// load returns the cached effort for path, re-parsing only when the file's mtime or size changed.
// Callers hold the path lock and must not modify the result; a caller handing it out clones it, except GetAllShared,
// whose callers only read.
func load(path, oid string) (*waveobj.Effort, error) {
	info, err := os.Stat(path)
	if errors.Is(err, os.ErrNotExist) {
		dropCache(path)
		return nil, notFound(oid)
	}
	if err != nil {
		return nil, fmt.Errorf("effort file %s: %w", path, err)
	}
	stateMu.Lock()
	entry, ok := cache[path]
	stateMu.Unlock()
	if ok && entry.modTime.Equal(info.ModTime()) && entry.size == info.Size() {
		return entry.effort, nil
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("effort file %s: %w", path, err)
	}
	e, err := wavevault.ParseEffort(b)
	if err != nil {
		return nil, fmt.Errorf("effort file %s: %w", path, err)
	}
	stateMu.Lock()
	cache[path] = cacheEntry{modTime: info.ModTime(), size: info.Size(), effort: e}
	stateMu.Unlock()
	return e, nil
}

func dropCache(path string) {
	stateMu.Lock()
	delete(cache, path)
	stateMu.Unlock()
}

// write replaces path with e atomically (temp file + rename), then caches e and pokes the sync loop. e becomes the
// cached object, which readers share (GetAllShared): the caller passes one nobody else holds, a clone, and never
// touches it again. Callers hold the path lock and the vault lock, so it never interleaves with a sync.
func write(path string, e *waveobj.Effort) error {
	b, err := wavevault.MarshalEffort(e)
	if err != nil {
		return err
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("create %s: %w", dir, err)
	}
	tmp, err := os.CreateTemp(dir, "."+e.OID+"-*.tmp")
	if err != nil {
		return fmt.Errorf("write effort %s: %w", e.OID, err)
	}
	_, werr := tmp.Write(b)
	cerr := tmp.Close()
	if err := errors.Join(werr, cerr); err != nil {
		os.Remove(tmp.Name())
		return fmt.Errorf("write effort %s: %w", e.OID, err)
	}
	if err := os.Rename(tmp.Name(), path); err != nil {
		os.Remove(tmp.Name())
		return fmt.Errorf("write effort %s: %w", e.OID, err)
	}
	if info, err := os.Stat(path); err == nil {
		stateMu.Lock()
		cache[path] = cacheEntry{modTime: info.ModTime(), size: info.Size(), effort: e}
		stateMu.Unlock()
	} else {
		dropCache(path)
	}
	wavevault.Poke()
	return nil
}

func Create(ctx context.Context, e *waveobj.Effort) error {
	if e.OID == "" {
		e.OID = uuid.NewString()
	}
	if e.Status == "" {
		e.Status = defaultStatus
	}
	e.Version = 1
	now := time.Now().UnixMilli()
	e.CreatedTs = now
	e.UpdatedTs = now
	root := vaultRoot()
	path, err := effortPath(root, e.OID)
	if err != nil {
		return err
	}
	unlock := lockPath(path)
	defer unlock()
	unlockRoot := wavevault.LockRoot(root)
	defer unlockRoot()
	if _, err := os.Stat(path); err == nil {
		return fmt.Errorf("effort %s already exists", e.OID)
	}
	return write(path, clone(e))
}

func Get(ctx context.Context, oid string) (*waveobj.Effort, error) {
	path, err := effortPath(vaultRoot(), oid)
	if err != nil {
		return nil, err
	}
	unlock := lockPath(path)
	defer unlock()
	e, err := load(path, oid)
	if err != nil {
		return nil, err
	}
	return clone(e), nil
}

// GetAll returns every readable effort, newest-updated first. A malformed file is logged and skipped. The efforts
// are copies the caller may change.
func GetAll(ctx context.Context) ([]*waveobj.Effort, error) {
	return getAll(false)
}

// GetAllShared is GetAll for a caller that only reads: the efforts are the cached objects, not copies, so a poll that
// finds the files unchanged copies nothing (GetAll's clone of every effort was 6 GB of a gather's allocations in the
// 2026-12-10 profile). The efforts are shared and must not be modified: not a field, not an element of a slice or
// map inside one. The slice itself is new on each call, so a caller may sort it. An effort whose file changed is a
// new object; a held one is never edited, so a reader keeps a consistent view of what it read.
func GetAllShared(ctx context.Context) ([]*waveobj.Effort, error) {
	return getAll(true)
}

// getAll is the body GetAll and GetAllShared share; share skips the clone.
func getAll(share bool) ([]*waveobj.Effort, error) {
	dir := filepath.Join(vaultRoot(), wavevault.EffortsDir)
	// not filepath.Glob: glob metacharacters in the vault path (a "vault [work]" folder) would match nothing
	entries, err := os.ReadDir(dir)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, fmt.Errorf("list efforts in %s: %w", dir, err)
	}
	var paths []string
	for _, ent := range entries {
		if !ent.IsDir() && filepath.Ext(ent.Name()) == effortExt {
			paths = append(paths, filepath.Join(dir, ent.Name()))
		}
	}
	pruneCache(dir, paths)
	all := make([]*waveobj.Effort, 0, len(paths))
	for _, path := range paths {
		oid := strings.TrimSuffix(filepath.Base(path), effortExt)
		unlock := lockPath(path)
		e, err := load(path, oid)
		if err == nil && !share {
			e = clone(e)
		}
		unlock()
		if errors.Is(err, wstore.ErrNotFound) {
			continue // removed since the listing
		}
		if err != nil {
			log.Printf("effortstore: skipping %v", err)
			continue
		}
		all = append(all, e)
	}
	sort.SliceStable(all, func(i, j int) bool { return all[i].UpdatedTs > all[j].UpdatedTs })
	return all, nil
}

// pruneCache drops entries for files in dir that no longer exist (removed by a pull or by hand).
func pruneCache(dir string, paths []string) {
	stateMu.Lock()
	defer stateMu.Unlock()
	for path := range cache {
		if filepath.Dir(path) == dir && !slices.Contains(paths, path) {
			delete(cache, path)
		}
	}
}

// Update applies fn to the stored effort and writes the result; an error from fn leaves the file
// untouched.
func Update(ctx context.Context, oid string, fn func(*waveobj.Effort) error) error {
	return update(oid, fn, false)
}

// UpdateKeepTs is Update for a view preference (a pin): it bumps Version but keeps UpdatedTs, so the
// change neither reorders "most recent" nor reads as work on the effort.
func UpdateKeepTs(ctx context.Context, oid string, fn func(*waveobj.Effort) error) error {
	return update(oid, fn, true)
}

func update(oid string, fn func(*waveobj.Effort) error, keepTs bool) error {
	root := vaultRoot()
	path, err := effortPath(root, oid)
	if err != nil {
		return err
	}
	unlock := lockPath(path)
	defer unlock()
	// the vault lock spans the read too: a sync merging this file between the read and the write
	// would otherwise be overwritten
	unlockRoot := wavevault.LockRoot(root)
	defer unlockRoot()
	cur, err := load(path, oid)
	if err != nil {
		return err
	}
	e := clone(cur)
	if err := fn(e); err != nil {
		return err
	}
	e.Version++
	if !keepTs {
		e.UpdatedTs = time.Now().UnixMilli()
	}
	// the cache gets its own copy: fn was handed e and may have kept it, and GetAllShared hands the cached object to
	// readers, who must never see it change
	return write(path, clone(e))
}

// Delete removes the effort's file. A missing effort is not an error, as with wstore.DBDelete. The efforts linked
// under it lose the link (their ParentOID is cleared, their UpdatedTs kept), so none points at an effort that is gone;
// one that fails to clear is logged and left, as the List and the cycle walk already read a missing parent as none.
func Delete(ctx context.Context, oid string) error {
	if err := remove(oid); err != nil {
		return err
	}
	unlinkChildren(ctx, BareOID(oid))
	return nil
}

// unlinkChildren clears the parent link of every effort under parent.
func unlinkChildren(ctx context.Context, parent string) {
	all, err := GetAll(ctx)
	if err != nil {
		log.Printf("effortstore: unlink the children of %s: %v", parent, err)
		return
	}
	for _, e := range all {
		if e.ParentOID != parent {
			continue
		}
		err := UpdateKeepTs(ctx, e.OID, func(c *waveobj.Effort) error {
			if c.ParentOID == parent {
				c.ParentOID = ""
			}
			return nil
		})
		if err != nil && !errors.Is(err, wstore.ErrNotFound) {
			log.Printf("effortstore: unlink %s from deleted %s: %v", e.OID, parent, err)
		}
	}
}

func remove(oid string) error {
	root := vaultRoot()
	path, err := effortPath(root, oid)
	if err != nil {
		return err
	}
	unlock := lockPath(path)
	defer unlock()
	unlockRoot := wavevault.LockRoot(root)
	defer unlockRoot()
	dropCache(path)
	err = os.Remove(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("delete effort %s: %w", oid, err)
	}
	wavevault.Poke()
	return nil
}

// clone deep-copies e so a caller's mutation never reaches the cache.
func clone(e *waveobj.Effort) *waveobj.Effort {
	c := *e
	c.Chunks = slices.Clone(e.Chunks)
	for i := range c.Chunks {
		c.Chunks[i].WorkRefs = slices.Clone(c.Chunks[i].WorkRefs)
		c.Chunks[i].Notes = slices.Clone(c.Chunks[i].Notes)
		c.Chunks[i].Design = c.Chunks[i].Design.Clone()
	}
	c.Notes = slices.Clone(e.Notes)
	c.Events = slices.Clone(e.Events)
	if e.Conductor != nil {
		cc := *e.Conductor
		cc.Pending = slices.Clone(e.Conductor.Pending)
		cc.DueTold = slices.Clone(e.Conductor.DueTold)
		cc.Planned = slices.Clone(e.Conductor.Planned)
		c.Conductor = &cc
	}
	if e.Meta != nil {
		c.Meta = cloneJSON(map[string]any(e.Meta)).(map[string]any)
	}
	return &c
}

// cloneJSON deep-copies a decoded JSON value (meta holds arbitrary nested maps and arrays).
func cloneJSON(v any) any {
	switch t := v.(type) {
	case map[string]any:
		c := make(map[string]any, len(t))
		for k, x := range t {
			c[k] = cloneJSON(x)
		}
		return c
	case waveobj.MetaMapType:
		return waveobj.MetaMapType(cloneJSON(map[string]any(t)).(map[string]any))
	case []any:
		c := make([]any, len(t))
		for i, x := range t {
			c[i] = cloneJSON(x)
		}
		return c
	default:
		return v
	}
}
