# The File tab's Diff of a markdown file, rendered: fix round 1

**Spec:** `docs/superpowers/specs/2026-12-21-md-rendered-diff-design.md`

Round 1's Final failed one step of 21: `agent-rail-tabs` 1b, `{"diff1b":false,"surface1b":"Agent","views1b":["source","diff*"],"openDiff1b":true,"source1b":true}`.
The plan this fixes is `docs/superpowers/plans/2026-12-21-md-rendered-diff.md`; its decisions and DOM contract stand. The
dag keeps its Verify, Check and Final.

**What failed, checked.** Step 1b clicks a.txt in Overview's Files changed and gives
`[data-file-diff] .monaco-diff-editor .line-insert` 10 s (`polishWaitFor(..., 10000)`). Its shot
(`agent-rail-tabs-diff.png`) has Diff pressed and an empty panel: Monaco had not drawn yet. It is the first Monaco
editor of the session, so its lazy chunk (`MonacoDiffViewer`, `filetabdiff.tsx`) loads there, and during this Final the
machine was paging (`dev-app.log`: `[paging] high: commit 38.8 GB on 31.8 GB RAM ... pages in 13349/s avg`). The
Monaco branch of `filetabdiff.tsx` is unchanged by this run (only re-indented under the `markdown ?` choice, with the
same parent classes for a non-markdown path), the step passed in every earlier Final that ran it (runs `2f2f5d1e`,
`3e138fc7`, `fba4cafa`, both rounds), and in the same Final `file-tab-md-diff` M6 opened a.txt's Monaco diff in time.
So the step's wait is too short for a cold Monaco under memory pressure, not a regression. The same cause already set
`PROJECT_CONFIG_WAIT_MS` to 30 s in this file.

Rules for the worker: edit with the edit tool, not heredocs or `sed -i`; no prettier over `scripts/*.mjs`; never
hand-edit a generated file; run no CDP and no app (the Final is the live pass); no attribution trailer in the commit
message.

### Task 1: Step 1b waits for the session's first Monaco as long as a cold load under memory pressure takes
**Depends on:** none
**Files:** `scripts/cdp/scenarios.mjs`

**Step 1.** In `agentRailTabs.assert` (`scripts/cdp/scenarios.mjs`, the `// 1b.` block), add beside it a named constant
with a comment giving the why (the first Monaco editor of the session loads its lazy chunk here; under memory pressure
that has taken past 10 s), e.g. `const RAIL_TABS_FIRST_MONACO_MS = 30000;`, and use it for `diff1b`'s
`polishWaitFor` in place of `10000`. The pass condition does not change.

**Step 2.** So a next failure says where it stopped, add two fields to 1b's detail, read once right after the `diff1b`
wait: `panel1b` (`!!` the aside's `[data-file-diff]`) and `monaco1b` (`!!` the aside's
`[data-file-diff] .monaco-diff-editor`). Detail only: neither enters the pass condition.

**Step 3.** `node --check scripts/cdp/scenarios.mjs`. Expected: no output.

**Step 4: Commit** `scripts/cdp/scenarios.mjs` by pathspec: `test(cdp): agent-rail-tabs 1b waits 30 s for the session's first Monaco diff`.
