// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

// The interview index: the person's notes folder (CV, STAR stories, SIEM cards, thesis notes) cut into units by heading
// and tagged by what interview question each can answer, so the daily practice takes the least recently used STAR story
// and technical topic ("Daily practice" of the spec's Builder decisions). Nothing is asked of the person: no file naming,
// no front matter. The index is a machine file (<wave data dir>/study/interview-index.json), never the vault: the notes
// folder is a per-machine setting, and so is what was indexed from it.
//
// A unit is a section of a `.md` or `.tex` file, from one heading (`#`..`###`, `\section`, `\subsection`) to the next. Its
// id is `relpath#heading`, stable while the file keeps the heading. A file whose mtime changed is cut again; a unit whose
// text did not change keeps its tag, and every unit of a heading that stays keeps when it was last used. Tag asks haiku
// to sort the untagged units in batches.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// the kinds a unit is tagged with; a unit that is none of them (links, a to-do list, an empty outline) is tagged
// unitOther, which no practice item takes
const (
	UnitIntro     = "intro"
	UnitStar      = "star"
	UnitTechnical = "technical"
	unitOther     = "other"
)

const (
	// a section with fewer words than this is no unit (a heading over only deeper headings, a stub)
	unitMinWords = 6
	// the text of a unit that is kept, and the excerpt of it the tag call reads
	unitTextRunes    = 2000
	unitExcerptRunes = 240
	// the units one tag call sorts, and the calls one Tag makes at most
	tagBatchUnits = 80
	tagCallsMax   = 3
	// what the walk of the notes folder reads: a note is small
	indexMaxFiles    = 400
	indexMaxFileSize = 1 << 20
)

// Unit is one section of a notes file.
type Unit struct {
	ID       string `json:"id"`      // relpath#heading
	File     string `json:"file"`    // the path under the notes folder, with forward slashes
	Heading  string `json:"heading"` // the heading's text; the file's name for text before the first heading
	Kind     string `json:"kind,omitempty"`
	Text     string `json:"text"`
	Hash     string `json:"hash"`
	LastUsed int64  `json:"lastused,omitempty"` // Unix ms of the last time a practice item took it; 0 never
}

type indexData struct {
	Dir   string           `json:"dir"`
	Files map[string]int64 `json:"files"` // relpath -> mtime, Unix nanoseconds
	Units []Unit           `json:"units"`
}

// Index is the cache of the notes folder: its files' mtimes and its units. Safe for concurrent use.
type Index struct {
	path string
	now  func() time.Time

	mu sync.Mutex
	d  indexData
}

// NewIndex opens the index cached at path (the machine's interview-index.json). A missing file is an empty index, and a
// file that does not parse is logged and read as empty: the next Refresh makes it again.
func NewIndex(path string) *Index {
	ix := &Index{path: path, now: time.Now, d: indexData{Files: map[string]int64{}}}
	var d indexData
	switch err := readJSON(path, &d); {
	case err == nil:
		if d.Files == nil {
			d.Files = map[string]int64{}
		}
		ix.d = d
	case errors.Is(err, os.ErrNotExist):
	default:
		log.Printf("study: the interview index is unreadable, starting it again: %v\n", err)
	}
	return ix
}

// Units is a copy of every unit, in file and heading order.
func (ix *Index) Units() []Unit {
	ix.mu.Lock()
	defer ix.mu.Unlock()
	return append([]Unit(nil), ix.d.Units...)
}

type scannedFile struct {
	rel, abs string
	mtime    int64
}

