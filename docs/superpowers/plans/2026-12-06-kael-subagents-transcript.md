# Kael sync 12-04, chunk 7: subagents in the transcript

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Spec:** `docs/superpowers/specs/2026-12-06-kael-subagents-transcript-design.md` (its "Decided" section is settled; the calls below fix where it disagrees with the code)
**Verify:** `node scripts/verify.mjs ./pkg/wshrpc/... ./pkg/remotemode/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs agent-subagents-transcript agent-subagents-background chat-bg-tasks surface-smoke`

Main keeps ONE subagent view (`SubagentInterior`), one correlation (`subagentcorrelate.ts`), one store (`subagentsstore.ts`).
Nothing from Kael's Rendered transcript, `subagentview.tsx`, `steprows.tsx`, `transcriptlayout.ts` or `nowline*` comes in;
read Kael's commits (`git show <sha>` on `kael/main`) only for logic to fold. Work by: simple and direct, single source
of truth, no abstraction for one implementation, errors handled at boundaries and never swallowed silently.

Design calls beyond the spec (lead, 2026-12-06), each binding on the tasks below:

1. `SessionViewModel` lives at `frontend/app/view/agents/session-models/sessionviewmodel.ts` (the spec drops the folder).
2. The three identical `SUB_COLOR` maps (`agentdetailsrail.tsx`, `agentrow.tsx`, `agenttree.tsx`) become one exported
   `SUBAGENT_STATE_COLOR: Record<SubagentState, string>` in `sessionviewmodel.ts` (stopped is `var(--color-muted)`),
   so adding a state is one edit. `chatlocalcards.tsx`'s `SUB_STATE` (word + Tailwind dot class) keeps its own shape
   and gains `stopped`.
3. `listSubagents(parentPath string, counts bool)`: the counts flag is a parameter, every caller passes it
   (`runningWork` passes false). No second list function.
4. A background spawn's in-window `<task-notification>` with status killed/stopped makes the spawn `stopped` (new
   `SubagentSpawn.stopped?: true`), the same call the spec makes for `EndStatus`; failed stays a failure. Without this
   the two paths would disagree for the same child.
5. Read options live in the store, per parent, so every read of that parent uses them, whoever starts it
   (`useSubagentTracking`'s refreshes and polls, `scheduleSubagents`, and the bare `refreshSubagents(id, path)` calls in
   `chatlocalcards.tsx` and `chatverdictcard.tsx`): `export interface SubagentReadOpts { parentEnded?: () => boolean;
   counts?: boolean }` and `setSubagentReadOpts(id, opts)` in `subagentsstore.ts`, held in a module map, cleared in
   `dropSubagents`. `refreshSubagents(id, path)` and `pollListing(id, path)` keep their two arguments and read the map;
   `parentEnded` is called after the RPC returns. `useSubagentTracking(agents, focusId)` sets them on every render
   (`Trackable` widens with `sleeping?` and `blockId?`): the probe is `sleeping != null || getProcExitAtom(blockId)` set.
6b. Counts and the 2 s poll are two different sets. `counts: true` for a *counted* parent: the focused agent or the
   parent of the open subagent, whether or not a child works, so its finished children keep their "N tools" while it
   stays focused (the Go side caches counted entries, so a repeat costs a stat). The 2 s `pollListing` runs only for a
   *watched* parent: counted and with a working child (`watchedParentIds`). A parent that becomes counted gets one
   refresh at once so its counts appear without waiting on activity. A parent that stops being counted loses its counts
   at its next read: intended (spec Decided 2).
6. `stepOf(action, live, link?: SubagentLink)` with `export interface SubagentLink { state: SubagentState; agentType?: string }`
   declared in `chatsteps.ts` (type-only import of `SubagentState`), so the phone bundle stays free of runtime imports.
7. The spec's `subagenttracking.ts:143` does not exist (the file is 91 lines): the 2 s poll is a second interval in
   `useSubagentTracking` beside today's 15 s one.
