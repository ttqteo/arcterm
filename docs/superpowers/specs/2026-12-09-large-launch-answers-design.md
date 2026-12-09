# Large answers: cut each to what its caller shows

Initiative 8f41bb36 (Lag: the installed app under agent load), chunk "Launch sends the page very large answers".
Kickoff constraints: the done line asks renderer + GPU + wavesrv a third below the 2026-12-01 baseline; the non-goal
is that nothing looks different while the window is shown; the failure criterion is an ask or a done agent going
unnoticed. Every cut below changes only how many bytes travel. Nothing a view draws changes, and no event or
notification path is touched.

## What was measured (2026-12-09, installed 1.17.x, `waveapp.log` and `waveapp.1.log`)

| Answer | Seen | Who asks |
|---|---|---|
| getchannelruns | 92× 5.2-5.4 MB **to proc**, 15× 5.2 MB to tab | `wsh read <id>` (every kind lookup lists **every** channel's cut runs, 6.5 MB); `wsh runs show` / `land` (the run's channel's cut list for a land's place in line); a Chat ref badge with an unresolved token (`loadProjectRuns`, once per project) |
| getchannelrunchanges | 3× 36 MB to tab (12-08) | the active channel's first load (`channelsstore.ts`): every run whole |
| councillist | 72× 2.4 MB to tab, 10× to proc, 3× 5.1 MB at each launch | `councilstore.ts` list reads (launch, each change), `wsh read` |
| getstorage | 51× 3.2 MB to proc (one burst of 16 in 15 s) | `wsh storage scan/size --wait` polling the whole report every 1.1 s |
| fileread | 4-38 calls, 0.7-9.3 MB per launch, ~250 KB each | `chatskimstore.ts` re-reads the skim mod's store (185 KB JSON, 500 entries) at most once a second **each time a Chat transcript grows** |
| gitchanges | 0.01-0.14 MB per launch since 12-09 09:17; one 3.1 MB answer | Diff/rail reads |
| storage:scan | absent from every launch tally since 12-09 14:34 | cut 12-02 (19fa63f4d) |

Live probe on the real store (`liveprobe_runlists_test.go`): channel a63a79e2 (arcterm) holds 4,057 runs, 39.7 MB whole,
5.62 MB cut, 0.65 MB origin-only. Of the cut list: goal 1.09 MB, evidence totals 1.06 MB, phases 0.68 MB, the rest
ids, paths and timestamps across 4,057 rows. Councils on disk: 33, 2.28 MB, of which proposals 0.87, replies 0.70,
summary 0.24, timeline 0.24.

## What brought getchannelruns back

