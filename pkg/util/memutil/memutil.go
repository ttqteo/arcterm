// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Package memutil sizes a pool of parse workers by the memory the machine has available at the moment it starts.
package memutil

import "github.com/shirou/gopsutil/v4/mem"

// WorkerBudget is the memory one transcript-parse worker is taken to hold at its peak: a whole transcript of up to
// tens of MB, its lines, and their decoded JSON. A cold scan on 2026-11-29 peaked near 1.3 GB of heap with 16
// workers (8 session, 8 usage), about 80 MB each.
const WorkerBudget = 128 << 20

// availShare is the fraction (1/availShare) of the available memory one pool may plan to use, so the session scan and
// the usage scan running side by side still leave most of it to the rest of the machine.
const availShare = 4

// minWorkers is the floor: two files in flight keep a scan from running one file at a time even on a machine that is
// short of memory, at about WorkerBudget each.
const minWorkers = 2

// availableMem reads the memory the OS reports as available. It is a variable so tests can fix it.
var availableMem = func() (uint64, bool) {
	vm, err := mem.VirtualMemory()
	if err != nil {
		return 0, false
	}
	return vm.Available, true
}

// Workers returns how many parse workers to start now: as many as a quarter of the memory available right now holds at
// WorkerBudget each, at least two and at most limit. It is read again on every call, so a scan started while the
// machine is short of memory runs fewer workers than one started when it is not. When the available memory cannot be
// read it returns limit.
func Workers(limit int) int {
	avail, ok := availableMem()
	if !ok {
		return max(limit, 1)
	}
	return workersFor(limit, avail)
}

func workersFor(limit int, avail uint64) int {
	if limit < 1 {
		return 1
	}
	n := int(min(avail/availShare/WorkerBudget, uint64(limit)))
	return min(max(n, minWorkers), limit)
}
