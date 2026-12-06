# Kael sync 12-04, chunk 8: Final round 1 fix (ended-row-changes step 3)

The Final failed one step of 30: `ended-row-changes` step 3. t-4's ended row (its lane has no commit recorded) drew
its "No commit was recorded for t-4's lane…" line and then "No changes", with no sealed file
(`read3.sealed: []`), where `docs/cli.md` was expected. Every other step passed, steps 1 and 2 on the same seeded
child runs included.

What the lead checked, by reading: the scenario seeds every child run's `evidence.files` the same way (`childRun`,
`UpdateObject`), and step 1 shows t-2's sealed file reached `endedWorker.files` (`splitFinished` put
`internal/stats/counters.go` first and `cmd/stats.go` under Also). The engine writes a run's evidence only when the
run completes (`pkg/jarvis/evidence.go:730`, `pkg/jarvis/run.go:259`), and these `deferstart` runs never do, so
nothing overwrites t-4's. `endedWorkerAtomFor` (`runlineagestore.ts`) reads the files through
`WOS.getWaveObjectAtom<Run>`, which is `null` until the object's first load lands. Step 1 waits up to 15 s for its
diff hunk, so t-2's run had loaded by the time it read. Step 3 reads as soon as the note line shows, and the note
comes from the digest, not from the run object, so it reads while t-4's run object is still loading. That makes the
rail say "No changes" for a moment about a task that changed a file: a wrong statement, not only a slow one.

The call, recorded in the lead's report: while the ended row's run object is still loading, the rail draws the
skeleton it already draws for a list not read yet, never "No changes". The scenario's step 3 then waits for the
list, as step 1 does.

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Spec:** `docs/superpowers/specs/2026-12-06-kael-sync-run-tab-picks-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/blockcontroller ./pkg/orchestrate ./pkg/waveobj`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs agent-start-failed kael1113-final-stage kael1113-tree-lanes ended-row-changes`

### Task 1: An ended row whose run is still loading draws the skeleton, not "No changes"; step 3 waits for its list
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/runlineagestore.ts`, `frontend/app/view/agents/agentdetailsrail.tsx`, `frontend/app/view/agents/railchangesmodel.ts`, `frontend/app/view/agents/railchangesmodel.test.ts`, `scripts/cdp/scenarios-ended-row-changes.mjs`

First confirm the cause by reading, and say in your report if you find another. The lead's reading is in the plan's
opening.

1. `EndedWorker` (`runlineagestore.ts`) gains `filesLoading: boolean`. For a worker row it is true while the task
   has a `runid` and `WOS.getWaveObjectLoadingAtom(WOS.makeORef("run", task.runid))` is true. Use the loading atom,
   not `child == null`: a run that was deleted (storage cleanup) stays `null` forever and must still fall back to the
   sealed list ("No changes") rather than a skeleton that never ends. The verifier and reviewer rows return
   `filesLoading: false` (their files are `[]` by design).
2. Put the choice of what an ended row's Changes body draws in a pure function in `railchangesmodel.ts`, with
   `railchangesmodel.test.ts` cases. It takes the ended worker's `filesLoading`, whether the row is a finished row,
   `railState == null`, and `finishedRange?.kind`, and returns `"skeleton" | "sealed" | "commit"`. Cases:
   - loading and the range is `sealed` or `none` gives skeleton;
   - not loading and the range is `sealed` gives sealed;
   - not loading and nothing read yet gives skeleton, as today;
   - a `commit` or `verified` range gives commit (the commit's own list draws, and once the run loads it splits the
     task's own files from the rest);
   - a row that is not a finished row and is loading gives skeleton;
   - a row that is not a finished row and is not loading gives sealed.

   `endedContent` in `agentdetailsrail.tsx` uses it, keeping the `FinishedNote` line over the skeleton when the range
   is `sealed`, so the reason shows at once. Today's rule is unchanged for every other row. `fileCount` reads `null`
   while `filesLoading` holds, so the tab's count does not say 0.
3. `scenarios-ended-row-changes.mjs` step 3: after `showChanges` sees the note, wait with `polishWaitFor` (up to
   15000 ms, as step 1 does) until the body's sealed rows include `docs/cli.md`. Then read. Keep the assertion as it
   is. Do not weaken it, and do not change steps 0–2 or 4.

Do not run CDP (`ARC_RUN_AGENT` is set). The run's Final runs `ended-row-changes`. Check the scenario with
`node --check`. No motion is added: the skeleton-to-list swap snaps as the rail's existing Files skeleton does, so
no hand-check line is owed. No CHANGELOG line: the Changed line Task 7 wrote already covers finished-row Changes.

Acceptance: `npx vitest run frontend/app/view/agents/railchangesmodel.test.ts` passes with the new cases, and
`task check:ts` passes. The Final's `ended-row-changes` step 3 shows the skeleton change: t-4's row lists
`docs/cli.md` under the no-commit line.
