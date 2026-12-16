# A compact cockpit, second pass: the 5h quota stays, the footer and the search go

**Spec:** `docs/superpowers/specs/2026-12-16-compact-cockpit-2-design.md` (read its "Builder decisions" section: every task follows it)
**Verify:** `node scripts/verify.mjs`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs app-bar-narrow capacity-warn surface-smoke peek-ctrl-click brief-layout diff-commit-tab jarvis-pet pet-stay jarvis-hide jarvis-modes float-ledge-tabs terminal-theme christmas-theme canvas-swap brainstorm-hints worker-capacity consumers-popover consumers-close-picked agent-sleep machine-servers jobqueue-chip jobqueue-measured jobqueue-usual tools-app whats-new chat-redesign bug-report-box remote-switch cockpit-office cockpit-office-controls overlays-frost-agents overlays-frost-jarvis`

Goal: one app bar at every width (each provider's 5h figure always shown, one warning chip for everything else, no
search button), no hints footer on any surface, and the footer's servers, version and shortcuts reached from the
palette. Frontend only.

Width: Tasks 1, 2, 5 and 7 start at once; Tasks 3, 4 and 6 follow Task 2 (Task 4 also Task 1); Tasks 8 and 9 (the
CDP scenarios) follow 3, 4, 5 and 6 and run beside each other.

Rules for every task:

- An agent an Arc run started runs no CDP. A task whose acceptance names a scenario step does not run it: Task 8 or 9
  writes the step and the Final runs it. Run the focused vitest files named and `task check:ts`.
- Lint and format only the paths you touched (`npx eslint <paths>`, `npx prettier --check <paths>`); never `--write`
  anything under `scripts/`.
- Before deleting a file or an export, grep every import of it, `import type` and re-exports included.
- Colors from the `@theme` tokens only; keep comments in the house style (why, not what), rewritten where they now lie.

## Contracts (the tasks rely on these exactly)

**`frontend/app/cockpit/compactalert.ts` (Task 1 writes, Task 4 reads):**

```ts
export interface AlertInput {
    usage: readonly UsageReading[]; // unchanged
    cap: WorkerCapacity | null;
    arc: ResMonSnapshotData | null;
    jobs: JobQueueData | null;
    remote: RemoteStatusData | null; // new
    serversNoOwner: number; // new: the Servers reading's noOwnerCount, 0 while unread
    now: number;
}
export type AlertOpen = "jobs" | "servers" | "remote" | ConsumersSort;
export interface CompactAlert {
    kind: "ram" | "remote" | "jobs" | "usage" | "held" | "busy" | "servers";
    // name, value, provider, tone, open, tip: as today
}
```

**`frontend/app/view/agents/machineserversstore.ts` (Task 2 adds, Task 3 reads):**
`export const machineServersOpenerAtom: PrimitiveAtom<Element | null>`.

**`frontend/app/view/agents/usemachineservers.ts` (Task 2 writes, Tasks 3 and 4 read):**
`export function useMachineServersView(model: AgentsViewModel): MachineServersView | null` (the type
`buildMachineServers` returns), null exactly while `reading.servers == null`; after a failed poll it builds from the
last rows (spec Builder decision 5).

**`frontend/app/view/agents/machineserversopen.ts` (Task 2 writes, Tasks 4 and 6 read):**
`export function openMachineServers(opener: Element | null = null): void` (opens, or keeps open and moves to
`opener`) and `export function toggleMachineServers(opener: Element | null = null): void` (closes when open, else
opens). Both close the Consumers panel and the Jobs popover and set `machineServersOpenerAtom`. A separate file because
`consumersstore.ts` and `jobqueuestore.ts` import `machineserversstore.ts`: these there would make an import cycle.

## Task 1: The warning chip's rules
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/cockpit/compactalert.ts`, `frontend/app/cockpit/compactalert.test.ts`

Rewrite `compactAlert` to the contract above and spec section 3 with Builder decision 1: the seven kinds in the order
low RAM, remote down, job warning, non-Claude weekly above 85%, queue held or paused, Arc busy, servers with no owner;
the chip shows the heaviest, the tooltip heading names what a click on that one opens, then one line per warning that
holds. Rewrite the file's header comment (the chip now shows at every width).

