# Board: the clean look — fix round 1

**Spec:** `docs/superpowers/specs/2026-12-15-board-clean-look-design.md` (§7 answers).
**Verify:** `node scripts/verify.mjs ./pkg/boardkind/... ./pkg/boarddrawer/... ./pkg/boardforward/... ./pkg/wshrpc/... ./cmd/wsh/... ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs board-clean-look board-graph-layout board-new-shapes boards-chat`

Goal: the round-1 Final failed 4 of 45 steps: `board-clean-look` steps 5, 6 and 7a, and `boards-chat` 7e. This round fixes
the one product defect behind steps 5 and 6, and three scenario bugs. The shots of round 1 are in `cdp-shots/shots.json`.

What the shots show:

- **Steps 5 and 6.** A double-click on a zoomed-out answer box can open the drawing's part instead of the box's field.
  - Below the read zoom (`vp.zoom < READ_ZOOM * 0.95`, `boardparts.ts`), `PartHover` in `boardcanvas.tsx` shows a
    pointer-events-auto "Read <part>" button near the hovered part's top-left. On the answer box's part (question and
    box, 160×22 px at zoom 0.5) that button covers the box.
  - The double-click's first press lands on the button: `onPick` opens the part and eases the view to it at 100%.
  - The second press reaches the canvas mid-ease. `onDoubleClickCapture` maps it through the moving view, so it hits the
    box or misses it by chance:
    - In step 5 the first open landed, but its field sat where the box is at 100% (724,488), not where it was measured
      before the click (979,724, zoom 0.4986).
    - The second open missed.
    - Step 6's first open missed, and every later check of step 6 failed in turn.
  - Why the view was zoomed out at all: the scenario's `showDrawing` clicks the drawing's chip, which eases the view to
    the whole drawing over `MOTION.durMacro` (360 ms). The `focusOn` that follows at once is undone by that ease.
- **Step 7a.** `all.filter((b) => b.text === "thanks")` never matches: a bubble's text ends with its time (`"thanksjust
  now"`), as step 8 of `boards-chat` shows.
- **`boards-chat` 7e.** `win` was read 300 ms after the look turned `window` and measured 381.2×571.8. That is 0.953 of
  400×600, the window's open motion mid-scale. `again`, read the same way later, was 400×600. A fixed 300 ms nap races
  a motion of at least 360 ms. The run did not change this window: the step is flaky on the base.

Decision (product call, made by the lead on an autonomous run):

- While the pointer is over a live answer box, no part label shows, so a double-click there always opens the field
  (§7).
- The part stays readable two ways: by the arrow keys, and by hovering any other point of the part.

### Task 1: A double-click on an answer box opens its field at any zoom; steps 5, 6 and 7a read the view as it is
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/boards/boardanswerbox.ts`, `frontend/app/view/boards/boardanswerbox.test.ts`, `frontend/app/view/boards/boardcanvas.tsx`, `scripts/cdp/scenarios-board-clean-look.mjs`

**Product fix.**

- `boardanswerbox.ts` gains a pure `partUnder(parts: readonly BoardPart[], elements: readonly ExcalidrawElement[], x:
  number, y: number): number | null`:
  - At a scene point on a live answer box (`answerBoxAt`), it returns null.
  - Anywhere else it returns `partAt(parts, x, y)`.
- `PartHover` in `boardcanvas.tsx` takes an `elements` getter, as `PointerGlow` and `AnswerInput` do, and uses
  `partUnder` in place of `partAt`. Its comment says why: the label would cover the box and take the double-click.

**Scenario `board-clean-look`.** Do not loosen any existing check.

- **Wait out the chip's ease.** `showDrawing` (or `focusOn`, before it moves the view) waits until the view has stopped
  moving: two reads of `app().state` zoom and scroll about 100 ms apart are equal, within the usual deadline. Without
  this, the chip's ease undoes a `focusOn` made right after it.
- **Step 5's first double-click is made zoomed out,** the case this fix is for:
  - Show the whole drawing, with no `focusOn` before the first open.
  - Record the zoom and check it is under `0.665` (0.7 × 0.95), so the step really is the case where part labels show.
  - Move the pointer onto the box's middle first, then double-click there.
  - New checks: no `[data-board-part-hover]` is in the page after the move; the field opened; the view's zoom and
    scroll are the same before and after the double-click.
- **"The field is over the box"** compares the field with the box's place read after the field opened, not before the
  double-click.
- **The later opens in steps 5 and 6** may use `focusOn` as now, once the view is still.
- **Step 7a** matches the "thanks" bubble by `b.text.startsWith("thanks")`. Note in a comment that a bubble's text ends
  with its time.

**Acceptance:**

- `npx vitest run frontend/app/view/boards/boardanswerbox.test.ts` passes with new cases for `partUnder`:
  - a point on an answer box inside a part gives null;
  - a point in the same part off the box gives that part;
  - a point in no part gives null;
  - a box with no bound text does not count as an answer box, as `answerBoxAt` decides.
- `node --check scripts/cdp/scenarios-board-clean-look.mjs` passes.
- `task check:ts` passes.
- Scenario `board-clean-look` steps 5, 6 and 7a pass in the Final, steps 0–4 and 7b still pass, and step 5 holds the new
  zoomed-out checks.

### Task 2: `boards-chat` 7e measures the window once its open motion has ended
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-boards-chat.mjs`

- Add one helper that waits until the open window's cell box holds still: two `layout()` reads about 100 ms apart give
  the same `cell` box, within the usual deadline. It returns that layout.
- In 7e, use the helper in place of the `polishNap(300)` before `win` and before `again`.
- Use it in any other step of this file that measures a just-opened window's box after a fixed nap, so the same race
  does not fail the next Final.
- Do not loosen `windowAt` or any other check. Do not run prettier on the file: it is hand-formatted.

**Acceptance:**

- `node --check scripts/cdp/scenarios-boards-chat.mjs` passes.
- Scenario `boards-chat` 7e passes in the Final with `windowAt(win)` and `windowAt(again)` unchanged, and the file's
  other steps still pass.