8. The interior reads the clock from the view model's 1 s `nowAtom`; `agentsurface.tsx` passes it in.
10. Chat's scroll position across the interior: while the interior is open the terminal stack (holding the parent's
   Chat) is `display:none` (`agentsurface.tsx` `stackHidden` → `hidden`), which drops the scroller's layout box and with it
   its scrollTop. `useStickToBottom` (`sticktobottom.tsx`) already keeps the last scrollTop in `lastTopRef` and already
   observes the scroller with a ResizeObserver: when that observer sees the scroller go from 0 height to a real one and
   the region is not stuck to the bottom, it puts `scrollTop` back to `lastTopRef.current`. The decision is a pure
   `scrollTopOnShow(prevHeight, height, stuck, lastTop): number | null` in a new `scrollshow.ts`, unit tested; the
   hook only applies it. A stuck region keeps today's pin to the bottom.
11. The `↳` line's cross-fade is checked by the scenario, not by hand: `CrossFade`'s `swapKey` is the live call's
   tool-use id (else the outcome word), and the scenario (step 2b) moves the running Explore to a new call and samples
   the line's `[data-crossfade]` copies every frame until it settles, passing when two copies were seen at once with the
   leaving one's opacity strictly between 0 and 1 and the settled copy names the new call.
12. Every json tag (lower-case, `omitempty` on all new fields): `SubagentFileInfo` `stopped`, `endedatms`,
   `tooluseid`, `agenttype`, `description`, `background`, `toolcount`, `currentcall`; `SubagentLiveCall` `name`,
   `input`, `startedatms`; `CommandGetSubagentsData` `counts`. The TS reads them under these names.
9. DOM hooks the scenario reads (exact names): rail row `data-rail-subagent={id}` + `data-subagent-state={state}`;
   Chat step row `data-chat-step-subagent={id}` (beside the existing `data-chat-step-running`); its second line
   `data-subagent-line`; Open buttons `data-subagent-open={id}` (step row and finish notice); finish notice root
   `data-task-notification`; ChatBgLine second line of a row and of the collapsed line `data-chat-bg-sub`; interior
   header bar `data-subagent-header`, its dot `data-subagent-header-state={state}`, description `data-subagent-desc`,
   facts `data-subagent-facts`.

