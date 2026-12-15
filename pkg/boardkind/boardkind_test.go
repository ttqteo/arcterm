// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package boardkind

import (
	"slices"
	"testing"
)

func TestFill(t *testing.T) {
	want := map[string]string{
		"done":    "#8ce99a",
		"bad":     "#ffa8a8",
		"active":  "#74c0fc",
		"waiting": "#fcc419",
	}
	for kind, hex := range want {
		got, ok := Fill(kind)
		if !ok || got != hex {
			t.Errorf("Fill(%q) = (%q, %v), want (%q, true)", kind, got, ok, hex)
		}
	}
	for _, kind := range []string{"", "Done", " done", "failed", "#8ce99a", "table-header"} {
		if got, ok := Fill(kind); ok || got != "" {
			t.Errorf("Fill(%q) = (%q, %v), want (\"\", false)", kind, got, ok)
		}
	}
}

func TestKindsAreTheFillsKeys(t *testing.T) {
	if want := []string{"done", "bad", "active", "waiting"}; !slices.Equal(Kinds, want) {
		t.Fatalf("Kinds = %v, want %v", Kinds, want)
	}
	seen := map[string]bool{}
	for _, kind := range Kinds {
		hex, ok := Fill(kind)
		if !ok {
			t.Errorf("kind %q has no fill", kind)
		}
		if seen[hex] {
			t.Errorf("kind %q shares its fill %s with another kind", kind, hex)
		}
		seen[hex] = true
	}
}
