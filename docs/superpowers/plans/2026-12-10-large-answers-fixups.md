# Large answers fix-ups (after run 751945d9)

Fast track. Every design call is in the spec. Run 751945d9's cuts stay, and no launch answer grows: a fix reads one
whole object where a view needs it, or adds a bit to a cut row.

**Effort:** effort:8f41bb36-176f-475a-8ea4-78d8c892bc52
**Spec:** `docs/superpowers/specs/2026-12-10-large-answers-fixups-design.md` (decisions 1-5)
**Verify:** `node scripts/verify.mjs ./pkg/wshrpc/... ./pkg/council/... ./pkg/waveobj/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs run-sheet-done palette-goal council-tree chat-council rail-council-tab`

### Task 1: The run rows: `reported` on a cut row, the Stage draws at once, the land line's title whole, no `liveRun`
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/waveobj/wtype.go`, `pkg/wshrpc/wshserver/wshserver_channels.go`, `pkg/wshrpc/wshserver/wshserver_channels_test.go`, `pkg/wshrpc/wshserver/runlists_test.go`, `frontend/types/gotypes.d.ts`, `frontend/app/view/agents/channelruns.ts`, `frontend/app/view/agents/channelruns.test.ts`, `frontend/app/view/agents/channelsstore.ts`, `frontend/app/view/jarvis/runsheetmodel.ts`, `frontend/app/view/jarvis/runsheetmodel.test.ts`, `frontend/app/view/jarvis/runsheet.tsx`, `frontend/app/view/jarvis/jarvissubjectstore.ts`, `frontend/app/view/jarvis/jarvissubjectstore.stagerun.test.ts`, `frontend/app/view/jarvis/briefsheet.tsx`, `scripts/cdp/scenarios.mjs`

Spec decisions 1, 2, 3 and 5.

- **Decision 1:** add `Reported bool json:"reported,omitempty"` to `waveobj.Run`, set only by `cutRun` on its copy when
  `strings.TrimSpace(r.Report) != ""`, then run `task generate`. `doneBody` treats `run.reported` as a filed report;
  its `Pick` gains `"reported"`.
- **Decision 2:** `stageRunAtom` returns `whole ?? row`. `RunSheet` keeps drawing its body from the whole object only.
- **Decision 3:** `goalHeadWhole` in `channelruns.ts`. `sheetLandPlace` returns `aheadId`, and `aheadTitle` only when
  the row's first line is whole. `LoadedRunSheet` reads `runAtom(aheadId)` only when it needs the title.
- **Decision 5:** remove `liveRun` and its comment from `briefsheet.tsx`, and `NO_RUN` and the `runAtom` import if
  nothing else uses them (grep first).
- Update the comments that say the Stage never resolves a cut row: `jarvissubjectstore.ts`, and `channelsstore.ts`
  lines 35-38.

Acceptance:
- **Go:**
  - `go test ./pkg/wshrpc/wshserver -run 'TestListedRunsCutLeavesOutReportAndEvidenceSections|TestCutRunCarriesTheListFields|TestListedRunsOriginOnlyAndGoalMax'`
    passes.
  - A filed report gives `Reported` on the cut row. A blank report does not. A whole list (goalMax 0) never sets it,
    and the stored run is unchanged.
  - `cutRunListKeys` gains `reported`.
- **vitest:**
  - `npx vitest run frontend/app/view/jarvis/runsheetmodel.test.ts frontend/app/view/agents/channelruns.test.ts frontend/app/view/jarvis/jarvissubjectstore.stagerun.test.ts`
    passes.
  - `doneBody` and `doneBodyHasDiff` give report and true for a done row with `reported` and no evidence.
  - `goalHeadWhole` is true under 300 code points, and true at 300 with a line break inside the trimmed goal. It is
    false at 300 with none, and it counts an astral character as one.
  - `sheetLandPlace` gives `aheadId` always, and no `aheadTitle` when the ahead row's first line may be cut.
  - `stageRunAtom` gives the list row (same id) while the object is unloaded, and the object once it is set. The test
    that says "never paints a cut row" now asserts the sheet's rule, not a null atom.
- **CDP (`scripts/cdp/scenarios.mjs`):**
  - **`palette-goal`, new step:** seed a done run with a filed report and no evidence. The palette offers "Open the
    diff" for it.
  - **`run-sheet-done`, new step:** open, through the Stage's own resolution from the channel's list, a run whose
    object the page has not read (a fresh run made in arrange, selected by its channel subject, not through
    `__openAddress("run:…")`, which loads it first).
    - A MutationObserver over the brief sheet records each read.
    - Pass: no read shows the launcher face (`data-jarvis-brief-sheet-face` or the launcher's own marker, whichever
      the code sets), and the run sheet then draws.
  - **`run-sheet-done`, new step:** two runs of one project.
    - The one landing first is `pending` or `queued` first, and its goal's first line is over 300 characters.
    - The run behind it is `queued`.
    - Pass: the second run's dock reads "In line to land: #2, behind <the whole first line>", and no read shows it
      cut.
  - Keep both existing `run-sheet-done` steps passing.

### Task 2: The council-ended toast reads the whole council when it needs the text
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/councilnotify.ts`, `frontend/app/view/agents/councilnotify.test.ts`, `frontend/app/view/agents/councilnotifysync.tsx`, `pkg/council/brief.go`, `scripts/cdp/council/tree.mjs`

Spec decision 4.

- **Pure parts, in `councilnotify.ts`:** whether a notice needs the whole council (no `summary.answer` after trim, and
  non-empty `summary.text`), and the body read from a council by `endedNotice`'s one rule. Do not copy the rule.
- **`CouncilNotifySync`:**
  - It marks unread at once, as now.
  - When the toast route holds and the whole is needed, it awaits `RpcApi.CouncilGetCommand(TabRpcClient, { id })`
    and pushes the toast with the whole council's body.
  - A failed read logs with `console.error` and pushes the toast with the row's body, so a toast always fires.
  - Every other toast is pushed at once, as now.
- **`brief.go`:** the comments on `BriefSummaryRunes` and `Brief` no longer say the toast depends on the cut text. The
  value stays 1,000.

Acceptance:
- **vitest:**
  - `npx vitest run frontend/app/view/agents/councilnotify.test.ts` passes.
  - A brief row whose text opens with more than 1,000 runes before the toast's line (for example a long block of lines
    that strip to nothing, then a sentence) needs the whole council.
  - The body read from the whole council is that sentence.
  - A row with an answer, or with no text, does not need the whole council.
- **CDP: `council-tree`, new step 8b in `scripts/cdp/council/tree.mjs`.**
  - Seed a running council, then write it `done` with no `answer` and a summary text that opens with over 1,000 runes
    before the line the toast reads.
  - Make the ended state reach the page as a brief list row, not the whole-council event read: in the page, wrap
    `window.TabRpcClient.wshRpcCall` (as `chat-ref-badges` step 10 does) so the first `councilget` for that id fails.
    `reloadChanged` then falls back to the brief list read. The toast's own read must succeed.
  - Pass: one "Council done" toast whose body is that line, the same as `endedNotice` gives for the whole council.
  - Restore the wrapper afterwards.
  - Steps 8 and 9 keep passing.
