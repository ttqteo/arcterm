// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package claudecmds

import (
	"strings"
	"testing"
)

func TestSessionSetThenGet(t *testing.T) {
	if err := SetSession("s-rt", `{"a":1}`); err != nil {
		t.Fatalf("SetSession: %v", err)
	}
	first, ok := GetSession("s-rt")
	if !ok || first.Snapshot != `{"a":1}` || first.Ts <= 0 {
		t.Fatalf("GetSession = %+v, %v; want the text with a stamp > 0", first, ok)
	}
	if err := SetSession("s-rt", ` {"b":2}`); err != nil {
		t.Fatalf("second SetSession: %v", err)
	}
	second, _ := GetSession("s-rt")
	if second.Snapshot != ` {"b":2}` || second.Ts < first.Ts {
		t.Fatalf("GetSession after replace = %+v; want the new text, stamp >= %d", second, first.Ts)
	}
	if got, ok := GetSession("s-unknown"); ok || got.Ts != 0 || got.Snapshot != "" {
		t.Fatalf("GetSession(unknown) = %+v, %v; want ts 0, empty, false", got, ok)
	}
}

func TestSessionSetRefusals(t *testing.T) {
	const kept = `{"kept":true}`
	// a valid object, so its size is the only reason to refuse it
	over := `{"a":"` + strings.Repeat("x", maxSessionSnapshotBytes+1-len(`{"a":""}`)) + `"}`
	if len(over) != maxSessionSnapshotBytes+1 {
		t.Fatalf("over-cap fixture is %d bytes", len(over))
	}
	cases := []struct {
		name, block, snapshot string
	}{
		{"empty block id", "", kept},
		{"over the cap", "s-refuse", over},
		{"an array", "s-refuse", `[]`},
		{"not json", "s-refuse", `not json`},
		{"null", "s-refuse", `null`},
	}
	if err := SetSession("s-refuse", kept); err != nil {
		t.Fatalf("SetSession: %v", err)
	}
	before, _ := GetSession("s-refuse")
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if err := SetSession(c.block, c.snapshot); err == nil {
				t.Fatal("want an error")
			}
			if got, _ := GetSession("s-refuse"); got != before {
				t.Fatalf("stored snapshot changed to %+v", got)
			}
		})
	}
	if _, ok := GetSession(""); ok {
		t.Fatal("a snapshot was stored for the empty block id")
	}
}
