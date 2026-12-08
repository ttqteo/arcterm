# Fix plan: the two Final steps that failed in round 1

**Spec:** docs/superpowers/specs/2026-12-08-gom-nhom-agent-design.md
**Verify:** `node scripts/verify.mjs ./pkg/agentgroup/... ./pkg/wshrpc/... ./pkg/waveobj/...`
**Final:** `node scripts/cdp/final-verify.mjs rail-blocks rail-pinned agent-list-flat`
**Prototype:** .superpowers/design/sidebar-grouping/project/Sidebar.dc.html

The feature itself landed: 24 of the Final's 26 steps passed, including every block, divider, drag,
rename, merge, grouping-off and pin-cap step. Two steps failed, and in both the rail draws what the
spec and the canvas ask for — the scenario reads it wrongly. Nothing in `frontend/` or `pkg/` changes,
so this plan has no Check line: `task check:ts` typechecks the frontend and the Claude mods, and
`scripts/cdp/*.mjs` is neither. Verify is the round-1 line unchanged, so the fix round holds the same
bar; its final stage still reruns the whole frontend suite.

**What failed, and what I checked before calling it**

1. `rail-blocks` step 1. Every part of it passed but the option list:
   `options1.labels` came back `["agent.tree.mode", "By work", "Flat", "By project"]`, where the step
   wants the three modes. The step reads `row.querySelectorAll("button")` over
   `[data-setting-row="appearance.treemode"]`, and a `SettingRow`'s header carries a `KeyPill`
   (`frontend/app/view/agents/settingsui.tsx:126-145`) — a `<button data-key-pill>` that copies the
   setting's key and shows on hover. It sits in the header, so it comes first. `selected` was already
   exactly `["By work"]`, and `stored1`/`stored1b` were both null: the product is right and the
   default is right. The selector is too broad.

2. `rail-pinned` step 1. Every part passed but `rule`. I checked whether the rail really draws no rule
   by reading the pixels of the step's own screenshot (`cdp-shots/rail-pinned-1-pinned-block.png`,
   column x=330): the pinned block's `bg-surface-raised` runs from y=42 to y=249, row y=250 is exactly
   `rgb(35,35,35)` = `--color-border` `#232323`, and y=251 on is the list's `bg-surface`. **The rule is
   drawn**, one hairline, in the token colour, under the block, as `border-b border-border` on
   `[data-agent-pinned-block]` (`agenttree.tsx:5691`) says. The step's test is
   `parseFloat(bs.borderBottomWidth) >= 1`, and a 1px border snaps to whole device pixels, so at a
   fractional scale it reads 0.8px. This repo already knows that and writes the test as
   `width > 0.5 && width <= 1` with the style checked separately — twice, in
   `scripts/cdp/scenarios-kael1125-label.mjs:67-68` (with the reason in a comment) and
   `scripts/cdp/scenarios-chat-judge.mjs:617-619`. Step 1 is the odd one out, so it uses the repo's
   idiom and records the raw values, which is why it is not a weakening: the style must now be `solid`
   and the width must be a hairline, where `>= 1` admitted a 3px slab.

   The same step also read the block mid-spring: it reported `height: 190` where the screenshot taken
   moments later shows 209, and `pinnedScrolls: false` with the outer block shorter than its content.
   Neither is asserted in step 1, so neither failed it, but it is a live flake in a step that measures
   geometry, and the arrange's flat `polishNap(700)` is what let it through. The step waits for the
   block's height to stop changing instead.

**A product call: the What's new picture (decision 11 stands, with its litter removed)**

The Final left an untracked `public/whatsnew/1.17.0-rail-blocks.webp` in the tree, as t-10 reported.
That is `captureWhatsnewShot` working as designed (`scripts/cdp/whatsnewshot.mjs:41-46`): a picture
goes to the run's out dir only once the CHANGELOG already names a shipped shot for the slug, and our
line ships `<!-- shot: none -->`, so every Final writes a new file into the working tree.

I looked at the picture before deciding. It is the fixture rail, and beside it the right rail reads
"This initiative could not be read. effort fx-rb-effort: not found" in red, with "No live terminal for
this agent." in the middle; the initiative's divider reads the raw id `fx-rb-effort` rather than a
title, because no initiative backs the fixture. `clip2to1` widens a 280px rail to a 1120px 2:1 band, so
that error panel cannot be cropped out. Shipping it as the feature's What's new card would be worse
than no card.

