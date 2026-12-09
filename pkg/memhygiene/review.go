// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package memhygiene

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/wshrpc"
)

const (
	reviewKind = "review"
	// the one place a memory is flagged for its age: the arc mod's session-start memory lint
	// (claude/arc-mod/hooks/memlint-core.ts) no longer does, so an old but true rule is not named every session
	reviewStaleDays = 30
	reviewDateFmt   = "2006-01-02"
)

// a frontmatter `modified: 2026-07-01` line, which the lint reads before the file's mtime
var reviewModifiedRe = regexp.MustCompile(`^(\s*modified:\s*["']?)(\d{4}-\d{2}-\d{2})`)

// reviewTouched is when a memory was last touched: its frontmatter `modified:` date, else the file's
// mtime.
func reviewTouched(path string, fm map[string]string) (int64, error) {
	if v := fm["modified"]; len(v) >= len(reviewDateFmt) {
		if t, err := time.ParseInLocation(reviewDateFmt, v[:len(reviewDateFmt)], time.Local); err == nil {
			return t.UnixMilli(), nil
		}
	}
	info, err := os.Stat(path)
	if err != nil {
		return 0, fmt.Errorf("reading %s: %w", path, err)
	}
	return info.ModTime().UnixMilli(), nil
}

// lintKeepKey is the key a memory has in State.LintKept: its absolute path, lowercased as discovery compares paths.
func lintKeepKey(path string) string {
	if abs, err := filepath.Abs(path); err == nil {
		path = abs
	}
	return strings.ToLower(filepath.Clean(path))
}

// LintWarnKeys is the warnings a lint rule raised on m (Evidence.Rule set), as rule + "\x00" + code, sorted and
// without repeats. Still true records them, and a memory whose warnings are all among the recorded ones is held.
func LintWarnKeys(m Memory) []string {
	var keys []string
	for _, ev := range m.Evidence {
		if ev.Tone == evidenceToneWarn && ev.Rule != "" {
			keys = append(keys, ev.Rule+"\x00"+ev.Code)
		}
	}
	slices.Sort(keys)
	return slices.Compact(keys)
}

// lintHeld reports whether Still true holds m's lint findings: the file's hash is the recorded one and no
// warning it has now is missing from the record.
func lintHeld(m Memory, kept map[string]LintKeep) bool {
	k, ok := kept[lintKeepKey(m.Path)]
	if !ok || k.Sha256 == "" || k.Sha256 != m.Sha256 {
		return false
	}
	for _, key := range LintWarnKeys(m) {
		if !slices.Contains(k.Warns, key) {
			return false
		}
	}
	return true
}

// ReviewChanges proposes a Review, built in code with no model, for each memory untouched for 30
// days or more, for each memory with a warning a lint rule raised (Lint, judged or not, unless kept
// holds it), and, when the judge didn't run, for each memory with any other warning in its evidence. A
// memory another change already acts on gets none. A review never edits the memory: Still true only
// marks it touched today. docs are the instruction docs the reason section quotes, and seen the
// fingerprints of the versions the judge judged: with judged false, the reason says nothing of the judge.
// kept is State.LintKept, the lint findings Still true holds until their file changes; nil holds none.
func ReviewChanges(inv *Inventory, others []wshrpc.MemChange, judged bool, now time.Time, docs map[string]string, seen map[string]string, kept map[string]LintKeep) []wshrpc.MemChange {
	taken := map[string]bool{}
	for _, c := range others {
		if c.Kind == reviewKind || !Pending(c) || !checkSameFolder(c.Op.Folder, inv.Folder) {
			continue
		}
		for _, name := range c.Op.Memories {
			taken[strings.ToLower(name)] = true
		}
	}
	var out []wshrpc.MemChange
	for _, m := range inv.Memories {
		if taken[strings.ToLower(m.Name)] {
			continue
		}
		days := 0
		if m.Touched > 0 {
			days = int(now.Sub(time.UnixMilli(m.Touched)).Hours() / 24)
		}
		stale := days >= reviewStaleDays
		// a lint warning Still true holds says nothing, here or in the unjudged rule below
		lint := len(LintWarnKeys(m)) > 0 && !lintHeld(m, kept)
		other := 0
		for _, ev := range m.Evidence {
			if ev.Tone == evidenceToneWarn && ev.Rule == "" {
				other++
			}
		}
		if !stale && !lint && (judged || other == 0) {
			continue
		}
		judgeSaw := judged && seen[m.Name] == checkFingerprint(m)
		out = append(out, reviewChange(inv, m, days, stale, lint, now, docs, judgeSaw))
	}
	return out
}

