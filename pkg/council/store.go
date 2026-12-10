// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package council

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/wavetermdev/waveterm/pkg/sessiontrash"
	"github.com/wavetermdev/waveterm/pkg/util/fileutil"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
)

// CouncilsDir holds one <id>.json file per council, under the data dir.
const CouncilsDir = "councils"

const fileExt = ".json"

var (
	// an id is what NewId makes; the pattern also keeps it inside councils/
	idRe = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

	isWindows = runtime.GOOS == "windows"
	now       = time.Now

	rootMu       sync.RWMutex
	rootOverride string

	// ponytail: one mutex per council id, kept for the life of the process; a council is a few KB of state to the map
	locksMu sync.Mutex
	locks   = map[string]*sync.Mutex{}
)

// UseRootForTest points the store at a temp data dir and returns the restore func.
func UseRootForTest(root string) (restore func()) {
	rootMu.Lock()
	defer rootMu.Unlock()
	prev := rootOverride
	rootOverride = root
	return func() {
		rootMu.Lock()
		defer rootMu.Unlock()
		rootOverride = prev
	}
}

// Dir is the folder the council files live in.
func Dir() string {
	rootMu.RLock()
	defer rootMu.RUnlock()
	if rootOverride != "" {
		return filepath.Join(rootOverride, CouncilsDir)
	}
	return filepath.Join(wavebase.GetWaveDataDir(), CouncilsDir)
}

// NewId makes an id that is unique and safe as a file name.
func NewId() string {
	var b [8]byte
	if _, err := rand.Read(b[:]); err != nil {
		// crypto/rand does not fail on the platforms arcterm ships on; the clock keeps an id distinct if it ever does
		return fmt.Sprintf("c%x", now().UnixNano())
	}
	return hex.EncodeToString(b[:])
}

func idLock(id string) *sync.Mutex {
	locksMu.Lock()
	defer locksMu.Unlock()
	mu, ok := locks[id]
	if !ok {
		mu = &sync.Mutex{}
		locks[id] = mu
	}
	return mu
}

func councilPath(id string) (string, error) {
	if !idRe.MatchString(id) {
		return "", fmt.Errorf("invalid council id %q", id)
	}
	return filepath.Join(Dir(), id+fileExt), nil
}

const (
	readRetryFor      = time.Second
	readRetryMaxDelay = 20 * time.Millisecond

	errAccessDenied     syscall.Errno = 5  // ERROR_ACCESS_DENIED
	errSharingViolation syscall.Errno = 32 // ERROR_SHARING_VIOLATION
)

// busyOnWindows reports whether err is Windows refusing to open a file that a rename is replacing at that moment.
func busyOnWindows(err error) bool {
	var errno syscall.Errno
	return isWindows && errors.As(err, &errno) && (errno == errAccessDenied || errno == errSharingViolation)
}

// replacingOnWindows reports whether err is a council file that a Save is replacing at that moment: Windows refuses
// to open it, or, for an instant under load, finds no file by its name while the Save's temp file is still there.
func replacingOnWindows(path string, err error) bool {
	if busyOnWindows(err) {
		return true
	}
	if !isWindows || !errors.Is(err, fs.ErrNotExist) {
		return false
	}
	_, terr := os.Lstat(path + fileutil.TempFileSuffix)
	return terr == nil
}

// readBytes reads a council file with delete sharing, so a Save lands while it is open (readers that reopened a
// council back to back starved the Save past its retry under load), retrying for a moment while a Save is replacing
// it: the rename is brief, and the reader would otherwise see an error for a council that is fine. A council with no
// Save in flight that is missing says so at once.
func readBytes(path string) ([]byte, error) {
	deadline := time.Now().Add(readRetryFor)
	for delay := time.Millisecond; ; delay = min(delay*2, readRetryMaxDelay) {
		b, err := fileutil.ReadFileShared(path)
		if err == nil || !replacingOnWindows(path, err) || time.Now().After(deadline) {
			return b, err
		}
		time.Sleep(delay)
	}
}

// parseError is a council file that was read but whose bytes are not a council, as against one that could not be read:
// the first is a verdict on that version of the file, the second is not.
type parseError struct {
	path string
	err  error
}

func (e *parseError) Error() string { return fmt.Sprintf("parse council %s: %v", e.path, e.err) }
func (e *parseError) Unwrap() error { return e.err }

