// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package machineid

import "testing"

func TestHashID(t *testing.T) {
	a := hashID("4C4C4544-0042-3510-8053-B7C04F595831")
	if len(a) != 12 {
		t.Fatalf("hashID = %q, want 12 characters", a)
	}
	if b := hashID(" 4c4c4544-0042-3510-8053-b7c04f595831\n"); b != a {
		t.Fatalf("case and spaces changed the id: %q, want %q", b, a)
	}
	if b := hashID("4C4C4544-0042-3510-8053-B7C04F595832"); b == a {
		t.Fatal("two machines share an id")
	}
	if got := hashID("  "); got != "" {
		t.Fatalf("hashID of nothing = %q, want none", got)
	}
}