Acceptance, in `compactalert.test.ts` (`npx vitest run frontend/app/cockpit/compactalert.test.ts`):
- each kind raises on its trigger with its value, tone and `open` (RAM `ram`, remote `remote`, jobs and held `jobs`,
  usage `tokens`, busy `ram`, servers `servers`);
- a Claude weekly window at 92% gives null, a Claude or Codex 5h window at 95% gives null, a Codex weekly window at 92%
  gives `usage` with provider `codex`, name `wk`, value `92%`; the highest of several non-Claude weekly windows shows;
- remote off, starting and on give null; a held queue gives `held` ("Jobs held · 1 queued") and no `jobs`; a paused
  queue gives `held` ("Jobs paused 42m"); a pause while a Protect job runs gives null; servers 1 and 2 read
  "1 server no owner" and "2 servers no owner", 0 gives null;
- one test walks the full order by removing the top warning each step; one test checks the tooltip lines of all seven
  at once, in order, and the headings for servers and remote;
- the existing CPU-alone, amber-usage and Arc-busy-not-ready cases still give null.

## Task 2: Servers openers and view hook
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/machineserversstore.ts`, `frontend/app/view/agents/machineserversopen.ts`, `frontend/app/view/agents/machineserversopen.test.ts`, `frontend/app/view/agents/usemachineservers.ts`

Builder decisions 3 and 5, to the contracts above: the opener atom in `machineserversstore.ts`, the two openers in
`machineserversopen.ts`, the hook in `usemachineservers.ts` (it reads the same atoms `MachineServersPanel` reads and
calls `buildMachineServers` the same way). Nothing renders them yet; Tasks 3, 4 and 6 do. Do not touch
`machineserverschip.tsx` (Task 5 deletes it).

Acceptance, in `machineserversopen.test.ts` (`npx vitest run frontend/app/view/agents/machineserversopen.test.ts`), on
the global store: `openMachineServers(el)` opens the popover, sets the opener to `el` and closes an open Consumers
panel and Jobs popover; called again with another element it stays open and moves the opener; `toggleMachineServers`
closes an open popover and opens a closed one; with no argument the opener is null. `task check:ts` passes.

## Task 3: The Servers popover hangs from its opener
**Depends on:** Task 2 (uses machineServersOpenerAtom and useMachineServersView)
**Model:** sonnet
**Files:** `frontend/app/view/agents/machineserverspanel.tsx`, `frontend/app/view/agents/consumerspanel.tsx`, `frontend/app/view/agents/consumers.ts`

Builder decisions 3 and 4. `MachineServersPanel` builds its view with `useMachineServersView` and places itself with
`usePanelPlacement(open, opener)` (right, top or bottom and origin, as `ConsumersPanel` does) instead of its fixed
`bottom-[42px] right-4`; its close clears the opener. `usePanelPlacement` reads `[data-app-bar-end]` when its opener is
null. Reword the comments that place these panels at the footer (`consumers.ts` `panelPlacement`: the null case is now
Float's corner).

Acceptance: `task check:ts` passes; `npx vitest run frontend/app/view/agents/consumers.test.ts
frontend/app/view/agents/machineservers.test.ts` passes. Shown by `app-bar-narrow`'s steps "palette Servers opens the
Servers popover hanging from the app bar's right end", "Servers opened from code with no opener (the app's own
`openMachineServers()`) hangs under the app bar's right end" and "a servers warning click opens the Servers popover
under the chip" (Task 8 writes them), and by `machine-servers` (Task 8 reroutes its opener).

## Task 4: One app bar at every width
**Depends on:** Task 1 (uses the new AlertInput and kinds), Task 2 (uses toggleMachineServers and useMachineServersView)
**Model:** sonnet
**Files:** `frontend/app/cockpit/app-bar.tsx`, `frontend/app/view/agents/usagemeters.tsx`, `frontend/app/cockpit/compactalertchip.tsx`, `frontend/app/cockpit/jobqueuechip.tsx`, `frontend/app/view/agents/christmaslights.tsx`, `frontend/app/view/agents/workercapacitychip.tsx`, `frontend/app/cockpit/trayformat.ts`

Spec sections 1, 4 and 5 with Builder decisions 2 and 11.
- `app-bar.tsx`: drop the search button, `WIDE_ONLY`, `NARROW_ONLY`, `HINT_FIT`, the New button's `ShortcutHint` and
  the Jobs chip; the middle is a bare `flex-1` drag region. `HeaderUsage` then `CompactAlertChip`, neither with a
  `className`. Rewrite the comments that describe the two-step give-way and `appBarOpener`'s "wide window".
- `usagemeters.tsx`: `HeaderUsage` becomes the compact 5h meter of decision 2; drop what only the old meters used
  (`UsageMeters`, `LEVEL_BAR`, the `Meter` import) if nothing else does; `FloatUsage` is unchanged. Rewrite the header
  comment.
- `compactalertchip.tsx`: feed `remote` (`remoteStatusAtom`) and `serversNoOwner`
  (`useMachineServersView(model)?.noOwnerCount ?? 0`); a click opens per `open`: `jobs` the Jobs popover, `servers`
  `toggleMachineServers`, `remote` Settings > Remote (`pendingSettingsSectionAtom` = "remote", then
  `landOn(model.surfaceAtom, "settings")`, as `RemoteReadout` does), else `toggleConsumers`. No `className` prop.
- `jobqueuechip.tsx`: drop the `className` prop and its comment (Float's compact chip stays).
- `christmaslights.tsx`: with no search box, check the swags still start after `[data-xmas-start]` and hang between
  the right group's boxes; fix the comment (and the code only if it relied on a `[data-xmas-post]`).
- `workercapacitychip.tsx`: its comment names the app bar's usage button; it now draws on Float's ledge only.
- `trayformat.ts`: its comment cites `usagemeters.tsx`'s `LEVEL_BAR` / `LEVEL_TXT`; point it at what is left.

Acceptance: `task check:ts` passes; `npx vitest run frontend/app/cockpit/compactalert.test.ts` passes. Shown by these
`app-bar-narrow` steps (Task 8 writes them): "at 1240px and 1600px at rest: no search button, no Jobs chip, no RAM
chip, no warning chip; the 5h meter shows each provider's logo, 5h and a percent, no bar"; "stubbed low RAM: the
chip shows 0.4 GB free at both widths and a click opens Consumers by RAM"; "stubbed Codex weekly 92%: the chip shows
the Codex logo and wk 92%, a click opens Consumers by tokens; a stubbed Claude weekly 92% shows no chip"; "stubbed held
queue: Jobs held, a click opens the Jobs popover"; "stubbed remote down: Remote down, a click lands on Settings >
Remote"; "stubbed servers with no owner: 1 server no owner, a click opens the Servers popover"; and by
`christmas-theme` / `terminal-theme` (the lights' posts).

## Task 5: The footer goes
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/cockpit/cockpit-root.tsx`, `frontend/app/cockpit/hints-footer.tsx`, `frontend/app/cockpit/footerstatus.tsx`, `frontend/app/cockpit/footer-visible.ts`, `frontend/app/cockpit/footer-visible.test.ts`, `frontend/app/cockpit/footerhints.ts`, `frontend/app/cockpit/footerhints.test.ts`, `frontend/app/cockpit/versiontag.tsx`, `frontend/app/cockpit/remotereadout.tsx`, `frontend/app/view/agents/machineserverschip.tsx`, `frontend/app/cockpit/bugreportbox.tsx`, `frontend/app/cockpit/bugreportboxmodel.ts`, `frontend/app/cockpit/bugreportboxmodel.test.ts`
**Files:** `frontend/app/store/keybindings/whenstate.ts`, `frontend/app/store/keybindings/whenstate.test.ts`, `frontend/app/store/keybindings/store.test.ts`, `frontend/app/store/keybindings/bindings.ts`, `frontend/app/view/agents/cockpithelp.tsx`, `frontend/app/view/agents/officebar.tsx`, `frontend/app/view/agents/cockpitsurface.tsx`, `frontend/app/view/agents/brainstormstore.ts`, `frontend/app/view/agents/chatfocusreadstore.ts`, `frontend/app/view/agents/linecommentstore.ts`, `frontend/app/view/jarvis/initiativesheetstore.ts`, `frontend/app/view/agents/brainstormreview.tsx`, `frontend/app/view/jarvis/petledge.ts`, `frontend/app/view/jarvis/petledge.test.ts`, `frontend/app/view/jarvis/petfall.test.ts`

