# Digest store at 90 days: re-measure

**Effort:** effort:0ab0fe28-b25a-4769-8c62-c1963dc1aabc
**Verify:** `node scripts/verify.mjs ./pkg/agentsessions`

### Task 1: Measure the 90-day digest store and write it into the RAM watch
**Depends on:** none
**Chunk:** Re-measure: digest store RAM, disk and warm-up at 90 days (ARC_DIGEST_MEASURE=1 TestDigestMeasure), into open-issues RAM watch
**Files:** `docs/open-issues.md`

First run `wsh effort show 0ab0fe28-b25a-4769-8c62-c1963dc1aabc --kickoff` and weigh every call against it.

The RAM watch row "Session digests at 90 days" in `docs/open-issues.md` (section 5, "(arcterm) RAM watch") reads
"Not measured yet". Measure it on this Mac and write the numbers into that row, replacing "Not measured yet" and the
"unmeasured" verdict; change no code.

1. `ARC_DIGEST_MEASURE=1 ARC_DIGEST_MEASURE_N=100000 go test ./pkg/agentsessions -run '^TestDigestMeasure$' -v -count=1 -timeout 60m`
   (N past the window's size builds every transcript of the 90-day window into a temp dir, never the data dir). Note
   the transcript count and bytes in the window, the largest transcript, digest bytes and file count, build time,
   peak heap, and the search timings it logs. If the whole window does not finish in the timeout, run the newest
   1000 and 2000 and extrapolate, saying so.
2. The installed app, read only (do not restart or touch it): the newest `agentsessions: digest warm-up built N of M
   transcripts and pruned P files in <time>` line in the installed arcterm's `waveapp.log`, and the size and file count
   of its `sessiondigests/` folder in the data dir (on macOS find the data dir from the running wavesrv's open files or
   `~/Library/Application Support/`; say which path you read). wavesrv's RSS from `ps -o rss= -p <pid>` once; skip
   the before/after-first-search pair if no search can be made without touching the app, and say it was skipped.
3. Compare with the 30-day row ("Session search digests", ~0.45% of transcript bytes, ~20 MB for 2,369 transcripts)
   and give the row a verdict in the same style as its neighbours (light / heavy, with the numbers), dated 2026-12-13,
   macOS. Keep the Windows commands in the row and add the macOS ones you used.

Acceptance: the row holds measured numbers with the date and machine, and a verdict; `git diff` touches only
`docs/open-issues.md`.