func reviewChange(inv *Inventory, m Memory, days int, stale, lint bool, now time.Time, docs map[string]string, judgeSaw bool) wshrpc.MemChange {
	files := []wshrpc.MemFileRef{{Path: m.Path, Sha256: m.Sha256}}
	var evidence []wshrpc.MemEvidence
	effect := ""
	if stale {
		evidence = append(evidence, wshrpc.MemEvidence{
			Tone: evidenceToneWarn, Text: fmt.Sprintf("Untouched for %d days, since ", days),
			Code: time.UnixMilli(m.Touched).Format(reviewDateFmt),
		})
		effect = fmt.Sprintf("untouched %d days", days)
	}
	evidence = append(evidence, m.Evidence...)
	if !stale {
		n := 0
		for _, ev := range m.Evidence {
			if ev.Tone == evidenceToneWarn {
				n++
			}
		}
		effect = fmt.Sprintf("%d %s", n, map[bool]string{true: "finding", false: "findings"}[n == 1])
	}
	title := m.Description
	if title == "" {
		title = strings.TrimSuffix(m.Name, filepath.Ext(m.Name))
	}
	note := "Is it still true, and still needed? Still true marks it reviewed today and changes nothing else, so it isn't flagged again for " + fmt.Sprint(reviewStaleDays) + " days. To delete or trim it, edit the file or ask an agent."
	if lint {
		note = "Is it still true, and still needed? Still true marks it reviewed today and changes nothing else, so it isn't flagged for its age for " + fmt.Sprint(reviewStaleDays) + " days; it also hides these findings until the file changes. To delete or trim it, edit the file or ask an agent."
	}
	c := wshrpc.MemChange{
		Id:         ChangeID(reviewKind, files),
		Kind:       reviewKind,
		Lint:       lint,
		Title:      title,
		Note:       note,
		ApplyLabel: "Still true",
		Effect:     effect,
		Files:      files,
		Evidence:   evidence,
		Op:         wshrpc.MemOp{Folder: inv.Folder, Memories: []string{m.Name}},
		Status:     splitStatusOpen,
		Body:       m.Body,
	}
	c.Verdict, c.DocLines = Reason(m, inv.Sessions, docs, judgeSaw)
	if line, ok := reviewModifiedLine(m.Path); ok {
		c.Diffs = []wshrpc.MemDiff{{
			Path: m.Path, Note: "frontmatter date",
			Lines: []wshrpc.MemDiffLine{
				{Sign: "-", Text: line},
				{Sign: "+", Text: reviewModifiedRe.ReplaceAllString(line, "${1}"+now.Format(reviewDateFmt))},
			},
		}}
	}
	return c
}

// reviewModifiedLine is the memory's frontmatter `modified:` line, if it has one.
func reviewModifiedLine(path string) (string, bool) {
	tf, err := ReadText(path)
	if err != nil {
		return "", false
	}
	fm := reviewFrontmatterEnd(tf.Lines)
	for _, line := range tf.Lines[:fm] {
		if reviewModifiedRe.MatchString(line) {
			return line, true
		}
	}
	return "", false
}

// reviewFrontmatterEnd is the index of the frontmatter's closing fence, or 0 with no frontmatter.
func reviewFrontmatterEnd(lines []string) int {
	if len(lines) == 0 || strings.TrimSpace(lines[0]) != inventoryFence {
		return 0
	}
	if i := slices.IndexFunc(lines[1:], func(l string) bool { return strings.TrimSpace(l) == inventoryFence }); i >= 0 {
		return i + 1
	}
	return 0
}

// applyReview marks each memory touched today: it moves a frontmatter `modified:` date to today, and
// otherwise rewrites the same bytes, which moves the file's mtime.
func applyReview(p *applyPlan, op wshrpc.MemOp, now time.Time) error {
	for _, name := range op.Memories {
		path := filepath.Join(op.Folder, name)
		tf, err := ReadText(path)
		if err != nil {
			return err
		}
		dated := false
		for i := 0; i < reviewFrontmatterEnd(tf.Lines); i++ {
			if reviewModifiedRe.MatchString(tf.Lines[i]) {
				tf.Lines[i] = reviewModifiedRe.ReplaceAllString(tf.Lines[i], "${1}"+now.Format(reviewDateFmt))
				dated = true
				break
			}
		}
		if dated {
			p.put(path, tf.Bytes())
			continue
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return fmt.Errorf("reading %s: %w", path, err)
		}
		p.put(path, data)
	}
	return nil
}
