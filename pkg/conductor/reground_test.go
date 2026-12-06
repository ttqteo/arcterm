// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package conductor

import (
	"strings"
	"testing"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

func TestRegroundText(t *testing.T) {
	e := &waveobj.Effort{OID: "e0000000-0000-4000-8000-000000000001", Title: "Ship the importer"}
	got := RegroundText(e)
	for _, want := range []string{
		`You are the conductor of the autonomous initiative "Ship the importer" (effort e0000000-0000-4000-8000-000000000001).`,
		"Its kickoff is done. You work by the arc:conductor skill.",
		"A compaction just dropped the chunk plan from your context: before your next call, re-read " +
			"`wsh effort show e0000000-0000-4000-8000-000000000001 --kickoff` and " +
			"`wsh effort show e0000000-0000-4000-8000-000000000001`.",
	} {
		if !strings.Contains(got, want) {
			t.Errorf("RegroundText missing %q in:\n%s", want, got)
		}
	}
	// the identity first, the re-read instruction last: it is what the conductor does next
	if !strings.HasPrefix(got, "You are the conductor") || !strings.HasSuffix(got, "`wsh effort show e0000000-0000-4000-8000-000000000001`.") {
		t.Errorf("RegroundText order wrong:\n%s", got)
	}
}

// a nil effort has nothing to re-ground: the text is empty, not a panic
func TestRegroundTextNilEffort(t *testing.T) {
	if got := RegroundText(nil); got != "" {
		t.Errorf("RegroundText(nil) = %q, want empty", got)
	}
}
