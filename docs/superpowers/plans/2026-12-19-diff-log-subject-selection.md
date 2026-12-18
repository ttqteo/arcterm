# Diff Log: each subject keeps its own selection, and a hung commit read stays loading

**Effort:** effort:dcaa6f03-43b5-47a0-95b1-d2326bb2dd60
**Spec:** `docs/superpowers/specs/2026-12-19-diff-log-subject-selection-design.md` (decisions D1–D7; the root causes and the HEAD repro table are there)
**Verify:** `node scripts/verify.mjs`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs diff-log-tab git-history agent-rail-file-link diff-scope`

### Task 1: The history store keeps one spot per subject; a caller-named subject opens as new; no second read of a commit being read
**Depends on:** none
**Model:** sonnet
**Chunk:** diff-log-tab step 2: View diff on an agent in the same repo keeps the project's selected commit, not 'Since session start' (githistorystore.ts loadToken is range-free; openDiff in agentdiffnav.ts doesn't reset selection) - design call
**Chunk:** diff-log-tab step 3: clicking the 2nd history row under __commitChangesFault=hang still shows the first commit's 2 files; cause not found (maybe downstream of step 2)
**Files:** `frontend/app/view/agents/githistorystore.ts`, `frontend/app/view/agents/githistorystore.test.ts`, `frontend/app/view/agents/historyrows.ts`, `frontend/app/view/agents/historyrows.test.ts`, `frontend/app/view/agents/agentdiffnav.ts`, `frontend/app/view/agents/agentdiffnav.test.ts`, `frontend/app/view/agents/filessurface.tsx`, `CHANGELOG.md`, `docs/hand-checks.md`

Implement spec decisions D1–D7 in `githistorystore.ts`:
- per-subject spots;
- `nameSubject(scope)`, the caller-named open;
- `noteSubject(scope)`, the reader's own move, idempotent for one key and also called by `loadHistory` for a scope it is given;
- a read for a left subject decides nothing;
- any non-settle `selectCommit` cancels a pending opening;
- no choice while `filesStateAtom` is null;
- `selectCommit(cwd, hash, file?)`.

Add the D6 predicate to `historyrows.ts`. In `filessurface.tsx`, add an effect keyed on `loadScope` that calls `noteSubject(loadScope)`. Declare it before the load effects, and make it independent of the change-list state (spec D3). Make `openDiff` (`agentdiffnav.ts`) call `nameSubject(scopeKey(scope))` after `requestFileLink` and before it sets the scope. Write each test first and see it fail on the current code. Run `npx vitest run frontend/app/view/agents/githistorystore.test.ts frontend/app/view/agents/historyrows.test.ts frontend/app/view/agents/agentdiffnav.test.ts frontend/app/view/agents/commitstore.test.ts`.

Acceptance:
- `githistorystore.test.ts` gains these cases, with the git RPCs mocked as the file already does:
  - **R1:** after a project's read settles, a second same-subject read is held in flight. `window.__commitChangesFault = "hang"`, then `selectHistoryRow` on another commit. When the held read lands, `GitCommitChangesCommand` has not been called again and `commitChangesStatusAtom` is still `loading`.
  - **R2:** the project selects commit B, the agent (same cwd, dirty list) opens on `WORKING_TREE`, and back on the project B is selected. The file that was open on B is open again when B's list holds it.
  - **R3:** a row clicked while the next subject's first read is in flight is still selected after that read lands.
  - **R4:** the agent's mount read lands while `filesStateAtom` is null, then the agent's list lands and its read follows. The selection is `WORKING_TREE` with the first agent file, not the project's commit.
  - **D2:** `nameSubject` on the subject already shown, with its rows loaded, lands at once on its default row and resets `historyScrollAtom` to 0. A file linked for it with `requestFileLink` beforehand wins. A subject left after being named keeps no spot from before the name.
  - **D2/D4:** `nameSubject(agent)` and then `selectCommit(cwd, hash)` (the `showInLog` flow): once the agent's read lands, `hash` is still selected, and going back to the project restores the project's own spot, not `hash`.
  - **D3:** a read landing for a subject the store has since left changes no selection and leaves that subject's pending file link unclaimed.
  - **D3, the double switch:** `noteSubject(B)` while A's list is loaded, then `noteSubject(C)` with `filesStateAtom` null (B still opening). A row is clicked. Then C's list and read land. The clicked row is still selected, and B keeps no spot.
  - **D5:** with no previous selection and `filesStateAtom` null, a landing read selects nothing.
  - **D7:** `resetHistory` forgets every spot.
  - **Restore fallback:** a remembered commit no longer listed falls back to the default row.
- Every existing case in `githistorystore.test.ts` still passes. If one asserted the old switch-time behaviour, change it to the decision's behaviour and give the reason in the report. Never drop it.
- `historyrows.test.ts`: a table test of the D6 predicate. A commit with no open file re-reads unless its status is `loading`. A row with an open file never re-reads. The working-tree row re-picks only when no file is open.
- `agentdiffnav.test.ts`: mock `./githistorystore` with a `nameSubject` spy. `openDiff` names `scopeKey(scope)`, after `requestFileLink` when a file is given.
- `CHANGELOG.md`: add `### Fixed` under `## Unreleased` with one line, a single sentence written for the user. It says three things: switching the Diff source back to a project or agent finds its Log on the commit and file you left, View diff on an agent opens on its own changes, and a commit whose files are still loading says so instead of showing another read's files.
- `docs/hand-checks.md`: open a `## 2026-12-19` heading above `## 2026-12-18` (the file's Days rule). Under it, add a `- [ ] (arcterm) …` line saying the agent rail's commit row View diff (`openRailCommit`) opens the Log on that commit when the Diff surface was last on another project. It is covered by unit tests only.
- `task check:ts` is clean. Lint and format only the touched `.ts` files (`npx eslint <paths>`, `npx prettier --check <paths>`).
- Final scenario steps that show this task:
  - `diff-log-tab` step 2: View diff lands on Since session start with a.txt open.
  - `diff-log-tab` step 2b (Task 2): back on the project, its commit and b.txt return.
  - `diff-log-tab` step 3: the hung read reads "Reading this commit's files…" and never 0 files.
  - `diff-scope` step 3: a run link gives way to Run changes over a commit picked on the project (D2).
  - `diff-scope` step 4: the Cockpit card's chip opens the agent over a pinned project (D2).
  - `agent-rail-file-link` step 1: the linked third file wins over the default (D2).
  - `agent-rail-file-link` step 2: a nav return keeps the reader's row.
  - `git-history` steps 5 and 8: a nav return and a compare round trip keep the reader's place.

### Task 2: diff-log-tab step 2b: back on the project, its Log is where the reader left it
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios.mjs`

In `diffLogTab.steps`, inside step 3's sequence, record a new step after the `ready3` wait and before `window.__commitChangesFault` is set. Its label is "2b. back on the project through the source dropdown, its Log is where the reader left it: the top commit selected and b.txt open (the file step 1 left open; a fresh open shows a.txt)". It passes when, within 8 s, `historyBtn(0)` has `bg-surface-selected` and `[data-diff-header]` includes `b.txt`. Its detail is the JSON of what it read.

Acceptance:
- Steps 1–8 keep every action, wait and assertion they have now. Step 3's `picked3`/`ready3`/`loading3`/`zero3` pass condition is unchanged, and 2b adds no action before step 3's click.
- The scenario's header comment names step 2b and what it shows (spec D1).
- `node --check scripts/cdp/scenarios.mjs` passes. Do not run prettier on it (hand-formatted).
- `diff-log-tab` step 2b passes in the run's Final. At HEAD it would fail: the project reopens on its default row with a.txt.
