// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package gitinfo

import (
	"regexp"
	"sync"
)

// The change list of a range between two commits named by their full ids never changes: a commit is immutable. The
// agent pills, the rail and the Diff surface ask for the same base..end of a Claude agent's edits every time they read
// (the backend's edits cache hands back the same B and H until the agent edits again), and each ask ran three git
// processes. The list is kept here per folder (--relative makes it folder-relative), so an unchanged range costs none.

// fullCommitID is a whole sha-1 or sha-256 object id: a ref, an abbreviated id or "x^1" can move or be ambiguous later
var fullCommitID = regexp.MustCompile(`^(?:[0-9a-f]{40}|[0-9a-f]{64})$`)

// rangeCacheMax bounds the cache. A bound, not an eviction policy: each live agent holds one range, and a range that
// moved is never asked again.
const rangeCacheMax = 512

var rangeCache = struct {
	sync.Mutex
	m map[string]Changes
}{m: map[string]Changes{}}

func rangeKey(cwd, base, end string) (string, bool) {
	if !fullCommitID.MatchString(base) || !fullCommitID.MatchString(end) {
		return "", false
	}
	return cwd + "\x00" + base + "\x00" + end, true
}

func cachedRange(key string) (*Changes, bool) {
	rangeCache.Lock()
	defer rangeCache.Unlock()
	ch, ok := rangeCache.m[key]
	if !ok {
		return nil, false
	}
	return &ch, true
}

func keepRange(key string, ch *Changes) {
	rangeCache.Lock()
	defer rangeCache.Unlock()
	if len(rangeCache.m) >= rangeCacheMax {
		clear(rangeCache.m)
	}
	rangeCache.m[key] = *ch
}