So decision 11 stands — the line keeps `<!-- shot: none -->` and the real picture is taken by hand on
real agents, which is already a line in `docs/hand-checks.md` — and the scenario stops asking for a
picture it has no use for. `scripts/whatsnew-shot.mjs` on a running dev app is untouched, so the hand
path still works when the person takes it.

### Task 1: the two Final steps read what the rail draws, and the Final stops littering the tree

**Depends on:** none

**Files:** `scripts/cdp/scenarios-rail-blocks.mjs`, `scripts/cdp/scenarios-rail-pinned.mjs`, `public/whatsnew/1.17.0-rail-blocks.webp`

**Model:** sonnet

Three edits, all in the two scenarios the previous round wrote. Change no file under `frontend/` or
`pkg/`: the rail is right, and the header above says what I checked to be sure of that. If you find
evidence that it is not, stop and say so in your report rather than changing the view — the Final is
the only live pass and a view change here cannot be verified before it runs.

1. **`scenarios-rail-blocks.mjs`, step 1's option list.** In the `options1` reader (around line 443),
   take the buttons with `row?.querySelectorAll("button:not([data-key-pill])")` instead of
   `querySelectorAll("button")`, so the key pill that copies `agent.tree.mode` is not read as a mode.
   Leave the assertion as it is: it should then see exactly `["By work", "Flat", "By project"]` and
   `["By work"]`. The only other button a `SettingRow` can hold is `RevertButton`, which draws only
   when the row has changed, and the same step asserts nothing was written.

2. **`scenarios-rail-pinned.mjs`, step 1's rule.** In `GEOMETRY`, replace the single `rule` field with
   the two raw values the repo's other border reads record — `ruleStyle: bs.borderBottomStyle` and
   `ruleWidth: parseFloat(bs.borderBottomWidth)` — and test them in the step as
   `g1.ruleStyle === "solid" && g1.ruleWidth > 0.5 && g1.ruleWidth <= 1`, with a comment naming the
   device-pixel snapping and pointing at `scenarios-kael1125-label.mjs`. Both values are in the step's
   detail either way, so a failure in a later round says which one is wrong.

   In the same step, wait for the opening spring before reading `g1`: poll
   `[data-agent-pinned-block]`'s `getBoundingClientRect().height` until two reads in a row agree (a
   short nap between them), with the existing `WAIT_MS` as the ceiling, and only then run `GEOMETRY`.
   Record whether that wait settled, so a future failure can tell a slow spring from a wrong read.
   Change no other step and no other assertion.

3. **The stray picture.** Drop the `whatsnewShot` call from `scenarios-rail-blocks.mjs` step 2 (the
   `let picture` block around lines 472-478 and the `picture` key in that step's detail at line 500);
   keep `await shot(h, "2-blocks")`, which is what the contact sheet shows. Then delete the untracked
   `public/whatsnew/1.17.0-rail-blocks.webp`. Leave the CHANGELOG line exactly as it is, ending
   `<!-- big --> <!-- shot: none -->`; the header above says why.

**Acceptance**

- `rail-blocks` step 1 passes in the Final: `options1.labels` is `["By work", "Flat", "By project"]`,
  `options1.selected` is `["By work"]`, and `stored1` and `stored1b` are both null.
- `rail-pinned` step 1 passes in the Final, and its detail carries `ruleStyle` and `ruleWidth` as read.
- `rail-blocks` step 2 still passes and still writes `2-blocks` to the contact sheet, with no `picture`
  key in its detail.
- `git status --porcelain` is empty after the Final runs: no `public/whatsnew/*.webp` is written.
- `npx prettier --check scripts/cdp/scenarios-rail-blocks.mjs scripts/cdp/scenarios-rail-pinned.mjs`
  passes, and `npx eslint` on the same two paths reports nothing new. Do not run prettier on any other
  `scripts/*.mjs`.
- No file under `frontend/` or `pkg/` changed, and no CHANGELOG line changed.

You run no CDP (`ARC_RUN_AGENT` is set), so you cannot watch any of this: the engine's Final is the
pass. Check each edit against the source it reads — `settingsui.tsx` for the key pill, `agenttree.tsx`
for the pinned block's classes — and say in your report what you could not see.
