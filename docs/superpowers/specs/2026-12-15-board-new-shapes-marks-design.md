# Board: show where new shapes landed

Date: 2026-12-15. Status: design, from a brainstorm (`.superpowers/brainstorm/board-new-shapes/brainstorm.json`).
Mockup: `.superpowers/design/board-new-shapes/project/Marks.dc.html` (the blink, the outline and the tags, playing on a
loop). The decisions made while planning the build are in the last section, "Decisions made in planning"; the builder
notes above it were updated to match them.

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
with no tag, so it still shows something. Shapes that share an Excalidraw group (an icon's parts, a chart's shapes) are
marked as one: one outline around the group, one tag. A graph's group box is not an Excalidraw group: it and its members
are marked each on its own. Free text and every other shape is marked on its own. (Agent's call, builder question 3.)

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

- **Keep the shapes beside the unread mark.** Per drawing that went unread, keep the ids of the shapes added and changed
  since you last saw it, and which is which, in a state of its own next to the unread drawings (decision 1). A shape
  added and then changed while you were away stays "New". Both landing paths write it: the open canvas
  (`boardcanvas.tsx`, the `apply` of `registerLiveBoard`, where `afterLanding` gives `unread`) and a closed board's
  applier (`boardapplier.ts:66-85`). The unread drawings' own state (`boardunread.ts`, `board.unread`) does not change,
  so state saved before this change loads as it did, as drawings with no shapes to mark. A drawing gone from the board,
  a deleted board and an undo (`turnDrawings`) drop the drawing's shapes as they drop its dot.
- **A turn's added ids apart from its changed ids.** A History press needs to know which of a turn's shapes are new.
  Today a turn keeps one `shapeids` list. The landing also returns what it marks, the added ids and the changed ids, the
  ack sends them, and the turn keeps them (`marks`, decision 2: `CommandBoardAnswerAckData`, `BoardTurn` in
  `wshrpctypes_board.go`, `Landing` and `Answered` in `drawer.go`), then `task generate`. A turn from before this change
  marks its shapes with the outline and no tag. A move answer (`boardmodel.ts:884-899`, whole drawings moved) and an
  answer that made a new drawing mark nothing.
- **Its own mark layer.** Draw the marks in the `PointerGlow` overlay with an atom of their own, not `boardGlowAtom`,
  which link hover clears. The blink reuses the flash's look and timing.
- **Start.** On a dot: once the drawing is in view on a seen canvas and the view has been still for a moment (about
  400 ms with no ease, pan or zoom), so a drawing you pan into by hand marks once you stop, not on the frame it enters
  (`boardcanvas.tsx:618-624`; `syncView` skips mid-ease frames). The dot clears as today, at the read; the drawing's
  shape ids stay until the marks have shown, and are dropped then. On a History press: after its ease ends. Shapes
  deleted or undone since are skipped; with none left, nothing is marked. (Agent's call, builder question 4.)
- **Clear.** Your press, wheel, trackpad pinch (WebKit sends it as gesture events, not wheel) or key on the canvas, or
  leaving the drawing. The canvas's own eases (a fit, a pick, a part) never clear it.
- **Motion** (`element/motiontokens.ts`): the blink as the flash does today; the outline and the tags fade in after the
  blink and fade out on clear with `microFade`. Reduced motion: no blink, the outline and tags show at once.
- **Colors** come from `@theme` tokens (`accent`, `background` for the tag's text), never raw hex.
- **Tests.** Pure logic in `.ts` with tests beside it: the new shapes' state (add, merge New over Changed, a new
  drawing marks nothing, keep live, clear, drop, parse what storage holds), which shapes a History turn marks, how marks
  group and tag, and the redraw's matching.
- **Check on screen.** A CDP scenario step opens a drawing with unread shapes and finds the outlines and their tags
  (New and Changed), and one presses a History row and finds that turn's marks. Put it in a scenario file of its own:
  `scripts/cdp/scenarios-boards-chat.mjs` has uncommitted changes in the main checkout.
- **CHANGELOG.** One line under Added, for the user: opening a drawing with a dot, or pressing a turn in History, now
  marks the shapes that were added or changed.

## Decisions made in planning

Made by the agent that planned the build (an autonomous run, nobody at the cockpit), each with why.

1. **The new shapes live in their own state, not inside `BoardUnread`.** `boardnewshapes.ts` (pure) and a second atom in
   `boardunreadstore.ts`, kept in localStorage under `board.newshapes`: per board key, per drawing id, `{ fresh?: true,
   added: string[], changed: string[] }`. Why: the dot and the shapes live for different lengths of time (the dot clears
   at the read, the shapes when the marks have shown), and four readers take "a board has an entry in `board.unread`"
   to mean "it has a dot" (`activenav.ts`, `agenttree.tsx`, `treepeek.tsx`, `boardstrip.tsx`). Keeping a read drawing's
   shapes in that map would have shown dots and kept tree rows for drawings already read, or meant changing all four.
   Old saved state needs no parse path: `board.unread` keeps its format, and `board.newshapes` starts empty.
2. **The wire carries `marks: { added, changed }`, not only the added ids.** A Go struct `BoardShapeMarks { Added,
   Changed []string }` sent as a pointer field `Marks` on `CommandBoardAnswerAckData` and kept on `BoardTurn` (and
   `boarddrawer.Landing`). Why: after a redraw, `shapeids` still lists every shape of the drawing, and the shapes that
   matched a replaced one are neither New nor Changed, so Changed cannot be worked out as `shapeids` minus the added ids.
   And a landing that marks nothing (a new drawing, a move, a redraw that changed nothing) must still be told from a
   turn from before this change: the pointer is there (`"marks":{}`) on every landing from now on, and absent on old
   turns. `shapeids` keeps its meaning (Show, `wsh board draw`). A retry that clears a turn's drawing clears its marks.
3. **What a landing marks is decided at the landing.** `applyAnswer` returns `marks`: empty for a move and for a new
   drawing (a new drawing marks nothing); for an edit, the added shapes (bound text left out) that are still on the
   board, less the redrawn shapes that matched a replaced one, and the updated shapes still on the board that are not
   added. So History never has to guess whether a turn made its drawing: an empty `marks` marks nothing.
4. **A new drawing stays "fresh" until it is read.** Landing on a drawing that was not on the board before stores
   `{ fresh: true }` for it; a later edit that lands on a fresh drawing leaves it fresh; the read of a fresh drawing (it
   is in view on a seen canvas) drops its entry, since it has nothing to mark. Taking the marks of a fresh drawing shows
   nothing.
5. **The redraw matches units, and arrows by their ends.** `boardredraw.ts` matches the shapes the redraw replaced with
   the ones it drew, unit by unit: the shapes of one Excalidraw group (outermost group id) are one unit, keyed by their
   members' kinds and texts; an arrow or line outside a group is keyed by its kind, its label and the texts of the units
   bound at its two ends; any other shape by its kind and its text (a container's bound text, a text's own text,
   whitespace collapsed). Equal keys pair in scene order. Why: an icon is several shapes (a holder, strokes, a label)
   whose strokes have no text, so matching shape by shape would pair one icon's strokes with another's; and every
   unlabelled arrow has the same kind and text, so an arrow added between two existing nodes would otherwise take the
   "New" from an arrow that was already there. Colour, size and place are not compared: a node moved or recoloured by a
   redraw is not marked.
6. **Grouping and tags on screen (`boardmarks.ts` `marksToShow`).** Only shapes on the board count (a bound text's id
   stands for its container; frames and deleted shapes are dropped). The shapes of one outermost Excalidraw group are
   one mark around the whole group; its tag is "New" when every shape of the group was added, else "Changed". On this
   board an icon is a group (`boardlayout.ts` sets `groupIds` on an icon's parts) and so is a chart (`chart.go`
   `chartShapes` puts all of a chart's shapes in one group), so a chart is one mark; a graph's group box is a shape of
   its own, with no Excalidraw group. Arrows and lines outside a group are shown only when nothing else is marked, then outlined with no tag. A turn
   from before this change (no `marks`) is outlined with no tag, unless its shapes are every shape of their drawing (a
   turn that made its drawing, which an old turn cannot say): then nothing is marked.
7. **Timing on the canvas.** On a dot: the canvas arms a 400 ms timer while the drawing in view has shapes waiting and
   the canvas is seen; any change of view, or of the drawing in view, arms it again; when it fires with nothing easing it
   takes the drawing's shapes (they are dropped then, whether or not any is left to show) and shows them. On a History
   press: the row writes a request beside its pick (same `ts`), and the canvas shows it the first time the view is at
   rest with that drawing in view after the pick's ease, also when the ease did not move the view. Clear: a pointer
   press, a wheel or a key on the canvas, a trackpad pinch (`gesturestart`, caught on the document in the capture phase
   as the canvas's pinch effect does), the drawing in view changing, and the canvas closing. When a History press moves
   to another drawing, the change of drawing clears the old marks first, then the held request shows. Pending shapes are
   not cleared by your input: they start once the view is still again.
8. **The tag shows with the outline**, as the spec says (the mockup fades it in with the blink): both fade in with
   `microFade` as the blink ends, and under reduced motion there is no blink and both show at once. Reduced motion is
   read from `matchMedia("(prefers-reduced-motion: reduce)")` when a new set of marks arrives: motion's
   `useReducedMotion` reads it once at mount (`collapsiblerail.tsx:151`), and `MotionConfig` alone would still play the
   blink's opacity. The tag's bottom sits 2 px above the outline's top-left
   corner, as in the mockup: 10.5 px, weight 600, `bg-accent text-background`, `rounded-[4px] px-1.5`, line height 15 px.
   The outline is `border-2 border-accent/70 rounded-[8px]`, standing 5 px off the shape, as the glow and flash do.
9. **The CHANGELOG line is not `<!-- big -->`.** It adds to the board's unread marks rather than being a feature someone
   opens the app to try, and a big line needs a picture that only the run's own Final could take, after the Verify that
   would fail on its missing file.
10. **A redraw carries a waiting tag over to the shape that replaced it.** When a shape still waits as New or Changed
    on a drawing you have not seen and a later graph redraw replaces it with a shape that matches it (decision 5), the
    new shape takes its tag, so the redraw does not lose it. The matching pairs element with element (within a matched
    unit, members pair in order of their own keys), and the landing returns `renamed`, each replaced id that matched to
    the redrawn id that took its place. `landNewShapes` renames the drawing's waiting ids through it before it merges the
    landing's own marks. `renamed` stays in the frontend (`AnswerResult`): a History turn marks only what that turn did.