// scanNotes lists the .md and .tex files under dir, skipping folders that start with a dot and node_modules, files over
// 1 MB and everything past 400 files; what it cannot read it skips.
func scanNotes(dir string) ([]scannedFile, error) {
	if _, err := os.Stat(dir); err != nil {
		return nil, fmt.Errorf("study: the notes folder: %w", err)
	}
	var files []scannedFile
	err := filepath.WalkDir(dir, func(path string, e fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if e.IsDir() {
			if path != dir && (strings.HasPrefix(e.Name(), ".") || e.Name() == "node_modules") {
				return filepath.SkipDir
			}
			return nil
		}
		ext := strings.ToLower(filepath.Ext(e.Name()))
		if ext != ".md" && ext != ".tex" {
			return nil
		}
		info, err := e.Info()
		if err != nil || info.Size() > indexMaxFileSize {
			return nil
		}
		rel, err := filepath.Rel(dir, path)
		if err != nil {
			return nil
		}
		files = append(files, scannedFile{rel: filepath.ToSlash(rel), abs: path, mtime: info.ModTime().UnixNano()})
		if len(files) >= indexMaxFiles {
			return filepath.SkipAll
		}
		return nil
	})
	sort.Slice(files, func(i, j int) bool { return files[i].rel < files[j].rel })
	return files, err
}

// Refresh brings the index up to date with dir: a file whose mtime is not the cached one is cut again, a new file is cut,
// a file that is gone loses its units. A different folder than the cached one starts the index over. The cache is written
// when anything changed.
func (ix *Index) Refresh(dir string) error {
	files, err := scanNotes(dir)
	if err != nil {
		return err
	}
	ix.mu.Lock()
	defer ix.mu.Unlock()
	changed := false
	if ix.d.Dir != dir {
		ix.d = indexData{Dir: dir, Files: map[string]int64{}}
		changed = true
	}
	before := map[string][]Unit{}
	for _, u := range ix.d.Units {
		before[u.File] = append(before[u.File], u)
	}
	next := indexData{Dir: dir, Files: map[string]int64{}}
	for _, f := range files {
		if mt, ok := ix.d.Files[f.rel]; ok && mt == f.mtime {
			next.Files[f.rel] = mt
			next.Units = append(next.Units, before[f.rel]...)
			continue
		}
		data, err := os.ReadFile(f.abs)
		if err != nil {
			log.Printf("study: reading %s for the interview index: %v\n", f.abs, err)
			continue
		}
		changed = true
		next.Files[f.rel] = f.mtime
		for _, u := range splitUnits(f.rel, string(data)) {
			for _, old := range before[f.rel] {
				if old.ID != u.ID {
					continue
				}
				u.LastUsed = old.LastUsed
				if old.Hash == u.Hash {
					u.Kind = old.Kind
				}
				break
			}
			next.Units = append(next.Units, u)
		}
	}
	if len(next.Files) != len(ix.d.Files) {
		changed = true
	}
	ix.d = next
	if !changed {
		return nil
	}
	return ix.saveLocked()
}

func (ix *Index) saveLocked() error {
	return writeJSON(ix.path, ix.d)
}

var (
	mdHeadingRe  = regexp.MustCompile(`^ {0,3}#{1,3}[ \t]+(.+?)[ \t]*#*[ \t]*$`)
	mdFenceRe    = regexp.MustCompile("^ {0,3}(```|~~~)")
	texSectionRe = regexp.MustCompile(`^\s*\\(?:sub)?section\*?\s*(?:\[[^\]]*\])?\s*\{(.*)\}`)
	texCommandRe = regexp.MustCompile(`\\[A-Za-z]+\*?\{([^{}]*)\}`)
	texBareRe    = regexp.MustCompile(`\\[A-Za-z]+\*?`)
	spaceRunRe   = regexp.MustCompile(`\s+`)
)

// texPlain is a heading's words with its LaTeX markup taken off: `The \textbf{SIEM} card` is "The SIEM card".
func texPlain(s string) string {
	for i := 0; i < 3; i++ {
		s = texCommandRe.ReplaceAllString(s, "$1")
	}
	s = texBareRe.ReplaceAllString(s, "")
	s = strings.NewReplacer("{", "", "}", "", "~", " ").Replace(s)
	return strings.TrimSpace(spaceRunRe.ReplaceAllString(s, " "))
}

