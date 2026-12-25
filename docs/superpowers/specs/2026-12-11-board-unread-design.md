# Unread state for boards

Brainstorm: `.superpowers/brainstorm/board-unread/brainstorm.json` (2026-12-11).

## Intent

When the drawer adds or changes a drawing you have not looked at, the board shows it as unread. Today a missed toast
leaves no trace, and the "new" chip lives only while the canvas is open.

## What runs today

- The drawings strip (`frontend/app/view/boards/boardstrip.tsx` `DrawingsRow`) shows a muted "new" word on a chip whose
  id is in `state.fresh` (`boardDrawingsAtom(boardId)`).
- `fresh` is set by `boardcanvas.tsx` when an answer lands a new drawing while the view is not following
  (`boarddrawings.ts` `afterLanding`), and loses an id once that drawing is in view (`rowState`). It lives only in the
  open canvas's memory.
- An answer lands one of two ways, both from `land()` in `boardapplier.ts`: on an open canvas (`live.apply`, the
  `registerLiveBoard` handler in `boardcanvas.tsx`), or straight into the file (`saveToFile`).
- A closed board gets no mark. The only signal is one toast, "The drawer drew on <board>", for a drawing an agent asked
  for, skipped when that agent is focused (`boardapplier.ts` `toastRequest`).
- The board row in the agent list (`agenttree.tsx` `BoardRow`) shows only the pen and the name.
- Unread agent turns: a count badge in `bg-unread`, a bold bright name (`agenttree.tsx` `unreadBadge`), kept in
  localStorage by `unreadagentsstore.ts`.

## Design

### What makes a drawing unread

A drawing becomes unread when the drawer **adds** it or **changes** it (the answer's `drawingid`). It stays unread until
the canvas shows it **in view**. A drawing that lands while an open canvas follows it is fitted into view at once
(`afterLanding` returns `fit`), so it never turns unread; the same holds for an edit of the drawing in view.

**Agent's call (builder question 1):** "in view" means a person can see it. A canvas counts as seen only while its
surface is shown and the window is focused, as `unreadagentsstore.ts` does for agent turns. A canvas that is mounted but
hidden (the Agent surface under `display:none`, `cockpitshell.tsx:228`; a minimized or unfocused window) marks a landing
drawing unread even when following, and does not clear marks until it is seen again. The add decision takes that
visibility next to `following`, and the clear in `syncView` takes the same gate.

### Where it is kept

The canvas's "new" list moves out of the canvas into one store, saved in localStorage the way `unreadagentsstore.ts`
saves unread agent turns:

- A pure module (e.g. `boardunread.ts`, with `boardunread.test.ts` beside it) holds the logic: a map from board key
  (`<project>/<boardId>`) to the unread drawing ids, with add, clear-in-view, drop-gone-ids, count, and load and save
  that survive a missing or throwing localStorage.
- A thin store (e.g. `boardunreadstore.ts`) exposes it as a jotai atom and writes it back to localStorage on change.
- **Adding.** Both landing paths add the drawing id:
  - the open canvas: where `afterLanding` returns `fresh` today, plus an edited drawing out of view (today an edit out
    of view is not marked; `afterLanding` gains that case);
  - the closed board: `saveToFile` compares the drawings before and after `landAnswerInFaces` (as the live path does
    with `drawingsOf`) and adds the new drawing, or the answer's `drawingid` for an edit.
- **Clearing.** The open canvas removes the drawing now in view, as `rowState` drops it from `fresh` today.
- **Gone drawings.** When the canvas publishes its drawings, ids no longer on the board (an undone turn, a frame deleted
  by hand) drop out. A board that is deleted drops its whole entry.
- **Undo. Agent's call (builder question 4):** an undo clears the marks it makes stale on both paths (`undoBoardTurn`
  live, `undoInFile` closed): after the undo, ids no longer in the resulting scene drop out, and an undone edit drops the
  mark of the turn's `drawingid`, since the drawing is back to what you last saw.
- `BoardDrawings.fresh` reads from the store instead of the canvas's own state, so the strip and the row agree.

### The board row

While a board has unread drawings, `BoardRow` shows a round `bg-unread` badge with how many drawings are unread, and the
board's name turns bold and bright: the same classes as an agent row's `unreadBadge` and name. The badge has an
`aria-label` ("2 drawings not seen yet").

**Builder question 2 (yours):** a board with unread drawings stays in the agent list, as an unread council does
(`councilInTree`). `treeBoards` (`agentsidebarmodel.ts:515`) takes the unread store as an input and keeps such a board
listed even after its row was closed, its agent ended or its chat started a newer board; it leaves by the usual rules
once all its drawings are seen. Tested in `agentsidebarmodel`'s tests and shown in the CDP scenario.

**Agent's call (builder question 3):** the collapsed sidebar's peek row (`treepeek.tsx:348`), which copies `BoardRow`,
shows the same badge and bold name.

### The drawing chip

In the drawings strip, a chip for an unread drawing shows a small round `bg-unread` dot after its title, in place of
today's muted "new" word. It has no number: a chip is one drawing.

**Added 2026-12-25:** the row scrolls sideways, so on a board with many drawings a new one's chip lands past the row's end
and its dot with it. While any drawing but the one in view is unread, the strip ends in a button, "1 new →"
(`boardstrip.tsx` `NewDrawingButton`), outside the part that scrolls. A press goes to the nearest unread drawing after the
one in view, else the nearest before it ("← 1 new"); `boardunread.ts` `nextUnread` picks it. It shows even when the
chip's dot is in sight, so it needs no measuring of the row.

### Kept across restarts

The store is saved in localStorage, so a restart or a reload keeps the marks.

### Not changed

- The toast "The drawer drew on <board>" stays as it is.
- **Builder question 3 (yours):** board unread shows only on the board row, the peek row and the drawing chips. It does
  not feed the nav rail's Agent badge (`navrail.tsx`), the dock badge (`dockbadge.ts`), the next-unread key
  (`bindings.ts`), Library's board cards or the Sidecar wall.

## Left to the builder

- Colors only from `@theme` tokens (`bg-unread`, the agent row's text classes).
- Pure logic tested in `boardunread.test.ts`: add, clear in view, count, drop gone ids, drop a deleted board, load from
  empty or broken storage.
- A CDP scenario shows the badge and bold name on the row of a board that is not open, and the dot on an unread chip,
  and that the dot clears when the drawing comes into view.
- A `CHANGELOG.md` line under `Added`.
