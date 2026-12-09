// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

// The tip counter (spec 2026-12-09-study-tips-design.md, decision 4): how often the tip of each kind of mistake has been
// shown, kept in `<vault>/study/tips.json` beside the mistake log so both machines count one person.

// TipModes says how the tip of each kind shows under a fix in one message, by kind: "full" while the count after this
// message is 3 or less, "chip" from the fourth. A kind is counted once per call however many fixes it has, and `other`
// has no tip and no count, so it is not in the answer. Until the counter is built it answers no kind, which leaves every
// fix without a tip.
func (v Vault) TipModes(kinds []string) (map[string]string, error) {
	return map[string]string{}, nil
}
