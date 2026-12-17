# Save an approved design for later: fix round 2

**Spec:** `docs/superpowers/specs/2026-12-17-save-to-initiative-design.md`

The Final's round 2 passed 94 of 99 steps. This fixes the five that failed; one real gap in the app is behind two of them, and
the other three are steps that read the wrong thing. The plan this fixes is
`docs/superpowers/plans/2026-12-17-save-to-initiative.md`; its decisions and DOM contract stand. The dag keeps its Verify,
Check and Final. **This is the last fix round, so read each step against the code before changing it.**

| Step | Cause |
|---|---|
| `R-started`, `R-cancelled` | **The app.** Nothing reloads the Brief when a run takes a chunk or lets it go. More than 10 s after the run held the chunk, Later still counted 10 with the chunk in it, and its panel still offered New run. |
| `R-spec-gone` | The step reads the panel the moment the control is drawn, before the file read lands. The shot taken 300 ms later shows "gone-spec.md is not on disk" and New run off. |
| `A-approve-again` | The step reads `launcherPrefillAtom`, which `applyLauncherPrefill` empties as soon as the dialog takes it. Both shots show the launcher open and filled in. |
| `H-card` | The step wants a border of exactly `1px`; at this screen's scaling the same border computes to `0.909091px`. |

Rules for the worker: edit with the edit tool, not heredocs or `sed -i`; no prettier over `scripts/*.mjs`; never hand-edit a
generated file; run no CDP and no app (the Final is the live pass); no attribution trailer in the commit message.

### Task 1: The Brief follows a run taking or releasing a chunk, and four steps read what is drawn
**Depends on:** none
**Files:** `pkg/wps/wpstypes.go`, `pkg/tsgen/tsgenevent.go`, `pkg/wshrpc/wshserver/wshserver_runchunks.go`, `pkg/wshrpc/wshserver/wshserver_runchunks_test.go`, `frontend/types/waveevent.d.ts`, `frontend/app/view/jarvis/briefsurface.tsx`, `frontend/app/view/agents/saveddesignstore.ts`, `scripts/cdp/scenarios-save-design-run.mjs`, `scripts/cdp/scenarios-save-design-approve.mjs`, `scripts/cdp/scenarios-save-design-handoff.mjs`

**A. The server says when a run takes or releases chunks.** This matters to a person: New run on a design whose agent tab is
still open leaves them on the Brief after Start, and a queued run starts while they look at it. `run:event`'s `created` goes
out before the chunks are taken, and `runqueue:changed` covers only a queued start, so neither can carry this.

- A new event with no data, `Event_RunChunksChanged = "runchunks:changed" // type: none (a run took or let go of initiative
  chunks)`, in `pkg/wps/wpstypes.go` (the constant and the list of all events) and `pkg/tsgen/tsgenevent.go`, as
  `Event_SessionIdeasChanged` is done. Then `task generate`; commit only `waveevent.d.ts` from it, and say so in the report if
  it changes anything else.
- `wshserver_runchunks.go` publishes it through a package var, so a test can count it (as `runQueuePublish` is done):
  `applyRunChunks` once after the attach, whether or not an initiative refused it (others may have taken the run), and not for
  a run with no chunks; `releaseRunChunks` once after the detach and the finish notes, only when the run held a chunk.
- Tests in `wshserver_runchunks_test.go`: a run with chunks publishes once, and the chunk already holds the run and has lost
  its later mark when it does; a run with none publishes nothing; a release publishes once, after the chunk is free; a second
  release of the same run publishes nothing.

**B. The app listens.**

- `BriefSurface` (`briefsurface.tsx`): beside the `loadBriefing()` on mount, subscribe to `runchunks:changed` with
  `waveEventSubscribeSingle` and call `loadBriefing()` on it; unsubscribe on unmount. An open chunk panel needs nothing of its
  own: `useFreshDetail` reads the detail again when the briefing brings a newer `updatedts`. Check that the attach and the
  detach both move the effort's `updatedts`, and that the summary carries it.
- `useSavedDesignsFeed` (`saveddesignstore.ts`): reload on this event in place of the `runQueueAtom` subscription. That one was
  there for a started run taking its chunk out of Later, and it missed a run started at once and a cancelled one. Update the
  comment, and drop the import if nothing else uses it.
- No polling and no timer.

**C. The steps.**

- `save-design-run`, `R-started`: wait up to 20 s for the row to leave Later, and read the panel until it has its position and
  no New run (20 s), not only until it is open. `R-cancelled`: read the panel until New run is back **and** it has a position
  (20 s); New run alone was true of the stale panel. What the steps assert stays as it is.
- `save-design-run`, `R-spec-gone`: read the panel until New run is `off` (10 s), then assert as today.
- `save-design-approve`, `A-approve-again`: read what the open launcher holds, as `save-design-run`'s `READ_LAUNCHER` does:
  `launcherChunksAtom`, with `[data-launcher]` in the page, until it holds one chunk. That atom outlives a close, so between
  Approve and Change wait until `[data-launcher]` is gone and empty the atom; otherwise Change could pass on Approve's chunk.
  Record the chunks as `null` when there are none, so a failure shows them.
- `save-design-handoff`, `H-card`: the rule is there when `parseFloat(card.ruleTop) > 0`.
- `node --check` the three files, and load `scripts/cdp/scenarios.mjs` once to see it still registers them.

**Acceptance:**

- `go test ./pkg/wshrpc/wshserver -run 'RunChunks|AttachRun|ReleaseRun' -count=1` (add the new tests' names if they differ) and
  `go test ./pkg/wps ./pkg/tsgen` pass, `npx vitest run frontend/app/view/agents/saveddesignstore.test.ts` passes, and so does
  the Check.
- With the Brief open, a run that takes a later chunk moves it out of Later and its panel loses New run, with no click and no
  reload: step `R-started`. Cancelling the run brings New run back on the panel, with the chunk still in the plan: step
  `R-cancelled`.
- A design whose spec is gone has New run off on its panel, naming the file: step `R-spec-gone`.
- Approve, and Change in the pane, open New run holding the saved chunk: step `A-approve-again`.
- The rule, "Not building it yet?" and Save for later show under the four choices: step `H-card`.
