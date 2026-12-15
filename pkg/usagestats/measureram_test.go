// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package usagestats

import (
	"os"
	"runtime"
	"runtime/debug"
	"sync/atomic"
	"testing"
	"time"
	"unsafe"
)

// TestMeasureUsageRAM runs the Usage surface's scans on this machine's real transcripts, in the order a visit makes
// them, and reports for each the time, the peak heap while it runs, the heap it leaves live after a GC, and what the
// process still holds from the OS (the part of the working set Go keeps). Then it sizes parseCache. Opt in (on Windows
// prefix CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"; the package opens a store):
// ARC_USAGE_MEASURE=1 go test ./pkg/usagestats -run '^TestMeasureUsageRAM$' -v -count=1 -timeout 30m
func TestMeasureUsageRAM(t *testing.T) {
	if os.Getenv("ARC_USAGE_MEASURE") != "1" {
		t.Skip("set ARC_USAGE_MEASURE=1 to measure the Usage scans on this machine's transcripts")
	}
	mb := func(b uint64) float64 { return float64(b) / (1 << 20) }
	settle := func() runtime.MemStats {
		runtime.GC()
		runtime.GC()
		var m runtime.MemStats
		runtime.ReadMemStats(&m)
		return m
	}
	held := func(m runtime.MemStats) uint64 { return m.HeapSys - m.HeapReleased }
	step := func(name string, run func()) {
		var peak atomic.Uint64
		stop := make(chan struct{})
		done := make(chan struct{})
		go func() {
			defer close(done)
			tick := time.NewTicker(20 * time.Millisecond)
			defer tick.Stop()
			for {
				var m runtime.MemStats
				runtime.ReadMemStats(&m)
				if m.HeapAlloc > peak.Load() {
					peak.Store(m.HeapAlloc)
				}
				select {
				case <-stop:
					return
				case <-tick.C:
				}
			}
		}()
		start := time.Now()
		run()
		took := time.Since(start)
		close(stop)
		<-done
		var raw runtime.MemStats
		runtime.ReadMemStats(&raw)
		m := settle()
		t.Logf("%-34s %6.1f s  peak heap %7.1f MB  live after GC %7.1f MB  held from OS %7.1f MB (before GC %7.1f)",
			name, took.Seconds(), mb(peak.Load()), mb(m.HeapAlloc), mb(held(m)), mb(held(raw)))
	}

	base := settle()
	t.Logf("%-34s %6s    live %7.1f MB  held from OS %7.1f MB", "start", "", mb(base.HeapAlloc), mb(held(base)))
	now := time.Now()
	step("ScanUsage(7)  (Usage, 7 days)", func() { _, _, _ = ScanUsage(7) })
	step("ScanUsage(7)  again (warm)", func() { _, _, _ = ScanUsage(7) })
	step("ScanSessionWindows", func() { _ = ScanSessionWindows(time.Time{}, time.Time{}, now) })
	step("ScanUsage(28) (the warm-up)", func() { _, _, _ = ScanUsage(28) })
	step("ScanUsage(0)  (Usage, all time)", func() { _, _, _ = ScanUsage(0) })
	step("ScanSessionUsage(0)", func() { _ = ScanSessionUsage(0) })
	step("ScanUsage(0)  again (warm)", func() { _, _, _ = ScanUsage(0) })

	// size parseCache: entries, records, and where the bytes go
	var files, recs, capRecs, bigs int
	var idB, modelB, cwdB, titleB, sessB int
	models, cwds := map[uintptr]bool{}, map[uintptr]bool{}
	var modelShared, cwdShared int
	parseCache.entries.Range(func(_, v any) bool {
		p := v.(statEntry[fileParse]).v
		files++
		recs += len(p.records)
		capRecs += cap(p.records)
		bigs += len(p.big)
		for _, r := range p.records {
			idB += len(r.ID)
			if r.Model != "" {
				ptr := uintptr(unsafe.Pointer(unsafe.StringData(r.Model)))
				if models[ptr] {
					modelShared++
				} else {
					models[ptr] = true
					modelB += len(r.Model)
				}
			}
			if r.Cwd != "" {
				ptr := uintptr(unsafe.Pointer(unsafe.StringData(r.Cwd)))
				if cwds[ptr] {
					cwdShared++
				} else {
					cwds[ptr] = true
					cwdB += len(r.Cwd)
				}
			}
		}
		// a file's records share its one title and session string
		titleB += len(p.title)
		if len(p.records) > 0 {
			sessB += len(p.records[0].Session)
		}
		return true
	})
	size := int(unsafe.Sizeof(Record{}))
	t.Logf("parseCache: %d files, %d records (slice cap %d, %.0f%% unused), %d big tool results", files, recs, capRecs,
		100*float64(capRecs-recs)/float64(max(capRecs, 1)), bigs)
	t.Logf("  Record struct %d B: %.1f MB at len, %.1f MB at cap", size, mb(uint64(recs*size)), mb(uint64(capRecs*size)))
	t.Logf("  string bytes: ID %.1f MB, Model %.1f MB in %d copies (%d shared), Cwd %.1f MB in %d copies (%d shared), titles %.2f MB, sessions %.2f MB",
		mb(uint64(idB)), mb(uint64(modelB)), len(models), modelShared, mb(uint64(cwdB)), len(cwds), cwdShared, mb(uint64(titleB)), mb(uint64(sessB)))

	debug.FreeOSMemory()
	m := settle()
	t.Logf("after FreeOSMemory: live %.1f MB, held from OS %.1f MB", mb(m.HeapAlloc), mb(held(m)))
}
