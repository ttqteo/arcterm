# From your sessions: a list that stays fast with thousands of ideas

Date: 2026-12-15. Brainstorm: `.superpowers/brainstorm/session-ideas-list/brainstorm.json`.
Board: `.superpowers/design/session-ideas-list/project/Region.dc.html` (gitignored).

## Why

Opening Jarvis lags. The Brief's From your sessions region (`frontend/app/view/jarvis/sessionideasregion.tsx`,
`RegionBody`) draws every idea in review through `RevealRows` (`briefrowviews.tsx:57`), with no cap and no virtual
list. The person has 2958 ideas in review. Each `IdeaRow` holds two `motion` components, a lucide icon and 4–5 buttons:
about 6,000 motion components and more than 40,000 DOM nodes. Jarvis unmounts when the person leaves it (only the Agent
surface stays mounted), so each visit builds them all again.

The lag log on 2026-12-15 shows frames of 4.2 s (14:23), 9.4 s (15:23) and 8.3 s (16:13), mostly React render work
(`MessagePort.onmessage`) and forced layout.

The data, from `wsh sessionideas list --json`: 2958 in review, across 17 projects (arcterm 1397, mit-thesis 757,
SIEM 518, portfolio-journal 119, vnstock-js 48, then 12 smaller), 63 initiatives (1993 ideas have none) and 1106
sessions (at most 16 ideas each).

## The design

### Grouped by project

The region's list becomes one folded row per project, instead of one row per idea.

- A group row shows a chevron, the project name (`idea.project`), the number of ideas in review in it, and the day of
  its newest idea (`foundts`).
- Clicking the row opens or folds the group. The chevron turns as the "What was said" chevron does today.
- An open group shows its ideas indented under its row, each drawn as today's `IdeaRow` (gist, meta, What was said,
  Discuss or Go to agent, Keep, Drop). Nothing about a row changes.
- Groups are sorted by their newest idea, newest first. Ties break by project name.
- Inside a group, ideas keep `reviewRows`' order (leaving soonest, then newest found, then id).

### Show 20 more

- An open group draws its first 20 ideas.
- Under them, a button reads `Show 20 more · N left in <project>` while ideas are left. It adds the next 20.
  It uses the region's small button style (`SMALL_BTN`).
- Rows added by Show 20 more reveal with the existing `rowReveal` motion, as `RevealRows` does today.
- A Keep or a Drop removes its row, and the next idea moves up. A group keeps showing as many rows as it showed before,
  while it has that many.

### Remembered open groups

- The set of open projects survives leaving Jarvis and coming back, in a module-level jotai atom (Jarvis unmounts on
  switch; architecture.md "Agent surface rules": survival-worthy state lives in a per-entity atom). It lasts for the
  app's session; it is not written to disk.
- The number of rows shown is not kept. On each visit every open group starts again at 20.
- A remembered project that has no ideas in review any more is shown as no group (nothing to open).
- On first use, every group is folded.

### What stays as it is

- The region header: the total count (2958), the scan meta, Scan now, and `Go through N with an agent` over every idea
  in review.
- The scan progress, stop, leaving panels, the empty line and the Sessions scanned fold.
- `useFocusRequest` and the `sessionideas` address still land on the region.
- The 4.3 MB `sessionideasget` read. It is out of scope: the render was the lag, not the read.

## Where the code goes

- `frontend/app/view/jarvis/sessionideasmodel.ts`: a pure `projectGroups(rows)` that groups `reviewRows(data)` by
  project, sorted as above, each group with its name, count, newest `foundts` and its rows. Tests beside it in
  `sessionideasmodel.test.ts`: grouping, the order of groups and ties, the order inside a group, an empty list.
  A pure helper for the Show 20 more label and the shown slice, tested the same way.
- `frontend/app/view/jarvis/sessionideasregion.tsx`: `RegionBody` draws the groups instead of `RevealRows` over every
  row; a `ProjectGroup` component holds the shown count in local state and draws its rows with `RevealRows`.
- The atom for the open set lives beside `sessionIdeasAtom` in `sessionideasstore.ts`, or in the region file like
  `offerDismissedAtom`.
- `CHANGELOG.md`: one `Fixed` line (Jarvis opens fast with thousands of session ideas) and one `Changed` line (ideas
  from your sessions are grouped by project).

## Verify

- `task check:ts`, and `npx vitest run frontend/app/view/jarvis/sessionideasmodel.test.ts`.
- A CDP scenario that shows the region with a fixture of 2000+ ideas across several projects: the groups folded, one
  group open with 20 rows and its Show 20 more button, then 40 rows after one press.
- Measure the time to open Jarvis with that fixture before and after the change, and put both numbers in the commit
  message.
