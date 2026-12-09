# Large answers: cut each to what its caller shows

**Effort:** effort:8f41bb36-176f-475a-8ea4-78d8c892bc52
**Spec:** `docs/superpowers/specs/2026-12-09-large-launch-answers-design.md` (decisions 1-10, guards, and what run 8c8591fe owns)
**Verify:** `node scripts/verify.mjs ./pkg/wshrpc/... ./pkg/council/... ./pkg/storage/... ./cmd/wsh/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs chat-ref-badges chat-council rail-council-tab agent-chat run-sheet-done palette-goal`

Every task changes bytes on the wire only: nothing a view draws may look different (the initiative's non-goal), and no
event, toast or ask path is touched. Do not edit `pkg/council/store.go` or `pkg/wshrpc/wshserver/wshserver_channels_test.go`,
and do not change the first line of `GetChannelRunsCommand` (run 8c8591fe's t-2 and t-3 own them). Each task adds no
CHANGELOG line except Task 4.

### Task 1: Wire fields, the run lists' server side, and the storage state command
**Depends on:** none
**Files:** `pkg/wshrpc/wshrpctypes_channels.go`, `pkg/wshrpc/wshrpctypes_council.go`, `pkg/wshrpc/wshrpctypes_storage.go`, `pkg/storage/storage.go`, `pkg/wshrpc/wshserver/wshserver_channels.go`, `pkg/wshrpc/wshserver/wshserver_storage.go`, `pkg/wshrpc/wshserver/runlists_test.go`, `pkg/wshrpc/wshserver/wshserver_storage_test.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`
Interface every other task uses (exact names):
- `CommandGetChannelRunsData.LandLine bool` json `landline,omitempty`: keep only runs whose `Land.State` is `queued` or `pending` (spec decision 2). **Keep `listedRuns`' three-argument signature** (`wshserver_channels_test.go` and `liveprobe_runlists_test.go` call it, and the first is run 8c8591fe's): add a helper `runsInLandLine(runs []*waveobj.Run) []*waveobj.Run` (new slice, never modifies the runs) and apply it in `GetChannelRunsCommand` before `listedRuns` when `data.LandLine`, editing only the return line or a line after `withoutBrainstormSessions`, never the first line.
- `CommandGetChannelRunChangesData.GoalMax int` json `goalmax,omitempty`: `GetChannelRunChangesCommand` cuts each returned run with `cutRun` when > 0 (decision 3); `runids` unchanged.
- `CommandCouncilListData.Brief bool` json `brief,omitempty`: wire field only, documented as "answers each council through council.Brief"; Task 3 implements it.
- `GetStorageStateCommand(ctx) (*storage.StorageState, error)` with `storage.StorageState{ScannedTs int64 "scannedts"; Scanning bool "scanning"; Sizing *StorageSizing "sizing,omitempty"}` taken from the scanner's report (decision 7); `errStorageNotStarted` as `GetStorageCommand` has.
Run `task generate` after the type changes; never hand-edit the generated files.
Acceptance (tests in the new `runlists_test.go`, not `wshserver_channels_test.go`):
- `TestCutRunCarriesTheListFields`: fill every exported field of a `waveobj.Run` by reflection (strings, slices of one, maps of one, nested structs and pointers filled), `cutRun(r, 300)`, marshal: the top-level JSON keys equal a pinned set (today's cut: all but `report`), and the evidence keys equal a pinned set (no summary, files, verifs, artifacts, usage, dag). The failure message tells a new field's author to decide in `cutRun`.
- `TestRunsInLandLine`: queued and pending lands kept, landed/held/none dropped, input slice unchanged; and through `GetChannelRunsCommand` with `landline` plus `originonly`/`goalmax` (both filters apply, rows come cut). `wshserver_channels_test.go` and `liveprobe_runlists_test.go` still compile unedited.
- `TestRunChangesCutWithGoalMax`: with goalmax the runs come cut and keep `version`; without it they come whole.
- `TestGetStorageStateCommand` in `wshserver_storage_test.go`: the state's three fields match the report's.
- `go test ./pkg/wshrpc/wshserver -run 'TestCutRunCarriesTheListFields|TestRunsInLandLine|TestRunChangesCutWithGoalMax|TestGetStorageStateCommand'`, and `go build ./...`.

### Task 2: wsh reads one run, the runs in line, a brief council list, and a small storage state
**Depends on:** Task 1 (uses `landline`, `brief` and `GetStorageStateCommand` from it)
**Files:** `cmd/wsh/cmd/wshcmd-read.go`, `cmd/wsh/cmd/wshcmd-read_test.go`, `cmd/wsh/cmd/wshcmd-runs.go`, `cmd/wsh/cmd/wshcmd-runs_test.go`, `cmd/wsh/cmd/wshcmd-storage.go`, `cmd/wsh/cmd/wshcmd-storage_test.go`, `cmd/wsh/cmd/wshcmd-council.go`
Spec decisions 1, 2, 6 (wsh part) and 7.
- `readCandidates(readKindRun)`: an id of 8+ characters asks `getrun` (`runsFind`) and returns that one run (none when not found or a brainstorm session); an ambiguous prefix's error surfaces as the lookup's error. Under 8 characters it lists the cut runs as today.
- `readText` for a run and `runsFindIn` (`runs show`, `runs land`) read the land line's runs with `landline: true` (and goalmax 300), putting the whole found run in place or appending it, so `orchestrate.LandPlace` sees it. Extract one helper both use.
- `readCandidates(readKindCouncil)` asks `brief: true`. `wsh council` commands that print only list-row fields may ask brief too; any that reads bodies (redoc) stays whole.
- `storageWaitScan`, `storageWaitSizing` and `storageScanRun`'s `before` poll `GetStorageStateCommand`; the whole report is read only where a caller prints or needs it (once before for `size`, once at the end).
Acceptance:
- `TestReadRunByLongIdAsksGetRunOnly` (fake server: `getrun`, no `getchannelruns` without `landline`), `TestReadShortRunIdStillLists`, `TestReadAsksCouncilListBrief`.
- Update `TestRunsFindIn...` (the test asserting `asked[0]`) to expect `LandLine: true`, and add a case where the filtered list omits the found run and it is appended.
- `TestStorageWaitPollsState`: the wait loops call `getstoragestate` while polling and `getstorage` at most twice.
- `go test ./cmd/wsh/cmd -run 'TestReadRunByLongIdAsksGetRunOnly|TestReadShortRunIdStillLists|TestReadAsksCouncilListBrief|TestRunsFindIn|TestStorageWaitPollsState'`.

### Task 3: The council list is brief
**Depends on:** Task 1 (uses `CommandCouncilListData.Brief`)
**Files:** `pkg/council/brief.go`, `pkg/council/brief_test.go`, `pkg/wshrpc/wshserver/wshserver_council.go`, `pkg/wshrpc/wshserver/wshserver_council_test.go`, `frontend/app/view/agents/councilstore.ts`, `frontend/app/view/agents/councilstore.test.ts`, `frontend/app/view/agents/councilnotify.test.ts`
Spec decision 6.
- `council.Brief(c *Council) *Council` returns a new value (never modifies `c`: `council.List` will return shared cached councils): proposals and replies keep ids, expert, ts and other small fields but no text; summary keeps `at`, its small fields and **`answer` whole, and `text` cut to its first 1,000 runes** (never mid-rune): the council-ended toast (`councilnotify.ts endedNotice`, fed by `councilnotifysync.tsx` from `useCouncils("")`) takes its body from `summary.answer`, else the first meaningful line of `summary.text` (`notifyevents.ts answerLine`); `timeline`, `figures`, `figurerelations`, `zones`, `repeatdoc` dropped. Decide the exact kept fields by grepping every reader of `councilListAtom` / `useCouncils` / list rows: `agentsidebarmodel.ts`, `agenttree.tsx`, `agentcenter.ts`, `chatconversation.tsx`, `librarystore.ts`, `briefsurface.tsx`, `railcouncilstore.ts`, `councilhistory.ts`, `councilnotifysync.tsx`/`councilnotify.ts`, `conversationhistory.tsx`, `councilsetup.tsx`, `launchermodal.tsx`, `refmentionstore.ts`, `projecthistorystore.ts`, `jarvisroutestore.ts`, and any other the grep finds. List them in the doc comment. A reader that needs a dropped field reads the whole council (`useCouncil`), or the field is kept.
- `CouncilListCommand` answers `Brief` of each shown council when `data.Brief`.
- `councilstore.ts readCouncils` asks `brief: true` and no longer copies list rows into `councilAtom`; when a row's `updated` is newer than the held whole council of a known id, it reloads that council with `loadCouncil`. The change-event paths that put a whole council into a list stay as they are.
Acceptance:
- `TestCouncilBriefCarriesTheListFields`: reflection-filled `Council`, `Brief` encodes exactly a pinned key set (top level and inside proposals, replies, summary); a council with 100 KB of text across proposals, replies, summary and timeline briefs under 8 KB; the input is unchanged after `Brief` (deep compare against a copy).
- `TestCouncilListBrief` in `wshserver_council_test.go` (server: brief rows when asked, whole when not, bench councils still left out).
- `councilnotify.test.ts`: `endedNotice` gives the same title and body for a whole council and its brief (cut by the same rule: answer whole, text to 1,000 chars) when the summary has an answer, when it has none and the text opens with a fence or heading, and when the text is longer than 1,000 chars.
- `councilstore.test.ts`: the list read asks `brief: true`; a list answer does not overwrite a held whole council; a row with a newer `updated` triggers one whole read.
- Scenario steps: `chat-council` (a council in Chat shows its replies and report) and `rail-council-tab` (the tree's council row shows its state and feature) pass unchanged.
- `go test ./pkg/council -run 'TestCouncilBriefCarriesTheListFields'`, `go test ./pkg/wshrpc/wshserver -run 'TestCouncilListBrief'`, `npx vitest run frontend/app/view/agents/councilstore.test.ts frontend/app/view/agents/councilnotify.test.ts`.

### Task 4: The page's run lists come cut, Chat badges look a run up by id, and the skim store is read only when it changed
**Depends on:** Task 1 (uses `goalmax` on run changes)
**Files:** `frontend/app/view/agents/channelsstore.ts`, `frontend/app/view/agents/channelsstore.test.ts`, `frontend/app/cockpit/palette-data.ts`, `frontend/app/cockpit/palette-data.test.ts`, `frontend/app/view/jarvis/openref.ts`, `frontend/app/view/jarvis/openref.test.ts`, `frontend/app/view/agents/chatrefbadge.tsx`, `frontend/app/view/agents/chatreflookup.ts`, `frontend/app/view/agents/chatreflookup.test.ts`, `frontend/app/view/agents/runlistcallers.test.ts`, `frontend/app/view/agents/chatskimstore.ts`, `frontend/app/view/agents/chatskim.ts`, `frontend/app/view/agents/chatskim.test.ts`, `frontend/app/view/jarvis/jarvissubjectstore.ts`, `frontend/app/view/jarvis/runsheet.tsx`, `scripts/cdp/scenarios.mjs`, `CHANGELOG.md`
Spec decisions 3, 4, 5 and 8.
- `channelsstore.ts` asks `GetChannelRunChangesCommand` with `goalmax: RUN_GOAL_MAX`; check its readers (`runsheet.tsx` land place, `briefsheet.tsx` launcher reading, `jarvissubjectstore.ts`, `bindings.ts`) read no report or evidence section from these rows.
- **The Stage never paints a cut row.** `stageRunAtom` (jarvissubjectstore.ts) resolves the run id from the cut list as today but returns the run's whole WOS object (`runAtom`); the resolved run's object is loaded (`WOS.loadAndPinWaveObject`, as `selectChannel` does for the channel) before or as the id resolves, and `RunSheet` (runsheet.tsx:178) draws its goal and evidence only from the whole run, never from the list row. A cut row has a 300-rune goal and no evidence sections, so painting it first would show a cut goal: a visible change the initiative forbids.
- `palette-data.ts loadAllRuns` and `openref.ts channelRun` ask `goalmax: RUN_GOAL_MAX`; check the palette reads no cut field.
- `runlistcallers.test.ts`: scans `frontend/**/*.{ts,tsx}` (tests excluded) for `GetChannelRunsCommand(` and `GetChannelRunChangesCommand(` and fails a call whose argument asks none of `goalmax`, `originonly`, `landline`.
- `chatreflookup.ts` (pure part tested, thin store part): an unresolved `run:` or bare token of 8+ characters in a Chat with a project is looked up once per session with `GetRunCommand`; a run whose channel's `projectpath` is the chat's project (same path comparison as `projecthistorystore.ts`) joins a per-project looked-up list that `chatrefbadge.tsx` passes to `resolveRef` / `resolveBareRef` beside `projectRunsAtom`; a miss is remembered. Compare paths with `normProjectPath` (the same rule as `projecthistorystore.ts`'s non-exported `samePath`: normalized, case-folded); do not import `samePath`. The decision whether a token reads the project's list or looks itself up is a pure function in `chatreflookup.ts`: a token of 8+ characters never calls `loadRunsOnce` (chatrefbadge.tsx:98-108 loads the whole list today when `runs` is null); under 8 it does, as today. The `@` picker (`refmentionstore.ts`) is unchanged.
- `chatskimstore.ts readStoreTexts` reads a store file only when its listed size or modtime differs from the last read and reuses the held text otherwise; the decision is a pure function in `chatskim.ts`.
- `CHANGELOG.md`: one `Fixed` line under the top section, for the user: less lag from the app reading whole run and council lists and the Chat highlights file again and again.
Acceptance:
- `chatreflookup.test.ts`: looked-up run in the chat's project resolves; another project's run does not; an 8+ character token never asks for the project's list and a shorter one does; short tokens ask no `getrun`; a miss is not asked twice; paths differing only in case or slashes match.
- New `chat-ref-badges` step (the existing steps seed a fake run into `projectRunsAtom`, so they never reach `getrun`): with the project's run list left unseeded, a real run in a channel bound to the fixture project resolves its badge through `getrun` (assert no `getchannelruns` was sent for it), and a real run of another project stays unresolved. Make the runs without starting any agent (a store write the scenarios already use for fixtures, or a dev-only seed), and remove them in the teardown.
- `run-sheet-done`: seed the run with a goal longer than 300 runes and sealed evidence, and assert on the sheet's **first** read after it opens that the whole goal and the evidence sections are drawn (no cut goal painted first).
- `chatskim.test.ts`: unchanged size and modtime skip the read; either changing reads it.
- `channelsstore.test.ts`, `palette-data.test.ts`, `openref.test.ts`: the requests carry `goalmax`.
- Scenario steps: `chat-ref-badges` step 2 (the run badge resolves with the goal's first line, `run:deadbeef` stays unresolved) and the new lookup step, `agent-chat`'s skim highlight step (highlights still draw), `run-sheet-done` with its first-read step, and `palette-goal` pass.
- `npx vitest run frontend/app/view/agents/chatreflookup.test.ts frontend/app/view/agents/chatskim.test.ts frontend/app/view/agents/runlistcallers.test.ts frontend/app/view/agents/channelsstore.test.ts frontend/app/cockpit/palette-data.test.ts frontend/app/view/jarvis/openref.test.ts`.
