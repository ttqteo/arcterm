# Rail Changes: line comments, Reviewed marks, one commit's files

Brainstorm: `.superpowers/brainstorm/rail-changes-enhance/brainstorm.json` (2026-12-15). Canvas:
`.superpowers/design/rail-changes-enhance/` (`CommitView.dc.html`); it replaces the `rail-changes-commits` canvas.

## Intent

The agent rail's Changes tab shows where the diff is measured, the commits, the files with their hunks inline, change
stepping, Hide whitespace, Expand all and View diff. Reviewing there still means going to the Diff surface: only that
surface has line comments sent to the agent and Reviewed marks, and a click on a commit leaves for it too. The tab gets
three additions, so a review can happen beside the agent's terminal:

1. comment on lines and send the comments to the agent;
2. mark files reviewed;
3. click a commit to see only its files.

Discarding a change is out of scope.

## Context (what is there today)

- `railchangespane.tsx` (`RailChangesHunks`) and `agentdetailsrail.tsx` draw the tab. Hunks are plain React rows
  (`DiffHunks` / `DiffRow` in `diffhunks.tsx`), not Monaco. Commit mode (tick files, message, commit) lives in the tab
  (`railcommitbox.tsx`).
- Line comments on the Diff surface: `diffcomments.ts` (store, one `CommentBatch` per source agent / run / project,
  keyed by `originKey`, saved in localStorage `diff.comments.pending`), `commentprompt.ts` (the prompt),
  `commentsend.ts` and `commentsendbar.tsx` (send to the live agent through its mod, else type it, else start a new
  agent), `diffcommentlayer.ts` (the + in Monaco's glyph margin, `m` on a selection), `diffcommentcard.tsx` (cards).
- Reviewed marks: `reviewmarks.ts` keyed per subject, `${cwd}|commit:<sha>` or `${cwd}|<rangeKey>`; the list UI in
  `changedfilelist.tsx` (`setReviewed`, `toggleReviewed`, `clearReviewed`, "N/M reviewed", stale marks).
- A commit row's click is `openRailCommit` (`agentdetailsrail.tsx`, ~line 1150): the Diff surface's branch compare on
  that commit, or its Log on the default branch. The file list comes from `railState.changes` (Session) or
  `railState.branchDiff` (Branch), chosen by `railChangesRangeAtom`. The hunks come from
  `loadChangesPatch(agentId, cwd, ref, end)` (`railchangesstore.ts`), which takes any range. The server lists any
  `ref..end` with counts (`GetRangeChanges` / `GetChangesTo`, `wshserver_projects.go`).

## Decisions

### Comments to the agent

Comments made in the rail collect in a batch, under a Send bar at the bottom of the Changes tab. One press sends them
all to the agent as one prompt, as on the Diff surface.

The batch is the Diff surface's own for this agent, so either Send sends every note. A note is drawn only where its
diff matches: `samePair` (`diffcomments.ts`) also compares the original side, so a note made in the rail's Branch view
(merge base to the working tree) is not drawn on the Diff surface's Session view against the wrong base (builder
question 1).

### Starting a comment

As on the Diff surface: a + shows on a line number on hover; click it, or select lines and press `m`, and a comment card
opens under those lines inside the hunk. Dragging over line numbers comments on a range. A file header shows how many
notes it holds (`CommentCountBadge`, `changedfilelist.tsx`).

The rail draws only the patch's hunks, so a note on a line they do not show (made on the Diff surface on a far line,
moved by `relocate`, or marked `lost` after the agent edited the file) shows in a short list under its file header:
"2 notes outside the shown lines", each with its saved quote and text, which can be read, edited or deleted there. The
rail reads no full file text for them; `loadChangesPatch` stays its only read (builder question 2). *(Since 2026-12-17 a click on a fold reads the file: 2026-12-17-changes-tab-context-design.md.)*

### Reviewed marks

Each file header in the rail gets the Reviewed tick, and the file count row shows "N/M reviewed" with a way to clear
them, as `changedfilelist.tsx` does. In the Session view the marks are the Diff surface's own (`reviewmarks.ts`), so a
tick in one place shows in the other. The rail's Branch view reads the merge base to the working tree (uncommitted edits
in), while the Diff surface's branch compare (`openBranchDiff`, `agentdiffnav.ts`) is committed only, so the rail's
Branch view keeps a review subject of its own (a new range key) and its ticks show only in the rail (builder question
1). A file the agent changed after you ticked it shows as changed since you reviewed it.

### Ticks in one commit's view

Ticks in one commit's view and in the whole range (Session or Branch) are kept apart, as on the Diff surface: a tick in
a commit's view is the `commit:<sha>` subject's.

### One commit's files

A click selects the commit row; the Changes tab's file list and hunks show only that commit (its parent to it), with a
chip over the list to go back to the whole range ("Only ab2592c · 3 files … Show all 28"). A small arrow on the row keeps
today's jump to the Diff surface. Board: `CommitView.dc.html`.

## Left to the builder

The person confirmed these calls.

- **Comment layer (Agent's call):** the rail's hunks are not Monaco, so the tab needs its own small layer on `DiffRow`:
  the + on a line number on hover, drag over numbers for a range, `m` on selected rows. Reuse the card from
  `diffcommentcard.tsx` and the store from `diffcomments.ts`.
- **Commit-aware comments (Agent's call):** a comment made in one commit's view keeps that commit's refs, so the prompt
  (`commentprompt.ts`) names the commit and the line as it was there.
- **Send bar and commit mode (Agent's call):** `CommentSendBar` sits at the foot of the tab. While commit mode is open
  the commit box takes the foot and the Send bar hides; the batch waits.
- **Reading one commit (Agent's call):** the file list from the server's range read (`GetRangeChanges`), the hunks from
  `loadChangesPatch(agentId, cwd, sha^, sha)`. The root commit has no parent: diff against the empty tree.
- **Selection lifetime (Agent's call):** the selected commit is kept per agent for the session (a jotai atom keyed by
  agent id). It clears when the commit leaves the range (a rebase or an amend) and when Session / Branch changes.
- **Same tools in the commit view (Agent's call):** change stepping (⇧P / ⇧N), Hide whitespace and Expand all work the
  same. The Uncommitted changes row still opens commit mode.
- **Stale ticks (Agent's call):** a commit's diff never changes, so its ticks never go stale; an amend makes a new sha
  with no ticks.
- **CHANGELOG and checks (Agent's call):** one `Added` line each for comments, Reviewed and one commit's files. A CDP
  scenario shows a commit selected, a comment card open and the reviewed count.
