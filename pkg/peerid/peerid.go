// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package peerid is the naming of agents on other machines: the "<machine>:<tab>" address, a tailnet machine's short
// name, and a project's normalized git origin. It imports only the standard library so wsh can use it.
package peerid

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/wavetermdev/waveterm/pkg/gitexec"
)

// Addr is an agent's address: Machine is "" for this machine, otherwise the lowercased machine name or tailnet DNS name.
type Addr struct {
	Machine string
	Tab     string
}

// ParseAddr reads "<tab>" (this machine) or "<machine>:<tab>", splitting on the first ":". The machine is lowercased.
// An empty machine or tab part is an error.
func ParseAddr(id string) (Addr, error) {
	machine, tab, found := strings.Cut(id, ":")
	if !found {
		return Addr{Tab: id}, nil
	}
	if machine == "" || tab == "" {
		return Addr{}, fmt.Errorf("%q is not an agent address: write <tab> or <machine>:<tab>", id)
	}
	return Addr{Machine: strings.ToLower(machine), Tab: tab}, nil
}

// String is the address as ParseAddr reads it.
func (a Addr) String() string {
	if a.Machine == "" {
		return a.Tab
	}
	return a.Machine + ":" + a.Tab
}

// MachineName is the first label of a tailnet DNS name, lowercased, a trailing "." dropped.
func MachineName(dnsName string) string {
	name := strings.TrimSuffix(strings.ToLower(dnsName), ".")
	first, _, _ := strings.Cut(name, ".")
	return first
}

// MatchMachine reports whether name is dnsName's short name or its full name, ignoring case and a trailing ".".
func MatchMachine(name, dnsName string) bool {
	name = strings.TrimSuffix(strings.ToLower(name), ".")
	if name == "" {
		return false
	}
	return name == MachineName(dnsName) || name == strings.TrimSuffix(strings.ToLower(dnsName), ".")
}

// NormalizeOrigin turns a git remote URL (https, ssh://, or scp-style git@host:owner/repo) into "host/owner/repo",
// lowercased, with ".git" and a trailing "/" dropped. "" stays "".
func NormalizeOrigin(url string) string {
	s := strings.TrimSpace(url)
	if s == "" {
		return ""
	}
	if _, rest, ok := strings.Cut(s, "://"); ok {
		s = rest
		if at := strings.LastIndex(strings.SplitN(s, "/", 2)[0], "@"); at >= 0 {
			s = s[at+1:]
		}
	} else if at := strings.Index(s, "@"); at >= 0 && at < strings.IndexAny(s+":", ":/") {
		// scp-style user@host:owner/repo
		s = strings.Replace(s[at+1:], ":", "/", 1)
	}
	s = strings.ToLower(s)
	s = strings.TrimRight(s, "/")
	s = strings.TrimSuffix(s, ".git")
	return strings.TrimRight(s, "/")
}

// ReadOrigin is the normalized origin of the git repository in dir: "" when dir has no origin, is not a repository,
// or git does not answer within 5 seconds.
func ReadOrigin(dir string) string {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	out, err := gitexec.Command(ctx, "-C", dir, "remote", "get-url", "origin").Output()
	if err != nil {
		return ""
	}
	return NormalizeOrigin(string(out))
}
