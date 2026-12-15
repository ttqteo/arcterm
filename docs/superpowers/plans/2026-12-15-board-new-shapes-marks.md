# Board: show where new shapes landed

When the drawer adds to or changes a drawing you have not seen, opening it (or pressing that turn in History) blinks
the added and changed shapes once, then keeps a quieter outline with a "New" or "Changed" tag until you press, scroll,
zoom, type or leave the drawing. Every decision the tasks rely on is in the spec, above all its last section, "Decisions
made in planning" (numbered 1-10 below as "decision N"): follow it exactly. The mockup on the Prototype line is the look
(blink, outline, tag); where it fades the tag in with the blink, decision 8 keeps the spec's "the tag comes and goes
with the outline".

Shared names, so the tasks that run side by side agree:

- Go `wshrpc.BoardShapeMarks { Added, Changed []string }` (json `added`, `changed`, both omitempty), as a pointer field
  `Marks` (json `marks,omitempty`) on `CommandBoardAnswerAckData` and `BoardTurn`, and `boarddrawer.Landing.Marks`.
  Generated TS: `BoardShapeMarks`, `CommandBoardAnswerAckData.marks?`, `BoardTurn.marks?`.
- `boardnewshapes.ts` (pure): `DrawingNewShapes = { fresh?: true; added: readonly string[]; changed: readonly string[] }`;
  `BoardNewShapes = Readonly<Record<boardKey, Readonly<Record<drawingId, DrawingNewShapes>>>>`;
  `landNewShapes(state, key, drawingId, isNewDrawing: boolean, marks: { added?: readonly string[]; changed?: readonly string[] }, renamed?: Readonly<Record<string, string>>)`,
  `readNewShapes(state, key, drawingId: string | null)`, `takeNewShapes(state, key, drawingId): { state; shapes: DrawingNewShapes | null }`,
  `hasNewShapes(state, key, drawingId): boolean` (a non-fresh entry waits), `keepLiveNewShapes(state, key, live: Iterable<string>)`,
  `clearNewShapes(state, key, drop: Iterable<string | null | undefined>)`, `dropBoardNewShapes(state, key)`,
  `parseBoardNewShapes(value: unknown)`, `loadBoardNewShapes(storage, storageKey)`, `saveBoardNewShapes(storage, storageKey, state)`.
  Each step returns the same state object when it changes nothing, as `boardunread.ts` does.
- `boardunreadstore.ts`: `boardNewShapesAtom` (saved under localStorage `board.newshapes`) and
  `updateBoardNewShapes(step)`, which writes only on a change, as `updateBoardUnread` does.
- `boardmarks.ts` (pure): `MarkRequest = { added: readonly string[]; changed: readonly string[]; untagged: readonly string[] }`,
  `MarkTag = "New" | "Changed"`, `ShapeMark = { key: string; ids: string[]; tag: MarkTag | null }`,
  `marksToShow(elements: readonly ExcalidrawElement[], req: MarkRequest): ShapeMark[]`,
  `turnMarks(turn: { marks?: { added?: readonly string[]; changed?: readonly string[] }; shapeids?: readonly string[]; undonets?: number }): MarkRequest | null`.
- `boardpointerstore.ts`: `ShownMarks = { drawingId: string; marks: ShapeMark[]; ts: number }` in
  `boardMarksAtom(boardId)` (null when none shows), and `BoardMarkAsk = { drawingId: string; req: MarkRequest; ts: number }`
  in `boardMarkAskAtom(boardId)` (a History press's request, `ts` equal to its pick's `ts`).
- `AnswerResult.marks` (`boardmodel.ts`) and `LiveLanding.marks` (`boardstore.ts`): `{ added: string[]; changed: string[] }`.
  `AnswerResult.renamed: Record<string, string>` (decision 10: each replaced id a redraw matched → the redrawn id that
  took its place; `{}` for anything but a redraw), from `boardredraw.ts`
  `redrawMatches(replaced: readonly ExcalidrawElement[], redrawn: readonly ExcalidrawElement[]): Map<string, string>`
  (each matched redrawn element's id → the replaced element's id it pairs with; bound text left out).
