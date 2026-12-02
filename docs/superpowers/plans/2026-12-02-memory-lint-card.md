# Memory lint card in Chat, snoozable

**Spec:** `docs/superpowers/specs/2026-12-02-memory-lint-card-design.md` (its "Builder's calls" section holds the plan-stage decisions: labels, notice format, snooze file shape, RPC shapes, live/newest)
**Verify:** `node scripts/verify.mjs ./pkg/memlintsnooze ./pkg/wshrpc/... ./claude/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs chat-memlint-card surface-smoke`

### Task 1: memlint-core notice, snooze filter and Fix prompt
**Depends on:** none
**Files:** `claude/arc-mod/hooks/memlint-core.ts`, `claude/arc-mod/hooks/memlint-core.test.ts`

Pure functions both the mod and the frontend import (as `parseBtwNotice` is imported today). Exports, by name and shape
(Tasks 3 and 4 rely on them):
- `type MemlintSnooze = { id: string; problems: string[]; until?: number | null; at: number }` (unix ms; `until` null or
  absent = Don't remind again), matching the file and the Go type of Task 2.
- `memlintNotice(dir: string, problems: string[]): string` and
  `parseMemlintNotice(text: string): { dir: string; problems: string[] } | null` (Builder's call 2).
- `liveSnoozes(records: MemlintSnooze[], now: number): MemlintSnooze[]` (drops `until <= now`).
- `unsnoozed(problems: string[], records: MemlintSnooze[], now: number): string[]` (drops problems in any live record).
- `snoozedBy(problems: string[], records: MemlintSnooze[], now: number): MemlintSnooze | null` (the live record holding
  every problem, Builder's call 5).
- `snoozesOf(fileText: string | null, dir: string): MemlintSnooze[]` (the dir's records from the file's text; null,
  empty or corrupt text = `[]`, never throws).
- `shouldShowCard(problems: string[]): boolean` (≥ 1) beside the kept `shouldReport` (> `QUIET_MAX`).
- `memlintFixPrompt(dir, problems): string`; `lintContext` keeps its text, and the two share the list format and the
  deletion caveat through one helper/constant.

Acceptance (vitest `claude/arc-mod/hooks/memlint-core.test.ts`): notice round-trips through parse (dir with spaces and
backslashes, problems with backticks); parse rejects other text, a notice with no problems, and the outside-arcterm
`lintContext` text; filtering covers a live record, an expired one, `until: null`, and a new problem passing through;
`snoozedBy` needs every problem in one live record; `snoozesOf` on corrupt JSON, a missing dir and a valid file; both
thresholds; the Fix prompt holds every problem and the caveat.

### Task 2: snooze store and wshrpc commands in wavesrv
**Depends on:** none
**Files:** `pkg/memlintsnooze/memlintsnooze.go`, `pkg/memlintsnooze/memlintsnooze_test.go`, `pkg/wshrpc/wshrpctypes_memlint.go`, `pkg/wshrpc/wshrpctypes.go`, `pkg/wshrpc/wshserver/wshserver_memlint.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`

A small package over one file, path `filepath.Join(home, ".arc", "memlint-snooze.json")` (as `pkg/memgate/learned.go`
builds its path), with functions that take the file path and `now` so tests use a temp dir: `Read(path, dir, now)`,
`Add(path, dir, problems, until *int64, now) ([]MemlintSnooze, error)`, `Remove(path, dir, id, now)`. Shape, expiry,
id assignment, mutex, atomic write and corrupt-file handling as Builder's calls 4 and 6. The wshrpc interface
`MemlintSnoozeCommands` with `ReadMemlintSnoozeCommand(ctx, CommandReadMemlintSnoozeData{Dir})` and
`WriteMemlintSnoozeCommand(ctx, CommandWriteMemlintSnoozeData{Dir, Op, Problems, Until *int64, Id})`, both returning
`[]MemlintSnooze` (json `id`, `problems`, `until` as null for forever, `at`); embed it in `WshRpcInterface`
(`wshrpctypes.go`), implement it in wshserver (an unknown op or empty dir is an error), then `task generate` (never
hand-edit the generated files).

Acceptance: `go test ./pkg/memlintsnooze -run 'TestAdd|TestRemove|TestExpired|TestCorrupt|TestMissing'` proves add then
read, remove (undo) of one record leaving another in the same dir, expired records dropped on read and on write, a
corrupt file read as empty and replaced by the next write, a missing file read as empty, and `until` null round-tripping
as JSON null. `RpcApi.ReadMemlintSnoozeCommand` and `RpcApi.WriteMemlintSnoozeCommand` exist in the regenerated
`wshclientapi.ts`.

### Task 3: the mod writes the card's notice inside arcterm
**Depends on:** Task 1 (uses memlintNotice, unsnoozed, snoozesOf, shouldShowCard)
**Files:** `claude/arc-mod/hooks/register.ts`

In `lintMemoryDir`: outside arcterm (`!active`) unchanged (user row with `lintContext`, `shouldReport`, its toast).
Inside arcterm and interactive: read `~/.arc/memlint-snooze.json` with `$.fs` (home from `USERPROFILE` or `HOME` as
`configDirOf` reads it; a missing or unreadable file = no snoozes, never a wsh call), filter with `unsnoozed`, and when
`shouldShowCard` append a `type: "system"` row with `memlintNotice(dir, left)` (as `answerBtw` appends), then toast
Builder's call 12. Inside arcterm and non-interactive: no lint (Builder's call 3). Update the function's comment. Mod
rules hold: no `setTimeout`, and the mod validates (below). The hand-check line for this path is Task 4's.

Acceptance: `npx vitest run claude/arc-mod/hooks/memlint-core.test.ts` still passes, `task check:ts` (which typechecks
the mods) is clean, and the worker runs `claude plugin validate claude/arc-mod` itself and reports its output in the
task's result: no Setup, Verify, Check or Final runs it (`claude/mods_test.go` only checks the embedding).

### Task 4: the memory lint card in Chat
**Depends on:** Task 1 (uses parseMemlintNotice, snoozedBy, memlintFixPrompt, MemlintSnooze), Task 2 (uses RpcApi.ReadMemlintSnoozeCommand and WriteMemlintSnoozeCommand)
**Files:** `frontend/app/view/agents/agentsviewmodel.ts`, `frontend/app/view/agents/transcriptprojection.ts`, `frontend/app/view/agents/transcriptprojection.test.ts`, `frontend/app/view/agents/chatmodel.ts`, `frontend/app/view/agents/chatmodel.test.ts`, `frontend/app/view/agents/chatconversation.tsx`, `frontend/app/view/agents/chatitemeq.ts`, `frontend/app/view/agents/compacttranscript.tsx`, `frontend/app/view/agents/narrationtimeline.tsx`, `frontend/app/view/agents/memlintcard.ts`, `frontend/app/view/agents/memlintcard.test.ts`, `frontend/app/view/agents/memlintcard.tsx`, `scripts/cdp/scenarios-chat-memlint.mjs`, `scripts/cdp/scenarios.mjs`, `CHANGELOG.md`, `docs/hand-checks.md`

Projection: a system record whose content `parseMemlintNotice` reads becomes an entry
`{ kind: "memlint"; dir; problems }` in `AgentEntry` and `TimelineItem` (with `index`), read beside the `/btw` notice in
`transcriptprojection.ts`. It is drawn as a **marker**: add `"memlint"` to `ChatMarker` (`chatmodel.ts`
`Extract<CompactItem, …>`), put `newest: true` **inside the marker's `item`** on the last memlint item only (Builder's
call 8), and draw the card in `Marker`'s `memlint` case (`chatconversation.tsx`). Why inside `item`: `ChatConversation`
reuses a drawn item while `sameChatItem` says it is unchanged, and a marker compares by `JSON.stringify(a.item)`
(`chatitemeq.ts`), so a `newest` kept anywhere else leaves the older card interactive when a newer notice lands; check
`chatitemeq.ts` handles the new marker and edit it if not. The Terminal-side views drop it (Builder's call 11). Any other switch over these kinds that `task check:ts` flags is handled the same way and its file
added to this task.

Card: pure state in `memlintcard.ts` (`cardState({ actionable, sentKey, itemKey, snoozed })` →
`full | sent | snoozed | readonly`, the "until" label, the fold's visible lines, `snoozeUntil(choice, now)`), with
`memlintcard.test.ts`; `memlintcard.tsx` draws it in the `/btw` card's family (`chatconversation.tsx` `BtwCard`),
DESIGN.md tokens only, with the snooze-records atom family by dir and the "sent" atom family by agent id (Builder's
call 7) kept beside it. Labels, Fix and snooze behaviour, Undo and the read-only card as Builder's calls 1, 5, 8, 9, 10,
13. `ChatConversation` passes the card whether it is actionable,
`actionable = agent != null && model != null && !exited && item.newest` (`exited` is the existing
`agent == null || procExited(procExit, agent.sleeping)` in `ChatConversation`), so Fix is never typed into a sleeping or
exited agent, and `actionable` goes into the drawn item's keep test beside the other values the keep compares, so a
card redraws when its agent exits or sleeps. It also passes the agent's `blockId` for Fix. CHANGELOG: one `Changed` line in the Unreleased section saying memory lint is now a card in
Chat with Fix and snooze, and Claude no longer mentions it in its first reply. Add one `- [ ] (arcterm)` entry at the
top of `## 2026-12-02` in `docs/hand-checks.md` (do not rotate the file's parts in this run): a session start in arcterm
with memory issues shows the card at the session's top and Claude's first reply does not mention lint; snoozing 1 day
and starting a new session shows no card; the card's collapse after a click and the fold's open/close move without a
jump.

Scenario `chat-memlint-card` in `scripts/cdp/scenarios-chat-memlint.mjs`, registered in `scenarios.mjs`, built as
`scenarios-chat-quote-command.mjs` builds its fixture agent (fixture roster row, fixture transcript with two raw system
notices, an older one with 2 problems and a newer one with 7, and an RPC mock for `readmemlintsnooze`,
`writememlintsnooze` and `controllerinput` on the agent's block). Steps, each with a screenshot: (1) the newest card is
full: title `Memory lint · 7 issues`, the dir, 5 problems and `Show 2 more`, Fix and the three snooze buttons, while the
older card is a read-only collapsed row with no buttons; (2) `Show 2 more` opens all 7; (3) the older card opens to its 2
problems and still has no buttons; (4) **7 days** collapses the card to `Snoozed until …` with Undo, and the mock saw one
`add` write with the 7 problems and an `until` about 7 days ahead; (5) Undo brings back the full card and the mock saw a
`remove` with that id; (6) a mocked Read answering a live record that holds the 7 problems (as if snoozed from another
session) shows the snoozed row on a fresh mount; (7) Fix types the prompt into the block (the mock's `controllerinput`
holds every problem) and the card collapses to `Sent to Claude` with no Undo.

Acceptance: `npx vitest run frontend/app/view/agents/memlintcard.test.ts frontend/app/view/agents/transcriptprojection.test.ts frontend/app/view/agents/chatmodel.test.ts`
(new cases: a notice becomes the memlint entry, a user record with the same prefix does not, only the last memlint item is
`newest`, every `cardState` branch, the fold and the until labels) and `task check:ts` pass; scenario `chat-memlint-card`
steps 1 to 7 pass under the Final.