Spec sections 6 and 8 with Builder decisions 9, 10, 13 and 14.
- `cockpit-root.tsx`: no `HintsFooter`; Float keeps `FloatLedge`. Reword the comments that open panels from "the
  footer's" chips.
- Delete `hints-footer.tsx`, `footerstatus.tsx`, `footer-visible.ts` and `footerhints.ts` with their tests,
  `versiontag.tsx`, `machineserverschip.tsx`, and `RemoteReadout` (keep `RemoteStatusPoller` in `remotereadout.tsx`,
  with its comment fixed).
- Delete `whenstate.ts` and `whenstate.test.ts`, and from `store.test.ts` the two PREDICATE_ATOMS checks ("PREDICATE_ATOMS
  completeness" and "every atom the new predicates read is one whenstate.ts watches") and their import. Reword the
  comments that cite `whenstate.ts` or `footer-visible.ts` in `bindings.ts`, `brainstormstore.ts`,
  `chatfocusreadstore.ts`, `linecommentstore.ts`, `initiativesheetstore.ts` and `brainstormreview.tsx` so they say why
  the `when()` reads what it does without naming a deleted file. Keep `ctrlheld.ts`, `digithints.ts` and
  `activeLeaderAtom`.
- Replace `cockpithelp.tsx` with `officebar.tsx`: `OfficeBar`, drawn by `cockpitsurface.tsx` only while the view is
  Office, holding `OfficeFooterLine` in a bar with `data-office-bar` and `data-pet-ledge` (no hints, no status). Cards
  draws nothing at the surface's bottom. Rename `OfficeFooter`/`OfficeFooterLine` to `OfficeBarProps`/`OfficeLine` only
  if nothing else imports them by name.
- `bugreportbox.tsx` (decision 13): replace `visibleButtonRight` with the right edge of `[data-app-bar-end]`, fed to
  `anchorRight`; the box's top sits under the app bar (its bottom plus a small gap) instead of `bottom-9`; with no app
  bar it keeps `FALLBACK_RIGHT` and `bottom-9`. Rewrite its header (the chord and the palette open it) and
  `anchorRight`'s doc comment and test names in `bugreportboxmodel.ts` / `.test.ts` (an anchor's right edge, not a
  button's); the numbers stay.
- `petledge.ts`, `petledge.test.ts` (near 46), `petfall.test.ts` (near 38): their comments and fixture notes name the
  footer and the HintsBar; Sprout stands on the window's bottom unless the Office bar or Float's ledge shows. Reword
  only; the geometry the tests check does not change. The hologram's 40px stays (decision 14).

Acceptance: `task check:ts` passes; a grep for `hints-footer`, `footerstatus`, `footer-visible`, `footerhints`,
`whenstate`, `versiontag`, `machineserverschip`, `RemoteReadout`, `HintsBar`, `cockpithelp` and
`data-bug-report-button` under `frontend/` finds nothing; `npx vitest run frontend/app/store/keybindings
frontend/app/view/jarvis/petledge.test.ts frontend/app/view/jarvis/petfall.test.ts
frontend/app/cockpit/bugreportboxmodel.test.ts frontend/app/cockpit/bugreportbinding.test.ts` passes. Shown by
`surface-smoke`'s step "no [data-hints-footer] and no [data-cockpit-hints] on any surface; Ctrl+G then a key still goes
where it went", `jarvis-pet`'s ledge step "Sprout stands on the window's bottom edge on Agent and on Cockpit (Cards)",
`cockpit-office-controls`'s step "the Office bar shows m menu and the newest event, with no hints", and
`bug-report-box`'s step "Ctrl+Alt+R opens the box under the app bar's right end" (Tasks 8 and 9 write them).

## Task 6: Servers and About arcterm in the palette
**Depends on:** Task 2 (uses openMachineServers)
**Model:** sonnet
**Files:** `frontend/app/cockpit/palette-commands.ts`, `frontend/app/cockpit/palette-commands.test.ts`, `frontend/app/cockpit/command-palette.tsx`

Spec section 7 with Builder decisions 7 and 8. `CommandItem` gains `meta?: string`; the palette passes it to the row
(a drill's meta still wins). `ExtraDeps` gains `openServers: () => void`, `version: string | null` and
`openAbout: () => void`; `buildExtraItems` adds `cmd:servers` "Servers" (Global) and `cmd:about` "About arcterm"
(Help, meta `v<version>`, none while null). `command-palette.tsx` wires `openServers` to
`openMachineServers(appBarOpener('[data-app-alert="servers"]'))`, `version` from `versionInfoAtom` (null for
`UNKNOWN_VERSION`) and `openAbout` to `openWhatsNew`. Reword the `openUsage`/`openJobs` comment: their chips are no
longer on the bar at any width. Keyboard shortcuts and "Báo lỗi arcterm" are already rows; leave them.

Acceptance, in `palette-commands.test.ts` (`npx vitest run frontend/app/cockpit/palette-commands.test.ts`): the
Servers row runs `openServers` and carries no chord; the About row's meta is `v1.18.36` for that version and absent
for null, and it runs `openAbout`; the existing chordless-rows test lists the two new keys. Shown by `app-bar-narrow`'s
steps "palette Servers opens the Servers popover hanging from the app bar's right end" and "palette About arcterm shows
v<version> and opens What's new", and by `whats-new` (Task 8 reroutes its version-tag click to this row).

## Task 7: Docs, changelog and hand-checks
**Depends on:** none
**Model:** sonnet
**Files:** `CHANGELOG.md`, `DESIGN.md`, `docs/keyboard-shortcuts.md`, `docs/remote-phone.md`, `docs/guide/cockpit.md`, `docs/guide/agent.md`, `docs/guide/brainstorm.md`, `docs/guide/jarvis.md`, `docs/guide/orchestrator.md`, `docs/guide/README.md`, `docs/guide/settings.md`, `docs/guide/usage.md`, `docs/reference/architecture.md`, `docs/agents/brainstorm.md`, `docs/hand-checks.md`

Write from the spec and its Builder decisions; the code lands in other tasks. One `Changed` line under `## Unreleased`
in `CHANGELOG.md`, for the user, e.g. the spec's. In each listed doc, fix what describes the footer, the Cockpit's
HintsBar, the search button, the footer's Servers chip, bug button, `?` button or version tag, the Remote pill, the RAM
and Jobs chips in the app bar, or the 1536px narrow bar: say where each now is (the palette rows, the warning chip,
Settings > Remote, Ctrl+P for goals). Leave a mention that is about something else (a review footer, a dialog's
footer). The guide is in Vietnamese: keep each page's language. Known spots: `DESIGN.md` near 380 (the app bar's
"center search"), `docs/remote-phone.md` near 66 (the Remote chip "in the footer"), `docs/guide/orchestrator.md` near
102 (the RAM chip left of the quota meters) and 186 (the "Search, or type a goal…" box: a goal is typed in the palette
Ctrl+P opens). `docs/guide/cockpit.md`'s overview image shows the old HintsBar: reword its caption and diagram row, and
leave the image. `docs/reference/architecture.md`: drop `hints-footer` from the cockpit list, fix the Servers line.
`docs/agents/brainstorm.md`: drop `whenstate.ts` from its table. `docs/hand-checks.md`: one `- [ ] (arcterm) …` line:
the warning chip folds in and out on the spring at 1240px and 1600px with New and Sidecar sliding aside, and the
window's bottom edge reads cleanly on every surface with no footer.

Acceptance: `grep -rniE "hints ?footer|HintsBar|footerstatus|whenstate|Search, or type|center search" DESIGN.md docs/guide docs/keyboard-shortcuts.md docs/remote-phone.md docs/reference/architecture.md docs/agents/brainstorm.md`
finds nothing that still describes the removed UI; `npx vitest run frontend/app/cockpit/whatsnew.test.ts` passes
(the changelog markup).

## Task 8: CDP scenarios in scenarios.mjs
**Depends on:** Task 3 (asserts the Servers popover's placement), Task 4 (asserts the bar and chip it ships), Task 5 (asserts the footer gone and the Office bar), Task 6 (runs the Servers and About rows)
**Model:** sonnet
**Files:** `scripts/cdp/scenarios.mjs`

Builder decision 12. Do not run CDP (see the rules above); `node --check scripts/cdp/scenarios.mjs` must pass.
- `app-bar-narrow`: the steps Tasks 3, 4 and 6 name, worded as there, at 1240px and 1600px where they say so. Stub each
  warning through the app's own stores, as the scenario already stubs low RAM (worker capacity, `jobQueueAtom`,
  `remoteStatusAtom`, `machineServersReadingAtom`, the saved rate limits for a Codex and a Claude weekly window), and
  restore each in teardown. Keep its shots; add one per new chip kind.
- `surface-smoke` (the leader check near line 397), `jarvis-pet` (the ledge steps near 9235 and 9749, and the HintsBar
  fixture notes near 9172 and 10423), `pet-stay` (near 10595), `peek-ctrl-click` (the footer's lit peek chip near 3512:
  keep the row's underline and cursor checks, drop the chip), `brief-layout` (near 1487), `diff-commit-tab` (near 8728
  and 8907), `jarvis-hide`, `jarvis-modes`, `float-ledge-tabs` (Float's ledge stays: check only what assumed a footer
  beside it).
- `canvas-swap` (near 34652) and `brainstorm-hints` (`BH_FOOTER`, near 37480 and 37543) read `[data-footer-chips]`:
  check the same key's effect another way, or drop that check.
- The app bar's RAM chip is gone (`[data-worker-capacity]` draws only on Float's ledge now): `worker-capacity`,
  `capacity-warn` (and its notes near 45373), `consumers-popover`, `consumers-close-picked`, `agent-sleep`,
  `machine-servers` (near 58318) open Consumers by the palette's Usage & RAM row, or read the chip on Float.