- DOM, for the scenario: each mark's outline `[data-board-mark="<key>"]`, its tag `[data-board-mark-tag]` inside the
  layer with the text `New` or `Changed` (none for an untagged mark), the blink `[data-board-mark-blink="<key>"]`, all
  in the existing `[data-board-pointer-layer]`.

**Spec:** `docs/superpowers/specs/2026-12-15-board-new-shapes-marks-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/boarddrawer ./pkg/wshrpc/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs board-new-shapes boards-split`
**Prototype:** D:/work/arcterm/.superpowers/design/board-new-shapes/project/Marks.dc.html

### Task 1: The turn keeps what its landing marks (wire and drawer)
**Depends on:** none
**Files:** `pkg/wshrpc/wshrpctypes_board.go`, `pkg/boarddrawer/drawer.go`, `pkg/boarddrawer/drawer_test.go`, `pkg/wshrpc/wshserver/wshserver_board.go`, `pkg/wshrpc/wshserver/wshserver_board_test.go`, `frontend/types/gotypes.d.ts`

Decision 2. Add `BoardShapeMarks` and the `Marks` pointer fields named above, with doc comments saying what they mean
(present on every landing from now on, `{}` when the landing marks nothing; absent on a turn from before). `Landing`
gets `Marks`; `Answered` keeps a deep copy on the turn beside `ShapeIds`; `clearDrawing` (which a failed or retried turn
runs) sets `Marks` to nil; `BoardAnswerAckCommand` in `wshserver_board.go` passes `data.Marks` into the `Landing`. Then
`task generate` (never hand-edit `gotypes.d.ts`).

Acceptance (`go test ./pkg/boarddrawer -run 'TestAnsweredKeepsMarks|TestRetryClearsWhatTheFailedRunLeft'` and
`go test ./pkg/wshrpc/wshserver -run 'TestBoardAnswerAckKeepsTheMarks'`):
- `TestAnsweredKeepsMarks`: a turn answered with marks `{Added: [n1], Changed: [b]}` keeps them; one answered with an
  empty non-nil marks keeps a non-nil marks that marshals as `"marks":{}`; one answered with nil marks has none;
  changing the slice passed in after `Answered` does not change the turn's
- `TestRetryClearsWhatTheFailedRunLeft` (extended): the failed turn it retries also carries `Marks`, and the retried
  turn has none (Retry is the path through `clearDrawing`)
- `TestBoardAnswerAckKeepsTheMarks` (beside `TestBoardAnswerAckStoresTheUndo`): an ack with marks leaves them on the
  turn; an ack with an empty non-nil marks leaves `marks: {}`; an ack without leaves none
- `gotypes.d.ts` has `BoardShapeMarks` and the two `marks?` fields

### Task 2: The new shapes' state beside the unread drawings
**Depends on:** none
**Files:** `frontend/app/view/boards/boardnewshapes.ts`, `frontend/app/view/boards/boardnewshapes.test.ts`, `frontend/app/view/boards/boardunreadstore.ts`, `frontend/app/view/library/boarddelete.ts`, `frontend/app/view/library/boarddelete.test.ts`

Decisions 1 and 4. Write `boardnewshapes.ts` with the signatures above, in the style of `boardunread.ts` (a header
comment saying what it keeps and who writes it; no React, no store). Rules:
- `landNewShapes`: a new drawing (`isNewDrawing`) stores `{ fresh: true, added: [], changed: [] }`; on a fresh entry an
  edit changes nothing; otherwise `added` is the union of the entry's and the landing's added, and `changed` the union
  of both changed lists less anything in `added` (a shape added then changed stays New); a result with nothing in either
  list and not fresh stores no entry (an existing entry stays as it was). Order kept, no duplicates. Before it merges,
  `renamed` (decision 10) renames the drawing's waiting ids: a waiting id that is a key of `renamed` becomes its value
  and keeps its tag (a fresh entry has none to rename).
- `readNewShapes` drops the drawing's entry only when it is fresh. `takeNewShapes` removes the drawing's entry and
  returns it (null when none). `keepLiveNewShapes` keeps only drawings in `live`; `clearNewShapes` drops the drawings
  named; `dropBoardNewShapes` drops the board. A board left with no drawings has no key.
