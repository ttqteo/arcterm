# Agent panel Files: fixes for the final stage, round 1

**Spec:** `docs/superpowers/specs/2026-12-14-rail-files-split-design.md` (its "The builder's calls" section holds the decisions this plan makes beyond the spec)
**Setup:** `node scripts/worktree-junctions.mjs prepare`
**Verify:** `node scripts/verify.mjs`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs rail-worktree-files board-panel agent-rail-tabs code-pins machine-servers rail-transcript-tab`
**Prototype:** D:\work\arcterm\.superpowers\design\rail-files-split\project\Files.dc.html

The final stage of round 1 ran on `d185835` and passed 75 of 85 steps. It failed `board-panel` 2, 2b, 3, 3b, 4 and 6;
`rail-worktree-files` 8 and 8b; and `rail-transcript-tab` 1 and 2. Its output is under
`%LOCALAPPDATA%/dev.arc.app/data/final-shots/fba4cafa-a545-4620-b812-48a4b0f9436b/1/`: `shots.json` holds
each step's detail, and `cdp-shots/` holds the screenshots.

Each task fixes one scenario's failing steps. An agent an Arc run started runs no CDP (AGENTS.md), so no task runs a
scenario: each one checks its scenario file with `node --check`, runs `task check:ts` and its unit tests, and leaves the
live pass to this round's Final.

### Task 1: board-panel: open the right panel after a board comes on the stage
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-board-panel.mjs`

Goal: in steps 2, 2b, 3, 3b, 4 and 6, the board's panel was collapsed to its 44px strip:
- `width: 44`, `boardTabs: []`, `body: null`, `rows: []`, `panelBoard: null`;
- in step 6, the bubble's agent panel was collapsed too (`agentTabs: []`).

See `cdp-shots/board-panel-2-board-files.png`.

