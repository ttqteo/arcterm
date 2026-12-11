// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

//go:build windows

package memusage

import (
	"errors"
	"unsafe"

	"golang.org/x/sys/windows"
)

// readParents is every running pid's parent, links to a reused pid cut (liveParents), from one system process list,
// which carries each process's start time. When that list cannot be read it falls back to a toolhelp snapshot, with
// no start times and so no cut. gopsutil's Ppid takes a snapshot of every process for each process it asks about, so
// reading the table through it grows with the square of the process count: 11 s for 441 processes, longer than the
// Consumers panel's poll.
func readParents() (map[int32]int32, error) {
	if procs, ok := readProcLinks(); ok {
		return liveParents(procs), nil
	}
	return readToolhelpParents()
}

// readProcLinks reads every process's pid, parent and start time with NtQuerySystemInformation; false when it cannot.
func readProcLinks() ([]procLink, bool) {
	size := uint32(512 << 10)
	for range 4 {
		// uint64s keep the entries' 8-byte fields aligned
		buf := make([]uint64, size/8+1)
		var need uint32
		err := windows.NtQuerySystemInformation(windows.SystemProcessInformation, unsafe.Pointer(&buf[0]), uint32(len(buf)*8), &need)
		if errors.Is(err, windows.STATUS_INFO_LENGTH_MISMATCH) {
			// processes start between the two calls: ask for a margin over what it said
			size = max(need, size) + 64<<10
			continue
		}
		if err != nil {
			return nil, false
		}
		var procs []procLink
		for off := uintptr(0); ; {
			p := (*windows.SYSTEM_PROCESS_INFORMATION)(unsafe.Add(unsafe.Pointer(&buf[0]), off))
			procs = append(procs, procLink{
				pid:     int32(p.UniqueProcessID),
				ppid:    int32(p.InheritedFromUniqueProcessID),
				created: p.CreateTime,
			})
			if p.NextEntryOffset == 0 {
				return procs, true
			}
			off += uintptr(p.NextEntryOffset)
		}
	}
	return nil, false
}

// readToolhelpParents is every running pid's parent as listed, from one toolhelp snapshot.
func readToolhelpParents() (map[int32]int32, error) {
	snap, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return nil, err
	}
	defer windows.CloseHandle(snap)
	var e windows.ProcessEntry32
	e.Size = uint32(unsafe.Sizeof(e))
	parent := map[int32]int32{}
	for err = windows.Process32First(snap, &e); err == nil; err = windows.Process32Next(snap, &e) {
		parent[int32(e.ProcessID)] = int32(e.ParentProcessID)
	}
	if !errors.Is(err, windows.ERROR_NO_MORE_FILES) {
		return nil, err
	}
	return parent, nil
}