// splitUnits cuts one file into units at its headings. Text before the first heading is a unit named for the file; a
// section too short to say anything is dropped; two sections with one heading get " (2)" on the later id.
func splitUnits(rel, content string) []Unit {
	base := strings.TrimSuffix(filepath.Base(rel), filepath.Ext(rel))
	tex := strings.EqualFold(filepath.Ext(rel), ".tex")
	lines := strings.Split(strings.ReplaceAll(content, "\r\n", "\n"), "\n")
	if tex {
		lines = texBodyLines(lines)
	}
	var units []Unit
	seen := map[string]int{}
	heading, body := base, []string{}
	flush := func() {
		text := strings.TrimSpace(blankRunRe.ReplaceAllString(strings.Join(body, "\n"), "\n\n"))
		if len(strings.Fields(text)) < unitMinWords || strings.TrimSpace(heading) == "" {
			return
		}
		id := rel + "#" + heading
		seen[id]++
		if seen[id] > 1 {
			id += " (" + strconv.Itoa(seen[id]) + ")"
		}
		text = clipRunes(text, unitTextRunes)
		sum := sha256.Sum256([]byte(text))
		units = append(units, Unit{ID: id, File: rel, Heading: heading, Text: text, Hash: hex.EncodeToString(sum[:6])})
	}
	fenced := false
	for _, line := range lines {
		title := ""
		if tex {
			if m := texSectionRe.FindStringSubmatch(line); m != nil {
				title = texPlain(m[1])
			}
		} else {
			if mdFenceRe.MatchString(line) {
				fenced = !fenced
			}
			if m := mdHeadingRe.FindStringSubmatch(line); m != nil && !fenced {
				title = strings.TrimSpace(m[1])
			}
		}
		if title != "" {
			flush()
			heading, body = title, body[:0]
			continue
		}
		body = append(body, line)
	}
	flush()
	return units
}

// texBodyLines is a .tex file's lines without its preamble (everything up to \begin{document}, when there is one),
// anything after \end{document}, its comment lines and its \label lines.
func texBodyLines(lines []string) []string {
	start, end := 0, len(lines)
	for i, l := range lines {
		if strings.Contains(l, `\begin{document}`) {
			start = i + 1
		}
		if strings.Contains(l, `\end{document}`) {
			end = i
			break
		}
	}
	var out []string
	for _, l := range lines[start:end] {
		if t := strings.TrimSpace(l); strings.HasPrefix(t, "%") || strings.HasPrefix(t, `\label{`) {
			continue
		}
		out = append(out, l)
	}
	return out
}

const tagSystem = `You sort the sections of a software engineer's interview notes by the kind of interview question each one can answer.

intro: who the person is: a short bio, a summary, a CV header, education, a career story
star: a behavioral story: a situation, what they did and the result (STAR)
technical: knowledge they may be asked to explain: a project, a thesis, a system, a concept, a cheat-sheet card
other: anything else (a to-do list, links, logistics, an empty outline)

Answer one line per section in the form "n: kind", where n is the section's number. No other text.`

// "1: star", "1. star", "1 - star" and "[1] star"; a bare "1 star" is no answer, since prose can start so
var tagLineRe = regexp.MustCompile(`(?i)^\W*(\d+)(?:\]\W*|\W*[:.=\-–]\W*)(intro|star|technical|other)\b`)

// tagPrompt is the tag call's message: each section's number, its file and heading, and the start of its text.
func tagPrompt(batch []Unit) string {
	var b strings.Builder
	b.WriteString("Sections:\n")
	for i, u := range batch {
		b.WriteString("[" + strconv.Itoa(i+1) + "] " + u.File + " › " + u.Heading + "\n")
		b.WriteString(clipRunes(spaceRunRe.ReplaceAllString(u.Text, " "), unitExcerptRunes) + "\n")
	}
	return b.String()
}

