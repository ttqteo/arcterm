// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import "github.com/wavetermdev/waveterm/pkg/wshrpc"

// The tip counter (spec 2026-12-09-study-tips-design.md, decision 4): how often the tip of each kind of mistake has been
// shown, kept in `<vault>/study/tips.json` beside the mistake log so both machines count one person. Its shape is
// `{"shown": {"<kind>": n}}`, by the fixed kind ids (kinds.go).

// the two ways a tip shows under a fix (StudyFix.Tip): a whole line, or a small chip that unfolds it. The wire has no
// constants for them (an empty Tip is no tip), so they are this package's.
const (
	tipModeFull = "full"
	tipModeChip = "chip"
)

// tipFullTimes is how many times a kind's tip shows as a whole line under the fix; from the next time it is only a chip.
const tipFullTimes = 3

type tipCounts struct {
	Shown map[string]int `json:"shown"`
}

// TipModes says how the tip of each kind shows under a fix in one message, by kind id: "full" while the count after this
// message is 3 or less, "chip" from the fourth. It counts the message: each kind that has a tip
// goes up by one however many fixes of it the message holds, and the counts are saved before it answers. A kind is given
// as the model wrote it (kinds are categorized first, so `missing the` is `article`), and `other` has no tip and no
// count, so it is not in the answer; a message with no kind that has a tip writes nothing. The caller looks a fix up
// by its own categorized kind (normKind). A counter file that cannot be read is read as empty, and one that cannot be
// written is an error with no modes, so the fixes of that message show no tip.
func (v Vault) TipModes(kinds []string) (map[string]string, error) {
	var distinct []string
	seen := map[string]bool{}
	for _, k := range kinds {
		id := CategorizeKind(k)
		if id == wshrpc.StudyMistakeKind_Other || seen[id] {
			continue
		}
		seen[id] = true
		distinct = append(distinct, id)
	}
	modes := make(map[string]string, len(distinct))
	if len(distinct) == 0 {
		return modes, nil
	}
	vaultMu.Lock()
	defer vaultMu.Unlock()
	path := v.path("tips.json")
	counts, _ := readStore[tipCounts](path)
	if counts.Shown == nil {
		counts.Shown = map[string]int{}
	}
	for _, id := range distinct {
		counts.Shown[id]++
		modes[id] = tipModeFull
		if counts.Shown[id] > tipFullTimes {
			modes[id] = tipModeChip
		}
	}
	if err := writeJSON(path, counts); err != nil {
		return nil, err
	}
	return modes, nil
}