### Task 1: Interface: Go facts on SubagentFileInfo, generated types, SubagentVM and the stopped state
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/wshrpc/wshrpctypes.go`, `pkg/wshrpc/wshrpctypes_agents.go`, `frontend/types/gotypes.d.ts`, `frontend/app/view/agents/session-models/sessionviewmodel.ts`, `frontend/app/view/agents/session-models/sessionviewmodel.test.ts`, `frontend/app/view/agents/agentdetailsrail.tsx`, `frontend/app/view/agents/agentrow.tsx`, `frontend/app/view/agents/agenttree.tsx`, `frontend/app/view/agents/chatlocalcards.tsx`

Go: add to `SubagentFileInfo` exactly the spec's "Data path" fields (`Stopped`, `EndedAtMs`, `ToolUseId`, `AgentType`,
`Description`, `Background`, `ToolCount *int`, `CurrentCall *SubagentLiveCall`, json tags exactly as call 12 pins
them), the new `SubagentLiveCall{Name; Input map[string]string; StartedAtMs}` (never named `SubagentCall`: it
would clash with the TS `SubagentCall` in `agentsviewmodel.ts`), and `Counts bool` (`counts,omitempty`) on
`CommandGetSubagentsData`. Run `task generate`; commit what it writes (expected: `gotypes.d.ts` only; never hand-edit
it). TS: `SubagentState` gains `"stopped"`; `SubagentVM` gains `agentType?`, `description?`, `endedAtMs?`, `toolCount?`,
`currentCall?: AgentActionEntry`. `visibleSubagents` leaves out `stopped` as it does `done`. Add
`SUBAGENT_STATE_COLOR` (call 2) and use it in place of the three `SUB_COLOR` maps; `chatlocalcards.tsx` `SUB_STATE`
gains `stopped: { text: "stopped", dot: <a muted token class> }`. Colors from `@theme` tokens only.

Acceptance: `node scripts/verify.mjs ./pkg/wshrpc/...` passes (it carries the Windows CGO/zig setup); `npx vitest run frontend/app/view/agents/session-models/sessionviewmodel.test.ts -t visibleSubagents`
passes with a new case (a stopped child has no tree row); `task check:ts` clean. Scenario step 8 of
`agent-subagents-transcript` (stopped reads muted in the rail, no tree row) shows this state.

### Task 2: Go reader: incremental subagent facts with eviction, and its RAM measure
**Depends on:** Task 1 (fills the SubagentFileInfo fields and the Counts flag it adds)
**Model:** sonnet
**Files:** `pkg/wshrpc/wshserver/subagentfacts.go`, `pkg/wshrpc/wshserver/subagentfacts_test.go`, `pkg/wshrpc/wshserver/transcript.go`, `pkg/wshrpc/wshserver/transcript_test.go`, `pkg/wshrpc/wshserver/subagentends.go`, `pkg/wshrpc/wshserver/wshserver_agents.go`, `pkg/wshrpc/wshserver/wshserver_agentsleep.go`, `docs/open-issues.md`

Build the spec's "Reader: lifetime and memory" section as written: one record fold with two starting points (tail entry
for every child, size+mtime cached so an unchanged child costs a stat; counted entry from byte 0 then appends only,
rescan on shrink), non-user/assistant lines skipped on their top-level `type` and a line whose first 64 KB chunk names
another type discarded to its newline unjoined; meta from `agent-<id>.meta.json` (`toolUseId`, `agentType`,
`description`, background from its request shape or field, `finished` sets Done, `stoppedByUser` sets Stopped and
Done); the interrupt marker sets Stopped and Done; `CurrentCall` is the latest open non-handback call while not Done,
its input trimmed to the spec's key list at 300 runes; `ToolCount` excludes `SubagentHandback` and is nil without
counts. `listSubagents(parentPath, counts)` (call 3) folds through it and keeps main's handback rule, model, and the
`EndStatus` join through `parentSubagentEnds`. The sweep (once a minute at most, injected clock): prune entries of
files gone from a listed dir, drop entries untouched 30 min, demote counted entries not asked for counts in 10 min;
`parentEndsCache` gets the same 30 min sweep. `GetSubagentsCommand` passes `data.Counts`; `runningWork` passes false and
still lists only children that are not Done. Remove what the fold replaces (`subagentTail`, and `lastRecordTerminal`
if nothing else uses it), moving its existing test cases onto the fold rather than deleting them.

Acceptance: `go test ./pkg/wshrpc/wshserver -run 'Subagent|RunningWork'` passes (on Windows with
`CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"`), keeping the existing `TestSubagentDoneSignal*`,
`TestSubagentEndedByParentNotification`, `TestSubagentModel` and `TestSleepReportsARunningSubagent` green on the fold
(they are the spec's "existing lastRecordTerminal cases"), and covering every bullet of the spec's Tests > Go list (fold cases, tail agreement, 0 bytes on a repeat counted
listing via a bytes-read counter, append reads only new bytes, shrink rescans, delete prunes, both evictions under the
injected clock, a 10 MB blob line skipped unjoined, ToolCount nil without counts, runningWork). Then run
`ARC_SUBAGENT_MEASURE=1 go test ./pkg/wshrpc/wshserver -run '^TestMeasureSubagentFacts$' -v` (pattern of
`pkg/agentsessions/digeststore_test.go:560`, both passes plus the synthetic 60 MB child) and write its numbers as one
row in `docs/open-issues.md` §5 RAM watch (layer: arcterm (wavesrv)), flagged for the person if retained heap across all
parents exceeds 20 MB. If `~/.claude/projects` has no subagent dirs, write the synthetic line alone and say so in the row.

### Task 3: Data path: correlation, store, 2 s watched poll, openSubagent
**Depends on:** Task 1
**Model:** sonnet
**Files:** `frontend/app/view/agents/subagentcorrelate.ts`, `frontend/app/view/agents/subagentcorrelate.test.ts`, `frontend/app/view/agents/transcriptprojection.ts`, `frontend/app/view/agents/transcriptprojection.test.ts`, `pkg/remotemode/web/static/projectors.js`, `frontend/app/view/agents/subagentsstore.ts`, `frontend/app/view/agents/subagentsstore.test.ts`, `frontend/app/view/agents/subagenttracking.ts`, `frontend/app/view/agents/subagenttracking.test.ts`, `frontend/app/view/agents/subagentrefresh.ts`, `frontend/app/view/agents/subagentrefresh.test.ts`, `frontend/app/view/agents/cockpitshell.tsx`, `frontend/app/view/agents/agentdetailsrail.tsx`, `frontend/app/view/agents/agenttree.tsx`, `frontend/app/view/agents/chatbgline.tsx`, `frontend/app/view/agents/chatlocalcards.tsx`, `frontend/app/view/agents/chatverdictcard.tsx`

Correlation (spec "Correlation"): `correlateSubagents(spawns, files, opts?: { parentEnded?: boolean })`; meta
`tooluseid` join first, a claimed spawn leaves the prompt pool, prompt match stays the fallback; the spec's precedence
table exactly, with call 4 (`SubagentSpawn.stopped`, set in `endBackgroundSpawns` for killed/stopped) giving `stopped`;
`async` from the spawn or meta `background`; `type = spawn.subagentType || f.agenttype || prompt label`;
`agentType = spawn.subagentType || f.agenttype`; `description`, `endedAtMs`, `toolCount` copied; `currentCall` is the
file's live call run through `projectTranscript` as one synthetic assistant `tool_use` record. Changing
`transcriptprojection.ts` changes the phone bundle: run `task sync:remoteweb` and commit `projectors.js`.
Store (spec "Store", calls 5 and 6b): `openSubagent(parentId, sub: SubagentVM)` sets `focusSubagentAtom` and replaces
the five inline focus objects (`agentdetailsrail.tsx`, `agenttree.tsx`, `chatbgline.tsx`, `chatlocalcards.tsx`,
`chatverdictcard.tsx`); `setSubagentReadOpts` and the per-parent opts map (call 5), read by every refresh and poll;
`refreshSubagents` keeps the last full read's spawns per parent (dropped in `dropSubagents`, with the opts);
`pollListing(id, path)` re-reads the listing alone (counts per the opts, 30 s RPC timeout when counting) and correlates
it against them; it is seq-guarded with the full refresh so a stale result never lands. In `subagentrefresh.ts`:
`countedParentIds(focusId, focusSub, agents)` and `watchedParentIds(focusId, focusSub, agents, subs)` (counted and with
a working child). `useSubagentTracking(agents, focusId)` sets each agent's opts, refreshes a parent once when it becomes
counted, runs `pollListing` every `LIVE_LISTING_POLL_MS = 2000` for watched parents, re-armed only after a read that is
still current (no overlapping reads), and keeps the 15 s refresh for everyone else; `cockpitshell.tsx` passes
`focusId`. The rail's subagent rows
gain `data-rail-subagent` and `data-subagent-state` (call 9). Errors: a failed read keeps today's behaviour (the list
clears and the next read starts afresh); do not add a silent catch.

