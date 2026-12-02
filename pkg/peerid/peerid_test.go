// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package peerid

import "testing"

func TestParseAddr(t *testing.T) {
	cases := []struct {
		in      string
		want    Addr
		wantErr bool
	}{
		{in: "2e6f935f", want: Addr{Tab: "2e6f935f"}},
		{in: "DESKTOP-WINBOX1:2e6f935f", want: Addr{Machine: "desktop-winbox1", Tab: "2e6f935f"}},
		{in: "desk.tail1.ts.net:abc:def", want: Addr{Machine: "desk.tail1.ts.net", Tab: "abc:def"}},
		{in: "desktop:", wantErr: true},
		{in: ":abc", wantErr: true},
		{in: ":", wantErr: true},
	}
	for _, c := range cases {
		got, err := ParseAddr(c.in)
		if c.wantErr {
			if err == nil {
				t.Errorf("ParseAddr(%q) = %+v, want an error", c.in, got)
			} else if want := "<machine>:<tab>"; !contains(err.Error(), want) {
				t.Errorf("ParseAddr(%q) error %q does not name %q", c.in, err, want)
			}
			continue
		}
		if err != nil {
			t.Errorf("ParseAddr(%q) error: %v", c.in, err)
			continue
		}
		if got != c.want {
			t.Errorf("ParseAddr(%q) = %+v, want %+v", c.in, got, c.want)
		}
	}
}

func TestAddrString(t *testing.T) {
	if s := (Addr{Tab: "abc"}).String(); s != "abc" {
		t.Errorf("local String() = %q", s)
	}
	if s := (Addr{Machine: "desktop", Tab: "abc"}).String(); s != "desktop:abc" {
		t.Errorf("remote String() = %q", s)
	}
}

func TestNormalizeOrigin(t *testing.T) {
	const want = "github.com/example/notes"
	for _, in := range []string{
		"https://github.com/example/notes.git",
		"https://GitHub.com/example/notes/",
		"git@github.com:example/notes.git",
		"ssh://git@github.com/example/notes",
		"  https://github.com/example/notes.git\n",
	} {
		if got := NormalizeOrigin(in); got != want {
			t.Errorf("NormalizeOrigin(%q) = %q, want %q", in, got, want)
		}
	}
	if got := NormalizeOrigin(""); got != "" {
		t.Errorf("NormalizeOrigin(\"\") = %q", got)
	}
}

func TestMachineName(t *testing.T) {
	if got := MachineName("desktop-winbox1.tail1234.ts.net."); got != "desktop-winbox1" {
		t.Errorf("MachineName = %q", got)
	}
	if got := MachineName("MacBook"); got != "macbook" {
		t.Errorf("MachineName bare = %q", got)
	}
}

func TestMatchMachine(t *testing.T) {
	const dns = "Desktop-WINBOX1.tail1234.ts.net."
	for _, name := range []string{"desktop-winbox1", "DESKTOP-WINBOX1", "desktop-winbox1.tail1234.ts.net", "desktop-winbox1.tail1234.ts.net."} {
		if !MatchMachine(name, dns) {
			t.Errorf("MatchMachine(%q) = false", name)
		}
	}
	for _, name := range []string{"desktop", "", "other.tail1234.ts.net"} {
		if MatchMachine(name, dns) {
			t.Errorf("MatchMachine(%q) = true", name)
		}
	}
}

func contains(s, sub string) bool {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}