The cause was already on the base before this run. Commit 79dc561aa ("a board opens with its chats folded, the right panel
closed…") made a board coming on the stage close the right panel (`frontend/app/view/agents/agentsurface.tsx:554-565`):
- `railBeforeBoardRef` remembers the panel's state, then `railVisibleAtom` is set to false;
- `d` opens the panel again;
- when the last board leaves the stage, the panel goes back to how it was.

That commit did not update this scenario. The behavior stays as the product intends, so the scenario must open the panel
the way a person would, after the board comes on the stage.

Acceptance:
- After `openBoardOn()` in step 2, the scenario first records that the board's arrival closed the panel (one named check).
- It then opens the panel (`railVisibleAtom` to true through the store, `frontend/app/view/agents/railstore.ts`, or the
  `d` key) and waits until the board's panel has settled at 300px before measuring.
- Steps 2b to 4 and step 6 find the panel open. Any step that brings a board back on the stage opens the panel the same
  way.
- Step 5 ("agent back") still holds: the panel comes back as it was before the first board came (open). Opening it while a
  board is on the stage does not change what `railBeforeBoardRef` restores.
- The steps' own assertions are otherwise unchanged: the tabs are `["tree"]`, the tree alone is 300px wide, the joined view
  appears at the Files width, and so on.
- The arrange still removes the scenario's localStorage keys, and the teardown still restores them.
- `node --check scripts/cdp/scenarios-board-panel.mjs` passes. The Final's `board-panel` steps 1 to 6 pass.

### Task 2: Files: the tree fits only when the file keeps 360px inside the panel's border; rail-worktree-files 8 and 8b
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/agentrailtabs.ts`, `frontend/app/view/agents/agentrailtabs.test.ts`, `frontend/app/view/agents/railfilesmode.test.ts`, `scripts/cdp/scenarios.mjs`

**Step 8b: a code defect.** At a panel width of 610px, the file's body measured 359px (`v610.body.w`). The spec says
"when showing the tree would leave the file under 360px (`RAIL_WIDE_MIN_PX`), the tree hides". The cause: the panel's
`aside` has a 1px `border-l` (`frontend/app/element/collapsiblerail.tsx:244`), so the file gets width − 1 − 250, while
`filesTreeFits(width)` (`agentrailtabs.ts:520`) only subtracts the tree's 250px.

**Step 8: a scenario defect.** The leak check found `inText: ["build"]` with `treeInside: false`. The open file is the
fixture's `.gitignore`, whose content is `build/\n` (`scripts/cdp/scenarios.mjs:43015`), so the `build` folder row's name
is in the file's own text. The tree itself was not inside the file.

Acceptance:
- `filesTreeFits` counts the panel's 1px border: a named constant (for example `RAIL_BORDER_PX = 1`) whose comment points
  at CollapsibleRail's `border-l`. The tree then fits from a panel width of 611px and hides at 610px.
- `agentrailtabs.test.ts` (the `filesTreeFits` / `filesTreeShown` cases near lines 562-578) and `railfilesmode.test.ts`
  (lines 21-23 and 58) move to 611 and 610, and their titles say why (the file keeps 360px inside the panel's 1px border).
- Step 8b of `rail-worktree-files` (`scripts/cdp/scenarios.mjs`, near line 43618) checks:
  - at 610px, the tree is hidden and the toggle is disabled;
  - at 611px, the tree shows.
  Its widths come from the constants plus the border, and its title names 610 and 611. `rwfBeside` keeps
  `body.w >= RWF_FILE_MIN_PX`.
- Step 8's leak check drops any name the open file's own content holds. Read the file in Node from the path the step
  already records (`esc8.file`) and filter on its text. The check keeps `names > 0`, `inText` empty and `!treeInside`.
- The other `rail-worktree-files` steps that compare widths (7, 7b to 7e, 8c, 8d) still hold with the new threshold:
  check each one by reading it.
- `npx vitest run frontend/app/view/agents/agentrailtabs.test.ts frontend/app/view/agents/railfilesmode.test.ts` passes,
  and so does `task check:ts`. `node --check scripts/cdp/scenarios.mjs` passes. The Final's `rail-worktree-files` steps 8
  and 8b pass.

### Task 3: rail-transcript-tab 1 and 2
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-rail-transcript.mjs`, `frontend/app/view/agents/railtranscript.tsx`, `frontend/app/view/agents/compacttranscript.tsx`, `frontend/app/view/agents/transcriptviewcache.ts`, `frontend/app/view/agents/transcriptviewcache.test.ts`, `frontend/app/view/agents/railtranscriptmodel.ts`, `frontend/app/view/agents/railtranscriptmodel.test.ts`

**Step 1: a scenario defect, already on the base.** `tabs1` was
`["Overview*","Files","Changes","Transcript","Study English"]`, but the step expects no "Study English" tab. Commit
064b0586b updated `agent-rail-tabs` to expect the Study tab, and this scenario was left behind. Its width checks all held:
`w1 600 = want 600`, `w1f 677 = wantF 677`, and `stored "600"`.

**Step 2: a diagnosis first.** The step recorded `before2 {n:113, off:8}` and `after2 {n:313, kept:false, off:null}`.
Scrolling to the top drew 200 more items, but the item that had been at the top was unmounted.

Items are keyed by `spans[first + idx].start`, which is the entry index less `keyOffset`
(`compacttranscript.tsx:314-316, 330, 638`). That offset exists so that a load which prepends entries keeps every drawn
item mounted, so in this flow something re-keys the items or remounts the list.

The flow that leads to step 2:
1. Step 1 opens `notes.txt` from a tool line. It now opens on Files at the Files width (677px at the pinned viewport) and
   no longer in the old File tab at the shared width.
2. The scenario clicks back to Transcript (600px). RailTranscript remounts and restores from `transcriptviewcache.ts`.
3. The scenario waits only until `loadedLines > 0` and the root is there, plus 500ms.
4. It sets `scrollTop = 0`, so `onReachStart` makes the earlier read.

This run changed none of the transcript's files. Check these suspects first:
- `keyOffset` after a remount restored from the view cache;
- the first read's fill (`FIRST_LINES`, then up to `FILL_LINES`) still running when `before2` is taken, so the growth or a
  re-key comes from the fill and not from the scroll.

Acceptance:
- Step 1 expects "Study English" in `tabs1` and `tabs1f`, as `agent-rail-tabs` does. Its other checks are unchanged.
- For step 2, decide by reading the code whether this is a transcript defect or a scenario that measures before the
  transcript has settled:
  - **A defect:** fix it in the transcript, and pin its pure part with a unit test (`transcriptviewcache.test.ts` or
    `railtranscriptmodel.test.ts`).
  - **The scenario:** make step 2 wait until the transcript has settled before it takes `before2`, for example until the
    first read's fill has reached its target. The step's own check stays: the top item stays mounted and within 2px.
- The report says which of the two it was, the evidence for it, and whether the base had the same failure.
- `node --check scripts/cdp/scenarios-rail-transcript.mjs` passes, and so does `task check:ts`. Any unit test touched
  passes. The Final's `rail-transcript-tab` steps 1 and 2 pass.
