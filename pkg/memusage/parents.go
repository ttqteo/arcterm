// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package memusage

// procLink is one process as the system lists it: its pid, the pid it names as its parent, and when it started, in
// any unit that grows with time (0 when not known).
type procLink struct {
	pid, ppid int32
	created   int64
}

// liveParents is every process's parent, with a link to a parent that started after the child cut to 0, no one's
// child. Windows keeps an orphan's parent pid after the parent ends and then hands that pid to a new process, which
// would take the orphan's whole tree as its own: the jobmeter measured `git diff` at 5 GB and a `sed` at 21 GB, a
// bash pid having taken over the parent pid of the person's arcterm or Chrome. A process cannot start before its
// parent, so such a link is always a reused pid. A start time of 0 proves nothing, and the link stays.
func liveParents(procs []procLink) map[int32]int32 {
	created := make(map[int32]int64, len(procs))
	for _, p := range procs {
		created[p.pid] = p.created
	}
	parent := make(map[int32]int32, len(procs))
	for _, p := range procs {
		ppid := p.ppid
		if pc, ok := created[ppid]; ok && pc != 0 && p.created != 0 && pc > p.created {
			ppid = 0
		}
		parent[p.pid] = ppid
	}
	return parent
}