- `parseBoardNewShapes` keeps only well-formed entries (string ids, arrays of non-empty strings, `fresh` only when
  `true`) and drops the rest; `loadBoardNewShapes` / `saveBoardNewShapes` behave as `loadBoardUnread` /
  `saveBoardUnread` (a throwing storage is logged with `console.warn` and left, never thrown).

Add `boardNewShapesAtom` and `updateBoardNewShapes` to `boardunreadstore.ts` (its header comment names both states).
`letGo` in `boarddelete.ts` drops the deleted board's new shapes beside its unread drawings.

Acceptance (`npx vitest run frontend/app/view/boards/boardnewshapes.test.ts frontend/app/view/library/boarddelete.test.ts`):
- add to an empty state; merge a second landing (union, New wins over Changed); a new drawing is fresh and a later edit
  leaves it fresh; a landing that marks nothing stores nothing; unchanged steps return the same object
- a redraw's `renamed` carries a waiting New and a waiting Changed over to the ids that replaced them, before the
  landing's own marks merge in
- read drops a fresh entry and keeps one with shapes; take returns and removes the entry, and returns null for none
- keep live, clear (undo) and drop board each drop what they should and remove an emptied board's key
- parse drops malformed values (not an object, an array, non-string ids, empty strings, `fresh` not `true`); load from
  a storage that holds nothing, bad JSON or throws gives `{}`; save to a throwing storage does not throw
- deleting a board drops its entry in `boardNewShapesAtom`

### Task 3: Which shapes a mark covers, and the mark atoms
**Depends on:** none
**Files:** `frontend/app/view/boards/boardmarks.ts`, `frontend/app/view/boards/boardmarks.test.ts`, `frontend/app/view/boards/boardpointerstore.ts`

Decision 6. Write `boardmarks.ts` with the signatures above (pure, a header comment). `marksToShow`:
- only elements on the board count: a deleted or unknown id is dropped, a bound text's id stands for its container,
  frames and `selection` are dropped; an id in several lists counts as added, then changed, then untagged
- the elements of one outermost Excalidraw group (`groupIds.at(-1)`) form one mark whose `ids` are every live element
  of that group and whose `key` is the group id; its tag is null when none of its marked elements is tagged, `New` when
  every live element of the group (bound text aside) is in `added`, else `Changed`
- an arrow or line outside a group is shown only when no other mark is left, each then a mark of its own with tag null
- any other element is a mark of its own (`key` = its id) with its own tag
- untagged-only request (a turn from before): when its marks cover every non-connector mark-unit of the drawing (frame)
  they are in, nothing is shown
- marks come out in scene order of their first element

`turnMarks`: an undone turn (`undonets`) → null; `marks` present → `{ added, changed, untagged: [] }`, or null when both
are empty; `marks` absent → `{ added: [], changed: [], untagged: shapeids }`, or null with no `shapeids`.

Add `ShownMarks`, `boardMarksAtom`, `BoardMarkAsk`, `boardMarkAskAtom` to `boardpointerstore.ts` (type-only import from
`boardmarks.ts`), each with a comment saying who writes and who reads it.

Acceptance (`npx vitest run frontend/app/view/boards/boardmarks.test.ts`):
- a box added and a box changed give two marks tagged New and Changed; a deleted id and a frame give none; a bound
  text's id marks its container
- an icon (holder, strokes and label in one group) added gives one mark with all its parts, tagged New; one whose label
  changed gives one mark tagged Changed
- a chart (all its shapes in one group, as `chart.go` `chartShapes` makes it) added gives one mark tagged New; one bar of
  it changed gives one mark around the whole chart tagged Changed
- a graph's group box and a member inside it (no Excalidraw group) give a mark each
- arrows beside a marked box give no mark; a request of only arrows gives one untagged mark per arrow
- an untagged request gives untagged marks, and nothing when it covers every shape of its drawing
- `turnMarks`: new-format with lists, new-format empty (`{}`) → null, old turn → untagged shapeids, undone → null