Nothing undid the 12-01/12-02 cut (ce3425451, 07763435b): `cutRun` is intact and the launch's own reads are still
small (origin-only, 0.65 MB). Two things grew around it. The arcterm channel went from 3,755 to 4,057 runs, so one cut
list is 5.6 MB. And callers that need one run read the whole list: `wsh read` (35f23cd18, 11-14), which every prompt
naming an id now runs (the arc mod tells the agent to), lists every channel's runs to prefix-match the id; `wsh runs
show` and `land` read their channel's list for the land line; and a Chat badge whose token resolves to nothing loads
the project's list to look for it. The 5.3 MB tab answers at launch are that badge path (a restored Chat holding hex
tokens such as commit hashes).

## Decisions

1. **One run is read as one run.** `wsh read <id>` with an id of 8 characters or more looks a run up with
   `getrun` (`wstore.FindRun`, which already matches a prefix of 8+ and refuses an ambiguous one). An id under 8
   characters still lists the cut runs, as today: rare, and the only way to prefix-match it. Why: the list was read only
   to find one row.
2. **A land's place in line reads only the runs in line.** `CommandGetChannelRunsData.LandLine` (`landline`) keeps only
   runs whose land is queued or pending, which is all `orchestrate.LandPlace` reads besides the run itself.
   `runsFindIn` asks it and puts the found run into the list (appending it when the filter left it out), so `LandPlace`
   sees it. A helper `runsInLandLine` filters before `listedRuns`, whose three-argument signature stays (its callers include run 8c8591fe's test file and the live probe); `originonly` and `goalmax` still apply. Why: a land line needs a handful of rows,
   not 4,057.
3. **The active channel's run delta comes cut.** `CommandGetChannelRunChangesData.GoalMax` cuts each returned run with
   `cutRun`, and `channelsstore.ts` asks `RUN_GOAL_MAX`. Its readers (the run sheet's land place, the launcher
   reading, `jarvissubjectstore` terminal check, the keybinding) read status, land, ids, paths and timestamps. The run the
   Stage shows must come whole: `stageRunAtom` resolves the id from the cut list but returns the run's WOS object
   (`runAtom`, loaded as the id resolves), and `RunSheet` draws goal and evidence only from it, so no cut goal is ever
   painted first (added after plan review). A cut run keeps its `version`, so the delta still works.
4. **Every frontend run-list read is cut.** The palette (`palette-data.ts loadAllRuns`, 44 MB whole per open) and the
   channel peek (`openref.ts channelRun`, which needs the newest run's id) ask `goalmax: RUN_GOAL_MAX`. A guard test
   scans `frontend/` for `GetChannelRunsCommand(` and `GetChannelRunChangesCommand(` call sites and fails one that asks
   neither `goalmax`, `originonly` nor `landline`.
5. **A Chat badge looks its run up by id.** An unresolved `run:` or bare token of 8+ characters in a Chat with a
   project is looked up once per session with `getrun`; a run whose channel's project path is the chat's project is
   added to a per-project looked-up set that `resolveRef`/`resolveBareRef` read beside `projectRunsAtom`. A token under
   8 characters still loads the project's list as today. A miss is remembered so the same token is not asked again.
   The `@` picker keeps reading the cut list: the person opened it and it lists runs to pick from.
6. **The council list is brief.** `CommandCouncilListData.Brief` (`brief`) answers each council through
   `council.Brief(c)` (new `pkg/council/brief.go`): the same `Council` type with the bodies cut: proposals and replies
   keep their ids, expert and timestamps but no text; summary keeps `at`, its small fields and `answer` whole, and `text` cut to its first 1,000 runes, which is what the
   council-ended toast reads (`councilnotify.ts endedNotice`: `summary.answer`, else the first meaningful line of
   `summary.text`; added after plan review); `timeline`,
   `figures`, `figurerelations`, `zones`, `repeatdoc` dropped. The field set is decided by grepping every reader of
   `councilListAtom` / `useCouncils` (e.g. `agentsidebarmodel.ts` reads proposals'/replies' `ts` and `summary.at`).
   `Brief` builds new values: `council.List` returns shared cached councils (run 8c8591fe t-2), which must never be
   modified. The frontend list read asks `brief: true` and **no longer copies list rows into `councilAtom`**: a council
   view keeps its whole council from `CouncilGet`, and a list row whose `updated` is newer than the held whole council
   reloads it with `loadCouncil`. `wsh read` asks brief (it prints id, state, feature); `wsh council` commands that read
   bodies (redoc) stay whole. Why the same type and not a new row type: 16 consumers keep compiling and reading the
   same fields; the guard test pins which fields a brief council carries. Why not a delta: a brief list is ~0.2 MB, and
   change events already re-read one council whole.
7. **`wsh storage --wait` polls a small state.** New `GetStorageStateCommand` answers `storage.StorageState`
   (`scannedts`, `scanning`, `sizing`), the three fields the wait loops read; the whole report is read once before (where
   it is needed) and once at the end. The page's storage path stays as it is (cut 12-02, absent from launch tallies).
8. **The skim store is read only when it changed.** `chatskimstore.ts` stats the store's files (`FileInfoCommand`,
   or the size/modtime the listing already returns) and reads a file only when its size or modtime differs from the
   last read; the pure decision lives in `chatskim.ts` with its test. The mod writes the store once per reply, so reads
   drop from once per transcript append (up to 1/s) to once per reply. Why not cut the store: it is the mod's, capped at
   500 entries, and the page needs any reply's marks.
9. **gitchanges is not changed.** Launch tallies since 12-09 09:17 are 0.01-0.14 MB; the one 3.1 MB answer is a Diff or
   rail read of a repo with that many changed files, which the open view lists in full. Cutting it would change what the
   view shows.
10. **Out of scope, recorded for the initiative:** `getagenttranscript` (13 MB per launch, 134 calls) and `jarvisstate`
    (2.1 MB once at launch) are the next largest; `wsh runs list` still reads its channel's cut list (an explicit list
    request; its task filter is client-side).

## Guards (so a regression does not come back silently)

- `TestCutRunCarriesTheListFields`: a `waveobj.Run` with every exported field filled by reflection, cut with goalmax
  300, encodes exactly a pinned set of top-level keys and evidence keys. A new `Run` field fails it until its author
  decides in `cutRun` whether lists carry it.
- `TestCouncilBriefCarriesTheListFields`: the same for `council.Brief`, plus a budget: the brief of a council whose
  proposals, replies, summary and timeline hold 100 KB of text encodes under 8 KB.
- `wsh` tests: `wsh read <8+ char id>` and `wsh runs show`/`land` send no `getchannelruns` without `landline`;
  `wsh read` asks the council list brief; the storage wait loops call `getstoragestate`, and `getstorage` at most twice.
- Frontend: the run-list call-site scan (decision 4), the council list read asks `brief: true` and leaves
  `councilAtom` alone, and the skim read decision.

## Not touched (another run)

Run 8c8591fe (initiative d59a11ce) is changing `pkg/council/store.go` (t-2, `council.List` cache) and the first line of
`GetChannelRunsCommand` plus `wshserver_channels_test.go` (t-3, `GetChannelRunsShared`). This work edits neither
`store.go` nor `wshserver_channels_test.go`; its run-list tests go in a new file, and its edits to
`wshserver_channels.go` stay in `listedRuns`, `GetChannelRunChangesCommand` and the return line, so the land merges
around t-3's line. `cutRun` keeps copying, which shared runs require.
