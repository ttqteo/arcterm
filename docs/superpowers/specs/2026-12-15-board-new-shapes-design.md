# Board: show where new shapes landed

Date: 2026-12-15. Status: design, from a brainstorm (`.superpowers/brainstorm/board-new-shapes/brainstorm.json`).
Mockup: `.superpowers/design/board-new-shapes/project/Marks.dc.html` (the blink, the outline and the tags, playing on a
loop).

## Why

The drawer adds shapes to a drawing that already exists, or changes some of its shapes. The drawing gets the unread dot
in the drawings strip, but you can't tell where in it the new or changed shapes are. A drawing of 100+ shapes, fitted
whole, shows its text at 6-7px, so a change is hard to find by eye. A press on a turn in History has the same problem: it
goes to the turn's drawing, but nothing says which shapes the turn edited ("8 changed").

## What the board does today

- The unread mark is one id per drawing (frame), kept in localStorage (`boardunread.ts`, `boardunreadstore.ts`). The
  strip draws a 6px dot after the drawing's title (`boardstrip.tsx:401`).
- Each landing knows the shapes it added or changed: `landAnswer` returns `shapeIds` (`boardmodel.ts:159`, "added +
  changed"; built at `boardmodel.ts:906-956`: added shapes without bound text, then each updated id). They go back to
  wavesrv in the ack (`boardapplier.ts:267`) and the turn keeps them (`BoardTurn.ShapeIds`,
  `pkg/wshrpc/wshrpctypes_board.go:238`; `Drawer.Answered`, `pkg/boarddrawer/drawer.go:297`). The board itself does not
  keep them with the unread mark.
- History (`boardhistory.tsx`) is one list for the whole board, newest first. A press on a drawn turn eases to its whole
  drawing (`boardPickAtom`) and marks nothing.
- An overlay already marks shapes without touching the scene: `PointerGlow` (`boardpointerglow.tsx`) draws a steady
  outline (`boardGlowAtom`) and a one-time 1.6 s blink (`boardFlashAtom`), following pan and zoom through the canvas's
  view store. Chat phrase clicks (`showPointed`, `boardcanvas.tsx:1027-1050`) and board links (`boardcanvas.tsx:737`)
  use it. Link hover writes and clears `boardGlowAtom` (`boardcanvas.tsx:753-778`).

## The design

### When the shapes are marked

Two moments mark shapes, the same way:

- **You open a drawing that has the unread dot.** The shapes the drawer added or changed since you last saw it are
  marked.
- **You press a drawn turn in History.** The canvas goes to its drawing, as today, and that turn's added and changed
  shapes are marked.

A landing you watch live is not part of this: it is not marked.

A brand-new drawing marks nothing: its dot already says the whole drawing is new, and tagging every shape "New" would
cover it. So opening a new drawing with the dot, or pressing in History a turn that made a drawing, marks no shape. An
edit that lands on a new drawing before you have seen it leaves it as a new drawing: still nothing marked. (Agent's
call, builder question 2.)

### How they are marked

When the drawing settles in view, its marked shapes blink once in the accent outline (the existing 1.6 s flash), then
keep a quieter outline (2px accent at 70%) until you click, scroll, zoom or leave the drawing.

### What the mark says

A small tag sits on each marked shape's outline: **"New"** on a shape the drawer added, **"Changed"** on one it changed.
The tag comes and goes with the outline. It is drawn in screen pixels, so it reads at any zoom, and sits at the
outline's top-left: Excalidraw draws a linked shape's link icon at the top-right (`boardlinks.ts:139`).

Arrows and lines get no outline and no tag of their own: an arrow's outline is its bounding box (`shapeRects`,
`boardpointers.ts:266`), which can span half the drawing. A turn that only added or changed arrows or lines outlines them,
with no tag, so it still shows something. Shapes that share an Excalidraw group (an icon's parts, a graph's group box and
its members) are marked as one: one outline around the group, one tag. Free text and every other shape is marked on its
own. (Agent's call, builder question 3.)

### A drawing redrawn from a graph

An edit with `"edit": true` and a `graph` draws the whole drawing again: `clearDrawing` deletes every shape in the frame
(`boardmodel.ts:751-762`) and the graph's shapes arrive with fresh ids (`boardconvert.ts:37-39`), so every shape reads as
added. The drawer's prompt makes this the normal way to change a flow or architecture drawing
(`pkg/boarddrawer/drawer-prompt.md:168-190`).

Such a redraw is matched by text (builder question 1, your answer). At landing, each redrawn shape is compared with the
shapes it replaced in the same drawing, which are still in the scene then (deleted by `clearDrawing`, with their bound
text). A redrawn shape whose kind and text match a replaced one is not marked; the rest are marked "New". A node whose
label was reworded therefore says "New", not "Changed". When two replaced shapes have the same kind and text, each one
matches one redrawn shape, in order. Arrows and lines follow the rule above for connectors. The matching is pure, in a
`.ts` with tests beside it.

## For the builder

- **Keep the shapes with the unread mark.** Per unread drawing, keep the ids of the shapes added and changed since you
  last saw it, and which is which (`boardunread.ts`). A shape added and then changed while you were away stays "New".
  Both landing paths write it: the open canvas (`boardcanvas.tsx`, the `apply` of `registerLiveBoard`, where
  `afterLanding` gives `unread`) and a closed board's applier (`boardapplier.ts:66-85`). State saved before this change
  (plain lists of drawing ids, `parseBoardUnread`) still loads, as drawings with no shapes to mark. `keepLive`,
  `clearUnread`, `dropBoard` and an undo (`turnDrawings`) keep working on the new shape.
- **A turn's added ids apart from its changed ids.** A History press needs to know which of a turn's shapes are new.
  Today a turn keeps one `shapeids` list. The landing also returns the added ids, the ack sends them, and the turn keeps
  them (`CommandBoardAnswerAckData`, `BoardTurn` in `wshrpctypes_board.go`, `Landing` and `Answered` in `drawer.go`),
  then `task generate`. A turn from before this change marks its shapes with the outline and no tag. A move answer
  (`boardmodel.ts:884-899`, whole drawings moved) marks nothing.
- **Its own mark layer.** Draw the marks in the `PointerGlow` overlay with an atom of their own, not `boardGlowAtom`,
  which link hover clears. The blink reuses the flash's look and timing.
- **Start.** On a dot: once the drawing is in view on a seen canvas and the view has been still for a moment (about
  400 ms with no ease, pan or zoom), so a drawing you pan into by hand marks once you stop, not on the frame it enters
  (`boardcanvas.tsx:618-624`; `syncView` skips mid-ease frames). The dot clears as today, at the read; the drawing's
  shape ids stay until the marks have shown, and are dropped then. On a History press: after its ease ends. Shapes
  deleted or undone since are skipped; with none left, nothing is marked. (Agent's call, builder question 4.)
- **Clear.** Your press, wheel or key on the canvas, or leaving the drawing. The canvas's own eases (a fit, a pick, a
  part) never clear it.
- **Motion** (`element/motiontokens.ts`): the blink as the flash does today; the outline and the tags fade in after the
  blink and fade out on clear with `microFade`. Reduced motion: no blink, the outline and tags show at once.
- **Colors** come from `@theme` tokens (`accent`, `background` for the tag's text), never raw hex.
- **Tests.** Pure logic in `.ts` with tests beside it: the unread state with shapes (add, merge New over Changed, keep
  live, clear, parse the old format) and which shapes a History turn marks.
- **Check on screen.** A CDP scenario step opens a drawing with unread shapes and finds the outlines and their tags
  (New and Changed), and one presses a History row and finds that turn's marks. Put it in a scenario file of its own:
  `scripts/cdp/scenarios-boards-chat.mjs` has uncommitted changes in the main checkout.
- **CHANGELOG.** One line under Added, for the user: opening a drawing with a dot, or pressing a turn in History, now
  marks the shapes that were added or changed.
