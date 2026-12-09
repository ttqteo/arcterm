# Icons on the board: fix round 1

Final round 1 failed on step 2 of `board-graph-layout`, and the end review found a wrong label position in Go's `add`
icon. Both are fixed here. Every other step passed, and the end review found no other problem.

**Spec:** `docs/superpowers/specs/2026-12-09-board-icons-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/boarddrawer`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs board-graph-layout`

### Task 1: An add icon's label is centred on its holder
**Depends on:** none
**Files:** `pkg/boarddrawer/icon.go`, `pkg/boarddrawer/icon_test.go`

`iconShapes` (`pkg/boarddrawer/icon.go:264`) writes the label with `textAlign: "center"` and
`x = holderX + holderW/2 - labelW/2`, treating `x` as the left edge. Excalidraw's `newTextElement` (reached through
`convertToExcalidrawElements`) takes a centred text skeleton's `x` as its middle and subtracts `width/2` itself. So
every `add` icon label lands about half its width left of the icon, partly outside its holder. The graph path
(`boardlayout.ts`, `iconSkeletons`) and the scenario fixture (`addIconSkeletons` in `scripts/cdp/boards-fixtures.mjs`)
already put `x` at the centre.

Set the label's `x` to `round2(*s.X + holderW/2)`; `labelW` still sizes the holder. In `TestIconAddLayout`
(`icon_test.go:309`), the current assertion `label.x + lw/2 == holder centre` encodes the bug. Change it to assert
`label.x == hx + hw/2`, and keep an inside-holder check as `label.x - lw/2 >= hx` and `label.x + lw/2 <= hx + hw`.
Check `TestIconAddSizeAndLongLabel` and any other test that reads the label's `x` the same way. Update the comment
above `iconShapes` to say `x` is the label's centre, because Excalidraw centres a `"center"` text on its `x`.

Acceptance (`go test ./pkg/boarddrawer -run 'TestIcon'`):
- an `add` icon's label `x` equals the holder's horizontal centre, for a label narrower than the icon and for one wider
- the label's guessed box (`x ± labelW/2`) lies inside the holder
- the test fails against the old line (watch it fail before the fix)

### Task 2: Step 2 of the graph scenario counts a shape missing from the saved file as gone
**Depends on:** none
**Files:** `scripts/cdp/scenarios-boards-graph.mjs`, `scripts/cdp/boards-fixtures.mjs`

Step 2 ("an edit with a graph draws that drawing again") fails with `oldGone: false`, the same with and without this
run's changes. Its check (`scenarios-boards-graph.mjs:315`) requires each old element to be in the saved file with
`isDeleted === true`. The board file never holds deleted elements: `serializeBoard` (`frontend/app/view/boards/boardmodel.ts:54`)
writes only live ones (`live()`, line 67), and it has done so since the board core landed (91229a16c). `clearDrawing`
(boardmodel.ts:655) does mark the old shapes deleted on the canvas. The step's other checks pass: same frame and title,
12 labelled arrows all bound, no overlap. So the check is wrong, not the product. Do not change `serializeBoard`: a
board file that drops deleted elements is intended (it keeps the file small, and undo lives in the turn's own record).

Change `oldGone` so an old id counts as gone when the saved file has no live element with that id: it is absent, or
present with `isDeleted === true`. Keep `oldIds.length > 0`. Also put the change in the step's `rec` detail: add
`stillLive`, the old ids that are still live (empty when it passes), so a later failure says which shape stayed.

While in the fixtures, make the `add` icon's part ids in `addIconSkeletons` 0-based (`<id>-icon-0`, …), as Go's
`iconShapes` writes them, so the stand-in matches Go's output. Check every reader of those ids in the scenario still
finds them. Keep the hand formatting (4-space, no prettier on `scripts/*.mjs`).

Acceptance:
- `node --check scripts/cdp/scenarios-boards-graph.mjs` and `node --check scripts/cdp/boards-fixtures.mjs` pass
- the `oldGone` check reads "no live element left with that id", and the detail shows `stillLive`
- the fixture's add icon parts are numbered from 0, and nothing in step 4 still expects 1-based ids
- this task runs no CDP; the engine's Final runs `board-graph-layout` (steps 1–4 must pass)
