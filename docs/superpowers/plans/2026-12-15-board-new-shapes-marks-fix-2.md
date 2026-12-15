# Board: show where new shapes landed — fix round 2

The final stage of round 2 failed in Final (`node scripts/cdp/final-verify.mjs board-new-shapes boards-split`), 33 of 41
steps passing. The results are in
`C:/Users/me/AppData/Local/dev.arc.app/data/final-shots/1be40e47-b6a0-4520-a93f-b490e0f013dc/2/shots.json` (read the
`detail` and `checks` of each failing step there). Two causes, one task each. Neither task may run CDP (an Arc run's
agent runs none): the next Final is the live run, so read the code paths named here and reason from them.

**Spec:** `docs/superpowers/specs/2026-12-15-board-new-shapes-marks-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/boarddrawer ./pkg/wshrpc/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs board-new-shapes boards-split`

### Task 1: board-new-shapes: drawing 2 far enough from drawing 1 to be the drawing in view
**Depends on:** none
**Files:** `scripts/cdp/scenarios-board-new-shapes.mjs`

What failed: steps 0-4. The canvas never reported drawing 2 (`f-cache`) in view: at open (step 0 got `f-pipeline`),
after picking drawing 2's chip (step 2 `toCache: false`), and after History's press on the turn that made drawing 2
(step 4 `onCache: false`, although A's outline moved 570 px left, so the view did ease toward drawing 2). Steps 1-4's
other failures follow from it: with drawing 1 in view, the edit landed on a seen drawing, so it was read at once (no dot,
nothing in `board.newshapes`, nothing to mark). Step 3's History press did show both marks, tags and the blink, and step
5 passed, so the mark code works.

Why: the fixture's geometry. `drawingInView` (`frontend/app/view/boards/boarddrawings.ts:122`) picks the drawing that
covers the most of the view, and `drawingViewport` (`boarddrawings.ts:231`) fits a drawing at zoom 1 at most. The
canvas is about 1051 × 676 px in Final, so fitting drawing 2 (260 × 160 at x 700) shows scene x ≈ 305..1355, where
drawing 1 (520 × 300 at x 0) covers 215 × 300 = 64 500 against drawing 2's 41 600.

- Move drawing 2 so that neither drawing's fit shows any of the other at any canvas width up to 2000 px: frame `D2` at
  x = 1600 (same y, width and height), and box X with it (x = 1640, its frame's left + 40 as now). Change no other
  coordinate: drawing 1, the edit answer and the turns stay as they are.
- Check from the code that the board opens with drawing 2 in view once the geometry no longer hides it: read how the
  canvas places the view when a board opens (`boardcanvas.tsx`, the opening fit added by commit 79dc561aa "a board opens
  ... a whole drawing fitted", and `isFollowing` in `boarddrawings.ts`). If it fits a drawing other than the newest,
  make step 0 put drawing 2 in view the way a person would (press its chip) instead of assuming it; say which in your
  report.
- Update the header comment if it gives positions. Change no check's meaning.

**Acceptance:**
- `node --check scripts/cdp/scenarios-board-new-shapes.mjs` passes.
- Arithmetic in your report: with your coordinates, the visible scene rectangle of each drawing's fit (zoom from
  `drawingViewport` at a 1051 × 676 canvas, and again at 2000 × 676) does not meet the other drawing's frame.
- `git diff` touches only the scenario file.

### Task 2: boards-split 7, 13c and 13d follow what main decided before this run
**Depends on:** none
**Files:** `scripts/cdp/scenarios-boards-split.mjs`, `frontend/app/view/agents/agenttree.tsx`, `frontend/app/view/boards/boardbubbles.ts`, `frontend/app/view/boards/boardbubbles.test.ts`

These three steps fail on the merged result, and this run changed none of the code they exercise (the board switcher,
board bubbles, the Agent tree's double-click). Main changed that code before the run, and the scenario was not updated
for two of those changes:

- **Step 7** (the switcher): it expects the agent to become the second board's bubble after a switch
  (`still.bubbles[KEY(B2)] === A`, `still.bubble === 1`). Since commit fcf1deb49 (2026-12-12, "opening a board attaches
  no agent"), `switchBoard` (`frontend/app/view/boards/boardsplitstore.ts:184`) opens the other board "attaching no
  agent", and the bubbles stay the first board's. The run's data matches that: `bubbles: {B1: [A]}`, `bubble: 0`. Make
  the step expect what the code says: after the switch, the bubbles stay B1's, B2 has none, and whatever the stage and
  focus then are by `openBoard`'s rules (read them). Keep every other check of the step.
- **Step 13c** (second double-click): it expects a second double-click on the row of the agent shown alone to put it
  back over the board. Since commit d1818cfda (2026-12-08, "a double-click on an agent shown alone keeps it alone and
  takes Chat to the end"), `aloneOnDoubleClick` (`frontend/app/view/boards/boardbubbles.ts:106-113`) and the row's
  `openRow` (`frontend/app/view/agents/agenttree.tsx:2127-2149`) keep it alone; "the board comes back from its own row
  or the chat's board chip". Make the step check that: the second double-click keeps the agent alone (stage still
  null, focus A). Then bring the board back the way that comment names (its tree row, `TREE_ROW(B1)`) and check the
  board is on the stage with A its bubble again, so step 13d starts from the board in front as before. Update the
  step's title and its `// ---` comment to say so.
- **Step 13d** (double-click with the other bubble in focus): the first double-click moved the focus to A
  (`focus: A`) but did not show it alone (`alone: false`), in both the unread and the read case. Find why from the
  code; candidates, most likely first:
  1. 13c left A shown alone (the second double-click no longer puts it back), and 13d's `prep` does not undo that
     state the way it assumes. The 13c change above may fix 13d by itself; check what `openBoardOn` and the focus
     change do to `bubbleAloneAtom`.
  2. The first press of the pair selects A, and the tree then moves or re-renders A's row (main's Agent-tree changes of
     2026-12-14/15: the block tree model, "a pinned agent keeps its place when you message it", the unread and wait
     readers), so the second press, and the dblclick, land on another element. 13c starts with A already in focus, so
     its first press moves nothing.
  3. A regression on main: a double-click on the row of an unfocused bubble of the board in front no longer shows it
     alone (the behavior commit 2120489b8 of 2026-12-11 built and 13d checks). Only in this case change the app
     (`agenttree.tsx` / `boardbubbles.ts`, with a unit test in `boardbubbles.test.ts` when the fix is in its pure
     logic).
  Fix the cause you find: the scenario when its interaction is at fault, the app when the behavior regressed. Say in
  your report which it was and what in the code shows it.

**Acceptance:**
- `node --check scripts/cdp/scenarios-boards-split.mjs` passes.
- If you changed app code: `npx vitest run frontend/app/view/boards/boardbubbles.test.ts` passes and `task check:ts` is
  clean.
- Your report names, for each of 7, 13c and 13d, the cause, the commit or code line that shows it, and what you changed.
  No other step of `boards-split` changes meaning.
