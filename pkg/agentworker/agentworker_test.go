// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package agentworker

import (
	"testing"

	"github.com/wavetermdev/waveterm/pkg/waveobj"
)

func TestParentOf(t *testing.T) {
	cases := []struct {
		name string
		meta waveobj.MetaMapType
		want string
	}{
		{"nil meta", nil, ""},
		{"no parent", waveobj.MetaMapType{"display:name": "scout"}, ""},
		{"a parent", waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: "aaaa1111-tab"}, "aaaa1111-tab"},
		{"a value that is no string", waveobj.MetaMapType{waveobj.MetaKey_AgentParentTab: 7.0}, ""},
	}
	for _, c := range cases {
		if got := ParentOf(c.meta); got != c.want {
			t.Errorf("%s: ParentOf = %q, want %q", c.name, got, c.want)
		}
	}
}

func TestStricterOrEqual(t *testing.T) {
	cases := []struct {
		parent, asked string
		want          bool
	}{
		{PermSkip, PermSkip, true},
		{PermSkip, PermAsk, true},
		{PermAsk, PermAsk, true},
		{PermAsk, PermSkip, false},
		// "" means the parent's own mode, which is never looser than the parent
		{PermSkip, "", true},
		{PermAsk, "", true},
		// a mode that is none of ours is refused, whatever the parent's
		{PermSkip, "bypass", false},
		{PermAsk, "bypass", false},
	}
	for _, c := range cases {
		if got := StricterOrEqual(c.parent, c.asked); got != c.want {
			t.Errorf("StricterOrEqual(%q, %q) = %v, want %v", c.parent, c.asked, got, c.want)
		}
	}
}

func TestNoticeLine(t *testing.T) {
	cases := []struct {
		tabId, name, want string
	}{
		{"0123456789abcdef", "scout", `Worker 01234567 ("scout") is idle after the turn you gave it. Read its answer: wsh agents read 01234567`},
		// a tab id shorter than eight characters is used whole
		{"abc", "x", `Worker abc ("x") is idle after the turn you gave it. Read its answer: wsh agents read abc`},
	}
	for _, c := range cases {
		if got := NoticeLine(c.tabId, c.name); got != c.want {
			t.Errorf("NoticeLine(%q, %q) = %q, want %q", c.tabId, c.name, got, c.want)
		}
	}
}

func TestStoppedNoticeLine(t *testing.T) {
	got := StoppedNoticeLine("0123456789abcdef", "scout")
	want := `Worker 01234567 ("scout") stopped before the turn you gave it ended: its process exited. Read what it wrote: wsh agents read 01234567`
	if got != want {
		t.Errorf("StoppedNoticeLine = %q, want %q", got, want)
	}
}
