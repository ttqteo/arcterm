# Agent header, compact

**Spec:** `docs/superpowers/specs/2026-12-17-agent-header-compact-design.md` (its "Builder decisions" section holds the calls made while planning: every task follows it)
**Verify:** `node scripts/verify.mjs ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs agent-header-redesign app-bar-narrow initiative-link pair-header rail-tabs-split agent-chat`
**Prototype:** D:\work\arcterm\.superpowers\design\agent-header-compact\project

Goal: one agent's header is a single row in the window's top bar, its ⋯ menu has at most nine rows, and a wide window's
RAM, CPU and quota figures sit in the footer. Fast track: Tasks 1 and 2 start at once, Task 3 follows Task 1, Task 4
follows Tasks 2 and 3. Workers run no CDP (AGENTS.md): Final is the only live pass. Task 2 updates the `app-bar-narrow`
steps, Task 4 writes every `agent-header-redesign` step named below.

## Contracts (the tasks rely on these exactly)

**`frontend/app/view/agents/agentheadermenu.ts` (Task 1 writes, Task 3 reads), pure:**

```ts
export interface HeaderMenuFacts {
    project: string;
    held: boolean; // waking or falling asleep: every row under the first group is off
    initiative: { title: string; count: string | null } | null;
    canLink: boolean; // with no initiative: the link row shows
    link: RunLink | null; // headermodel.runLink
    runStatus: string | null; // the status of the one run a `link` of click "open" names
    runs: RunMenuSection[]; // headermodel.runMenuSections, for a `link` of click "menu"
    closeRuns: string | null; // closeFinishedRunsLabel, or null with none to close
    hideRuns: number; // the finished started runs that can be hidden
    live: boolean; // it has a terminal and has not ended: without it, the first group is the whole menu
    drives: boolean; // canDrive
    turn: boolean; // it works or asks
    ship: boolean; // canShip
    fork: boolean; // canForkInChat
    splitInHeader: boolean;
    fullscreen: boolean;
    details: boolean | null; // the details panel shows; null: nothing to show or hide
    phone: "hand" | "take" | null;
    brainstorm: boolean;
    canDelete: boolean;
    closeAccel: string; // closeAgentChord()
    mac: boolean; // Redraw's key is a Mac's only
}
export type HeaderMenuAction =
    | { kind: "run"; runId: string }
    | { kind: "origin"; origin: RunOrigin }
    | { kind: "initiative" | "link" | "lead" | "close-runs" | "hide-runs" }
    | { kind: "interrupt" | "ship" | "fork" | "tool" | "fullscreen" | "float" | "details" }
    | { kind: "commit" | "phone" | "redraw" | "close-brainstorm" | "delete" | "close" };
export type HeaderMenuEntry =
    | { type: "head"; label: string }
    | { type: "separator" }
    // action null: a row that only says something (a closed session)
    | { type: "row"; action: HeaderMenuAction | null; label: string; meta?: string; accel?: string; title?: string; enabled: boolean; danger?: boolean }
    // "split" comes with no rows: the header fills in its own, built when the menu opens
    | { type: "submenu"; id: "run" | "split" | "view" | "more"; label: string; title?: string; enabled: boolean; rows: HeaderMenuEntry[] };
export function headerMenu(f: HeaderMenuFacts): HeaderMenuEntry[];
```

`RunLink`, `runLink`, `RunMenuSection`, `runMenuSections` and `initiativeTitle` keep their names and shapes in `headermodel.ts`.