// readFile reads a council from path. A missing file is an error that wraps fs.ErrNotExist, and one that does not
// parse is a *parseError.
func readFile(path string) (*Council, error) {
	b, err := readBytes(path)
	if err != nil {
		return nil, err
	}
	var c Council
	if err := json.Unmarshal(b, &c); err != nil {
		return nil, &parseError{path: path, err: err}
	}
	return &c, nil
}

// Load reads a council by id. A missing council is an error that wraps fs.ErrNotExist.
func Load(id string) (*Council, error) {
	path, err := councilPath(id)
	if err != nil {
		return nil, err
	}
	c, err := readFile(path)
	if err != nil {
		return nil, fmt.Errorf("load council %s: %w", id, err)
	}
	return c, nil
}

// writeLocked writes the council through a temp file and a rename, so a reader sees the old file or the new one and
// never half of either; with stamp it first sets Updated to now. Callers hold the id's lock.
func writeLocked(c *Council, stamp bool) error {
	path, err := councilPath(c.Id)
	if err != nil {
		return err
	}
	if stamp {
		c.Updated = now().UnixMilli()
	}
	// every message enters the council through a save, whatever its mode or path, so the boxed screenshot cites are
	// drawn here; a region drawn on an earlier save is kept
	drawRegions(c)
	b, err := json.MarshalIndent(c, "", "  ")
	if err != nil {
		return fmt.Errorf("encode council %s: %w", path, err)
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return fmt.Errorf("create %s: %w", filepath.Dir(path), err)
	}
	// whatever the write did, List's copy of the file is out of date: dropped once the rename is done, so a List that
	// read the old file cannot store it after this
	defer forgetListed(path)
	if err := fileutil.AtomicWriteFile(path, append(b, '\n'), 0o644); err != nil {
		return fmt.Errorf("write council %s: %w", path, err)
	}
	return nil
}

// Save writes the council and sets its Updated.
func Save(c *Council) error {
	// the id is checked before the lock so a bad id never grows the lock map
	if _, err := councilPath(c.Id); err != nil {
		return err
	}
	mu := idLock(c.Id)
	mu.Lock()
	defer mu.Unlock()
	return writeLocked(c, true)
}

// Update loads the council, applies fn and saves it, all under the id's lock, so two updates never lose one
// another's change. When fn returns an error nothing is saved and the error comes back.
func Update(id string, fn func(*Council) error) (*Council, error) {
	return update(id, fn, true)
}

// UpdateMark is Update for a mark the person sets that is no change to the council itself (its pin): it keeps
// Updated as loaded, which is the ended time of a council with no summary.
func UpdateMark(id string, fn func(*Council) error) (*Council, error) {
	return update(id, fn, false)
}

func update(id string, fn func(*Council) error, stamp bool) (*Council, error) {
	if _, err := councilPath(id); err != nil {
		return nil, err
	}
	mu := idLock(id)
	mu.Lock()
	defer mu.Unlock()
	c, err := Load(id)
	if err != nil {
		return nil, err
	}
	if err := fn(c); err != nil {
		return nil, err
	}
	if err := writeLocked(c, stamp); err != nil {
		return nil, err
	}
	return c, nil
}

// trashDir is where Remove moves a council's file: the session trash (~/.arc/trash, which its purge empties after a
// while), or <root>/trash under a test's root.
func trashDir() string {
	rootMu.RLock()
	defer rootMu.RUnlock()
	if rootOverride != "" {
		return filepath.Join(rootOverride, "trash")
	}
	return sessiontrash.TrashDir()
}

// trashMeta is the meta.json the session trash writes beside an entry's files, in the same shape.
type trashMeta struct {
	OriginalPath string `json:"originalPath"`
	DeletedAt    string `json:"deletedAt"` // RFC 3339
}