Acceptance: `npx vitest run frontend/app/view/agents/subagentcorrelate.test.ts frontend/app/view/agents/subagentsstore.test.ts frontend/app/view/agents/subagentrefresh.test.ts frontend/app/view/agents/subagenttracking.test.ts frontend/app/view/agents/transcriptprojection.test.ts pkg/remotemode/web/projectors.test.js`
passes, with the spec's TS cases for `subagentcorrelate` (meta join beats prompt, claimed spawn not re-matched,
precedence row by row incl. `parentEnded` and EndStatus killed, in-window killed notice gives stopped, meta background
sets async, agentType), `countedParentIds` and `watchedParentIds`, and a `subagentsstore.test.ts` case that a bare
`refreshSubagents(id, path)` and a `scheduleSubagents` read use the opts set for that parent (counts asked, a parent
that ended gives stopped, not working) and that `dropSubagents` clears them. Scenario `agent-subagents-transcript` step 1 (rail lists all six with
states, audit typed general-purpose) and step 6 (a finished child reads done within 6 s) show this;
`agent-subagents-background` must still pass unchanged.

### Task 4: subagentline.ts: the pure words of a subagent's live line and facts
**Depends on:** Task 1 (reads the SubagentVM fields and the stopped state it adds)
**Model:** sonnet
**Files:** `frontend/app/view/agents/subagentline.ts`, `frontend/app/view/agents/subagentline.test.ts`

