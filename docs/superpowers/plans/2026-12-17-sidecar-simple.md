# A simpler Sidecar

**Spec:** `docs/superpowers/specs/2026-12-17-sidecar-simple-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/remotemode/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs sidecar-full sidecar-small`
**Prototype:** D:\work\arcterm\.superpowers\design\sidecar-simple\project

**Decisions beyond the spec, with why**

1. One component, `SidecarDashboard`, draws both forms by a `layout` prop: the selection, the keys, the opened slow items and the hidden strain band are one state, and a window dragged across 1100 px keeps them.
2. The full form has one root font size, `clamp(14px, min(1.25vw, 2vh), 40px)`, and every size inside it is in `em`. At 1280 × 800 that is 16 px, so the board's pixels are exact there, and names grow with the window (about 20 px at 1100 × 700, 41 px at 2560 × 1440). The small form uses board Small's pixels as they are.
3. A question of up to 90 characters has the board's size (30 px full, 18 px small). A longer one is set at 22 px / 15 px and cut at 6 lines / 5 lines, with the whole text in its `title`.
4. The strain band is the first thing in the left side's scroll area in both forms, so nothing is squeezed. The full form stacks up to three heavy agents, the small form shows the heaviest. Its × works in the small form too.
5. An opened slow item is a quiet card: no tint, no ping. When no slow item is left the area closes, so a later one never opens unasked.
6. The list's words: `failed`, `asks you` (an ask, and a finished agent's question), `answered` for an ask whose answer went out (muted, no ping, in its place until the agent moves on), `run · 7 of 9` with the run's age, `working`, `finished · +4005 −755`, `finished`. A lead that asks or failed says that first and keeps its bar; a failed run's current segment is `error`.
7. The leads kept in the list come from `keptLeadIds` (`cardgridlayout.ts`): the same `runCardKept` rule as `withActiveRunLeads`, one lead a run. A run box's `leadId` comes from `leadAgentOf`, so a relaunched run's old tab never takes the line. A lead kept only because its finished run's land is held has no run box: it reads `finished` in the finished group.
8. A worker that needs you joins the list the way an asking agent does, past the filter, the lane and the grace, for as long as its row stands on the left. A worker failed when a `dag-blocked` item with `retry` names its run and task. A stage session (plan reviewer, verifier) is a worker here: its role is not `lead`.
9. `N for review` counts the lines in the list, as today, so a hidden worker's edits are not shown as yours to review. With no line at all the list says `Nothing live · 18 idle` or `No agents running`, as today.
10. While Resources is open the title bar's CPU follows the chart; its RAM stays `GetMachineStats`, since the bar says GB free and the chart percent used. The alert line and the `needs you` line are two lines when both hold.
11. The dashboard takes no keys while Resources covers it: 1–9 must never answer a question the person cannot see. F11 always works.
12. The DEV seam `window.__sidecarRun` becomes `window.__sidecarLineage` (a `Lineage` in place of `lineageAtom`'s), so a fixture's leads and workers go through the real rules.
13. The scenarios are renamed `sidecar-full` and `sidecar-small`, since nothing is an orbit any more. Their step texts start with the ids the tasks name below (`F-calm`, `S-ask`…).

Workers run no CDP (AGENTS.md): Final is the only live pass. Task 4 writes the steps the other tasks name.

### Task 1: What is urgent, who is in the list, and the keys
**Depends on:** none
**Files:** `frontend/app/cockpit/sidecartypes.ts`, `frontend/app/cockpit/sidecarneeds.ts`, `frontend/app/cockpit/sidecarneeds.test.ts`, `frontend/app/cockpit/sidecarsnapshot.ts`, `frontend/app/cockpit/sidecarsnapshot.test.ts`, `frontend/app/cockpit/sidecarkeys.ts`, `frontend/app/cockpit/sidecarkeys.test.ts`, `frontend/app/cockpit/sidecarorbitmodel.ts`, `frontend/app/cockpit/sidecarorbitmodel.test.ts`, `frontend/app/cockpit/sidecarbridgemodel.ts`, `frontend/app/cockpit/sidecarbridgemodel.test.ts`, `frontend/app/cockpit/sidecarbridge.tsx`, `frontend/app/cockpit/sidecarorbit.tsx`, `frontend/app/cockpit/sidecarcompact.tsx`

Goal: the snapshot and the page model say everything the new screens draw. The two old views change only as far as they must to compile; Task 3 deletes them.

Interface Task 3 relies on:

```ts
// sidecartypes.ts: SidecarNeed gains `slow?: boolean` (it can wait; left out: urgent). SidecarSnapshot loses `more`.
// sidecarneeds.ts
isUrgentKind(kind: string): boolean // an AttentionItem kind; unknown kinds are slow
// sidecarsnapshot.ts: CockpitScope gains `lineage: Lineage` and `needsYou: ReadonlySet<string>` (agents with a question row, or failed)
listTiles(tiles: SidecarTile[], waiting: ReadonlySet<string>, runLeads: ReadonlySet<string>): SidecarTile[] // replaces orbitTiles and ORBIT_MAX
// sidecarorbitmodel.ts (Task 3 renames the file)
splitNeeds(needs: readonly SidecarNeed[] | undefined): { urgent: SidecarNeed[]; slow: SidecarNeed[] }
needsCount(needs: readonly SidecarNeed[] | undefined): number // urgent, and its answer not sent
interface AgentRow { state: string; age: string; tone: "error" | "warning" | "success" | "muted"; ping: boolean; run?: SidecarRunBox }
agentRow(tile: SidecarTile, runs: readonly SidecarRunBox[] | undefined, waiting: ReadonlySet<string>, snapNow: number, sinceArrivedMs: number): AgentRow
runsElsewhere(runs: readonly SidecarRunBox[] | undefined, tiles: readonly SidecarTile[]): number
waitingLine(needs: readonly SidecarNeed[] | undefined): { count: number; who: string } | null // who: the oldest urgent, unsent one
dashKey(key: string, sel: DashSel | null, needs: readonly SidecarNeed[], tiles: readonly SidecarTile[]): DashKeyAction | null
selectionAfter(sel, needs, tiles) // DashSel.area is now "needs" | "agents"
```

Acceptance, each with focused tests (`npx vitest run frontend/app/cockpit/sidecarneeds.test.ts frontend/app/cockpit/sidecarsnapshot.test.ts frontend/app/cockpit/sidecarkeys.test.ts frontend/app/cockpit/sidecarorbitmodel.test.ts frontend/app/cockpit/sidecarbridgemodel.test.ts`):
- Urgent and slow follow the spec's table, one test per kind in `pkg/jarvis/attention.go` and `attentioninitiative.go`, plus an unknown kind (slow). Asks and questions are never slow. Steps `F-many`, `F-slow`.
- `needsCount`, `coreTone` and `screenState` read only urgent needs: slow items alone are `calm`, 0 and muted; a sent ask is not counted but stays in the list; a failed one is `error`. `needPings` is false for a slow need. Steps `F-calm`, `F-keys`, `F-failed`.
- `wallAgentIds` keeps today's rules and adds: each active run's lead past the grace, a dismissal and Live only, under the project filter, not from the Background lane (decision 7); no line for a worker while all is well, working or finished; a line for a worker that asks, is in `needsYou`, until it is not (decision 8); a `wsh agents start` worker (in `origins`, no role) keeps its line. Steps `F-run`, `F-worker`, `F-elsewhere`.
- `listTiles` leaves asleep agents out and has no limit: failed, asking and waiting agents first, then working ones and active runs' leads, then review and idle, each group in the snapshot's order. `counts` stays the whole roster's. Steps `F-run`, `F-overflow`.
- The bridge marks `failed` on a failed run's lead and on the worker of the failed task, and passes `runs` with `leadId` from `leadAgentOf`; `runLeadId` and `failedFirst` go. `runsElsewhere` counts a run whose lead is not in the list, whatever the reason. Steps `F-failed`, `F-elsewhere`.
- `agentRow` gives decision 6's words, tones and pings, with `run` set whenever the tile leads a run. Steps `F-ask`, `F-run`, `F-failed`.
- Up and down walk the shown needs, then the agents, and stop at both ends; with no selection they take the first row. Left and right do nothing. Enter and 1–9 keep their rules, the answer keyed by the ask. A selection stays on its row by key, and a row that leaves hands it to the one at its index. Step `F-keys`.
- `window.__sidecarLineage(lineage | null)` (DEV) replaces `window.__sidecarRun` and feeds the runs, the scope and `hiddenAgentIds`.

### Task 2: Resources in both forms, and the title bar
**Depends on:** none
**Files:** `frontend/app/cockpit/sidecarresourcespanel.tsx`, `frontend/app/cockpit/sidecarresourcecharts.tsx`, `frontend/app/cockpit/sidecarresources.ts`, `frontend/app/cockpit/sidecarresources.test.ts`, `frontend/app/cockpit/sidecartitlebar.tsx`, `frontend/tauri/sidecar.tsx`

Goal: the title bar's RAM and CPU figures switch either form to Resources and back, in arcterm's own colours. `SidecarResourcesBand` stays until Task 3 deletes the view that imports it.

Interface Task 3 relies on:

```ts
// sidecarresourcespanel.tsx
interface ResourcesNotice { key: "alert" | "needs"; tone: "error" | "warning"; text: string }
SidecarResourcesPanel(props: { resources: SidecarResources | undefined; wide: boolean; notices: ResourcesNotice[]; onClose: () => void; onEnd?: (name: string) => void })
// sidecarresources.ts
barMachine(machine: SidecarMachine | undefined, resources: SidecarResources | undefined): SidecarMachine | undefined // the machine with the history's last CPU; as given with no history
```

Acceptance:
- `useResourcesPanel` in `sidecar.tsx` no longer takes the wall: Resources is closed at first in both forms, stays as it is across S, sends `{ kind: "resources", open: true }` only once opened and `open: false` on closing. Steps `F-resources`, `S-resources`.
- `wide` draws charts, arcterm and other apps as three columns side by side, each scrolling on its own, with no box round them; otherwise they stack and scroll as one. End task, its confirm, Escape, the note and the `Measuring…`, failed and unsupported texts stay. Steps `F-resources`, `S-resources`.
- Each notice is a button above the body that calls `onClose`, `data-sidecar-resources-notice="<key>"`. `sidecar.tsx` passes `alertOf`'s as `alert`. Steps `F-resources-ask`, `F-critical`.
- The bar's CPU equals the chart's figure while Resources is open and has a reading, `GetMachineStats`' otherwise; tested in `sidecarresources.test.ts` (no resources, no history, a history). Step `F-resources`.
- The title bar follows both boards in both forms: the figures are always a button with a chevron, `arcterm / Sidecar` and `Sidecar` in `accent`, `border`, `muted`, `foreground`, `accentbg` for a pressed button, the sans face with `tabular-nums`, no capitals. The figures keep `warning` and `error` while strained, the buttons, drag region and Mac frame stay. Steps `F-calm`, `S-calm`.
- A chart's line is one `accent` stroke marked `data-sidecar-chart-line`, with no halo. These four component files use no `hud-*` class and import nothing from `sidecarhud.tsx`, `SidecarResourcesBand` included. Step `F-resources`.
- `npx vitest run frontend/app/cockpit/sidecarresources.test.ts` passes.

### Task 3: The dashboard, and the HUD goes
**Depends on:** Task 1, Task 2
**Files:** `frontend/app/cockpit/sidecardashboard.tsx`, `frontend/app/cockpit/sidecarpagemodel.ts`, `frontend/app/cockpit/sidecarpagemodel.test.ts`, `frontend/app/cockpit/sidecarorbitmodel.ts`, `frontend/app/cockpit/sidecarorbitmodel.test.ts`, `frontend/app/cockpit/sidecarorbit.tsx`, `frontend/app/cockpit/sidecarcompact.tsx`, `frontend/app/cockpit/sidecarhud.tsx`, `frontend/app/cockpit/sidecarhudmodel.ts`, `frontend/app/cockpit/sidecarhudmodel.test.ts`, `frontend/app/cockpit/sidecarband.tsx`, `frontend/app/cockpit/sidecarneedbuttons.tsx`, `frontend/app/cockpit/sidecarresourcespanel.tsx`, `frontend/app/cockpit/sidecarresourcecharts.tsx`, `frontend/app/cockpit/sidecartitlebar.tsx`, `frontend/app/cockpit/sidecartypes.ts`, `frontend/app/cockpit/sidecarneeds.ts`, `frontend/app/cockpit/sidecarsnapshot.ts`, `frontend/app/cockpit/sidecarkeys.ts`, `frontend/app/cockpit/sidecarlayout.ts`, `frontend/app/cockpit/sidecarmachine.ts`, `frontend/app/cockpit/sidecarstrainmodel.ts`, `frontend/app/cockpit/sidecarbridge.tsx`, `frontend/app/cockpit/sidecarbridgemodel.ts`, `frontend/tauri/sidecar.tsx`, `frontend/tauri/sidecar.html`, `frontend/tailwindsetup.css`, `pkg/remotemode/web/static/tokens.css`, `DESIGN.md`

Goal: `SidecarDashboard({ snap, receivedAt, clock, layout, active, send })` replaces the orbit and the compact view, both boards match, and the HUD is out of the code.

Acceptance:
- Full form (board `Full.dc.html`, both states): the left side has a fixed width (452 px at 1280 × 800), the number with `needs you` / `need you`, the scroll area, and at the bottom the counts, then `1 can wait` and `1 run` (each left out at 0), then `5h window 10% · Week 9%`. The right side is the list, scrolling on its own. No box round either, no footer, no `All clear`. Nothing that arrives on the left moves or resizes the right. Steps `F-calm`, `F-ask`, `F-many`, `F-overflow`.
- Small form (board `Small.dc.html`, both states): one column in the same order; the band, the items and the agents scroll together while the number and the bottom text stay. Steps `S-calm`, `S-ask`, `S-overflow`.
- A card keeps kind, who, age, text, buttons and the act's note (`NeedHead`, `NeedButtons`) in the board's look, `warning` border over `askingbg`, or `error` over `errorbg` for a failed one; a sent one and a slow one are quiet. `can wait` opens the slow items under the urgent ones and closes them. `1 run` sends `{ kind: "run" }`. Steps `F-slow`, `F-failed`, `F-elsewhere`, `S-slow`.
- A list line is dot, name, the run's bar (one segment a task), state, age; the small form puts state and age under the name. Hovering a lead's line shows the run's title. A heavy agent has its `4.2 GB · npm run build` line only while the band shows. A click selects, a double click opens. Steps `F-run`, `F-worker`, `F-critical`, `S-run`.
- The band (`SidecarBand`) follows decision 4 with Stop (asking first), Sleep and ×, and is not in the number; the core's RAM line goes; the alert frame keeps `frameOf`, its widths and its corners. Steps `F-strain`, `F-critical`, `S-critical`.
- `sidecar.tsx` passes `waitingLine` as the `needs` notice (`1 needs you · <who>`), and `active` is false while Resources is open (decision 11). Resources never closes by itself. Steps `F-resources-ask`, `S-resources-ask`.
- A waiting item and its agent's dot ping, a new card arrives on `springReveal`, nothing else repeats, and reduced motion draws no ring. The arrows keep the selected row in view. Steps `F-ask`, `F-keys`, `F-light`.
- Names are readable at 1100 × 700, 1280 × 800, 1920 × 1080 and 2560 × 1440 with no sideways scroll (decision 2), and a long question fits (decision 3). Steps `F-sizes`, `F-long`.
- `sidecarorbitmodel.ts` becomes `sidecarpagemodel.ts` (with `git mv`, its test too) without the geometry, `coreLabel`, `nodeLine`, `nodeTone`, `runsShown`, `runsLine` and whatever else nothing uses. The orbit, compact and HUD files and `SidecarResourcesBand` are deleted after a grep of every import. Comments in the listed files that name the orbit, P and Q or the HUD are put right.
- The seven `--color-hud-*` tokens go from `tailwindsetup.css`; `node scripts/sync-remote-web.mjs` rewrites `tokens.css` (commit only that file of its output). `git grep -nE "color-hud|hud-(bg|panel|line|glow|text|muted)|data-hud" -- frontend pkg` finds nothing. `sidecar.html`'s body is `#111111`.
- `DESIGN.md`'s Sidecar paragraph loses the HUD exception and keeps the ping's, and says Sidecar follows the theme with large type and no boxes.
- The element hooks that survive keep their names (`data-sidecar-core`, `data-core-tone`, `data-sidecar-need`, `data-need-*`, `data-selected`, `data-sidecar-band*`, `data-sidecar-heavy*`, `data-sidecar-state`, `data-sidecar-frame`); `data-sidecar-dashboard` is `full` or `small`; new ones are `data-sidecar-agent="<id>"` with `data-agent-tone`, `data-sidecar-run-bar`, `data-sidecar-canwait`, `data-sidecar-runs-elsewhere`.
- `npx vitest run frontend/app/cockpit/sidecarpagemodel.test.ts` passes, and so do the Sidecar tests beside it.

### Task 4: The scenarios and the written record
**Depends on:** Task 3 (drives the page it draws, through its data attributes)
**Files:** `scripts/cdp/scenarios-sidecar.mjs`, `CHANGELOG.md`, `docs/open-issues.md`, `docs/hand-checks.md`, `docs/hand-checks-7.md`, `docs/hand-checks-8.md`, `docs/hand-checks-9.md`, `docs/hand-checks-10.md`, `docs/keyboard-shortcuts.md`

Goal: Final shows every state of the new Sidecar, and the docs say what changed. Read every selector from the merged code, since a worker cannot run the scenarios.

Acceptance, one named step with its own shot each. `sidecar-full` is pinned at 1280 × 800, the board's size, unless the step says otherwise:
- Kept from today: the window opens, the taskbar id, the window calls, the waiting state, F11; in `sidecar-small` the narrow page, S, the pin and S back.
- `F-calm`, `S-calm` (first state of each board): 0 in muted, no card, no `All clear`, `1 can wait`, no frame, nothing pings, the key hints gone.
- `F-ask`, `S-ask` (second state of each board): one agent asks; 1 `needs you` in warning, its card with both options, its line first as `asks you`; in `F-ask` the list's left edge and width equal `F-calm`'s.
- `F-many`: two asks, a gate and a question, oldest first, the number 4. `F-long`: a question of about 400 characters fits the left side and its options can be reached.
- `F-slow`, `S-slow`: a click on `can wait` opens the slow items under the urgent ones, the number unchanged; a second click closes them.
- `F-keys`, `S-keys`: real key events walk the cards, then the agents, and back; left and right do nothing; a digit answers the selected ask with its key, after which the card is quiet and the number one less; Enter opens.
- `F-run`, `S-run`: a lead idle for 40 minutes stands with the working agents as `run · 7 of 9` with nine segments and the run's title on hover; its two working workers have no line and still count in `working`. `F-worker`: one of them asks and gets a line and a card, and loses the line once it works again. `F-elsewhere`: a run with no lead in the roster reads `1 run`, and a click sends `{ kind: "run" }`.
- `F-failed`, `S-failed`: a failed task: the number and the frame in error, its card first, the lead and the failed task's worker as `failed`.
- `F-strain`: today's band steps (finding, RAM, CPU, Stop asked and cancelled, Stop, Sleep, ×, back in red, stepping down) on the new band, the number unchanged throughout. `F-critical`, `S-critical`: RAM critical with the red frame, the band above the cards, the heavy agent's third line, the bar's RAM in red.
- `F-overflow`, `S-overflow`: 16 agents awake: every one has a line, the list scrolls, no `+N`; in `S-overflow` the number and the bottom text stay in view at both ends of the scroll.
- `F-resources`, `S-resources`: no `resources` act before the click; a click shows three columns side by side (stacked in the small form) with a chart line on Windows; the bar's CPU equals the CPU chart's figure though `__sidecarMachine` says 20%; a second click closes it and sends `open: false`. `F-resources-ask`, `S-resources-ask`: an ask arrives while it is open: Resources stays, `1 needs you` with the agent's name stands above it, a digit answers nothing, and a click goes back to the question.
- `F-sizes`: at 1100 × 700, 1920 × 1080 and 2560 × 1440 the name's computed size is at least 19, 30 and 40 px, with no sideways scroll.
- `F-light`: no filter or backdrop-filter, the ping the only endless animation, the page's ground the resolved `--color-background`; the idle cost over 10 s; and Sidecar's own RAM from its Resources row, read and recorded, not bounded.
- `node --check scripts/cdp/scenarios-sidecar.mjs` and `npx vitest run scripts/cdp/report.test.mjs frontend/app/cockpit/whatsnew.test.ts` pass.
- `CHANGELOG.md`: lines under `Changed` for the new Sidecar, Resources behind the RAM and CPU figures, and `can wait`; under `Fixed` for the CPU figure that read two values. None is `<!-- big -->`: it is a redesign, and no worker can take its picture.
- `docs/open-issues.md` "RAM watch": the HUD row is replaced by one for this Sidecar (what it holds, what it no longer holds, budget 100 MB), saying the dev-app reading is in Final's `F-light` step and the release one is to take.
- `docs/hand-checks.md`, under 2026-12-17: names read from across the room on a real second screen, a theme switch recolouring Sidecar, a real run with workers, a Mac's WebKit drawing, and RAM on a release build. In parts 7 to 10, lines whose subject is gone (the orbit, the Runs box, the wall's Resources band, the column) are removed or put right, and the old scenario names are replaced.
- `docs/keyboard-shortcuts.md`: the Open Sidecar row describes the new window.