- `jobqueue-chip` and `jobqueue-measured` click the app bar's Jobs chip: open the popover by the palette's Jobs row;
  the held and paused chip states now show as the warning chip's `held` kind.
- `machine-servers` (`MS_CHIP` near 57931) and `tools-app` (near 68387): open the Servers popover by the palette's
  Servers row; its count and "no owner" now show in the popover and in the warning chip.
- `whats-new` and `christmas-theme` click `[data-app-version]`: use the About arcterm row.
- `terminal-theme` (near 13449): the lights' posts no longer include the search.
Then grep `scenarios.mjs` for any other read of `data-hints-footer`, `data-cockpit-hints`, `data-footer-chips`,
`data-app-version`, `data-machine-servers-chip`, `data-remote-pill`, `data-bug-report-button`, `data-xmas-post`,
`data-usage-meters`, `data-usage-bar`, `data-machine-cpu`, `HintsBar` or "footer" and fix it.

Acceptance: `node --check scripts/cdp/scenarios.mjs` passes; every scenario above still reads only elements the
merged app draws (grep each selector it queries in `frontend/`); the Final runs them.

## Task 9: CDP scenarios in the other files
**Depends on:** Task 3 (asserts the Servers popover's placement), Task 4 (asserts the bar and chip it ships), Task 5 (asserts the footer gone, the Office bar and the bug box's place), Task 6 (runs the Servers, Jobs and About rows)
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-bug-report-box.mjs`, `scripts/cdp/scenarios-chat-redesign.mjs`, `scripts/cdp/scenarios-jobqueue-usual.mjs`, `scripts/cdp/scenarios-remote.mjs`, `scripts/cdp/cockpitofficescenarios.mjs`, `scripts/cdp/overlays-frost/agents.mjs`, `scripts/cdp/overlays-frost/jarvis.mjs`

Builder decision 12. Do not run CDP; `node --check` each file.
- `bug-report-box`: the footer's bug button is gone; open the box with Ctrl+Alt+R or the palette's "Báo lỗi arcterm"
  row, drop the button's `aria-pressed` and title checks, and add the step "Ctrl+Alt+R opens the box under the app
  bar's right end" (its top below the app bar's bottom, its right edge within 8px of `[data-app-bar-end]`'s).
- `chat-redesign` (near 521): open What's new by the palette's About arcterm row instead of `[data-app-version]`.
- `jobqueue-usual` (near 72): open the Jobs popover by the palette's Jobs row.
- `remote-switch`: the pill is gone. Off, starting and on show nothing on the bar; down shows the warning chip
  `[data-app-alert="remote"]` reading "Remote down", and a click on it lands on Settings > Remote (replaces the pill's
  click step).
- `cockpit-office` (near 1195, `[data-worker-capacity]`): open Consumers by the palette's Usage & RAM row;
  `cockpit-office-controls` (near 1677): read `[data-office-bar]` with the step "the Office bar shows m menu and the
  newest event, with no hints".
- `overlays-frost-agents` (`overlays-frost/agents.mjs` near 110 and 118): open the Consumers panel by the palette's
  Usage & RAM row and the Servers popover by its Servers row; `overlays-frost-jarvis` (`overlays-frost/jarvis.mjs` near
  243-253): open the Jobs popover by the palette's Jobs row, both times it opens it. The frost checks on each panel
  stay as they are.

Acceptance: `node --check` passes on each file; every selector they query exists in `frontend/`; the Final runs them.
