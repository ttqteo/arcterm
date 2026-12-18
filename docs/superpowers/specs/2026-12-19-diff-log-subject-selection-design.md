# Diff Log: each subject keeps its own selection, and a hung commit read stays loading

Chunks 7 and 8 of initiative `dcaa6f03` (Diff Commit | Log redesign: rest of the plan). The `diff-log-tab` scenario
(`scripts/cdp/scenarios.mjs`) step 2 found View diff on a same-repo agent keeping the project's selected commit, and
step 3 found a hung commit read showing another read's files. Both live in `frontend/app/view/agents/githistorystore.ts`.

## What was found

A subject is what the Diff surface is scoped to, named by `scopeKey(scope)` (`diffscope.ts`): a project, a worktree, a
run, or an agent with its range. The history store has one selection (`selectedCommitAtom`, `selectedFileAtom`) and,
since `c40d7d075` (2026-11-12), `settled.scope`: the subject that selection was last settled for. When a read for
another subject lands, `settleSelection` treats it as `moved` and picks that subject's default row.

A repro test run at HEAD (`4428bd9ce`) against the store, with the git RPCs mocked as `githistorystore.test.ts` does:

| Case | At HEAD |
|---|---|
| R4. View diff on a same-repo agent, after the project selected a commit, lands on Since session start | passes |
| R2. Back on the project after the agent, the project is on the commit it was left on | fails: default (tip) |
| R3. A row clicked while the next subject's first read is in flight is still selected when it lands | fails: default row |
| R1. A same-subject read landing after a click whose read hangs leaves the list loading | fails: reads the commit again |

**Bug 1 (step 2)** as reported is already fixed at HEAD. It was seen on 2026-10-09's tree, before `settled.scope`
existed, and run `733ad992` passed `diff-log-tab` step 2 on 2026-11-20. That fix created the opposite fault: every
subject switch lands on the default row, so a project loses its selected commit when the reader returns to it (R2).

**Bug 2 (step 3)** has two causes, and neither follows from bug 1:

- **2026-10-09 (since fixed).** `selectHistoryRow` read its cwd from the change list, which is null while a source
  switch reloads it, so the scenario's click was dropped. The screenshot showed the commit left from before. Fixed by
  `67b7bd4ea` (2026-11-29, rows keep their cwd), and the scenario now waits for the project's own read before clicking
  (`ready3`, `7db51e811`).
- **Still present (R1).** `settleSelection` reads the kept row again whenever no file is selected
  (`pick !== prev || selectedFile == null`). While a commit's read is in flight its file is null, so any history read
  landing then (the surface fires two per switch: one off the outgoing state at mount, one when the change list lands)
  starts a second read of the same commit. With the one-shot `__commitChangesFault = "hang"` the second read is real,
  and the list shows files where it should say "Reading this commit's files…". In the app it is a duplicate git call
  racing the first. It shows only when the second history read lands after the click, which explains a step that
  passed 2 of 2 runs on 2026-11-20 and failed others.

R3 is the link the chunk guessed at. Under HEAD's settle-time switch, a late first read of a new subject replaces a
selection the reader made meanwhile. Had step 2 left a commit that step 3's `ready3` accepts, step 3's click would have
been undone this way.

## Decisions

**D1. Each subject remembers where the reader left it.** The store keeps a spot (selected commit and open file) per
subject key, in memory. When the reader moves to another subject (the source dropdown, the range switch, entering or
leaving a comparison, focus moving the surface to another agent), the outgoing subject's spot is remembered. The
incoming subject opens on its own remembered spot if that row is still listed, else on its default row. The open file
is restored when the commit's list still holds it, else its first shown file. *Why:* the goal rules out a fix that makes
a project lose its selected commit when the reader returns to it, and HEAD does exactly that (R2).

