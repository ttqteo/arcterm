// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

//go:build windows

package machinestats

import (
	"unsafe"

	"golang.org/x/sys/windows"
)

// systemPoolTagInformation is SYSTEM_INFORMATION_CLASS 22: each kernel pool tag's allocations and bytes, what poolmon
// shows. A standard user may read it.
const systemPoolTagInformation = 22

// tokenPoolReader reads the token pool, keeping its buffer between reads (the tag list is about 130 KB).
type tokenPoolReader struct {
	buf []byte
}

func (r *tokenPoolReader) read() (TokenPool, bool) {
	size := len(r.buf)
	if size == 0 {
		size = 256 << 10
	}
	for try := 0; try < 4; try++ {
		if len(r.buf) < size {
			r.buf = make([]byte, size)
		}
		var ret uint32
		err := windows.NtQuerySystemInformation(systemPoolTagInformation, unsafe.Pointer(&r.buf[0]), uint32(len(r.buf)), &ret)
		if err == nil {
			return parsePoolTag(r.buf, int(unsafe.Sizeof(uintptr(0))), "Toke")
		}
		if err != windows.STATUS_INFO_LENGTH_MISMATCH {
			return TokenPool{}, false
		}
		// the list grew between the size query and the read: room for what it asked, and then some
		size = max(int(ret)+64<<10, 2*len(r.buf))
	}
	return TokenPool{}, false
}
