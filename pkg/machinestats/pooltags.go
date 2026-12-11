// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package machinestats

import (
	"encoding/binary"
	"fmt"
	"time"
)

// Windows 11 26H2 (and 25H2) leak kernel token objects as processes start and end: on 2026-12-11 this box held
// 2.09M of them after 30 days up, 4.2 GB under pool tag "Toke" and about 6 GB with their parts, which only a restart
// gives back (git-for-windows#6499, herdr-core#556). Agents and wavesrv start many processes, so the paging log names
// the token pool, and warns once an hour while it is past tokenWarnBytes.

// TokenPool is the kernel pool Windows token objects hold: Count objects alive, Bytes in use (pool tag "Toke").
type TokenPool struct {
	Count, Bytes uint64
}

// tokenWarnBytes is a token pool worth a restart: a healthy box holds a few thousand tokens, tens of MB.
const tokenWarnBytes = 1 << 30

// tokenWarnEvery spaces the warnings out.
const tokenWarnEvery = time.Hour

// poolLayout is where SYSTEM_POOLTAG_INFORMATION keeps its fields, for a Windows whose pointers are 4 or 8 bytes:
// a ULONG count, then from start one entry per tag of Tag[4], PagedAllocs, PagedFrees (ULONG), PagedUsed (SIZE_T),
// NonPagedAllocs, NonPagedFrees (ULONG), NonPagedUsed (SIZE_T), each SIZE_T aligned to the pointer size.
type poolLayout struct {
	start, entry                            int
	pagedUsed, nonPagedAllocs, nonPagedUsed int
}

func poolLayoutFor(ptrSize int) poolLayout {
	if ptrSize == 8 {
		return poolLayout{start: 8, entry: 40, pagedUsed: 16, nonPagedAllocs: 24, nonPagedUsed: 32}
	}
	return poolLayout{start: 4, entry: 28, pagedUsed: 12, nonPagedAllocs: 16, nonPagedUsed: 24}
}

// parsePoolTag reads tag's live allocations and bytes from buf, as NtQuerySystemInformation(SystemPoolTagInformation)
// filled it. False when the tag is not there or buf is cut short. The ULONG counters wrap on a box up long enough, so
// the live count is their difference in 32 bits.
func parsePoolTag(buf []byte, ptrSize int, tag string) (TokenPool, bool) {
	if len(buf) < 4 || len(tag) != 4 {
		return TokenPool{}, false
	}
	l := poolLayoutFor(ptrSize)
	le := binary.LittleEndian
	n := int(le.Uint32(buf))
	if n < 0 || l.start+n*l.entry > len(buf) {
		return TokenPool{}, false
	}
	size := func(b []byte) uint64 {
		if ptrSize == 8 {
			return le.Uint64(b)
		}
		return uint64(le.Uint32(b))
	}
	for i := 0; i < n; i++ {
		e := buf[l.start+i*l.entry : l.start+(i+1)*l.entry]
		if string(e[0:4]) != tag {
			continue
		}
		paged := le.Uint32(e[4:]) - le.Uint32(e[8:])
		nonPaged := le.Uint32(e[l.nonPagedAllocs:]) - le.Uint32(e[l.nonPagedAllocs+4:])
		return TokenPool{
			Count: uint64(paged) + uint64(nonPaged),
			Bytes: size(e[l.pagedUsed:]) + size(e[l.nonPagedUsed:]),
		}, true
	}
	return TokenPool{}, false
}

// count is a number of objects for a log line: "2.09M", "850k", "412".
func count(n uint64) string {
	switch {
	case n >= 1_000_000:
		return fmt.Sprintf("%.2fM", float64(n)/1e6)
	case n >= 1_000:
		return fmt.Sprintf("%.0fk", float64(n)/1e3)
	}
	return fmt.Sprintf("%d", n)
}

// tokenWarning is the line to log about a token pool read at now, given when the last warning went out (zero:
// never). None while the pool is under tokenWarnBytes, unread, or within tokenWarnEvery of the last warning.
func tokenWarning(p TokenPool, ok bool, last, now time.Time) (string, bool) {
	if !ok || p.Bytes < tokenWarnBytes || (!last.IsZero() && now.Sub(last) < tokenWarnEvery) {
		return "", false
	}
	return fmt.Sprintf("[paging] kernel tokens: Windows holds %s in %s token objects (pool tag Toke), a Windows 11 "+
		"leak that grows with process launches; the memory comes back only when Windows restarts", gb(p.Bytes), count(p.Count)), true
}