**The bar (Task 2 writes the slot, Task 3 the header in it).** `AgentHeader`'s props do not change: with no `cell` it is
the bar's header. The slot is a flex row as high as the bar and gives the space at its start. The header fills it (`h-full
min-w-0 flex-1`) and has no ground, border or side padding of its own. In the bar the header has two children:
`[data-header-title]` (dot, lead icon, name, ⋯) and `[data-header-side]` (everything at the right).

**Attributes that keep their names**, since other scenarios read them: `data-agent-header`, `data-agent-header-in-cell`,
`data-header-width` (`wide` or `narrow`), `data-header-labels` (`words` or `icons`), `data-header-name`,
`data-agent-state-pill`, `data-agent-start-error`, `data-header-model`, `data-header-safeguard`, `data-plan-review-chip`,
`data-agent-header-more`, `data-agent-header-ship`, `data-agent-header-done`, `data-agent-header-float`,
`data-agent-split`, `data-agent-cell-remove`, `data-more-hand-to-phone`, `data-more-split`, `data-more-float`,
`data-more-close-brainstorm`, `data-more-delete-agent`, `data-run-menu-row`, `data-run-menu-close`; in the footer
`data-app-usage`, `data-usage-meters`, `data-worker-capacity`, `data-machine-cpu`, `data-job-queue-chip`. The switch stays a
`role="group"` with today's `aria-label` ("Show chat, terminal or canvas"), its options' `title`s and `aria-pressed`, and
`ChatSwitch` keeps `data-agent-chat-switch`, `data-chat-mode` and `data-chat-view-asleep`. New:
`data-header-menu="<kind>"` on every menu row (a submenu: its id), `data-view-option="<view>"` on every switch button, and
`data-initiative-link="<agent id>"` on the ⋯ button of an agent that can be linked.

### Task 1: The ⋯ menu as a model, and the buttons' new default
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/agentheadermenu.ts`, `frontend/app/view/agents/agentheadermenu.test.ts`, `frontend/app/view/agents/headerbuttons.ts`, `frontend/app/view/agents/headerbuttons.test.ts`

Goal: what the menu shows for an agent is one pure function, the contract above.

Acceptance, with tests (`npx vitest run frontend/app/view/agents/agentheadermenu.test.ts frontend/app/view/agents/headerbuttons.test.ts frontend/app/view/agents/settingsmodel.test.ts`):
- Three groups with a separator between them: where it works, act, Close. Never more than nine rows at the top level, the heading not counted. No empty submenu, and no separator with nothing on one side.
- Working, with an initiative and a run: heading, initiative with `2/3`, run with its status, then Interrupt turn, Fork, Split, Open a tool…, View, More, then Close. Step `Menus-working`.
- Idle with no initiative: "Link to an initiative…" (`i`), then Ship (`Alt:s`) in Interrupt's place, and Commit only in More. Step `Menus-idle`.
- A worker: "Go to the lead", off with `link.title` as its tooltip when the lead is not open; no link row, no Ship, no Delete. Step `Menus-worker`.
- A finished worker or a stage session (`live` false): the first group only, the heading alone when nothing else is in it. Step `Menus-ended`.
- The run submenu: the sections as headings with their rows (a closed session is a row with no action, off), then Close the finished runs and Hide the finished run(s), each only when there is one. Step `Menus-run`.
- Held: the first group works, every row and submenu after it is off. Step `Menus-held`.
- View: Fullscreen (`f`; "Exit fullscreen" when on), Float window (`Shift:f`), Hide or Show details, the last left out when `details` is null. More, in order: Commit only, Hand to phone or Take back from the phone (`p`), Redraw terminal (`Mod:r` on a Mac only), Close brainstorm, then a separator and Delete in red with "to trash". Split is left out while its button is in the header. Step `Menu-submenus`.
- The only words at the right of a row are `2/3`, a run's status and "to trash"; everything else there is a shortcut.
- Float is off by default, a stored choice is kept. Step `Main`. The Float and Fullscreen descriptions in `HEADER_BUTTON_ROWS` name the ⋯ menu's View as their place, and Split's names the ⋯ menu: a test asserts each. Step `Settings`.

