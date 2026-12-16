# Agent right-click menu: Close, and Delete a level down

Status: built on branch `feat/agent-close-menu` (tip `d24eef165`), not merged into `main` yet. No implementation work is
left, so this spec needs no run: the session that built it merges the branch once the person says so.

## Context

1.18.19 (2026-12-14) renamed "Close agent" to "Archive" and put a red Delete right under it. The row menu in the Agent
sidebar grew to 12 rows. The person asked for two things: Delete on a second level, and Archive called Close.

## Decisions

### The word

- The action that stops an agent or a run and keeps its conversation in History is called **Close**.
- This holds everywhere it is offered: the sidebar row menu, the agent header and its menu, the card menu, the board
  bubble menu, dialogs, toasts, picked rows, finished runs, the Review page, the Chat chip ("close agent" / "đóng agent"),
  the keyboard shortcut's label and the docs.
- What it does is unchanged: the conversation stays in History and `Ctrl+Shift+T` reopens it. It asks first only for a
  working agent, a lead with a run, or a terminal.
- Initiatives keep the word **Archive**: that is a different action.

### The sidebar row menu

First level, in order:

1. Rename, Pin to top, Mark for later, Mark as unread, Move to block ›
2. Open in split, Sleep, Remove from board (a board's bubble only), More ›
3. A lead's run items, when the agent leads a run
4. Cancel run (a lead only), Close

**More ›** holds Duplicate, Copy name, Copy id (with the short id beside it), a separator, then the red Delete.

- Delete shows only for a Claude agent with a transcript, outside a run (`canDeleteAgent`). It still asks first.
- Delete is off while the agent wakes, as Close is.

### The other menus

Agent's call: Delete is under More in every agent menu, so its place is the same everywhere.

- Board bubble: More holds Copy name, Copy id, Delete.
- Cockpit card: More holds Copy name, Copy id, Delete.
- Agent header: More holds only Delete, and is left out when the agent cannot be deleted.
- A run's worker or stage row has no More: it has nothing to put there.

### Submenus stay in the window

Agent's call: More sits near the menu's end, so its submenu could run past the window's bottom and cut Delete off. A
submenu is now lifted just enough to fit, with an 8px gap, and never above the window's top (`submenuTop`). This applies
to every context menu.

## Checks

- Unit tests: `contextmenu.test.ts` (`submenuTop`), `agentrowmodel.test.ts` (More, Delete and Close in the card menu), and
  the label tests in `sessiondelete`, `consumers`, `reviewmodel`, `runorigin` and `chatsuggest`.
- `task check:ts`.
- CDP scenario `tree-multi-close`, step 4b: the row menu ends with More then Close, the moved items are not on the first
  level, and More opens inside the window.

Results on 2026-12-16: the related unit tests and `task check:ts` passed. `tree-multi-close` passed 7 of 8 steps, 4b
included. Step 5 (ticking a row's checkbox on hover) failed; the row was probably still moving when it was clicked, which
is not proven. Delete under More and the submenu lift were not seen on screen: both are in `docs/hand-checks.md`.
