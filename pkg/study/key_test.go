// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package study

import (
	"strings"
	"testing"
)

// the same two vectors pin frontend/app/view/study/studykey.test.ts: a key the Go side and the cockpit make from one
// message must be the same string, or a note is never found by the Chat that asks for it
func TestKeyVectors(t *testing.T) {
	cases := []struct{ text, want string }{
		{"  can you check why\n the build is fail  ", "5fc69d406541256e014eb640"},
		{"ok merge vào main đi", "6d01cf9a5107ba9476928840"},
	}
	for _, c := range cases {
		if got := Key(c.text); got != c.want {
			t.Errorf("Key(%q) = %s, want %s", c.text, got, c.want)
		}
	}
}

func TestKeyFoldsSpacingAndKeepsTheEnd(t *testing.T) {
	if Key("a  b\n\tc") != Key("a b c") {
		t.Error("two spellings of one message's spacing must share a key")
	}
	long := strings.Repeat("x", 500)
	if Key("PREFIX "+long) != Key("OTHER "+long) {
		t.Error("a key reads the last 400 runes only, so a differing start must not change it")
	}
	if Key("a") == Key("b") {
		t.Error("different messages must not share a key")
	}
}