### Task 4: The landing says what it marks, and keeps it with the unread drawing
**Depends on:** Task 1 (the generated `marks` on the ack), Task 2 (uses `landNewShapes`, `readNewShapes`, `keepLiveNewShapes`, `clearNewShapes` and `updateBoardNewShapes`)
**Files:** `frontend/app/view/boards/boardredraw.ts`, `frontend/app/view/boards/boardredraw.test.ts`, `frontend/app/view/boards/boardmodel.ts`, `frontend/app/view/boards/boardmodel.test.ts`, `frontend/app/view/boards/boardstore.ts`, `frontend/app/view/boards/boardapplier.ts`, `frontend/app/view/boards/boardapplier.test.ts`, `frontend/app/view/boards/boardcanvas.tsx`

Decisions 3, 4, 5 and 10. Write `boardredraw.ts`: `redrawMatches(replaced, redrawn)` as named above: units are matched
by the keys of decision 5 (both lists hold their bound texts; equal keys pair in scene order), and within a matched pair
of units each member pairs with the member of the same member key, in order; bound text is left out of the map. In
`applyAnswer`, return on every result `marks: { added, changed }`: empty for a move and for a new drawing; for an edit,
the added non-bound-text ids still live after landing, less the keys of `redrawMatches(<the drawing's live elements
before clearDrawing, with their bound text>, added)` when it redraws, and the updated ids still live that are not in
`added`. Also return `renamed`: that map turned around (replaced id → redrawn id) for a redraw, `{}` otherwise.
`shapeIds` does not change.