// parseTags reads "n: kind" lines into the kind of each numbered section (1-based, within n).
func parseTags(answer string, n int) map[int]string {
	kinds := map[int]string{}
	for _, line := range strings.Split(answer, "\n") {
		m := tagLineRe.FindStringSubmatch(strings.TrimSpace(line))
		if m == nil {
			continue
		}
		if i, err := strconv.Atoi(m[1]); err == nil && i >= 1 && i <= n {
			kinds[i] = strings.ToLower(m[2])
		}
	}
	return kinds
}

// Tag sorts the units that have no kind yet by one haiku call per batch of 80 (at most three calls a time; the rest wait
// for the next Tag), run through run. A unit the answer does not name is tagged other, so it is not asked again; an answer
// that names none, or a failed call, tags nothing and is an error, so the units are asked again next time. Units tagged
// by an earlier batch stay tagged when a later one fails.
func (ix *Index) Tag(ctx context.Context, run Runner) error {
	for call := 0; call < tagCallsMax; call++ {
		batch := ix.untagged(tagBatchUnits)
		if len(batch) == 0 {
			return nil
		}
		answer, err := run(ctx, tagSystem, tagPrompt(batch))
		if err != nil {
			return fmt.Errorf("study: tagging the interview notes: %w", err)
		}
		kinds := parseTags(answer, len(batch))
		if len(kinds) == 0 {
			return errors.New("study: the tag call named no section")
		}
		if err := ix.setKinds(batch, kinds); err != nil {
			return err
		}
	}
	return nil
}

func (ix *Index) untagged(max int) []Unit {
	ix.mu.Lock()
	defer ix.mu.Unlock()
	var out []Unit
	for _, u := range ix.d.Units {
		if u.Kind == "" {
			out = append(out, u)
			if len(out) == max {
				break
			}
		}
	}
	return out
}

// setKinds tags the batch's units from the answer, other for those it left out. A unit a Refresh changed while the call
// ran (its text is not the one asked about) stays untagged.
func (ix *Index) setKinds(batch []Unit, kinds map[int]string) error {
	ix.mu.Lock()
	defer ix.mu.Unlock()
	byID := map[string]int{}
	for i := range ix.d.Units {
		byID[ix.d.Units[i].ID] = i
	}
	for i, asked := range batch {
		at, ok := byID[asked.ID]
		if !ok || ix.d.Units[at].Hash != asked.Hash {
			continue
		}
		kind := kinds[i+1]
		if kind == "" {
			kind = unitOther
		}
		ix.d.Units[at].Kind = kind
	}
	return ix.saveLocked()
}

// Pick is the unit of this kind that was used longest ago (never used first; ties go in id order), and false when there
// is none.
func (ix *Index) Pick(kind string) (Unit, bool) {
	ix.mu.Lock()
	defer ix.mu.Unlock()
	best := -1
	for i, u := range ix.d.Units {
		if u.Kind != kind {
			continue
		}
		if best < 0 || u.LastUsed < ix.d.Units[best].LastUsed ||
			(u.LastUsed == ix.d.Units[best].LastUsed && u.ID < ix.d.Units[best].ID) {
			best = i
		}
	}
	if best < 0 {
		return Unit{}, false
	}
	return ix.d.Units[best], true
}

// MarkUsed notes that a practice item took the unit now, so the next Pick of its kind takes another. An id the index does
// not know is ignored.
func (ix *Index) MarkUsed(id string) {
	ix.mu.Lock()
	defer ix.mu.Unlock()
	for i := range ix.d.Units {
		if ix.d.Units[i].ID == id {
			ix.d.Units[i].LastUsed = ix.now().UnixMilli()
			if err := ix.saveLocked(); err != nil {
				log.Printf("study: saving the interview index: %v\n", err)
			}
			return
		}
	}
}
