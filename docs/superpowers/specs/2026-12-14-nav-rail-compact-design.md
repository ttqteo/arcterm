# A tidier nav rail: icon-only by choice

Date: 2026-12-14. Status: design, from the brainstorm `.superpowers/brainstorm/nav-rail-compact/`.
Board: `.superpowers/design/nav-rail-compact/project/Rail.dc.html` (today's rail beside the icon-only rail).

## Why

The nav rail (`frontend/app/view/agents/navrail.tsx`) has grown to up to 15 items: 6 surfaces (Cockpit, Jarvis,
Agent, Usage, Study, Library), 2 tools (Code, Diff), up to 3 pinned apps, then Note, Translate, Setup and Settings.
Each item is an icon over a 10px label. With pinned apps the column is full. The person uses nearly all of it (only
Code is rare), so the rail gets smaller by dropping labels, not by hiding items.

## What it does

- **Icon-only by choice.** A "Show labels" choice. Off: the rail uses its existing 56px narrow mode (no labels) at
  every window width. Each item keeps its name in its `title` tooltip and `aria-label`, which it already has
  (navrail.tsx `renderItem`, the Note and Translate buttons, `RailAppItem`). Every item stays on the rail.
- **Two states.** Show labels on works exactly as today: labels show, and hide by themselves when the window is under
  900px (`navrailwidth.ts` `NAV_NARROW_WINDOW_PX`, `navRailCollapsed`). Show labels off: icons only at every width.
  There is no "always labels" state.
- **Default: on.** Nothing changes until the person switches it.
- **Two places to switch it, always in step:**
  - A right-click on any part of the rail except a pinned app opens a small context menu with one checkable item,
    "Show labels". A pinned app keeps its own menu (`RailAppItem`'s Unpin / Move / service menu). Agent's call: any
    part of the rail, items included, not only its empty space.
  - Settings → Appearance gets a new card, "Nav rail", with one `Toggle` row "Show labels"
    (`settingspages/appearance.tsx`, `SettingCard` / `SettingRow` / `Toggle` from `settingsui`).

## How it is built

- One jotai atom for the choice, saved to localStorage the way rail pins are (`railappsstore.ts` `railPinsAtom`).
- A pure helper beside `navRailCollapsed` decides the rail's state from the choice and the window width
  (labels off → collapsed; labels on → `navRailCollapsed(width)`), with a test in `navrailwidth.test.ts`.
- Both readers of the rail width use that helper with the atom: `navrail.tsx` (its `narrow` state, now also
  re-computed when the atom changes, not only on resize) and `agentrailpanel.tsx:712` (`wideWidthMax(win, … ? 56 : 78,
  treeWidth)`), so the Agent list is sized for a 56px rail when labels are off.
- The context menu uses the app's `ContextMenuModel`, as other menus do.
- Agent's call: the 78px ↔ 56px change snaps, as the resize path does today. Animating it would animate the Agent
  surface's terminal grid width, which AGENTS.md forbids.
- Agent's call: existing CDP scenarios that expect a 78px rail stay valid, since the default is on and CDP runs on a
  fresh vault.

## Checks

- Unit: the helper's four cases (labels on/off × wide/narrow window).
- `task check:ts`.
- CDP: a scenario that turns labels off at a wide window and shows the 56px rail with no labels, and the Appearance
  card with its Toggle.
- `arc:ux-check` watches the width change from 78px to 56px and back.
- `CHANGELOG.md`: one line under `Changed`, for example "The nav rail can drop its labels to take less room:
  right-click the rail, or Settings → Appearance → Nav rail."

## Not in scope

A More menu, merging Note and Translate, folding pinned apps, tighter rows, hiding the whole rail. The judge dropped
or ranked these below icon-only: each hides items the person uses, or saves little height.
