# Study: Listen and the slow read — Final fix, round 1

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The run's Final failed 2 of 79 steps: `study-read` step 9 and `study-rail` step 14. Fix both causes (below,
read from the code and the Final's shots), so the Final passes on the merged result.

**Architecture:** Two independent fixes. The Read tab's keys stand down while a tab of the Study strip has the focus
(Task 1, key bindings). Jarvis's corner hologram covers the foot of the Study rail, where the English hours editor's Off
switch is (Task 2, the rail's scroll pane and the study-rail scenario's click).

**Tech Stack:** React 19 + jotai + Tailwind 4, vitest, CDP scenarios.

**Spec:** `docs/superpowers/specs/2026-12-13-study-listen-slow-read-design.md`. Its Decisions are binding.
**Verify:** `node scripts/verify.mjs ./pkg/study/... ./pkg/wshrpc/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs study-chat study-read study-rail study-surface-overview study-surface-tips study-surface-words study-test study-tour`

## Global Constraints

- Follow `AGENTS.md`: testable logic in a pure `foo.ts` with `foo.test.ts` beside it; colors from `@theme` tokens; lint
  and format only the paths you touched; never prettier on `scripts/*.mjs`.
- A run worker runs no CDP: the run's Final is the only live pass, and it runs the scenario steps each task names.
- Do not edit `CHANGELOG.md`, `docs/hand-checks.md`, `docs/keyboard-shortcuts.md` or
  `docs/reference/architecture.md`.

## Review Focus

- Task 1 must not turn the Read keys on in a text field (the summary box), over a modal, or in any other region marked
  `data-owns-keys`; only a tab of the Study surface's own strip.
- Task 2's click check must be exact: a press is refused only when the element at the press point is neither the
  element nor inside it.

### Task 1: The Read keys work right after a click on a Study tab
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/store/keybindings/bindings.ts`, `frontend/app/store/keybindings/bindings.test.ts`

The cause of `study-read` step 9 (the Final's detail: after Overview and back the stage was `reading`, not `summary`,
and the box was not there). The step clicks the Read tab with the mouse, which leaves the focus on that tab button, then
presses Enter twice. The Study strip is `data-owns-keys` (`studysurface.tsx` ~L93), so the dispatcher derives
`editable: true` whenever focus is inside it (`dispatcher.ts` L167, `ownsKeys`), and `navigate(ctx)` turns every Read
binding off (`buildStudyReadBindings`, `bindings.ts` ~L1449). Enter then only presses the focused tab again, so the read
never reaches the summary step. A person who clicks Read and presses Enter, Space, `j`, `k`, `l` or `w` gets nothing,
although the bindings' own comment says the person who just clicked Read can go on with the keys. The unit test missed
it because it tests the focused tab with `editable: false`, which the dispatcher never gives there.

- [ ] **Step 1:** In `buildStudyReadBindings`, let the bindings also be live when focus is on a tab of the Study
  surface's strip, that is an element with `role="tab"` inside `[data-study-surface]`, even though `ctx.editable` is
  true there. They stay off over a modal (`ctx.modalOpen`), in a text field, in any other `data-owns-keys` region, and
  off the Study surface. `buttonFocused` already lets Enter and Space through on a tab; keep that. No Read binding claims
  the arrows, Home or End, so the strip keeps its own tab keys. Update the comment above the function so it says what
  the code now does.
- [ ] **Step 2:** In `bindings.test.ts` (the "study read bindings" block, ~L1780): make the focused-tab test use
  `{ ...study, editable: true }`, as the dispatcher derives it for a tab inside the strip. The stub `activeElement` has
  role `tab` and a `closest` that finds `[data-study-surface]`. Check that all six bindings are live. Add the cases that
  must stay off with `editable: true`: a focused textarea, and a `role="tab"` element outside the Study surface
  (`closest` finds nothing). Also check a focused Study tab with `modalOpen: true` stays off. The existing "claims no key
  another binding holds on the Study surface" test must still pass.
- [ ] **Step 3:** Do not change `buildStudyBindings` (the Words tab). It has the same gap, but it is outside this fix
  and the lead files it as an open issue.
- [ ] **Step 4:** `npx vitest run frontend/app/store/keybindings/bindings.test.ts` passes; `npx eslint` and
  `npx prettier --check` on the two files.
- [ ] **Step 5:** Commit: `fix(study): the Read tab's keys work right after a click on a Study tab`.

Acceptance: the run's Final passes `study-read` step 9 ("the place"). It clicks Overview and then Read, goes on to the
summary step with Enter, and finds the typed summary kept after Overview and back.

### Task 2: The Study rail's foot clears Jarvis's corner hologram; study-rail refuses a covered press
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/study/studyrail.tsx`, `frontend/app/view/jarvis/hologrammodel.ts`, `frontend/app/view/jarvis/hologrammodel.test.ts`, `scripts/cdp/scenarios-study-rail.mjs`

The cause of `study-rail` step 14 (the Final's detail: `toggled: true`, then `offRead.off` still `"false"`, the error
still shown, and no `setconfig` call for Off). Jarvis's hologram is drawn `fixed bottom-[40px] right-[18px] z-[60]`
(`hologramview.tsx` ~L266). It is a button that opens Jarvis's peek, so it takes any press in the window's bottom-right
corner. Every `study-rail-14-*` shot of the Final shows it at the foot of the rail. With the hours editor open at the end
of the Today pane, the Off switch (`studytodayview.tsx` ~L430, at the pane's right edge) sits under the hologram at any
scroll position. The pane cannot scroll it any higher, so `click`'s `scrollIntoView` cannot clear it. Step 14's press
opened the peek; the next press (Save) only closed the peek, so nothing was written. A person on a short window cannot
press the switch either. The app already keeps the toast stack above the corner hologram (`toastStackBottom`,
`hologrammodel.ts` L52, from `hologramCornerPxAtom`, `petstore.ts` L186).

- [ ] **Step 1:** In `hologrammodel.ts`, add a pure helper that gives the room a scroll pane at the window's foot needs
  under its last row to scroll it clear above the corner hologram: 0 when `hologramPx` is null, else at least
  `HOLOGRAM_BOTTOM_PX + hologramPx`. Test it in `hologrammodel.test.ts` (null, and each of the three sizes).
- [ ] **Step 2:** In `studyrail.tsx`, give the rail's scroll pane (`#study-sub-panel`) that room at its bottom,
  added to its 14px padding, read from `hologramCornerPxAtom`. The room is there only while the corner hologram is
  drawn. It covers Today and Notebook alike.
- [ ] **Step 3:** In `scripts/cdp/scenarios-study-rail.mjs`, `click(h, expr)` (~L461): once the position is steady,
  check that `document.elementFromPoint(x, y)` is the element or inside it. When it is not, press nothing,
  `console.error` what covers it (its tag and its `data-*` attribute names), and return false. A press that lands on
  something else then shows as a failed step, not as a silent miss.
- [ ] **Step 4:** `node --check scripts/cdp/scenarios-study-rail.mjs`;
  `npx vitest run frontend/app/view/jarvis/hologrammodel.test.ts`; `npx eslint` and `npx prettier --check` on the
  app files you changed.
- [ ] **Step 5:** Commit: `fix(study): the Study rail scrolls its last row clear of Jarvis's corner hologram`.

Acceptance: the run's Final passes `study-rail` step 14 ("english hours"): Off disables the times and Save sends
`{"study:hours": "off"}`. Every other `study-rail` step still passes with the stricter `click`.
