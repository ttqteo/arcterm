# A simpler Sidecar

Date: 2026-12-17. Brainstorm: `.superpowers/brainstorm/sidecar-simple/brainstorm.json`.

**Prototype:** `D:\work\arcterm\.superpowers\design\sidecar-simple\project\` (boards `Full.dc.html` for the full
window and `Small.dc.html` for the small form; each shows the calm state, then one with an agent asking). The options
not chosen are in `../unchosen/`.

Replaces the orbit layout of `2026-11-17-sidecar-orbit-dashboard-design.md` and the look of
`2026-11-18-sidecar-hud-design.md`. The window, the bridge, the snapshot event, the strain model, the answer rules and
the host code stay as those specs built them.

Lines marked **Agent's call** were decided by the agent, not by the person.

## Why

The person asked for a Sidecar that looks simpler. Today's full window shows the same fact many times: RAM is in the
title bar, the ring key, the inner ring and the Resources chart; "nothing waits" is said by the 0, the 00 and "All
clear"; most agent names are in the orbit and again in the Resources table. The person first kept the orbit, then asked
for its circle to go because it looks silly ("hay xoá hình tròn nhỉ, nhìn ngố").

## The full window

Board `Full.dc.html`. Two areas under the title bar, with no boxes round them.

**Left side**

- One big number: how many urgent things need you (below). `warning` when above 0, `error` when one failed, `muted` at
  0. Beside it "needs you" or "need you".
- Under the number, the urgent items, oldest first. Each keeps what a Needs you row shows today: kind, who, age, text,
  buttons, and the note after an act (`NeedHead`, `NeedButtons`). With several items the area scrolls. With none, it is
  empty: no "All clear" text.
- At the bottom, small text: `3 working · 1 for review · 18 idle`, then `1 can wait` (a button, left out at 0), then
  `5h window 10% · Week 9%`.

**Right side**

- A plain list of agents, one line each: a state dot, the name, the state, the age. No boxes, no running messages.
- Order: asking, working, review, idle, the snapshot's own (`STATE_ORDER`). An agent that waits on you with a question,
  or that failed, stands with the asking ones.
- It shows the agents the orbit would draw (awake ones, the same scope and five-minute grace), without the limit of 8:
  the list scrolls. `+N` goes. Agents idle for longer are only counted, as today.
- An agent that asks shows in the list too, as `asks you`; its question is only on the left.
- **Agent's call:** a finished agent keeps its `+4005 −755`, and a heavy agent keeps its `4.2 GB · npm run build` line
  while the strain warning shows.

The footer with the key hints goes. F11, Enter, 1–9 and the arrows still work.

## What is urgent

Only urgent items open under the number, and only they are counted in it. The rest are slow: they are the `can wait`
count, and a click on it opens them in the same place, under any urgent ones. A second click closes them.

| Urgent | Slow |
|---|---|
| an agent's ask; a finished agent's question | `chunk-due` |
| `dag-gate`, `escalation`, `dag-blocked` (a failed task included) | `learn-proposal` |
| **Agent's call:** `plan-review`, `run-unverified`, `run-land-held`, `run-queue-blocked` (a run is stopped until you act) | `session-ideas`, `council` |
| | **Agent's call:** `bug-reports`, `clean-slate`, `worker-orphan`, every `initiative-*`, and any kind not named here |

**Agent's call:** an ask whose answer went out stays as a quiet row until the agent moves on, as today, but no longer
counts in the number. The split is a pure function beside `needLabel` in `sidecarneeds.ts`, with a test per kind.

The council's rule holds: an agent that asks always shows, whatever the Cockpit's filter or lane.

## Runs

There is no Runs box. The line of a run's lead agent reads `run · 7 of 9 · 1h 34m` (`nodeLine` already says it) with a
small bar, one segment per task. Hovering the line shows the run's title. A run whose lead is not in the list adds to a
count on the left, `1 run`; a click opens the runs in Jarvis (the act `{ kind: "run" }`). A failed run is an urgent item.

**Agent's call:** a lead stays in the list for as long as its run is active, even when it has been idle for more than five
minutes (a lead idles between wakes). This is the one addition to today's scope: `wallAgentIds` takes the active runs'
leads, by the rule the Cockpit has in `withActiveRunLeads` (`cardgridlayout.ts`), under the same project filter; one sent
to the Background lane stays out, and its run is in the `1 run` count. Such a lead stands with the working agents, with
the working dot, and counts in no new way.

A run's workers have no line of their own while all is well. A worker gets one when it needs you: it asks, its last
message ends in a question, or it failed; the line goes when that is settled. Hidden workers still count in `3 working`,
so the count can be higher than the lines. A worker is an agent whose role in the run lineage is not `lead`
(`lineage.roles`, `runlineage.ts`). **Agent's call:** an agent another agent started outside a run (`wsh agents start`)
is not a run's worker and keeps its line. The rule sits in the scope function beside the lead's, with tests.

## Resources

Closed at first, in both forms. A click on the RAM and CPU figures in the title bar switches the body under the bar to
Resources and back, as the small form does today (`SidecarResourcesPanel`). In the full window that view keeps the three
columns side by side: charts, arcterm, other apps, with End task. While it is closed the page asks for no Resources
readings (the `resources` act with `open: false`).

**A wide wall (2026-12-21).** The person found a 1920 × 1080 wall half empty and asked for Resources there without a
click (board `Wall.dc.html` under `.superpowers/design/sidecar-machine/project/`, option A of two). From about 1650 CSS px
wide, the wall has a third column on the right: the three charts in a row, then arcterm's rows, then the other apps,
icons and End task as in the view. It is the view's own parts at their own sizes, scaled as one with CSS `zoom` so the
column is a third of the window's width (zoom 1 to 1.6); it shows only while the agents' list keeps 24 em beside the
left side (`resourcesColumnFor`, `sidecarlayout.ts`). While it shows the page asks for readings as the open view does,
so `pkg/resmon` reads the processes outside arcterm every 2 s; a hidden window (minimized, covered whole) asks for none.
The title bar's figures still open the full view over everything. Disks were drawn and dropped: the person did not
need them.

While Resources is open and something urgent waits, a line stands above it in both forms: `1 needs you`, with the name of
the agent (or the item's source) that has waited longest. A click on it goes back to the number and the question.
Resources never closes by itself. This extends the alert line the small form's view has for a failure or a strain
(`alertOf` in `frontend/tauri/sidecar.tsx`), which stays; slow items show nothing here.

The CPU figure in the title bar and the one in the chart must match. Today they have two sources: `GetMachineStats`
(`pkg/machinestats`) every 5 s, and the Resource Manager's snapshot (`pkg/resmon`) about every 2 s; the person's
screenshot shows 69% and 61% at once. **Agent's call:** while Resources is open, the title bar shows the chart's latest
reading; closed, it shows `GetMachineStats` as now. The strain model keeps its own input.

## RAM or CPU too high

The strain warning opens on the left, above any urgent item, with its Stop, Sleep and close buttons (`SidecarBand`,
redrawn in the new look). It does not count in the number. The coloured frame round the window stays as it is, with its
rules (`frameOf`) and rounded corners. **Agent's call:** the title bar's figure takes the warning colour as today, and
the core's "⚠ RAM high" line goes, because the warning says it.

## Look

arcterm's own colours: `background`, `surface-raised`, `border`, `accent`, `foreground`, `muted`, and `warning`,
`error`, `success` for state. The page already applies the arcterm theme (`useApplyCockpitTheme`), so it follows the
theme the person picked. The sans face everywhere, with `tabular-nums` for figures; no wide capitals.

The tick ring, glow, value rings, spokes, corner brackets and circuit lines go, with the `--color-hud-*` tokens once
nothing uses them (`frontend/tailwindsetup.css`). `DESIGN.md`'s Sidecar paragraph loses its HUD exception and keeps the
one for the ping. `sidecar.html`'s body colour before the page mounts changes to match.

Motion does not grow: a waiting item still pings, a new row arrives on `springReveal`, and nothing else repeats. A
question arriving does not move or shrink the right side.

## The small form

Board `Small.dc.html`, 340 × 640. The same design in one column: the number, the strain line or urgent items, the list
of agents, then the same small text at the bottom. The round dial goes. Each agent shows its name and state, not only a
dot. The rules for urgent, slow, runs and Resources are the same. **Agent's call:** the page scrolls in one place, the
urgent items and the agents together, while the number and the bottom text stay.

## Left to the builder

- Text sizes and the left side's width at each window size, from 1100 px to a full 4K screen. Names must be readable
  from across the room: at 1280 × 800 a name is 23 px on the board, against about 11 px today.
- How a long question fits on the left.
- Keys: up and down move through the items on the left, then the agents. Left and right are free. Enter opens, 1–9
  answers the selected ask, keyed by the ask as today.
- Removing what nothing uses: the orbit's geometry, `sidecarhud.tsx`, `sidecarhudmodel.ts`, the Resources band and their
  tests. Grep every import first.
- Whether the two forms share one component.

## Verification

- Unit tests for the urgent and slow split, the list's order, the keys and the selection.
- `scripts/cdp/scenarios-sidecar.mjs` changed to the new screens. A named step for each board, `Full` and `Small`, in
  both states, and steps for: a failed run, RAM critical, the slow items opened, a run on its lead with
  its workers hidden and one of them asking, Resources open and
  closed, an ask that arrives while Resources is open, and more agents than fit.
- A RAM reading after the change, in `docs/open-issues.md` "RAM watch" (budget 100 MB).
- A `CHANGELOG.md` entry, and lines in `docs/hand-checks.md` for what the scenarios cannot see.

## Context

- The council of 2026-11-17 agreed Sidecar must not look like the cockpit and must be easy to look at. The grey look and
  a list both move it closer, so the big number, large type, and no boxes or messages matter.
- Not in this work, from earlier sessions: quick-reply chips on a question row.