**D2. A caller-named subject opens as new.** `openDiff` (`agentdiffnav.ts`) is the one way in from elsewhere in the
cockpit: the agent rail's View diff, run links, Open on Diff, Chat and File tab links, the palette. It tells the history
store which subject it names (`nameSubject(scopeKey(scope))`). That subject forgets its remembered spot and opens on its
default row at the top of its list (scroll 0), unless the caller links a file (the existing `requestFileLink`, which
still wins) or then shows a commit (`showInLog`, which wins under D4). This holds even when the named subject is the
one already shown: View diff always lands on Since session start. The subject the reader left keeps its spot, and
coming back to it through the source dropdown finds it as it was. Coming back through another caller-named open
(`openDiff` on the project) opens it as new, by the same rule. *Why:* this is the rule `openDiff` already applies to the
panel tab (`panelAppliedKeyAtom`: "the caller named what to see, so the panel opens on the tab that subject calls for
even if it was shown before"). The selection follows the tab, so one rule covers both. A caller naming an agent is
asking to see its changes, which is its default row.

**D3. The switch is noted when the store first hears of the new subject, not when the first read lands.**
`nameSubject` notes it in `openDiff`, before `showInLog` or the surface's mount. A reader's own move is noted by
`noteSubject(scopeKey)`, which the surface (`filessurface.tsx`) calls from an effect keyed on its scope key
(`loadScope`). That effect is declared before the load effects and runs whether or not a change list is loaded. It
cannot rely on the history load effect: that effect returns while the change list state is null
(`filessurface.tsx`, `if (state == null || scope == null) return`). So a second switch made while the first subject's
list was still loading would reach the store only at its late read, and a click made meanwhile would be replaced (R3
again). `loadHistory` also calls `noteSubject` for a scope it is given. Both calls are idempotent for one key. The
outgoing spot is taken then. A subject still opening has no spot of its own yet, so leaving it remembers nothing. A history read that lands for a subject the store has since left chooses nothing and
claims no file link. When the named subject is already the shown one and its rows are loaded, it settles at once
instead of waiting for a read that may not come (no scope change, no reload). The first subject after a reset (none
noted yet) takes the selection as it is, as today. *Why:* `openRailCommit` (agent rail) and `projectgraphcard` call
`openDiff` and then `showInLog`, so a switch noted at the first read would remember the rail's commit as the project's
spot and then replace it with the agent's default. A stale read choosing for the current subject was the same hazard.

**D4. A selection made while a subject is opening wins.** Any `selectCommit` call other than the settle's own pick
cancels the pending opening: a row click, list navigation (j/k), `showInLog`, Retry, and the Start from top button
(`startFromTop`). The settle then keeps that row as it keeps any selected row. A read that names no scope (Retry, the
poll's refresh, a filter reload) settles the subject the store is on, a pending opening included; otherwise a Retry
after a failed first read would never open the subject. Task 1 found both cases and they are recorded here. *Why:* rows stay clickable while a switch reloads the change list (`67b7bd4ea`). R3 shows a
late first read replacing such a click, and that is the step 3 picture.

**D5. No row is chosen without a change list.** `settleSelection` returns at once while `filesStateAtom` is null, for
every subject and every prior selection. This generalizes the two guards it has now, `moved && null` and
`prev === WORKING_TREE && null`. *Why:* `beginLoad` nulls the list at the start of every load. The rows built then lack
the scope's own row (its count is unknown), so a default chosen from them parks on the tip. The surface always fires
another history read when the list lands, and that read decides.

**D6. Keeping the selected row reads it again only when it has nothing to show and no read of it is under way.** This
is a pure predicate in `historyrows.ts` beside `keepSelection`: re-read when the open file is null, except for a commit
whose status is `loading`. The working-tree row has no read; it re-picks its first file when none is open, as now.
After a subject switch the chosen row is always read, even when it is the same hash: the list on screen is the outgoing
subject's, and a project in a subfolder lists a commit's files relative to its own folder. *Why:* R1, bug 2's present
cause.

**D7. Scope of the memory.** The spots are module state beside `settled` and `current`, so they survive the surface's
unmount like the selection does. They are not persisted across restarts and not bounded (one small entry per subject
visited in a session). `resetHistory` clears them with everything else: a subject with no repository starts over. That
includes the loss when a reader passes through a non-repository subject. Filters and the scroll offset stay single, as
now, except that D2 resets the scroll. *Why:* YAGNI. The goal asks for the selected commit, and the open file is part
of "where you left it" at no extra read. Per-subject filters and scroll were not asked for.

**D8. A refresh or a filter change does not start over while the change list loads.** `reloadInPlace` and
`reloadFirstPage` touch nothing while `filesStateAtom` is null. They are behind `r`, a commit or a sync finishing, and
a filter's debounce. They read no history and reset nothing. Today they read the cwd from that null list and call
`loadHistory(null)`, and so `resetHistory`. That wipes every spot, the filters and the selection. *Why:* found at the
run's wrap-up, after the first tasks landed. A commit or a sync that finishes while a source switch reloads the change
list, or an `r` pressed then, made the project lose its spot. The goal names that outcome as a failure. Nothing is
lost by waiting: the history read that follows the list reads the filters from the store. This was first left out of
scope as a quirk that predates the work. D7 made it worse, since the reset now also forgets every spot.

## Interfaces

- `githistorystore.ts`: `nameSubject(scope: string): void` (new; D2, D3), the caller-named open;
  `noteSubject(scope: string): void` (new; D1, D3), the reader's own move, called by `filessurface.tsx` on a scope-key
  change and by `loadHistory`.
  `selectCommit(cwd, hash, file?)` gains an optional file to open when the commit's list holds it (D1). Existing
  callers stay valid.
- `historyrows.ts`: a pure predicate for D6 (name left to the worker), tested in `historyrows.test.ts`.
- `agentdiffnav.ts`: `openDiff` calls `nameSubject` after `requestFileLink`, so a same-subject settle at once can claim
  the link, and before it sets the scope and lands on the surface.

## Not in scope

- Repairing `agent-rail-file-link`. The goal and chunk 10 call its step 1 stale: a rail file row now opens a tab in
  the agent's right panel. But the step was moved to that route on 2026-11-20 (`24bd61d1a`) and 2026-12-14
  (`bc2174b03`). It clicks the third file, then the File tab header's Open in Diff (`[data-file-open-diff]`). So the
  11-27 note looks out of date. The step now runs `openDiff` with a file link, which is D2's "a linked file wins".
  Step 2 (the link claimed once, then a nav return keeps the reader's row) guards D1 for a return to the same subject.
  It stays in the Final as the goal names it. A step-1 failure for the old reason is chunk 10's, run `5f45f226`. That
  run landed on main the same night (`bfee0e0`). It made step 1 the rail row opening the File tab, and kept the Open in
  Diff half as step 1b with its assertions unchanged. This run's Final ran the scenario before that change, 3/3 green.
- Per-subject filters and scroll (D7).

## Verification

- Unit tests (vitest, no jsdom) beside each change. R1 to R4 above become tests in `githistorystore.test.ts`, with the
  cases D2 to D5 name. The D6 predicate gets a table test in `historyrows.test.ts`. `openDiff` naming its subject is
  tested in `agentdiffnav.test.ts`.
- `task check:ts`.
- The run's Final: `node scripts/cdp/final-verify.mjs diff-log-tab git-history agent-rail-file-link diff-scope` (the
  goal's three, plus `diff-scope`, below). `diff-log-tab`
  step 2 (View diff lands on Since session start with a.txt open) and step 3 (the hung read reads "Reading this
  commit's files…") must pass. A new step 2b is recorded inside step 3's sequence, after its `ready3` wait and before
  the fault is set. Back on the project, the top commit is selected and `b.txt` is open: that is the file step 1 left
  open, where a fresh open shows `a.txt`. 2b shows D1 live, and it fails at HEAD. Steps 1 to 8 keep their actions and
  assertions.
- `git-history` step 8 (enter and leave a comparison, the scroll kept) keeps its meaning. Leaving the comparison now
  also restores the project's row.
- `diff-scope` joins the Final (`scripts/cdp/scenarios-diff-scope.mjs`). It is the scenario most about switching
  subjects:
  - Step 3 is D2 through another entry: a run link from the run sheet gives way to the run's own row over a commit
    picked on the project.
  - Step 4 is D2 through the Cockpit card's chip.
  - Step 5 returns to the project with its history read refused.
  - Its one flake on 2026-11-20 was a click on "filler commit 3" that read back as Uncommitted changes. That is the R3
    pattern D4 fixes.
- Other Diff scenarios that switch source and come back were read for an assertion that depends on the default row or
  first file after a return to a subject visited before: `diff-agent-edits`, `diff-comments`, `diff-file-keys`,
  `diff-states`, `kael-keys`, `diff-compare-refresh`, `diff-worktrees`, `line-review` step 19, and `diff-review-marks`.
  None has one. They click their row (usually the working-tree row) after the pick, or visit the subject for the first
  time, or assert only labels and presence. So they are left to the Diff scenario pass (chunk 2, run `5f45f226`).
