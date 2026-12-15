// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

package projectactivity

import (
	"context"
	"fmt"
	"log"
	"runtime"
	"time"

	"github.com/wavetermdev/waveterm/pkg/panichandler"
	"github.com/wavetermdev/waveterm/pkg/usagestats"
	"github.com/wavetermdev/waveterm/pkg/wavebase"
	"github.com/wavetermdev/waveterm/pkg/wconfig"
	"github.com/wavetermdev/waveterm/pkg/wstore"
)

const (
	// startDelay keeps the first scan, which walks every transcript still on disk, off the app's startup.
	startDelay = 2 * time.Minute
	// scanInterval is the pause between scans while wavesrv runs.
	scanInterval = 30 * time.Minute
	// warmWindowDays is the widest window a Usage visit reads by default: the weekly forecast's
	// (FORECAST_WINDOW_DAYS in usagestore.ts), which covers the 7-day page too.
	warmWindowDays = 28
)

// TallyRows folds the usage buckets into one row per (day, harness, session): a session that used two
// models on a day has two buckets. A bucket's tokens are the total the usage panel shows. The cwd is the
// session's own; a session with no cwd on its meta belongs to no project and is left out.
func TallyRows(buckets []usagestats.Bucket, metas []usagestats.SessionMeta) []wstore.SessionDay {
	type sessionKey struct{ harness, session string }
	cwds := map[sessionKey]string{}
	for _, m := range metas {
		if m.Cwd != "" {
			cwds[sessionKey{m.Harness, m.Session}] = wstore.NormSessionCwd(m.Cwd)
		}
	}
	type rowKey struct{ day, harness, session string }
	index := map[rowKey]int{}
	var rows []wstore.SessionDay
	for _, b := range buckets {
		cwd, ok := cwds[sessionKey{b.Harness, b.Session}]
		if !ok {
			continue
		}
		k := rowKey{b.Day, b.Harness, b.Session}
		i, seen := index[k]
		if !seen {
			i = len(rows)
			index[k] = i
			rows = append(rows, wstore.SessionDay{Day: b.Day, Harness: b.Harness, Session: b.Session, Cwd: cwd})
		}
		rows[i].Tokens += int64(b.Input + b.Output + b.Reasoning + b.CacheRead + b.CacheCreate)
	}
	return rows
}

// ScanWindowDays is how many local days the next scan reads: from the newest tallied day to today, both
// included, so the days arcterm was closed are tallied once it runs again and the newest day, whose tokens
// may have grown, is read again. 0 (every transcript on disk) when the tally is empty.
func ScanWindowDays(lastDay string, now time.Time) int {
	if lastDay == "" {
		return 0
	}
	last, err := time.ParseInLocation("2006-01-02", lastDay, now.Location())
	if err != nil {
		return 0
	}
	y, m, d := now.Date()
	today := time.Date(y, m, d, 0, 0, 0, 0, now.Location())
	// whole local days between two local midnights; rounding absorbs a daylight-saving hour
	days := int((today.Sub(last).Hours() + 12) / 24)
	if days < 0 {
		days = 0
	}
	return days + 1
}

// scanOnce tallies the days since the newest one. It returns the window it read and the rows it wrote.
func scanOnce(ctx context.Context) (windowDays, rows int, err error) {
	last, err := wstore.LastSessionDay(ctx)
	if err != nil {
		return 0, 0, fmt.Errorf("reading the newest tallied day: %w", err)
	}
	windowDays = ScanWindowDays(last, time.Now())
	buckets, metas, err := usagestats.ScanUsageWith(windowDays, ScanWorkers(runtime.NumCPU()))
	if err != nil {
		return windowDays, 0, fmt.Errorf("scanning usage: %w", err)
	}
	tally := TallyRows(buckets, metas)
	if err := wstore.UpsertSessionDays(ctx, tally); err != nil {
		return windowDays, 0, fmt.Errorf("writing the daily tally: %w", err)
	}
	keepUsage(ctx, windowDays, buckets, metas)
	return windowDays, len(tally), nil
}