One pure module (folds Kael's `subagentmodel.ts` and `subagentviewmodel.ts`; no React, jotai or store imports):
`subagentOutcomeWord(state)` (working is "running"; success and done read "done"; failure "failed"; stopped
"stopped"), `subagentElapsed(sub, now)` (elapsed from `startedAtMs` while working, duration to `endedAtMs ??
lastWriteMs` once ended, via `fmtDuration`), `subagentCallWords(sub)` (the `currentCall` as `stepOf(call, true)` words
it, e.g. "Searching parseplan"; null with no call), and `subagentFacts(sub, now)` ("outcome · elapsed · N tools", the
count only when `toolCount` is set). The `↳` line text is `subagentLineText(sub, now)`: the call words while working,
else the outcome word, then elapsed, then "N tools".

Acceptance: `npx vitest run frontend/app/view/agents/subagentline.test.ts` passes covering the spec's subagentline
cases (outcome word, elapsed while running and duration once ended, live-call words through `stepOf`, facts with and
without a count).

### Task 5: Chat: the linked Agent step's live line and Open, Open on a finish notice
**Depends on:** Task 3, Task 4 (uses subagentLineText and the facts words)
**Model:** sonnet
**Files:** `frontend/app/view/agents/chatsteps.ts`, `frontend/app/view/agents/chatsteps.test.ts`, `frontend/app/view/agents/chatstepsview.tsx`, `frontend/app/view/agents/chatconversation.tsx`, `frontend/app/view/agents/narrationtimeline.tsx`, `pkg/remotemode/web/static/projectors.js`, `CHANGELOG.md`

`stepOf(action, live, link?)` (call 6): a link supplies the head from `agentType` when the input has no
`subagent_type`; `running` is `link.state === "working"` when linked (no spinner outlives its child); no link gives
exactly today's output. `ChatConversation` passes its agent's id to `ChatSteps`, which reads `subagentsByIdAtom` once
and maps by `toolUseId`; `StepRow` of a linked step adds the muted second line `↳ <subagentLineText>` (`data-subagent-line`;
a change of call cross-fades with `element/crossfade.tsx`'s `CrossFade`, `swapKey` per call 11) and an Open button before the chevron
(`data-subagent-open`) that calls `openSubagent`; the row carries `data-chat-step-subagent`. `TaskNotificationRow`
takes an optional `onOpen` (button `data-subagent-open`, root `data-task-notification`); Chat passes it when the
notice's `toolUseId` links a child. Do not port `LayoutOpts.runningSubagents` (spec: skipped). Run `task sync:remoteweb`
and commit `projectors.js`. Add one `Changed` line to `CHANGELOG.md`'s top section ("A subagent's step in Chat shows
what it is doing now and opens it").

Acceptance: `npx vitest run frontend/app/view/agents/chatsteps.test.ts pkg/remotemode/web/projectors.test.js` passes
with the spec's chatsteps cases (link supplies the type, a non-working link stops the spinner, no link is unchanged).
Scenario `agent-subagents-transcript` steps 2 (running Explore step: head, spinner, `↳` Grep line, 9 tools, Open;
finished Explore: "done · … · 14 tools", no spinner), 2b (the `↳` line cross-fades to the next call, call 11), 3 (audit and research headed general-purpose, research's
WebFetch line, guide notice has Open), 6 (step spinner gone, line reads done) and 8 (stopped step line) show it.

### Task 6: ChatBgLine's live call and the interior header facts
**Depends on:** Task 3, Task 4 (uses subagentCallWords, subagentFacts, subagentElapsed)
**Model:** sonnet
**Files:** `frontend/app/view/agents/chatbgtasks.ts`, `frontend/app/view/agents/chatbgtasks.test.ts`, `frontend/app/view/agents/chatbgline.tsx`, `frontend/app/view/agents/subagentinterior.tsx`, `frontend/app/view/agents/agentsurface.tsx`, `frontend/app/view/agents/sticktobottom.tsx`, `frontend/app/view/agents/scrollshow.ts`, `frontend/app/view/agents/scrollshow.test.ts`

ChatBgLine: a running background subagent's `sub` reads its live call and elapsed ("Fetching apple.com · 1m 4s"),
falling back to today's `subagentSubline` ("subagent · haiku") with no call; mark the second line `data-chat-bg-sub`
(collapsed line and open rows). Kael's working-parent chip is not ported. Interior header (spec "Subagent interior
header"): keeps "◂ parent › type", adds a state dot from `SUBAGENT_STATE_COLOR` (`data-subagent-header-state`), the
description muted and truncating first (`data-subagent-desc`), right-aligned facts from `subagentFacts` against the
`nowAtom` `agentsurface.tsx` passes in (`data-subagent-facts`); bar `data-subagent-header`. No new view, no composer,
no new keys; Esc back stays `subagent:back`. Chat's scroll position across the interior: call 10, in
`sticktobottom.tsx` and the pure `scrollshow.ts`; `chatconversation.tsx` is not touched.

Acceptance: `npx vitest run frontend/app/view/agents/chatbgtasks.test.ts frontend/app/view/agents/scrollshow.test.ts`
passes: a subagent row with a live call and one without; `scrollTopOnShow` restores on 0 → height when not stuck,
returns null when stuck, when already shown, and when hidden. Scenario `agent-subagents-transcript` steps 4 (collapsed line names the newest running background
child with its call and "and 1 more"; open rows each give call and elapsed), 5 (interior header: Explore, its
description, "running · … · 9 tools", no composer), 6 (header reads done) and 7 (Esc back, `scrollTop` within 2 px)
show it; `chat-bg-tasks` must still pass unchanged.

### Task 7: CDP fixture and the agent-subagents-transcript scenario
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/agent-page-fixtures.mjs`, `scripts/cdp/agent-page-fixtures.test.mjs`, `scripts/cdp/transcript-subagents-fixture.mjs`, `scripts/cdp/scenarios-agent-subagents-transcript.mjs`, `scripts/cdp/scenarios.mjs`

Port Kael's `scripts/cdp/transcript-subagents-fixture.mjs` (`git show kael/main:scripts/cdp/transcript-subagents-fixture.mjs`)
onto main's `agent-page-fixtures.mjs` helpers, adding `writeSubagentMeta(dir, name, agentId, meta)` there: the parent
"fix-plan-parse" with the spec's five children plus the sixth stopped child (interrupt marker, meta `stoppedByUser`),
fixed times off `now`, a call that moves the running Explore to its next tool (a Read after its Grep, for step 2b), and a
call that finishes it. Write
`scenarios-agent-subagents-transcript.mjs` (name `agent-subagents-transcript`, registered in `scenarios.mjs`) with the
spec's eight steps plus step 2b (call 11: move the Explore to its next call, sample `[data-subagent-line]
[data-crossfade]` every animation frame for up to 6 s, pass on two copies at once with the leaving one's opacity
strictly between 0 and 1 and a settled copy naming the Read), each a screenshot and a pass/fail line, reading only the DOM hooks of call 9 and existing ones
(`data-chat-step-running`, `data-chat-bg-*`, `data-agent-chat`); step 6 waits up to 6 s. Model the arrange/teardown
on `scenarios-agent-subagents.mjs` (temp dir, best-effort teardown). A run agent runs no CDP: the Final runs it.

Acceptance: `npx vitest run scripts/cdp/agent-page-fixtures.test.mjs scripts/cdp/final-verify.test.mjs` passes, with
a case for `writeSubagentMeta`, and `SCENARIOS` (`scripts/cdp/scenarios.mjs`) holds `agent-subagents-transcript`; the
Final runs its steps 1 to 8.
