# Diff Log subject selection, round 1: a refresh while the change list loads keeps every spot

This round runs after Tasks 1 and 2 landed. The Final ran at night with its window drawing no frames, so it was
unverified and no scenario ran. It closes one defect found at wrap-up in `githistorystore.ts`, a file the run changed.
`reloadInPlace` and `reloadFirstPage` read the cwd from `filesStateAtom`, and every switch's `beginLoad` nulls it while
the next change list loads. In that window they call `loadHistory(null)`, and so `resetHistory`. Since this run (spec
D7), that also forgets every subject's spot.

Three things reach these functions in that window:
- `r` (`refreshHistory`);
- a commit finishing (`commitstore.ts`, after `await reloadChanges`);
- a sync finishing (`syncstore.ts` `refreshAfter`), as well as a filter's debounce.

Each one makes the project lose its selected commit when the reader comes back, which is the goal's own failure case.
The spec now records this as D8.

**Effort:** effort:dcaa6f03-43b5-47a0-95b1-d2326bb2dd60
**Spec:** `docs/superpowers/specs/2026-12-19-diff-log-subject-selection-design.md` (D8 is this round; D1 and D7 are what it protects)
**Verify:** `node scripts/verify.mjs`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs diff-log-tab git-history agent-rail-file-link diff-scope`

### Task 1: A refresh or a filter change while the change list loads resets nothing
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/githistorystore.ts`, `frontend/app/view/agents/githistorystore.test.ts`

Implement spec D8 in `githistorystore.ts`. When `filesStateAtom` is null, `reloadInPlace` returns before it calls
`loadHistory`, so it reads no history and resets nothing. `reloadFirstPage` may still set `historyScrollAtom` to 0, but
it too returns before `loadHistory`. The history read the surface fires once the list lands takes the filters from
`historyFiltersAtom`, so the filter is not lost. Leave the path with a list loaded unchanged, a list whose `cwd` is
empty (a non-repository) included: that path still calls `loadHistory` as today. Change no other function, and leave
`resetHistory` as it is.

Write each test first and see it fail on the current code. Run
`npx vitest run frontend/app/view/agents/githistorystore.test.ts frontend/app/view/agents/commitstore.test.ts frontend/app/view/agents/syncstore.test.ts`.

Acceptance:
- `githistorystore.test.ts` gains these cases in the "each subject keeps its own spot" block, with the git RPCs mocked
  as the file already does:
  - **`r` while a switch loads:**
    - Setup: the project settles with commit B selected. `noteSubject(agent)`, then `filesStateAtom` set to null (as
      `beginLoad` does). `refreshHistory()`.
    - No `GitHistoryCommand` call comes from the refresh.
    - Then the agent's list and read land. Back on the project (`noteSubject(project)`, its list, its read), B is
      selected again.
    - On the current code B is lost: the reset forgets the spot.
  - **A filter while a switch loads:**
    - Setup: as above, with a filter set through `setHistoryFilter` while the list is null. Advance past the debounce
      with `vi.useFakeTimers()` and `vi.advanceTimersByTime`. The file fakes only `Date` elsewhere, so restore the
      real timers after the case.
    - No `GitHistoryCommand` call comes from the debounce, and `historyFiltersAtom` still holds the filter.
    - The read after the agent's list lands passes the filter's query to `GitHistoryCommand`.
    - The project's spot survives.
  - **A commit's refresh with the list loaded still re-reads:** the existing "refreshHistory re-reads even when HEAD is
    unchanged" case covers it and must still pass unchanged.
- Every existing case in `githistorystore.test.ts`, `commitstore.test.ts` and `syncstore.test.ts` still passes. If an
  existing case asserted the reset on a null list, change it to D8's behaviour and give the reason in the report.
  Never drop it.
- `task check:ts` is clean. Lint and format only the two touched files (`npx eslint <paths>`,
  `npx prettier --check <paths>`).
- No CHANGELOG line. The Unreleased Fixed line from Task 1 already says switching back finds the Log on the commit you
  left, and this keeps that true in one more case.
- Final scenario steps:
  - No scenario step can stage this race. It needs a commit, a sync or `r` to land inside one change-list load, and the
    unit cases above are its check.
  - The Final's existing steps guard the paths this change must leave alone, the list-loaded paths:
    - `git-history` steps 3 and 4: a filter narrows the list, and Escape clears it;
    - `git-history` step 9: a plain directory reads as not-a-repository;
    - `diff-log-tab` step 2b: back on the project, its commit and `b.txt` return.
