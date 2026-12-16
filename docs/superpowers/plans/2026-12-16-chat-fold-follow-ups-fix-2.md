# Chat's folded turns: fix round 2, the two failures already on main

**Effort:** effort:9e12d56c-2528-489a-ae4c-80e8cb95261d
**Spec:** `docs/superpowers/specs/2026-12-16-chat-fold-follow-ups-design.md` (decisions 1–9 have landed; this round changes none)
**Verify:** `node scripts/verify.mjs ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs chat-calm-work chat-quote-source chat-unread-turns chat-scroll-keep chat-switch-back chat-read-picture chat-web-results pair-header chat-redesign agent-chat`

Round 2's Final passed 179 of 183 steps, every fold step among them (`chat-calm-work` 1–11, `chat-quote-source` 1–7). The
four that failed are in code and a check this run never touched. Both causes are on main: `49d5a77c4` and `9cf760ecb`,
2026-12-16. They are fixed here because any failing step holds the land.

Workers run no CDP (`ARC_RUN_AGENT`); the Final is the only live check. A scenario step may change only where it is shown
wrong, and Task 2 gives that proof. Keep it simple (KISS, YAGNI, DRY, one source of truth), handle errors at boundaries,
and pass these principles on to any subagent. Lint and format only the files you touched, and never run prettier on
`scripts/*.mjs`. Commit messages carry no attribution trailer.

### Task 1: The agent header keeps its words when its model folds in
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/agentheader.tsx`, `CHANGELOG.md`

The scenario is right and the code is wrong. `pair-header` steps `paired-button`, `paired-opens` and `judge-header` fail on
one condition only: `data-header-labels` is `icons`, not `words`, in a header about 1,180 px wide with some 400 px free.

Cause: since `49d5a77c4` the header's model and context sit in a `Fold` (`chatfooter.tsx`), drawn when the rail leaves its
Overview tab, as opening a pair does (the rail goes to Decided). `Fold` starts at width 0 and clips only once its motion
has started, one commit later. The header measures its fit in the commit that mounts the `Fold` (`readFit`, a layout
effect), so the model's whole width spills out of the 0 px box and counts as overflow of `clustersRef`.
`nextHeaderLabels` then drops the words and asks for that much more width before they return, so they stay gone.
Reproduced on a static page with the same boxes: the clusters read 80 px cut at width 0 without the clip, 0 px with it,
and still 62 px cut in a header too narrow for the model.

Change:
- The header's `Fold` around the model always clips (its `className`), so a fold that is opening is never read as
  overflow. `Fold` itself stays as it is: its other users open menus out of it.
- The model can now finish opening without a redraw of the header, so the fit is also read when the clusters' own size
  changes: the `ResizeObserver` that watches the header watches `clustersRef` too.
- A comment at each place says why. `headermodel.ts` does not change.

Acceptance:
- `npx vitest run frontend/app/view/agents/headermodel.test.ts` passes, unchanged.
- `task check:ts` is clean; `npx eslint` and `npx prettier --check` pass on the touched file, apart from findings already
  on HEAD.
- Read `scripts/cdp/scenarios-agent-header.mjs` step 6e (icons at 560 px, words back at 1600 px) against the change and say
  in the report why it still holds. It is not on the Final.
- Final: `pair-header` passes whole, its steps unchanged.
- `CHANGELOG.md`, `## Unreleased`, the first `### Fixed` list: one line for the user. The agent header's buttons (Chat,
  Terminal, Pair, Close) turned into icons although there was room once the right panel left its Overview tab, and stayed
  so until the window got wider. It shipped in 1.18.36.

### Task 2: chat-redesign step 9 reads the line and tracking Chat has now
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-chat-redesign.mjs`, `docs/superpowers/specs/2026-11-11-chat-redesign-design.md`

The step is wrong, and the code is right. It asks for a 20.7–21.3 px line (1.5) and -0.14 px letter-spacing. `9cf760ecb`
("roomier Chat text, line 1.65 and no negative tracking, so Vietnamese accents stop crowding") set `leading-[1.65]` and
took `tracking-[-0.01em]` off the column on purpose, with a CHANGELOG line for the user, and did not update this scenario.
The Final read 14px, 23.1px (14 × 1.65) and `normal`, as that commit wrote them. The heading and the bubble radius pass.

Change:
- Step 9's line band becomes 22.9–23.3 px (1.65) and its letter-spacing check becomes "none" (`normal` or 0). Its other
  conditions stay as they are, and no other step changes. The new check is as tight as the old one.
- Run af15a461 made this same correction on its own branch and has not landed yet. Take its lines for step 9 exactly, so
  the two merge without a conflict: `git show wave/af15a461-274b-45d4-b0fa-4a96a9e7f6d5:scripts/cdp/scenarios-chat-redesign.mjs`,
  the `run("9. type rhythm", …)` block. Take nothing else from that branch. If it is gone, write the change above.
- The chat redesign spec's section "5. Type rhythm" gains one sentence: since `9cf760ecb` the line is 1.65 and the column
  has no tracking, so Vietnamese's stacked accents do not crowd the line above.

Acceptance:
- `git diff` on the scenario touches step 9's block alone.
- `node --check scripts/cdp/scenarios-chat-redesign.mjs` passes.
- Final: `chat-redesign` "9. type rhythm" passes, and the scenario's other steps still pass.