### Task 2: The bar in two columns, the header's slot, and the figures in the footer
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/barheader.ts`, `frontend/app/view/agents/barheader.test.ts`, `frontend/app/view/agents/barheaderstore.ts`, `frontend/app/cockpit/app-bar.tsx`, `frontend/app/view/agents/agentsurface.tsx`, `frontend/app/view/agents/projectswitcher.tsx`, `frontend/app/view/agents/christmaslights.tsx`, `frontend/app/element/collapsiblerail.tsx`, `frontend/app/view/agents/agentdetailsrail.tsx`, `frontend/app/view/agents/boardrail.tsx`, `frontend/app/view/agents/brainstormrail.tsx`, `frontend/app/view/agents/chattypingtarget.ts`, `frontend/app/view/agents/chattypingtarget.test.ts`
**Files:** `frontend/app/cockpit/widewindow.ts`, `frontend/app/cockpit/widewindow.test.ts`, `frontend/app/cockpit/footerstatus.tsx`, `frontend/app/cockpit/hints-footer.tsx`, `frontend/app/cockpit/jobqueuechip.tsx`, `frontend/app/cockpit/compactalertchip.tsx`, `frontend/app/view/agents/usagemeters.tsx`, `frontend/app/view/agents/workercapacitychip.tsx`, `frontend/app/view/agents/cockpitrail.tsx`, `scripts/cdp/scenarios.mjs`

Goal: the app bar has the spec's grounds, line and slot, the Agent surface draws its header there, and the status figures show in the footer from 1536px.

Acceptance, with tests (`npx vitest run frontend/app/view/agents/barheader.test.ts frontend/app/view/agents/chattypingtarget.test.ts frontend/app/cockpit/widewindow.test.ts`):
- `headerInBar` (pure) is true only when every condition of spec section 1 holds, one test for each that fails: another surface, Float, a split cell's header, a board with no live bubble in focus, a maximized dock, a hidden stack. A pair's conversation in the stack keeps the header in the bar, and a plain terminal keeps its own row. With no agent it is false. Steps `Main`, `Split`, `Away`, `Line`.
- `barSidebarPx` (pure) is the rail (56 or 78) plus `AGENT_TREE_PX` while the sidebar shows on the Agent surface, else null: folded, terminal fullscreen at rest, another surface. Steps `Main`, `Small`.
- The header goes through a portal into the slot, and the shown flag is written in a layout effect. No terminal pane changes parent or remounts, and the grid takes one resize. Steps `Main`, `Split`.
- Sidebar open: the bar's left part is that width with `bg-surface` and the sidebar's right border, the rest is `bg-background`, and the slot starts 20px after the border. Folded or not drawn: one piece on `bg-background`, the project box, a thin rule, the slot. Another surface: exactly as today. Steps `Main`, `Small`, `Away`.
- No line under the bar while a header is in it. Otherwise on the Agent surface a 1px line runs from the sidebar's edge to the window's right. Steps `Main`, `Split`, `Line`.
- The details panel, its folded strip, a board's panel and the brainstorm's rail get a 1px line on top only while a header is in the bar. Steps `Rail`, `Rail-folded`.
- A long project name ends with an ellipsis inside the left part, the two buttons after it stay whole, and the switcher's list still opens unclipped. On a Mac the left part keeps the window lights' room. Step `Main-long-project`.
- The bar stays one 38px `data-app-bar` element with its drag region and `data-pet-ceiling`. With a header in the bar, the first swag of lights hangs from `[data-header-title]`'s right to `[data-header-side]`, and it is measured again when either changes size. Step `Lights`.
- `chatTypingAgent` takes focus on a button of the bar's header as focus on the surface. Focus on any other part of the bar still gives null. Step `Type`.
- From 1536px the bar draws no RAM, CPU, plan figure or Jobs chip, and `FooterStatus` draws them before the servers chip as plain text: Jobs, `11.3 GB free · 11% CPU`, then each provider's logo with `5h 5% · 4h17` and `wk 12%`. No box, no bars, the warning colours kept. One pure rule in `widewindow.ts` says bar or footer, tested at 1535 and 1536. The wide "at rest" step of `app-bar-narrow`, and its last step, the waiting job that turns the Jobs chip to its warning tone, now read the footer.
- A click opens the same panel as today, above the footer: RAM ranks by RAM, the rest by tokens, the Jobs chip opens Jobs, and the palette's Usage & RAM and Jobs hang from the footer's figures. New `app-bar-narrow` steps: "the footer's RAM", "the footer's quota", "the footer's Jobs", "the palette's Usage & RAM in a wide window".
- Short of room, the key hints go first. The Cockpit's and the Office's own bars show the figures too, and while a leader key or `Ctrl` is held on the Cockpit only its own bar does: `HintsFooter` knows the surface and tells its `FooterStatus` to leave the figures out there, so `cockpithelp.tsx` and `officebar.tsx` do not change. Extend the `app-bar-narrow` step "every surface ends in one footer" to count the figures once on each surface and with `Ctrl` held.
- Below 1536px the bar's 5h figures and the warning chip do not change: every narrow `app-bar-narrow` step passes as it is.

### Task 3: The header row, in the bar and in a split cell
**Depends on:** Task 1 (maps `headerMenu`'s rows to icons and clicks, and reads the buttons' new default)
**Model:** sonnet
**Files:** `frontend/app/view/agents/agentheader.tsx`, `frontend/app/view/agents/headermodel.ts`, `frontend/app/view/agents/headermodel.test.ts`, `frontend/app/view/agents/viewswitch.tsx`, `frontend/app/view/agents/chatswitch.tsx`, `frontend/app/view/agents/gridcellbar.tsx`, `frontend/app/view/agents/initiativepopover.tsx`, `frontend/app/view/agents/railverify.tsx`, `frontend/app/view/agents/statusdot.tsx`, `frontend/app/view/agents/pairjudgemenu.tsx`, `frontend/app/store/keybindings/bindings.ts`, `frontend/app/store/keybindings/bindings.test.ts`

Goal: the header is the spec's one row (sections 3 and 4), with sizes and colours from boards `Head` and `Cell` as `@theme` tokens.

Acceptance, with tests (`npx vitest run frontend/app/view/agents/headermodel.test.ts`, then `npx vitest run frontend/app/store/keybindings/bindings.test.ts -t initiative`):
- In the bar: dot, lead icon, name, ⋯; at the right the review button, `N to review`, Verify, servers, Ship, On phone, Pair, ✓ Close, then `state · model · context`, the view switch, then Split, Float and Fullscreen when their setting is on. No second line, no runtime mark, no ×. The name's tooltip has the whole name and the runtime. Steps `Head`, `Main`.
- Only the dot has colour. Asking keeps its colour, a failed start reads "failed to start: <error>" in red with nothing after it, a sleeping agent reads "asleep", and the context is grey until `contextLevel` warns. Every other state word of today stays, the queue's place included. No model yet: the runtime's name. Steps `States-asking`, `States-ship`, `States-done`, `States-review`, `States-asleep`, `States-lead`, `States-failed`, `States-queued`.
- The view switch is one component, icons only, used by the header and by `ChatSwitch`: Chat and Terminal, plus Brainstorm, Canvas and Review when the agent has them, with their dots, tooltips, `aria-label`s and today's click rules, the selected one on a grey fill. Asleep, Terminal is off; over a pair's conversation none is selected. Steps `Views`, `Cell`.
- The width steps are a pure function in `headermodel.ts`, one test for each: below 720px the short model name and the three buttons folded into ⋯; then words to icons and "2 to review" to `2`, the full words kept as `aria-label`; then the name cut, down to 120px; then model and context out; then Verify and servers as bare marks. They come back in reverse order, a width between two steps never flips, and another agent or a changed set of items starts again from the full row. No state is set when nothing changed (the error 185 note in today's `readFit`). State, the asking buttons, the switch and ⋯ always stay, and nothing runs past the slot. Steps `Width-1` to `Width-5`, `Width-back`.
- Model and context still leave the row while the rail's Overview shows them, except for a session the safeguards moved, which keeps its shield. Step `Rail-overview`.
- ⋯ and a right-click open `headerMenu`'s rows, in the bar and in a cell, also while the agent wakes or falls asleep (the row's action buttons are off then) and for a finished worker or a stage session. The initiative row opens the rail's Initiative tab on this agent. Steps `Main-menu`, `Menu-submenus`, `Menus-held`, `Menus-ended`.
- The link picker hangs from the ⋯ button, for the menu row and for `i`, and gives the focus back to ⋯. `linkChipSelector` finds that button by its agent's id, in a split too. A pick links as today. Steps `Link`, and 1 to 4 of `initiative-link`.
- In a split cell: one 36px row on `bg-background`: drag handle, dot, name, the same items at the right, the Layout button, ⋯, ×. × takes the cell out of the split. Steps `Cell`, `Split`.
- `GridCellBar` keeps its content and clicks, with a 13px grey name, the same ground and the same switch. Step `Split`.
- `headermodel.ts` and `agentheader.tsx` lose what only line 2 used, and the branches for a plain terminal, which never gets this header. `STATE_COLOR`, `STATE_LABEL`, `CTX_TEXT`, `ICON_BTN` and `ICON_BTN_ON` stay exported.

### Task 4: The scenarios and the docs
**Depends on:** Task 2, Task 3 (writes the steps against the header's final DOM)
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-agent-header.mjs`, `scripts/cockpit-fixtures/scenarios.mjs`, `scripts/cockpit-fixtures/scenarios.test.mjs`, `scripts/cdp/scenarios.mjs`, `scripts/cdp/overlays-frost/jarvis.mjs`, `scripts/cdp/scenarios-agent-readings.mjs`, `scripts/cdp/scenarios-agent-start-failed.mjs`, `scripts/cdp/scenarios-boards-chat.mjs`, `scripts/cdp/scenarios-boards-split.mjs`, `scripts/cdp/scenarios-chat-judge-reply.mjs`, `scripts/cdp/scenarios-chat-narrow.mjs`, `scripts/cdp/scenarios-chunk-priority.mjs`, `scripts/cdp/scenarios-codepeek.mjs`, `scripts/cdp/scenarios-pair-conversation.mjs`, `scripts/cdp/scenarios-pair-header.mjs`, `scripts/cdp/scenarios-proto-chips.mjs`, `scripts/cdp/scenarios-proto-pane.mjs`, `scripts/cdp/scenarios-rail-brainstorm-initiative.mjs`, `scripts/cdp/scenarios-rail-verify.mjs`, `scripts/cdp/scenarios-remote.mjs`
**Files:** `CHANGELOG.md`, `DESIGN.md`, `docs/hand-checks.md`, `docs/keyboard-shortcuts.md`, `docs/reference/architecture.md`, `docs/guide/agent.md`, `docs/guide/cockpit.md`, `docs/guide/usage.md`

