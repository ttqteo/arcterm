# Round 2: agent-rail-tabs steps 6 and 7b

**Effort:** effort:89a478a6-0fc9-4697-98af-6a75f924fb9e
**Spec:** `docs/superpowers/specs/2026-12-19-agent-rail-scenario-flakes-design.md`
**Verify:** `node scripts/verify.mjs`
**Check:** `node --check scripts/cdp/scenarios-rail-verify.mjs && node --check scripts/cdp/scenarios-rail-pinned.mjs`
**Final:** `node scripts/cdp/final-verify.mjs rail-verify rail-pinned agent-rail-tabs`

Round 1's Final passed rail-verify and rail-pinned and failed agent-rail-tabs steps 6 and 7b (spec, "Round 2"). One task
fixes both steps in `scripts/cdp/scenarios.mjs`. Change only those two steps: no app code, no other step, no helper
shared with other steps (`railTabsKey`, `railTabsNap` and `widthPath7b`'s frame read stay as they are), no CHANGELOG line.
`scripts/*.mjs` are hand-formatted: never run prettier on them. `ARC_RUN_AGENT` is set: run no CDP; the Final is the
live pass.

### Task 1: agent-rail-tabs step 6 waits for drawn frames, step 7b reads the held width
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios.mjs`

Goal, step 6 (`scenarios.mjs:42666-42691`): remove the race where the step reads the panel's width after
`railTabsKey`'s 300 ms nap while the new width lands only on the next drawn frame. motion applies the panel's
`duration: 0` width change in its `requestAnimationFrame` loop, and the off-screen Final window can draw no frame for
up to 900 ms. End then puts the target back to 677 before that frame, so `w6min` and `w6max` both read 677 (spec,
Decision 4).

- `waitDrawn` is already imported at the top of `scenarios.mjs` (`./drawn.mjs`). Call
  `await waitDrawn(h, RAIL_TABS_ASIDE, railTabsWidth)` in three places, keeping each result:
  - after the drag's `railTabsNap(300)` and before `w6drag` is read (inside the `if (grip)` block);
  - after `railTabsKey(h, "Home", …)` and before `w6min` is read;
  - after `railTabsKey(h, "End", …)` and before `w6max` is read.
- Just before Home is pressed, read `focused6`: whether `document.activeElement` is the aside's
  `[role="separator"][aria-label="Resize panel"]` (a boolean, never throwing with no aside or no grip).
- Add `drawn6: { drag, min, max }` (the three waits' answers, `drag` null with no grip) and `focused6` to the step's
  detail. The reads, the assertion and its bounds stay as they are. Add a two-line comment above the waits naming the
  race (the width lands on a drawn frame, not when the key or the drag ends).

Goal, step 7b (`scenarios.mjs:42724-42775`): the step still expects Files to Overview to snap to 300. Since `3f9078637`
the open panel holds its width across a tab switch (`holdRailWidth`), so that switch changes nothing and the step fails on
every run (spec, Decision 3).

- Keep `widthPath7b`, `tab7b`, `collapse7b`, `openFile7b` and the reduced-motion part as they are.
- Add an action that double-clicks the held Overview's edge (`RailHoldEdge`, `agentrailpanel.tsx`, `title` "Double-click
  for this tab's own width"): `${RAIL_TABS_ASIDE}?.querySelector('[title^="Double-click for this tab"]')` dispatching
  `new MouseEvent("dblclick", { bubbles: true })`, optional-chained so a missing edge does nothing.
- The order becomes: `toOverview7b` (Overview tab), then `released7b` (that double-click), then `toFile7b` (Files tab),
  then collapsing, opening and the reduced-motion pair as now.
- Assertions: `toOverview7b` is one width only, near `w7f` (the hold: no change); `released7b` snaps to 300
  (`snap7b(released7b, 300)`); `toFile7b` snaps to `w7f`; the other four checks as now. Add `released7b` to the detail.
- Rewrite the comment above 7b and the step's label to say this: Files to Overview keeps the panel's width (the hold);
  a double-click on Overview's edge gives it its 300px back in one frame, and Files widens it again in one frame;
  collapsing and opening slide; under reduced motion collapsing and opening change it in one frame too.

Acceptance:
- `node --check scripts/cdp/scenarios.mjs` passes, and so does the round's Check.
- `git diff` touches only steps 6 and 7b of `agentRailTabs` in `scripts/cdp/scenarios.mjs`.
- Final: every step of `agent-rail-tabs` passes. Step 6's detail holds `drawn6` with each wait `settled: true` and
  `focused6: true`, and step 7b's holds `toOverview7b` `[w7f]`, `released7b` `[w7f, 300]` and `toFile7b` `[300, w7f]`.
  rail-verify (1-12) and rail-pinned (1-5) still pass.