// Remove moves the council's file into the trash as <unix-ms>-council-<id>/<id>.json beside a meta.json saying where it
// came from (the session trash's layout), under the id's lock so no save writes it back. Copying the file back restores
// the council. A missing council is an error that wraps fs.ErrNotExist.
func Remove(id string) error {
	path, err := councilPath(id)
	if err != nil {
		return err
	}
	mu := idLock(id)
	mu.Lock()
	defer mu.Unlock()
	if _, err := os.Lstat(path); err != nil {
		return fmt.Errorf("remove council %s: %w", id, err)
	}
	// the file is going: List's copy is dropped once this returns, however far the move got
	defer forgetListed(path)
	at := now()
	trash := trashDir()
	entry := filepath.Join(trash, fmt.Sprintf("%d-council-%s", at.UnixMilli(), id))
	if err := os.MkdirAll(trash, 0o700); err != nil {
		return fmt.Errorf("remove council %s: creating the trash: %w", id, err)
	}
	if err := os.Mkdir(entry, 0o700); err != nil {
		return fmt.Errorf("remove council %s: creating the trash entry: %w", id, err)
	}
	// the meta first: an entry that exists says where its file came from, even if this is cut short
	raw, _ := json.MarshalIndent(trashMeta{OriginalPath: path, DeletedAt: at.UTC().Format(time.RFC3339)}, "", "  ")
	if err := os.WriteFile(filepath.Join(entry, "meta.json"), raw, 0o600); err != nil {
		_ = os.RemoveAll(entry)
		return fmt.Errorf("remove council %s: writing the trash entry: %w", id, err)
	}
	if err := sessiontrash.MoveEntry(path, filepath.Join(entry, id+fileExt)); err != nil {
		_ = os.RemoveAll(entry)
		return fmt.Errorf("remove council %s: moving it to the trash: %w", id, err)
	}
	// its folder (the drawn screenshot regions) goes with it, into the same entry; the council is gone either way, so a
	// folder that will not move is logged, not an error
	if own := filepath.Join(Dir(), id); dirExists(own) {
		if err := sessiontrash.MoveEntry(own, filepath.Join(entry, id)); err != nil {
			log.Printf("[council] %s: its folder %s stayed behind: %v", id, own, err)
		}
	}
	return nil
}

func dirExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.IsDir()
}

// SetRating keeps the person's "Was this useful?" answer on the council: RatingUseful or RatingNot, given at `at` (ms).
// A later rating replaces the earlier one and its time; any other word is refused and nothing is saved.
func SetRating(id, rating string, at int64) (*Council, error) {
	if rating != RatingUseful && rating != RatingNot {
		return nil, fmt.Errorf("rating %q is not %q or %q", rating, RatingUseful, RatingNot)
	}
	return Update(id, func(c *Council) error {
		c.Rating = rating
		c.RatedAt = at
		return nil
	})
}

// SetThumb keeps the person's like or dislike on one of the council's sent ideas or seat replies, named by its id (P1,
// r3): ThumbLike or ThumbDislike, and "" takes it back. Any other word, the person's own reply, a held or dropped draft
// and an id the council does not have are refused, and nothing is saved.
func SetThumb(id, item, thumb string) (*Council, error) {
	if thumb != "" && thumb != ThumbLike && thumb != ThumbDislike {
		return nil, fmt.Errorf("thumb %q is not %q, %q or empty", thumb, ThumbLike, ThumbDislike)
	}
	return Update(id, func(c *Council) error {
		if p := findProposal(c, item); p != nil {
			if !Sent(p.Draft) {
				return fmt.Errorf("idea %s is not sent", item)
			}
			p.Thumb = thumb
			return nil
		}
		r := findReply(c, item)
		switch {
		case r == nil:
			return fmt.Errorf("council %s has no idea or reply %q", id, item)
		case r.Author == YouId:
			return fmt.Errorf("reply %s is the person's own", item)
		case !Sent(r.Draft):
			return fmt.Errorf("reply %s is not sent", item)
		}
		r.Thumb = thumb
		return nil
	})
}

// SetFinalPick pins one of the council's sent ideas or seat replies, named by its id (P1, r3), to the Report as its
// Final proposal, replacing an earlier pin; an empty item takes the pin back. The same things SetThumb refuses are
// refused here (the person's own reply, a held or dropped draft, an id the council does not have), and nothing is saved.
// It saves through UpdateMark, not Update: a pin is no change to the council, and Update's stamp would move Updated,
// which is a no-summary council's ended time and so its place in the tree.
func SetFinalPick(id, item string) (*Council, error) {
	return UpdateMark(id, func(c *Council) error {
		if item == "" {
			c.FinalPick = ""
			return nil
		}
		if p := findProposal(c, item); p != nil {
			if !Sent(p.Draft) {
				return fmt.Errorf("idea %s is not sent", item)
			}
			c.FinalPick = item
			return nil
		}
		r := findReply(c, item)
		switch {
		case r == nil:
			return fmt.Errorf("council %s has no idea or reply %q", id, item)
		case r.Author == YouId:
			return fmt.Errorf("reply %s is the person's own", item)
		case !Sent(r.Draft):
			return fmt.Errorf("reply %s is not sent", item)
		}
		c.FinalPick = item
		return nil
	})
}