Goal: Final shows every board and every state of the design, and no scenario or doc still describes the old header.

Acceptance (`npx vitest run scripts/cockpit-fixtures/scenarios.test.mjs`, and `node --check` on each changed `.mjs`):
- `agent-header-redesign` is rewritten, one shot a step, each step's text starting with its name. It sets its own window size for a step and puts it back, as `app-bar-narrow` does, and the fixture roster gains the agents the states need.
- A step for each board: `Head` and `Main` (1560px: header in the bar, the grounds, the name 20px after the sidebar, no line, Chat directly under the bar), `Main-menu` (⋯ open) and `Menu` as `Menu-submenus` (View, then More), `Menus-working`, `Menus-idle`, `Menus-worker`, `Rail` (the Changes tab open), `Small` (1280px, sidebar folded), `Split`, `Cell`, and `States-asking`, `-ship`, `-done`, `-review`, `-asleep`, `-lead`, `-failed`, `-queued`.
- A step for each other case: `Main-long-project`, `Menus-run` (with Close and Hide the finished run, and Close asking first, as today's step 8), `Menus-ended`, `Menus-held`, `Link`, `Views` (a canvas agent: its dot, and a press on each option), `Rail-folded`, `Rail-overview`, `Width-1` to `Width-5` and `Width-back` (the header given a fixed width), `Safeguard`, `Right-click`, `Type` (press Chat in the bar, type a letter: it is in the box), `Away` (on Cockpit the bar has no agent header and looks as before), `Line` (a project's Overview, then a terminal alone), `Lights` (Christmas on: no bulb over the header's words), `Settings` (Settings → Appearance → Agent header: three switches, all off by default, with their new descriptions).
- Every other scenario that reads line 2, the header's ×, the switch's words, the Float button by default or a wide bar's meters reads the new DOM: grep `data-agent-header`, `data-header-`, `data-initiative-link`, `data-run-link`, `data-agent-chat-switch`, `clickCanvasSwap`, `clickHeaderFloat` and button text `Chat`, `Terminal`, `Canvas`, `Brainstorm`, `Review` in `scripts/cdp/`. `clickCanvasSwap` keeps its name and arguments and finds the button by `data-view-option`, so its callers in `scenarios-proto-chips.mjs` and `scenarios-proto-pane.mjs` work as they are. `initiative-link` step 3b (the peek click on the chip) goes. `pair-header` sets a window wide enough for the words its steps read: four of them failed on 2026-12-16 with the labels on `icons`.
- `CHANGELOG.md`: one line under Changed, for the user, saying where the project, initiative, run and Close went and that a wide window's figures are in the footer. `DESIGN.md`: the App bar, Hints footer and Details rail entries. `docs/reference/architecture.md`: the app bar line and the header's portal. The guides and the `i` row of `docs/keyboard-shortcuts.md` match the new header.
- `docs/hand-checks.md`: a line under today for dragging the window by the header and by the empty bar on Windows, and for the Mac bar (window lights, the left part's width), plus a line naming the scenarios whose reads changed here and that Final does not run, `clickCanvasSwap`'s callers included.
