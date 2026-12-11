// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package machinestats

import (
	"encoding/binary"
	"strings"
	"testing"
	"time"
)

type tagRow struct {
	tag                        string
	pagedAllocs, pagedFrees    uint32
	pagedUsed                  uint64
	nonPagedAllocs, nonPgFrees uint32
	nonPagedUsed               uint64
}

// poolBuffer lays rows out as NtQuerySystemInformation(SystemPoolTagInformation) does on a Windows whose pointers
// are ptrSize bytes: a ULONG count, then one SYSTEM_POOLTAG per tag, SIZE_T fields aligned to ptrSize.
func poolBuffer(ptrSize int, rows []tagRow) []byte {
	l := poolLayoutFor(ptrSize)
	buf := make([]byte, l.start+len(rows)*l.entry)
	le := binary.LittleEndian
	le.PutUint32(buf, uint32(len(rows)))
	for i, r := range rows {
		e := buf[l.start+i*l.entry:]
		copy(e[0:4], r.tag)
		le.PutUint32(e[4:], r.pagedAllocs)
		le.PutUint32(e[8:], r.pagedFrees)
		putSize(e[l.pagedUsed:], ptrSize, r.pagedUsed)
		le.PutUint32(e[l.nonPagedAllocs:], r.nonPagedAllocs)
		le.PutUint32(e[l.nonPagedAllocs+4:], r.nonPgFrees)
		putSize(e[l.nonPagedUsed:], ptrSize, r.nonPagedUsed)
	}
	return buf
}

func putSize(b []byte, ptrSize int, v uint64) {
	if ptrSize == 8 {
		binary.LittleEndian.PutUint64(b, v)
		return
	}
	binary.LittleEndian.PutUint32(b, uint32(v))
}

// this box on 2026-12-11, after 30 days up
var leakRows = []tagRow{
	{tag: "Proc", nonPagedAllocs: 9000, nonPgFrees: 7833, nonPagedUsed: 4 << 20},
	{tag: "Toke", pagedAllocs: 2_100_000, pagedFrees: 10_453, pagedUsed: 4_546_000_000},
	{tag: "File", pagedAllocs: 5, pagedFrees: 1, pagedUsed: 900},
}

func TestParsePoolTagFindsTheTokens(t *testing.T) {
	for _, ptrSize := range []int{8, 4} {
		got, ok := parsePoolTag(poolBuffer(ptrSize, leakRows), ptrSize, "Toke")
		if !ok {
			t.Fatalf("ptrSize %d: Toke not found", ptrSize)
		}
		want := TokenPool{Count: 2_089_547, Bytes: 4_546_000_000}
		if ptrSize == 4 {
			want.Bytes = 4_546_000_000 & 0xFFFFFFFF // a 32-bit SIZE_T holds the low half
		}
		if got != want {
			t.Fatalf("ptrSize %d: got %+v, want %+v", ptrSize, got, want)
		}
	}
}

func TestParsePoolTagCountsAWrappedCounter(t *testing.T) {
	// the ULONG counters wrap on a long-running box: 5 allocations after 2^32-1 frees is 6 live
	rows := []tagRow{{tag: "Toke", pagedAllocs: 5, pagedFrees: 0xFFFFFFFF, pagedUsed: 6000}}
	got, ok := parsePoolTag(poolBuffer(8, rows), 8, "Toke")
	if !ok || got.Count != 6 {
		t.Fatalf("got %+v ok=%v, want 6 live", got, ok)
	}
}

func TestParsePoolTagMissingOrCut(t *testing.T) {
	if _, ok := parsePoolTag(poolBuffer(8, leakRows[:1]), 8, "Toke"); ok {
		t.Fatal("a buffer without the tag must not find it")
	}
	full := poolBuffer(8, leakRows)
	if _, ok := parsePoolTag(full[:len(full)-50], 8, "Toke"); ok {
		t.Fatal("a buffer shorter than its count says must not be read past its end")
	}
	if _, ok := parsePoolTag(nil, 8, "Toke"); ok {
		t.Fatal("an empty buffer has no tags")
	}
}

func TestTheLineCarriesTheKernelTokens(t *testing.T) {
	var w pagingWindow
	s := criticalSample(600, 2)
	s.Tokens, s.TokensOk = TokenPool{Count: 2_089_547, Bytes: 4_546_000_000}, true
	w.add(s)
	got := w.line("C:")
	if !strings.HasSuffix(got, "; kernel tokens 4.2 GB in 2.09M") {
		t.Fatalf("line %q", got)
	}
	var unread pagingWindow
	unread.add(criticalSample(600, 2))
	if line := unread.line("C:"); strings.Contains(line, "kernel tokens") {
		t.Fatalf("an unread token pool must not show: %q", line)
	}
}

func TestTokenWarningOnceAnHourAboveTheBar(t *testing.T) {
	big := TokenPool{Count: 2_089_547, Bytes: 4_546_000_000}
	small := TokenPool{Count: 8000, Bytes: 20 << 20}
	t0 := time.Unix(1_000_000, 0)
	line, ok := tokenWarning(big, true, time.Time{}, t0)
	if !ok {
		t.Fatal("a big token pool never warned of must warn")
	}
	for _, want := range []string{"[paging]", "4.2 GB", "2.09M", "restart"} {
		if !strings.Contains(line, want) {
			t.Fatalf("warning %q lacks %q", line, want)
		}
	}
	if _, ok := tokenWarning(big, true, t0, t0.Add(59*time.Minute)); ok {
		t.Fatal("a warning came again within the hour")
	}
	if _, ok := tokenWarning(big, true, t0, t0.Add(time.Hour)); !ok {
		t.Fatal("no warning an hour after the last one")
	}
	if _, ok := tokenWarning(small, true, time.Time{}, t0); ok {
		t.Fatal("a normal token pool must not warn")
	}
	if _, ok := tokenWarning(big, false, time.Time{}, t0); ok {
		t.Fatal("an unread token pool must not warn")
	}
}
