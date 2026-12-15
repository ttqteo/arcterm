# Rail Changes: line comments, Reviewed marks, one commit's files

**Spec:** `docs/superpowers/specs/2026-12-15-rail-changes-enhance-design.md` (the builder's questions answered there;
the lead's further calls are below, and decision 1 supersedes one sentence of it)
**Verify:** `node scripts/verify.mjs`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs rail-changes-review rail-changes-commits rail-changes-hunks rail-commit-mode ended-row-changes diff-comments diff-review-marks surface-smoke`
**Prototype:** C:\tmp\rail-changes-enhance\project\CommitView.dc.html

All files under `frontend/app/view/agents/` unless a path says otherwise. Workers run no CDP (the Final runs the
scenarios); a step a worker adds is written against the data attributes named here. Tasks 1–5 never edit
`CHANGELOG.md` or `docs/hand-checks.md`: Task 6 writes both for the whole feature, so name in your report any motion
you could not watch.

## Lead decisions (beyond the spec), with why

1. **Branch-view comments carry a branch-base tag, and `samePair` compares it. This supersedes the spec's sentence
   "`samePair` also compares the original side".** `DiffSide`'s ref variant gains an optional `branchBase: true`. The
   rail's Branch pair is `{ original: { kind: "ref", ref: <merge base sha>, branchBase: true }, modified: { kind:
   "worktree" } }` (a rename adds `path` between `ref` and `branchBase`, the order `parseSide` rebuilds). `samePair`
   keeps its working-tree tolerance (two pairs whose modified side is the tree match whatever their original sha) only
   between pairs whose original sides agree on `branchBase`. Why: comparing the original sha strictly breaks the
   existing tolerance for an unanchored tree whose HEAD moves on each commit (`diffcomments.test.ts` "samePair holds
   across a moved base"); the tag gives the spec's intent (a rail Branch note is never drawn on a Session view against
   the wrong base), and two Branch pairs across a rebase still match and are re-found by their quote. The Diff surface
   never sets the tag, so none of its views draws a rail Branch note. The prompt names it "worktree against <merge
   base>".
2. **Review subjects follow the range the rail reads.** Session: `reviewSubjectFor(cwd, defaultRangeFor({ kind:
   "agent", id, runtime }), null)`, without the Diff surface's per-agent range choice: the rail always reads a Claude
   agent's edits (`edits:<id>`) and any other agent's session (`session:<id>`), so its ticks share the Diff surface's
   subject exactly when the Diff surface shows the same list, and never put an edits-list fingerprint under
   `session:<id>`. Branch: `${cwd}|branchtree:<default branch>..<branch>` (rail only; no `rangeKey` value has that
   prefix). One commit: `${cwd}|commit:<sha>`, the subject the Diff surface already shares between its compare and
   history views.
3. **A rail tick never stamps the open pair's hash.** `setReviewed` stamps `h` from `diffPairAtom`, the Diff surface's
   last loaded pair, which can be another subject's file; stamping it from the rail would mark the tick stale the next
   time the Diff surface opens the file. Fingerprints (`status:adds:dels`) still flag a file the agent changed after
   the tick.
4. **A commit is read against its first parent**, as the Diff surface's `sha^`; a root commit against the empty tree
   (`4b825dc642cb6eb9a060e54bf8d69288fbee4904`; SHA-256 repositories are not handled). Its comments keep the Diff
   surface's commit pair (`pairRefsFor({ kind: "commit", hash })`, `sha^..sha`), so a rail note shows on the Diff
   surface's view of that commit and the prompt says "commit <sha>".
5. **Selection lifetime.** A plain jotai atom per agent (not persisted) holding the sha, its parent and the Session /
   Branch choice it was made under. It clears when that choice changes (`railChangesRangeAtom` is one choice for every
   agent, so a stale entry is cleared on read too), when the sha is no longer among the listed commit rows (rebase,
   amend, or pushed past the 20-row cap), and when commit mode opens (commit mode takes the list; one state fewer). A
   click on the selected row deselects it. While the commits are still loading the selection stays.
6. **The arrow** (`ArrowUpRight`, "Open in Diff", `data-rail-commit-diff`) shows on the selected row and on any row
   under hover or focus, so today's jump stays one click. A button cannot nest in a button: the arrow is a sibling of
   the row's own button. `data-rail-commit-open` stays the Commit… button's (`rail-commit-mode` clicks it).
7. **In one commit's view, View diff opens the Diff surface on that commit** (`openRailCommit(sha)`). The tab strip's
   file count keeps the range's count, as the board shows.
8. **"N/M reviewed" sits at the left of the row under the sticky bar** (beside Commit… and View diff), with Clear when
   N > 0: the bar is full with the counter, Hide whitespace and Expand all.
9. **Placing a note in the rail.** A note is drawn under its end row only when its start and end rows are shown on its
   side and the start row's text equals its quote's first line; otherwise (and always when `lost`) it goes in the
   "N notes outside the shown lines" list at the top of the open file's body. Why: the rail cannot relocate, and a line
   number alone can point at text the agent has since changed. A range made in the rail stays inside one hunk and on
   the side of the row it starts on (`-` rows are the original side by `oldNo`; `+`, context and a new file's rows the
   modified side by `newNo`).
10. **The draft the rail draws.** `commentDraftAtom` is one draft for the whole app, and the rail stays mounted under
    the Diff surface. The rail draws a draft only while the Agent surface is on screen (`reading`) and only a draft it
    opened itself (the rail keeps the draft key it opened, `path:side:start:end:editingId`, in a module atom of its
    own, cleared when the draft closes or another one replaces it). So the two editors (one textarea id, focus on
    mount) are never drawn at once, and a draft begun on the Diff surface never steals the terminal's focus when the
    Agent surface comes back.
11. **The header badge counts this view's notes for the file** (drawn or listed outside), not every pair's, so each
    counted note is visible under that header. The Send bar counts the whole batch.
12. **The rail's Send bar** shows only while the agent's batch holds comments or a sent note is showing (no idle hint
    row: the rail is narrow and the + is the affordance), and it never registers Shift+Enter: the rail stays mounted
    under the Diff surface, whose bar owns that key. The card and the bar take the batch source as a prop; the rail
    never writes `activeCommentSourceAtom`.
13. **`m` in the rail** is a new binding `agent:changes-comment`, live when `onRailChanges` holds (strict, so the card's
    textarea and the terminal type it as text). It declines when no rows of the tab are selected.
14. **CHANGELOG:** three `Added` lines. The comments line is `<!-- big --> <!-- shot: none -->`; the Reviewed and
    one-commit lines are plain. Why: a `shot:` naming a picture only the Final scenario would make fails
    `whatsnew.test.ts` in Verify before the Final runs. The picture's owner is a hand-checks line Task 6 writes (make it
    with `node scripts/whatsnew-shot.mjs rail-changes-review`, then swap `shot: none` for its comment).
15. **Scenarios.** A new `rail-changes-review` scenario in its own file (`scripts/cdp/scenarios-rail-changes-review.mjs`,
    fixture by Task 2, registered in `scenarios.mjs` by Task 6) holds the Reviewed, comment and empty-commit steps, so
    Tasks 3 and 4 never share a scenario file. The one-commit steps live in the existing `rail-changes-commits` (its
    fixture already has a branch with commits), whose step 7 (a row click opens the Diff surface) changes with this
    feature. No scenario ever presses Send: with no live agent it would start a new one.
16. **The spec file is left as the brainstorm wrote it**; these calls live here because the main checkout holds an
    untracked copy of the spec, and a differing copy holds the land. **The Prototype** is a copy of the brainstorm's
    canvas (`.superpowers/design/rail-changes-enhance/`) at a path with no personal folder name in it, which the repo's
    push guard rejects.

### Task 1: The rail's view of its diff, branch-base pairs, unstamped ticks
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/railchangesview.ts`, `frontend/app/view/agents/railchangesview.test.ts`, `frontend/app/view/agents/diffcontent.ts`, `frontend/app/view/agents/diffcomments.ts`, `frontend/app/view/agents/diffcomments.test.ts`, `frontend/app/view/agents/reviewmarks.ts`, `frontend/app/view/agents/reviewmarks.test.ts`, `frontend/app/view/agents/railchangespane.tsx`, `frontend/app/view/agents/agentdetailsrail.tsx`

Land the interface Tasks 3, 4 and 6 build on (decisions 1–4). Nothing on screen changes.

- `railchangesview.ts` (pure): `type RailChangesView = { kind: "session"; cwd; ref; end; range: DiffRange } |
  { kind: "branch"; cwd; mergeBase; base; branch } | { kind: "commit"; cwd; sha; parent }`; `EMPTY_TREE`;
  `commitParent(c: { parents?: string[] }): string` (first parent, else `EMPTY_TREE`); `viewSource(v): ChangesSource`
  (session `ref..end`, branch `mergeBase..""`, commit `parent..sha`); `viewReviewSubject(v): ReviewSubject`
  (decision 2); `viewPairRefs(v, change: { from?: string }): DiffPairRefs` (session: `pairRefsFor` of the worktree
  selection `{ anchorRef: ref, end }`; commit: `pairRefsFor({ kind: "commit", hash: sha })`; branch: decision 1; a
  rename's `from` on the original side, as `pairRefsFor` does); and `sessionRangeFor(agentId, runtime): DiffRange`
  = `defaultRangeFor({ kind: "agent", id, runtime })` with no choice (decision 2).
- `diffcontent.ts`: `DiffSide` ref variant `{ kind: "ref"; ref: string; path?: string; branchBase?: true }`.
- `diffcomments.ts`: `samePair` per decision 1; `parseSide` keeps `branchBase`, rebuilt in the order kind, ref, path,
  branchBase.
- `reviewmarks.ts`: `setReviewed(subject, changes, on, opts?: { stamp?: boolean })` and `toggleReviewed(subject,
  change, opts?)`; `stamp: false` writes no `h`. Default behaviour unchanged.
- `RailChangesHunks` takes an optional `view?: RailChangesView` (the live tab's; a finished row passes none and will
  draw no ticks or comments). This task only accepts it. `agentdetailsrail.tsx`'s live Changes tab builds the
  Session view (range from `sessionRangeFor`) or the Branch view and passes `view` and `source={viewSource(view)}`
  (the same reads as today).

Acceptance:
- `npx vitest run frontend/app/view/agents/railchangesview.test.ts frontend/app/view/agents/diffcomments.test.ts frontend/app/view/agents/reviewmarks.test.ts`:
  each view kind's source, subject and refs; a Claude agent's Session subject is `edits:<id>` even with the Diff
  surface's range choice set to session (`rangeChoiceFor` stubbed or set), a pi agent's `session:<id>`; a root commit
  reads against `EMPTY_TREE`; a rename's original side names the old path; a Branch rename's refs keep their `pairKey`
  through a `parseStoredComments` round trip; session refs equal `pairRefsFor`'s for the same selection; tagged vs
  untagged worktree pairs do not match, two tagged pairs with different merge bases do, the moved-base test still
  passes; `stamp: false` leaves no `h` while `diffPairAtom` names the file.
- The rendered tab is unchanged: `rail-changes-hunks` and `rail-changes-commits` pass as before in the Final.

### Task 2: The review scenario's fixture
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-rail-changes-review.mjs`

The new scenario module alone (decision 15); Task 6 registers it. It exports `default function (kit)` as
`scenarios-ended-row-changes.mjs` does, and its header comment names every kit member it uses (the roster fixture path,
the aside selector, reload, show-agent, open-Changes, wait, nap, restore-key, the storage keys), each taken from the
helpers `scenarios.mjs` already has for `rail-changes-hunks` / `rail-changes-commits`.

- Fixture: a temp repo, `main` with a seed; a linked worktree on `feat/review` holding, after the session start, three
  dated commits: the first edits `src/app.ts` (a file long enough that its hunk leaves far lines unshown), the second
  is empty (`--allow-empty`), the third adds `lib/util.ts`; plus one uncommitted edit to `src/app.ts`. One fixture agent
  with runtime `pi` (a Claude agent with no edits of its own lists no session files) and a one-line transcript giving
  cwd and session start. Teardown restores the roster fixture and every localStorage key it touched
  (`diff.comments.pending` and `diff.review.marks` included) and removes the temp dir.

Acceptance: step 0, the fixture agent's Changes tab draws its hunks in the Session view (`[data-rail-changes-hunks]`,
the bar's line counts its files); step 0b, switched to Branch, the list holds the branch's files. Both run in the Final
once Task 6 registers the module.

### Task 3: One commit's files
**Depends on:** Task 1
**Model:** sonnet
**Files:** `frontend/app/view/agents/railcommitselect.ts`, `frontend/app/view/agents/railcommitselect.test.ts`, `frontend/app/view/agents/railcommitssection.tsx`, `frontend/app/view/agents/agentdetailsrail.tsx`, `scripts/cdp/scenarios.mjs`

A click on a commit row selects it and the Changes tab shows only that commit (spec "One commit's files", board
`CommitView.dc.html`; decisions 4–7).

- `railcommitselect.ts`: the per-agent selection atom (decision 5); a pure keep-or-clear function over the selection,
  the current Session / Branch choice and the listed shas (`null` while loading: keep); and the commit's file read,
  `GitChangesCommand({ cwd, ref: commitParent(c), end: sha, countsonly: true })` through `parseGitChanges`, per agent
  with loading / ready / failed states and a newer read superseding one in flight (as `loadRailCommits` does), calling
  `devCommitFault()` first so a scenario can make it hang or fail (`window.__commitChangesFault`); a commit is
  immutable, so a ready read of the same sha is not repeated.
- `railcommitssection.tsx`: the selected row draws selected (`data-rail-commit-selected`, the board's fill, its sha in
  the brighter ink); the arrow per decision 6 calls the old jump. Row click toggles the selection. The Uncommitted row
  still opens commit mode.
- `agentdetailsrail.tsx`: with a selection, the live tab passes a commit view and the commit's files to
  `RailChangesHunks` (`reloadKey` the sha), with the chip over the list (`data-rail-commit-chip`): "Only <sha7> · N
  files", a spacer, and "Show all <range count>" (`data-rail-commit-show-all`) that clears the selection. Loading: the
  chip says "Only <sha7>" and the list draws the files skeleton (`data-rail-commit-files-loading`); failed: git's
  message with Retry (`data-rail-commit-files-failed`, `data-rail-commit-files-retry`); a commit with no file changes:
  "No changes in this commit" (`data-rail-commit-files-empty`). Clears per decision 5 (an effect on the range choice
  and the commit rows; opening commit mode clears it). View diff opens the Diff surface on the commit. Change stepping,
  Hide whitespace and Expand all work unchanged (same component).

Acceptance:
- `npx vitest run frontend/app/view/agents/railcommitselect.test.ts`: keep/clear for a changed range choice, a sha
  gone from the rows, rows still loading; the read's arguments (first parent, empty tree for a root), failure state,
  a superseded read dropped, a ready sha not read twice.
- `rail-changes-commits` in `scenarios.mjs`: step 7 becomes "a click on a commit row selects it: the chip reads Only
  <sha7> · N files, the list holds only that commit's files, the surface stays Agent" with shot `7-commit-selected`
  (the Prototype's CommitView board); 7b: the row's arrow (`data-rail-commit-diff`) opens the Diff surface with that
  commit selected (the old step 7's check); 7c: Show all clears the chip and the range's list returns; 7d: switching
  Session / Branch clears a selection; 7e: a second click on the selected row deselects it; 7f: with
  `__commitChangesFault = "hang"`, selecting a commit not read yet draws the loading skeleton (shot); 7g: with `"error"`,
  the next unread commit draws the failure with Retry, and Retry lists its files (shot).
- The empty commit's "No changes in this commit" is shown by `rail-changes-review` step 13, which Task 6 adds (the
  empty commit is in that fixture, so `rail-changes-commits`' counts stay as they are).

### Task 4: Reviewed marks in the rail
**Depends on:** Task 1, Task 2
**Model:** sonnet
**Files:** `frontend/app/view/agents/railchangespane.tsx`, `frontend/app/view/agents/changedfilelist.tsx`, `scripts/cdp/scenarios-rail-changes-review.mjs`, `scripts/cdp/scenarios-ended-row-changes.mjs`

Each file header gets the Reviewed tick and the tab counts them (spec "Reviewed marks", "Ticks in one commit's view";
decisions 2, 3, 8). Works from `view` alone, so the commit view (Task 3) gets its own ticks with no further change.

- Export `ReviewBox` and `reviewTitle` from `changedfilelist.tsx` and reuse them (no second checkbox look). The tick is
  a sibling of the header's toggle button (`data-rail-review-tick={path}`, `data-state` none / ok / stale), in both the
  closed list row and the open card's sticky header; toggling calls `toggleReviewed(viewReviewSubject(view), change,
  { stamp: false })`. A file whose fingerprint changed since its tick draws stale with the "Changed since you reviewed
  it" title.
- The count per decision 8 (`data-rail-changes-reviewed`, `data-done`, `data-total`): "N/M reviewed", "all M reviewed"
  when done, Clear (`data-rail-review-clear`) calling `clearReviewed` on the view's subject. With no `view` (a finished
  row) neither the ticks nor the count draws.

Acceptance:
- Scenario `rail-changes-review`, steps 1–5, with shots: 1, ticking `src/app.ts` in the Session view turns its tick on
  and the count reads 1/<files> reviewed; 2, View diff opens the Diff surface, whose changed-file list shows
  `src/app.ts` reviewed (the shared subject), then back to the Agent surface; 3, in Branch the count is its own
  (0/<branch files>), and back in Session it is 1 again; 4, after the fixture edits `src/app.ts` on disk and the rail
  reads again, its tick draws stale and the count drops; 5, Clear empties the count.
- `ended-row-changes`: a new step, on a finished row's Changes, asserts that no `[data-rail-review-tick]`,
  `[data-rail-changes-reviewed]`, `[data-rail-comment-add]`, `[data-changed-file-comments]` or
  `[data-comment-send-bar]` is drawn (it still holds once Task 6 adds the comment layer).
- `rail-changes-hunks` still passes (its step 1 reads the bar's line, which this task leaves alone).

### Task 5: The rail's comment layer (built, mounted by Task 6)
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/railcomments.ts`, `frontend/app/view/agents/railcomments.test.ts`, `frontend/app/view/agents/railcommentlayer.tsx`, `frontend/app/view/agents/diffhunks.tsx`, `frontend/app/view/agents/diffrow.tsx`, `frontend/app/view/agents/diffcommentcard.tsx`, `frontend/app/view/agents/commentsendbar.tsx`

The comment layer on the rail's plain React rows (spec "Starting a comment", "Left to the builder: Comment layer";
decisions 9–13), reusing the store in `diffcomments.ts` and the cards in `diffcommentcard.tsx`. It takes the file's
pair (`DiffPairRefs`) as a prop and filters notes with the existing `samePair`; it needs nothing from Task 1.

- `railcomments.ts` (pure): a row's anchor (side and line, per decision 9); the range a drag or a text selection makes
  between two rows (clamped to the first row's hunk and side, start ≤ end, quote = those rows' texts up to
  `MAX_QUOTE_LINES`); note placement per decision 9 (under which row, or outside, lost ones outside); where an open
  draft draws per decision 10 (nowhere unless the tab is on screen and the draft's key is the one the rail opened;
  then under its end row, or in place of the outside entry it edits, or nowhere in this view); the per-file count per
  decision 11.
- `diffcommentcard.tsx`: export `CommentEditor` and `PendingCard`, the editor saving into a source it is given; the
  Diff surface's `ZoneBody` passes `activeCommentSourceAtom`'s, so the Diff surface behaves as before.
- `commentsendbar.tsx`: an optional `source` prop per decision 12; without it, unchanged.
- `diffhunks.tsx` / `diffrow.tsx`: optional props only (no change where none are passed): on a numbered row, a + on the
  line number on hover (`data-rail-comment-add`), pointer down on a number then drag over numbers for a range, rows
  carrying their side and line (`data-line-side`, `data-line-no`) and a slot under a row for cards.
- `railcommentlayer.tsx`: one open file's commenting body for Task 6 to mount, taking the file (`ChangesFile`), its
  pair, the batch source, whether the tab is on screen and the hunk class: the outside list first ("N notes outside
  the shown lines", `data-rail-comments-outside`, each entry its range label, "lost" when lost, the quote's first
  non-blank line, the note, Edit and Delete), then the hunks with pending cards (`PendingCard`) and the rail's own draft
  (`CommentEditor`) under their rows; the module atom of decision 10. Also exported: `commentOnRailSelection(): boolean`
  (the `m` key: opens a draft for the rows selected in the tab, false when none) and a hook or function giving a file's
  count for the header badge. Typing in the card never reaches the tab's keys.

Acceptance:
- `npx vitest run frontend/app/view/agents/railcomments.test.ts`: anchors for `-`, `+`, context and new-file rows; a
  drag across both sides keeps the first row's side; a drag past the hunk clamps; placement for a matching quote, a
  changed line (outside), a lost note (outside), an end row not shown (outside), an original-side note; the draft:
  drawn when the rail opened it and the tab is on screen, not drawn when the Diff surface opened it (same pair and
  lines) or when the tab is off screen, drawn in the outside list when it edits an outside note; counts.
- The Diff surface's `diff-comments` scenario passes unchanged (the card and bar refactor). The rail UI first renders
  when Task 6 mounts it; `rail-changes-review` steps 6–12, which Task 6 adds, show it.

### Task 6: Comments in the Changes tab, keys, changelog, the review scenario's registration
**Depends on:** Task 3, Task 4, Task 5 (mounts its comment layer, the bar's `source` prop and `commentOnRailSelection`)
**Model:** sonnet
**Files:** `frontend/app/view/agents/railchangespane.tsx`, `frontend/app/view/agents/agentdetailsrail.tsx`, `frontend/app/store/keybindings/bindings.ts`, `docs/keyboard-shortcuts.md`, `CHANGELOG.md`, `docs/hand-checks.md`, `scripts/cdp/scenarios-rail-changes-review.mjs`, `scripts/cdp/scenarios.mjs`

Mount Task 5's layer in the live tab, put the Send bar at its foot (spec "Comments to the agent", "Send bar and commit
mode", "Commit-aware comments"; decisions 10–15), and register the review scenario.

- `agentdetailsrail.tsx`: the batch source `batchSourceFor(agentDiffScope(agent.id, agent.name, agent.agent), cwd,
  agent)` (the Diff surface's key for this agent) passed to `RailChangesHunks`; `CommentSendBar` with that source at
  the tab's foot under the scroll box, not drawn while commit mode is open (the batch waits).
- `railchangespane.tsx`: with `view` and a source, an open file's body is the comment layer with
  `viewPairRefs(view, change)` and `reading`; the header shows `CommentCountBadge` with the view's count.
- `bindings.ts`: `agent:changes-comment` per decision 13; `docs/keyboard-shortcuts.md` gets its line beside ⇧N / ⇧P.
- `scenarios.mjs`: import and register `scenarios-rail-changes-review.mjs` with the kit its header names.
- `CHANGELOG.md` per decision 14, under `Added` in `## Unreleased`, written for the person.
- `docs/hand-checks.md`, under today's heading, `(arcterm)`-titled lines: the motions no scenario watched (the commit
  row's selection and chip, the arrow on hover, the tick, the + on hover, a card opening), and the What's new picture
  of decision 14.

Acceptance:
- `npx vitest run frontend/app/cockpit/whatsnew.test.ts frontend/app/store/keybindings` passes.
- Scenario `rail-changes-review` (shots for each):
  6: hovering a line number of `src/app.ts` shows its +; clicking it opens the draft card under that line;
  7: typing a note and Add comment leaves a pending card there, the header badge reads 1 and the Send bar at the
     foot reads 1 comment (Send is never pressed);
  8: dragging over three line numbers opens a draft titled for that range; Escape closes it;
  9: selecting rows' text and pressing `m` opens a draft for them;
  10: a note seeded on a far line of `src/app.ts` for the Session pair (written to `diff.comments.pending` before a
      reload) shows under the header as "1 note outside the shown lines" with its quote, and Delete removes it;
  11: a click on the first commit's row selects it (chip), a tick there reads 1/<its files> while Show all's range
      count is unchanged, and a comment made there draws in that view only, the Send bar now reading 2 comments
      (one batch);
  12: opening commit mode hides the Send bar and closing it brings it back;
  13: selecting the empty commit draws "No changes in this commit" under its chip.
- `rail-commit-mode` and `ended-row-changes` still pass (the foot shared with the commit box; a finished row draws no
  comment layer).