`LiveLanding` gets `marks`. In `boardapplier.ts`, a landing's ack always carries `marks` (also in the kept `Acked`
pick, so a repeated ack sends it), and `saveToFile` returns it. Where either landing path marks a drawing unread
(`saveToFile`, and the canvas's `apply` in `boardcanvas.tsx`, which now also returns `marks`), it also records
`landNewShapes(state, key, unread, <unread was not among the drawings before>, marks, renamed)`. Where either path takes a turn
back (`undoInFile`, the canvas's `undo`), the new shapes follow the dots: `clearNewShapes(keepLiveNewShapes(...),
turnDrawings(...))`. Where the canvas keeps the unread drawings live and reads the drawing in view (`syncView`, and
`readInView` on focus), it also keeps the new shapes live and, when seen, `readNewShapes` the drawing in view. Nothing
on screen changes in this task.

Acceptance (`npx vitest run frontend/app/view/boards/boardredraw.test.ts frontend/app/view/boards/boardmodel.test.ts frontend/app/view/boards/boardapplier.test.ts`):
- redraw matching: same graph again → every redrawn id matched, each to the replaced id it stands for; one node added
  → only it (and its arrows, keyed by their ends) unmatched; one label reworded → that node unmatched; two nodes with
  the same text pair in order; an icon added beside an existing icon leaves only the new icon's parts unmatched, and the
  existing icon's parts pair part with part; an unlabelled arrow added between two existing nodes is the one unmatched
- `applyAnswer` marks: an edit that adds a box and updates another → added [box], changed [other]; a new drawing → both
  empty; a move → both empty; a redraw that adds one node → added holds that node (and its new arrows), not the
  unchanged nodes, and `renamed` maps each unchanged node's old id to its new one; an update of an id it also added is
  only in added; `renamed` is `{}` for an add/update edit, a new drawing and a move
- closed board, two answers while nobody looks: an edit adds box X, then a redraw draws X again (same text) → the
  drawing's waiting entry holds the redrawn X's id as New, not the deleted one's
- closed board: the ack carries `marks` (with lists for an edit, `{added: [], changed: []}` for a new drawing); the
  edit records its shapes in `boardNewShapesAtom` for the drawing it made unread; a new drawing records it fresh; an
  undo in the file clears the drawing's new shapes; an open board's ack carries the canvas's `marks`

### Task 5: The mark layer: blink, outline and tag
**Depends on:** Task 3 (draws `boardMarksAtom` and `ShapeMark`)
**Files:** `frontend/app/view/boards/boardpointerglow.tsx`, `docs/hand-checks.md`

Decision 8, the Prototype's look. `PointerGlow` also draws `boardMarksAtom(boardId)` in its layer, without new props.
Per mark: the rect is `rectsBounds(shapeRects(elements(), mark.ids))` placed with `onView` (5 px off the shape); a mark
with no live shape left draws nothing. The blink reuses the flash's look and timing (one shared definition for both, not
a copy), keyed by the marks' `ts` so a new set blinks again. The outline (`border-2 border-accent/70`, `rounded-[8px]`,
`data-board-mark`) and, for a tagged mark, the tag (`data-board-mark-tag`, the tag's bottom 2 px above the outline's
top-left, `bg-accent text-background`, 10.5 px semibold, line height 15 px, `rounded-[4px] px-1.5`, no wrap) fade in with
`microFade` as the blink ends and fade out with it when the atom clears. Under reduced motion no blink, and the outline
and tags show at once; read it from `window.matchMedia("(prefers-reduced-motion: reduce)").matches` each time a new set
of marks (a new `ts`) arrives, not `useReducedMotion`, which reads it once at mount (decision 8). Colors only from `@theme` tokens. Add a `- [ ] (arcterm) …` line to
`docs/hand-checks.md` for the motion nobody watched in the run: the blink, then the outline and tag fading in as it
ends, and their fade out on a wheel.

Acceptance: `board-new-shapes` step 1 (outlines, tags and blink after opening a drawing with a dot), step 2 (gone after
a wheel) and step 5 (reduced motion: no blink, outline and tags at once) show it; Check passes.

### Task 6: A History press asks for its turn's marks
**Depends on:** Task 3 (uses `turnMarks`, `MarkRequest` and `boardMarkAskAtom`), Task 1 (its tests build turns with the generated `marks`)
**Files:** `frontend/app/view/boards/boardtalkmodel.ts`, `frontend/app/view/boards/boardtalkmodel.test.ts`, `frontend/app/view/boards/boardhistory.tsx`

`HistoryRow` gets `marks: MarkRequest | null`: `turnMarks(turn)` for a drawn row with a drawing, null otherwise. A press
on a row writes its pick as today and, when the row has marks, `boardMarkAskAtom(boardId)` with the row's drawing, its
marks and the pick's own `ts`. Update the two files' header comments (a press also marks the turn's shapes).

Acceptance (`npx vitest run frontend/app/view/boards/boardtalkmodel.test.ts`): `historyRows` gives a new-format edit
turn its added and changed, a turn with `marks: {}` null, a turn from before its shapeids untagged, an undone turn null,
and a turn not drawn null. `board-new-shapes` steps 3 and 4 show the press.

### Task 7: The canvas starts and clears the marks
**Depends on:** Task 4, Task 3 (writes `boardMarksAtom`, reads `boardMarkAskAtom`, calls `marksToShow`), Task 2 (uses `hasNewShapes`, `takeNewShapes`)
**Files:** `frontend/app/view/boards/boardcanvas.tsx`

Decision 7. On a dot: while the canvas is seen and the drawing in view `hasNewShapes`, arm a 400 ms timer; arm it again
on any change of view (scroll, zoom) or of the drawing in view, and when the canvas becomes seen again (the focus path
that calls `readInView`); never while easing (`syncView` already skips those frames). When it fires, check again that
the canvas is seen, nothing eases and the same drawing is in view; then `takeNewShapes` (the entry goes whether or not
anything is left to show) and, when `marksToShow(elements, { added, changed, untagged: [] })` is not empty, set
`boardMarksAtom` to `{ drawingId, marks, ts: Date.now() }`. On a History press: the pick effect takes
`boardMarkAskAtom` when its `ts` equals the pick's (clearing the atom) and holds it before it fits the drawing (a
reduced-motion fit lands at once); the first time the view is at rest with that drawing in view it shows
`marksToShow(elements, ask.req)`, also when the pick's ease did not move the view. Clear `boardMarksAtom` on the
canvas's pointer press, wheel and key (capture handlers), on a trackpad pinch (`gesturestart` on the document in the
capture phase, as the canvas's pinch effect listens; WebKit sends a pinch as gesture events, not wheel), when the
drawing in view changes, and when the canvas unmounts (the timer too). When the History pick lands on another drawing,
that change of drawing clears the old marks first and the held request shows after, in the same pass. The canvas's own
eases (fit, pick, part) never clear it. Shown marks are replaced by newer ones.

Acceptance: `board-new-shapes` steps 1 to 5; Check passes.

### Task 8: The board-new-shapes scenario and the CHANGELOG line
**Depends on:** none
**Files:** `scripts/cdp/scenarios-board-new-shapes.mjs`, `scripts/cdp/scenarios.mjs`, `scripts/cdp/boards-fixtures.mjs`, `CHANGELOG.md`

A scenario file of its own (`scenarios-boards-chat.mjs` has uncommitted changes in the main checkout: do not touch it),
named `board-new-shapes`, registered in `scenarios.mjs` beside the other boards scenarios, written as
`scenarios-boards-split.mjs` and `scenarios-board-groups.mjs` are (header comment saying what each step shows, the board
commands stubbed by `boards-fixtures.mjs`, the localStorage keys it touches saved and restored, `board.newshapes`
included; 4-space, hand-formatted, never prettier). In `boards-fixtures.mjs` the ack stub keeps `d.marks` on the turn
as wavesrv does, and the header comment says so. This task runs beside the others: it is written against the DOM
names, atoms and rules in this plan's shared names and Tasks 5-7, and the Final run is its live check.

Fixture: one board, open, with drawing 1 (boxes A, B, C, an arrow A→B) and drawing 2 (box X), drawing 2 in view. The
drawings are frames in the fixture file, as `scenarios-boards-graph.mjs` makes one (`rectElement(id, …, { type:
"frame", name, customData: { arcDrawing: n } })`, each shape with `frameId` set to its frame). A History row is pressable
only when its turn's drawing is found (`boardtalkmodel.ts` `turnDrawing`: `drawingid` on the board, else a title
match), so every fixture turn the steps press carries `drawingid`: the edit turn and the old turn drawing 1's frame id,
the turn that made drawing 2 drawing 2's frame id. The edit answer's own `drawingid` is drawing 1's frame id.
Steps:
1. An edit answer to drawing 1 (adds box N with an arrow C→N, updates B's label) lands on the open canvas through the
   real applier: drawing 1's chip has the dot and `board.newshapes` holds N added and B changed. Press drawing 1's chip:
   after its ease a `[data-board-mark-blink]` appears, then exactly two `[data-board-mark]` outlines remain, one whose
   box holds N's on-screen box with a tag `New` and one holding B's with `Changed`; no mark on the arrows; the dot is
   gone and `board.newshapes` no longer holds drawing 1. Screenshot.
2. A wheel on the canvas: the outlines and tags are gone; picking drawing 2 and back to drawing 1 shows none again.
3. Open History and press the edit turn's row (from drawing 2): the canvas goes to drawing 1 and, after the ease, the
   same two marks show (New on N, Changed on B). Picking drawing 2 clears them. Screenshot.
4. A History press on a turn from before (fixture turn with `shapeids: [A]` and no `marks`) shows one outline around A
   with no `[data-board-mark-tag]`; a press on the turn that made drawing 2 (`marks: {}`) shows no `[data-board-mark]`.
5. With `prefers-reduced-motion: reduce` emulated (`Emulation.setEmulatedMedia`, reset after), step 3's press shows the
   outlines and tags with no `[data-board-mark-blink]`.

`CHANGELOG.md`, top section, under Added, one line for the user, not big (decision 9), e.g.: "When the drawer adds to a
drawing you haven't looked at yet, opening that drawing now shows where: the new shapes blink, then keep an outline
tagged **New** (or **Changed** for ones it changed) until you click, scroll or leave. Pressing a drawn turn in a board's
History does the same for that turn's shapes."

Acceptance: `node --check scripts/cdp/scenarios-board-new-shapes.mjs` passes, and
`node --input-type=module -e "const m = await import('./scripts/cdp/scenarios.mjs'); process.exit(m.SCENARIOS.some((s) => s.name === 'board-new-shapes') ? 0 : 1)"`
exits 0; the Final line runs the scenario.
