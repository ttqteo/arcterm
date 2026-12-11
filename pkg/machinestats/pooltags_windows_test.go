// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

//go:build windows

package machinestats

import "testing"

// The token pool reads from this machine as a standard user: a wrong buffer layout or information class reads
// nothing, and the paging log would never name the leak. Every running process holds a token, so the count is
// never 0.
func TestTheTokenPoolReads(t *testing.T) {
	var r tokenPoolReader
	p, ok := r.read()
	if !ok {
		t.Fatal("the Toke pool tag could not be read")
	}
	if p.Count == 0 || p.Bytes == 0 {
		t.Fatalf("token pool %+v: a running Windows holds tokens", p)
	}
	// a second read reuses the buffer
	if _, ok := r.read(); !ok {
		t.Fatal("a second read failed")
	}
	t.Logf("kernel tokens: %s in %s", gb(p.Bytes), count(p.Count))
}