// keepUsage stores what the tally's scan read in Usage's kept record (usagestats.Keep), so Usage still counts a
// session after Storage clears its transcript or Claude Code's cleanupPeriodDays purges it. While nothing is kept
// yet (a store from before the record), it keeps every transcript on disk once instead, the tally's own rows left as
// they are. A failure is logged: Usage then answers from its own scan, as it did before the record.
func keepUsage(ctx context.Context, windowDays int, buckets []usagestats.Bucket, metas []usagestats.SessionMeta) {
	kept, err := wstore.UsageKeptAny(ctx)
	if err != nil {
		log.Printf("keeping usage: %v\n", err)
		return
	}
	if !kept && windowDays != 0 {
		if buckets, metas, err = usagestats.ScanUsageWith(0, ScanWorkers(runtime.NumCPU())); err != nil {
			log.Printf("keeping usage: scanning every transcript: %v\n", err)
			return
		}
	}
	if err := usagestats.Keep(ctx, buckets, metas); err != nil {
		log.Printf("keeping usage: %v\n", err)
	}
}

// ScanWorkers is how many transcripts the tally parses at once: half the cores (at least one), so its scan, which
// on a fresh store reads every transcript on disk (1-2 min on 7.6 GB), leaves the machine room for the person's work.
func ScanWorkers(cores int) int {
	return max(1, cores/2)
}

// warmUsageCache parses the last warmWindowDays of transcripts into usagestats' parse cache, which starts empty with
// every wavesrv. Without it the first Usage visit after a start waited on a cold scan (13 s for 7 days, 24 s for 28,
// on 8.7k transcripts / 9.3 GB); after it a visit's scans take about a second. It parses on ScanWorkers, so it leaves
// the machine room, and the cache it fills (about 90 MB on that disk) is what the first visit would fill anyway. It
// runs only when usage:warmcache is on (WarmUsageOn): a person who rarely opens Usage keeps those 90 MB.
func warmUsageCache() {
	start := time.Now()
	if _, _, err := usagestats.ScanUsageWith(warmWindowDays, ScanWorkers(runtime.NumCPU())); err != nil {
		log.Printf("usage cache: warming the last %d days: %v\n", warmWindowDays, err)
		return
	}
	log.Printf("usage cache: warmed the last %d days in %s\n", warmWindowDays, time.Since(start).Round(time.Millisecond))
}

// WarmUsageOn says whether the usage:warmcache setting asks for the startup warm-up: unset is off.
func WarmUsageOn(setting *bool) bool {
	return setting != nil && *setting
}

// StartLoop keeps the daily tally current: a scan after startDelay, then one every scanInterval, until ctx
// ends. The first scan is followed by warmUsageCache when usage:warmcache is on, read at that moment. A failed scan is logged and tried again at the next tick. A test app (ARC_DEV_NO_GLOBAL_INSTALL: Final's,
// dev:browser's, a worktree's) runs none: its store starts empty, so each one would read every transcript on disk
// while its scenarios run, and its CDP scenarios answer the Activity card with a mock.
func StartLoop(ctx context.Context) {
	if wavebase.NoGlobalInstall() {
		log.Printf("daily usage tally: off in this app (%s is set)\n", wavebase.NoGlobalInstallVarName)
		return
	}
	go func() {
		defer func() {
			panichandler.PanicHandler("projectactivity.StartLoop", recover())
		}()
		first := true
		warm := true
		wait := startDelay
		for {
			select {
			case <-ctx.Done():
				return
			case <-time.After(wait):
			}
			wait = scanInterval
			start := time.Now()
			days, rows, err := scanOnce(ctx)
			if warm {
				warm = false
				if WarmUsageOn(wconfig.GetWatcher().GetFullConfig().Settings.UsageWarmCache) {
					warmUsageCache()
				} else {
					log.Printf("usage cache: not warmed at startup (usage:warmcache is off)\n")
				}
			}
			if err != nil {
				log.Printf("error tallying daily usage: %v\n", err)
				continue
			}
			if first {
				first = false
				span := "every transcript on disk"
				if days > 0 {
					span = fmt.Sprintf("%d days", days)
				}
				log.Printf("daily usage tally: first scan read %s, wrote %d rows in %s\n", span, rows, time.Since(start).Round(time.Millisecond))
			}
		}
	}()
}
