# New agent: the button row beside Launch agent

Date: 2026-12-22. Changes section 3 of `2026-12-17-new-agent-task-card-design.md` (the card's button row).
Mockup: `.superpowers/design/launcher-button-row/project/ButtonRow.dc.html` (local, not in git).

## Problem

The New agent card puts everything on one row: four icons (attach, flag, worktree, command), the busy or blocker words,
the account label, the model label and Launch agent. Since `c8931f99d` the account has a label of its own, and the row is
short of room. The account and model labels both shrink, so the person sees `quang.tt@m…` and `O…`.

Estimated from the classes and a screenshot, not measured in the app: about 510px inside the row, about 220px left for
two labels that need about 315px.

## Decision

Keep one row. The four icons become one `+` button that opens a menu. The account and model labels take the freed room
(about 95px).

Not chosen: account and model on a second row in the card (picked first, then changed by the person); shorter words on
the same row.

## The row

Left to right: `+`, free room holding the busy or blocker words at its right, account, model and effort, Launch agent.
Launch agent keeps its `Enter` hint.

- The account label loses its 140px cap and shows the full label when there is room.
- When the row is short of room, the blocker words shrink first (as today), then the account. The busy words, the model
  name and the effort keep their width. A raw model id from `settings.json` still truncates at 240px.
- Known limit: with `CPU busy` on the row a long email may still be cut. The full label is in the tooltip and the menu.
- With one account there is no account label, as today.

## The `+` menu

It opens over or under the button by the room there is, as `CardPopover` does. Its rows, top to bottom:

| Row | What it does |
|---|---|
| Attach files (`Ctrl+U`) | Opens the file picker and closes the menu. |
| Add a flag › | Opens the agent's flag list beside the menu. Several can be ticked; the lists stay open. |
| Worktree | Turns the worktree on or off. A check shows when it is on. |
| Show command | Shows or hides the command strip. A check shows when it is on. |

- Agent's call: picking Worktree or Show command closes the menu, so the row it opens in the card is in view.
- Agent's call: flag rows keep today's content (the flag and its description); the mockup draws the flag names only.
- Agent's call: "Remember these flags for the next agent" stays at the foot of the flag list, as today.
- Agent's call: the flag list opens on the side of the menu with room. When neither side has enough, it narrows and is
  clamped to the window.
- A row the agent does not have is left out: no flags in the agent's catalog, or no worktree on a resume or with No folder.
- What is on stays visible in the card as today: flag chips, the branch row, the command strip. The `+` has no count.
- `Ctrl+U` still attaches without the menu.
- Escape closes the flag list first, then the menu, then the dialog. A press outside closes both lists.
- Focus returns to the dialog when a list closes, so its keys keep working.

## Which kinds change

Every agent with a Task box (Claude, Codex, Antigravity and the others) gets the `+`, for a new session and a resume.
Terminal, Quick run, Orchestrate, Tool and Council keep their rows as they are.

## Where the code is

- `frontend/app/view/agents/launcheragentfields.tsx`: the four buttons (`tools`), the flag popover, the branch row.
- `frontend/app/view/agents/launchercard.tsx`: the row's layout and shrink order, `CardPopover`.
- `frontend/app/view/agents/launchermodelpicker.tsx`: the account label's cap and both labels' shrink.
- `frontend/app/view/agents/launcher.ts`: `launcherKey` and `LauncherInner`, which decide what Escape closes first.

Which menu rows show is pure logic: extract it, with a test beside it.

## Checks

- Unit tests: the menu's rows per agent, resume and No folder; the Escape order.
- CDP: scenarios in `scripts/cdp/scenarios.mjs` that press `data-launcher-attach`, `data-launcher-command-toggle` or the
  flag and worktree buttons open the `+` menu first. A named step shows the menu open with the flag list beside it, and
  asserts that the model label is not truncated with a full email account and with `CPU busy` on.
- `docs/guide/agent.md`, where it describes this row, and one `CHANGELOG.md` line under Changed.
