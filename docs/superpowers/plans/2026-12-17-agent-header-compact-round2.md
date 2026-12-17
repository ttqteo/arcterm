# Agent header, compact: round 2 fixes

**Spec:** `docs/superpowers/specs/2026-12-17-agent-header-compact-design.md` (its "Builder decisions" section holds the calls made while planning: every task follows it)
**Verify:** `node scripts/verify.mjs ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs agent-header-redesign app-bar-narrow initiative-link pair-header rail-tabs-split agent-chat`
**Prototype:** D:\work\arcterm\.superpowers\design\agent-header-compact\project

Goal: the two defects that held round 1's Final. Verify failed on one test that already fails on the base (`main` at
94ea15653: three modules of the phone page's bundle are missing from the task's source list), and the end review
found that a failed start's error cannot shrink, so on a narrow header it pushes ⋯ and a cell's × past the row's edge.
Both tasks start at once. Workers run no CDP (AGENTS.md): Final is the only live pass.

### Task 1: The phone bundle's source list names every module it bundles
**Depends on:** none
**Model:** sonnet
**Files:** `Taskfile.yml`

Goal: `pkg/remotemode/web/projectors.test.js` > "sync:remoteweb lists every bundled module of the repo as a source"
passes. It fails on the base too: `frontend/app/view/agents/chatfences.ts`, `chatmarks.ts` and `chatpastes.ts` came
into `chatmodel.ts`'s import graph on `main` (commits f8325eb6c, b1182e843, 835de7391) and were never added to the
`sync:remoteweb` task's `sources`.

Acceptance (`npx vitest run pkg/remotemode/web/projectors.test.js`, all eight tests pass):
- The three paths are added to `sync:remoteweb`'s `sources` in `Taskfile.yml`, in the list's alphabetical place
  (`chatfences.ts` after `chatdocreview.ts`, `chatmarks.ts` after `chatinitiative.ts`, `chatpastes.ts` after
  `chatmodel.ts`).
- The committed bundle `pkg/remotemode/web/static/projectors.js` does not change (its test "the committed bundle is
  current" already passes); if it does need regenerating, regenerate it with `node scripts/sync-remote-web.mjs`, never
  by hand.

### Task 2: A failed start's error gives way on a narrow header
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/agentheader.tsx`, `scripts/cdp/scenarios-agent-header.mjs`, `frontend/app/view/agents/settingspages/appearance.tsx`

Goal: the end review's finding. In `agentheader.tsx` the error (`[data-agent-start-error]`, `max-w-[360px] truncate`)
sits in `[data-header-state]` (`flex-none`) inside `[data-header-side]` (`flex-none`), so nothing lets it shrink. The
width steps cannot take it away (the meta is already off for a failed start), so the name collapses to 0 and the
Layout button, ⋯ and a cell's × are pushed past the row's edge, where `overflow-hidden` clips them: measured with the
same classes in headless Edge, × is 37px past the edge at a 520px cell, ⋯ is 53px past at a 472px header. That breaks
the plan's "State, the asking buttons, the switch and ⋯ always stay, and nothing runs past the slot", and in a cell it
hides the only way to take the agent out of the split.

Acceptance:
- The error shrinks: `min-w-0` and `shrink` on the error span and on `[data-header-state]`, and `[data-header-side]`
  may shrink (`min-w-0 shrink`) while its buttons stay `flex-none`. The state word "failed to start" stays whole, the
  error ends with an ellipsis, and its full text stays its `title`.
- The error gives way before the name: with a failed start the name keeps `min(120px, its full width)` (the
  `NAME_FLOOR_PX` floor) for as long as the error has room to shrink, e.g. a higher `flex-shrink` on the error's part
  than on the title, or a measured cap. Nothing else in the row changes for an agent that did not fail to start.
- A new step `States-failed-narrow` in `scenarios-agent-header.mjs`, right after `States-failed`: the same failed agent
  with the header fixed at 470px (`fixWidth`, reset to the slot's own width after), then the agent in a split cell
  about 520px wide (the `Cell`/`Split` steps show how to get one). In both: ⋯ (`[data-agent-header-more]`) and, in the
  cell, its × (`[data-agent-cell-remove]`) sit inside the row (right edge ≤ the row's right edge), the state reads "failed to start", the error is cut
  (`scrollWidth > clientWidth`) with its full text as `title`, and the name is at least `min(120, its full width)` px.
  One shot each (`States-failed-narrow`, `States-failed-cell`).
- The stale comment above `HeaderButtonRows` in `settingspages/appearance.tsx` ("off: only in its More (⋯) menu") says
  where an off button goes now: the ⋯ menu, Fullscreen and Float under its View.
- `npx vitest run frontend/app/view/agents/headermodel.test.ts` still passes; `task check:ts` is clean; lint and
  prettier only the `.tsx` files touched (never prettier on `scripts/*.mjs`).
