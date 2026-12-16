# A calmer app bar in a narrow window

Date: 2026-12-16. Brainstorm: `.superpowers/brainstorm/compact-cockpit/brainstorm.json`.
Prototype: `.superpowers/design/compact-cockpit/project/Placement.dc.html` (the narrow bar, normal and warning).

## Intent

In a window narrower than a full screen (the person's screenshot: about 1370px), the cockpit's app bar is crowded. The
person wants it tidy, as Claude Desktop is in a small window. Only the narrow window changes: a wide window keeps the
bar it has today. Only the app bar changes: the right rail, the hints footer, the agent header and the left nav rail
stay as they are.

## What the app bar draws today (context)

- `frontend/app/cockpit/app-bar.tsx` `AppBar`: the mark, the project filter and list mode, Review, the search button in
  the middle, then on the right `VersionMismatchPill`, `JobQueueChip`, `HeaderUsage`, New, Sidecar, the Jarvis slot and
  the window controls.
- `JobQueueChip` (`frontend/app/cockpit/jobqueuechip.tsx`): "◫ 2" for queued/running heavy jobs; it takes the warning
  tone when a job waits too long or only bypasses run (`longWait`, `bypassOnly`, not when the queue is held or
  protecting). A click opens the Jobs popover (`toggleJobQueue`).
- `HeaderUsage` (`frontend/app/view/agents/usagemeters.tsx`): free RAM and CPU (`WorkerCapacityChip`), then each
  provider's plan meters (5h, wk). A click opens the Consumers panel (`toggleConsumers`, by RAM or by tokens).
- The bar already gives way in two steps (comment at `app-bar.tsx:166`): below 1536px (`max-[1535px]`) the shortcut
  chips, the meters' bars and the countdown go; below 1200px the words go too.
- Warning levels in code: plan usage `usageLevel` (`agentsviewmodel.ts:556`) is `warn` above 60% and `hot` above 85%;
  CPU is hot from 90% (`hotCpu`); RAM is low below 512 MB free (`lowRam`, `LOW_RAM_BYTES`); the Resource Manager's
  readout marks Arc busy (`readout(resmonSnapshotAtom).busy`).
- No palette command opens the Consumers panel or the Jobs popover today.

## Design

### 1. Below 1536px, the status chips hide

Below 1536px window width, the same breakpoint the bar already uses, `JobQueueChip` and `HeaderUsage` are not drawn.
From 1536px up, both stay exactly as today. Nothing else in the bar changes at either width.

### 2. A warning chip appears only at the red level

In a window below 1536px, one chip appears in their place only while something needs the person. The triggers are the
red level only:

- plan usage above 85% (`usageLevel` = `hot`) on any provider's window;
- free RAM below 512 MB (`lowRam`);
- the Resource Manager reads Arc as busy, for either reason: Arc's CPU at 80% or more for 3 samples (`busycpu`), or Arc
  holding 75% of RAM (`busymem`) (`pkg/resmon/group.go:27`; builder question 1);
- the job queue warns (a job waits too long, or only bypasses run: the same `warn` `JobQueueChip` computes).

The machine's high CPU alone (`hotCpu`) does not show the chip; Arc's own sustained CPU does, through Arc busy (builder
question 1). The amber level (usage 60–85%) does not show the chip either.

### 3. What the warning chip shows

A warning mark (▲) and the one number that warns, with its name, in the tone it has today: "▲ wk 92%", "▲ 0.4 GB free",
"▲ Jobs waiting 6m". When several warn at once it shows the heaviest. *Agent's call:* the order, heaviest first, is low
RAM, then the job queue warning, then the highest plan usage above 85%, then Arc busy. The chip has the bar's 26px
height and the `HeaderUsage` border style. Its tooltip lists every warning that holds, one per line.

### 4. A click opens that warning's panel

*Agent's call.* A click opens the panel that already exists for the warning shown: the Jobs popover for a job warning,
the Consumers panel for the others (ranked by RAM for low RAM or Arc busy, by tokens for usage). No new popover.

### 5. The numbers are reachable from the palette

Two palette commands, available at any width: **Usage & RAM** opens the Consumers panel, **Jobs** opens the Jobs
popover. With no chip on screen to anchor to, the panel opens at the right end of the app bar, where the chips sit in a
wide window.

### 6. Motion

The warning chip folds in and out on the spring the Jarvis slot already uses beside it (`app-bar.tsx`, `jarvisFold`
with `AnimatePresence`), so New and Sidecar slide aside rather than jump. Crossing the 1536px breakpoint while
resizing switches without animation.

## Left to the builder

- The warning pick is a pure function, e.g. `frontend/app/cockpit/compactalert.ts` with `compactalert.test.ts` beside
  it: it takes the meter items, the capacity, Arc's busy readout and the job queue state, and returns the heaviest
  warning (kind, label, tone, panel to open, every warning for the tooltip) or null. The components stay thin.
- The narrow check: a Tailwind `max-[1535px]` class pair (hide the chips, show the warning slot) is enough if the
  warning chip renders in both widths and CSS picks; a width hook is fine if the fold motion needs React to know.
  Either way the two breakpoints stay one constant.
- `toggleConsumers` and `toggleJobQueue` need an anchor when opened from the palette: anchor to the app bar's right
  group (`data-xmas-posts`) or add an explicit anchor element there.
- Tests: `compactalert.test.ts` covers each trigger, the order, CPU alone giving null, amber usage giving null, and a
  held queue giving no job warning. Palette commands get a case in the existing palette tests.
- CDP: extend the `app-bar-narrow` scenario (`scripts/cdp/scenarios.mjs`): at 1240px no status chip in the normal
  state, the warning chip present with a stubbed red reading; at 1600px both chips as today.
- `CHANGELOG.md`: one `Changed` line, e.g. "In a narrow window the app bar hides the job and usage chips, and shows one
  only when something needs you. Open them any time from the palette: Usage & RAM, Jobs."