// samePath compares two paths as the OS does: cleaned, and without case on Windows.
func samePath(a, b string) bool {
	a, b = filepath.Clean(a), filepath.Clean(b)
	if isWindows {
		return strings.EqualFold(a, b)
	}
	return a == b
}

// readCouncilFile is how List reads one council file: a seam, so a test can count the reads.
var readCouncilFile = readFile

// listedFile is what List holds of one council file: the size and modification time it had when it was read, and the
// council parsed from it (nil when those bytes do not parse).
type listedFile struct {
	size  int64
	mtime int64 // UnixNano
	c     *Council
}

func (l listedFile) matches(info fs.FileInfo) bool {
	return l.size == info.Size() && l.mtime == info.ModTime().UnixNano()
}

var (
	// listMu guards listCache and listGen. The cache is keyed by full path, so a test's root never mixes with another.
	listMu    sync.Mutex
	listCache = map[string]listedFile{}
	// listGen counts the writes (a Save or a Remove): a List stores what it read only when none came in between.
	listGen uint64
)

// forgetListed drops List's copy of the council file at path, after a write replaced or removed it. The size and mtime
// that List compares do not see every write: two saves of one council usually keep its size, and can land in one mtime
// tick. It also bumps listGen, so a List that read the file before the write does not store that read after it.
func forgetListed(path string) {
	listMu.Lock()
	defer listMu.Unlock()
	delete(listCache, path)
	listGen++
}

// councilAt is the council in the file at path, which a directory listing says is info: List's copy when the file's
// size and mtime are what it was read at, else a fresh read, stored for the next List unless a write came in since gen
// (the listGen the List began at). It is nil for a file that does not parse, held as such for that size and mtime and
// logged once, and for one that could not be read, which is not held: the next List tries it again.
func councilAt(path string, info fs.FileInfo, gen uint64) *Council {
	listMu.Lock()
	if l, ok := listCache[path]; ok && l.matches(info) {
		listMu.Unlock()
		return l.c
	}
	listMu.Unlock()

	c, err := readCouncilFile(path)
	var bad *parseError
	if err != nil && !errors.As(err, &bad) {
		return nil
	}
	l := listedFile{size: info.Size(), mtime: info.ModTime().UnixNano(), c: c}

	listMu.Lock()
	defer listMu.Unlock()
	if gen != listGen {
		return c
	}
	if held, ok := listCache[path]; ok && held.matches(info) {
		// another List read the same version first, and logged it if it is broken
		return held.c
	}
	listCache[path] = l
	if bad != nil {
		log.Printf("[council] left out of the list: %v", bad)
	}
	return c
}

// forgetListedBut drops List's copies of the files in dir that are not in seen: the councils that went.
func forgetListedBut(dir string, seen map[string]bool) {
	listMu.Lock()
	defer listMu.Unlock()
	for path := range listCache {
		if filepath.Dir(path) == dir && !seen[path] {
			delete(listCache, path)
		}
	}
}

// List returns the project's councils, newest Updated first; an empty project lists every council. A file that does not
// parse is left out rather than hiding the others, and logged once per version of it.
//
// It lists the folder on every call but reads only the files whose size or modification time differ from what it holds
// (a Save or a Remove also drops its file's copy, which those two do not always show). The councils it returns are
// shared with every other caller and with the next List: do not modify them. Load is a fresh read.
func List(project string) ([]*Council, error) {
	dir := Dir()
	listMu.Lock()
	gen := listGen
	listMu.Unlock()
	entries, err := os.ReadDir(dir)
	if errors.Is(err, fs.ErrNotExist) {
		forgetListedBut(dir, nil)
		return []*Council{}, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", dir, err)
	}
	out := []*Council{}
	seen := make(map[string]bool, len(entries))
	for _, e := range entries {
		name := e.Name()
		if e.IsDir() || !strings.HasSuffix(name, fileExt) || !idRe.MatchString(strings.TrimSuffix(name, fileExt)) {
			continue
		}
		path := filepath.Join(dir, name)
		info, err := e.Info()
		if err != nil {
			continue // the file went since the listing
		}
		seen[path] = true
		c := councilAt(path, info, gen)
		if c == nil {
			continue
		}
		if project != "" && !samePath(c.Project, project) {
			continue
		}
		out = append(out, c)
	}
	forgetListedBut(dir, seen)
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Updated != out[j].Updated {
			return out[i].Updated > out[j].Updated
		}
		return out[i].Id < out[j].Id
	})
	return out, nil
}
