# Conductor tree row, fix round 1: the count is drawn whole, and comes back after the kickoff

Final round 1 passed every step of `conductor-tree` and `run-nesting`, but its own shots show the conductor's count cut
off, and reading the row for the fix turned up a second case where the count is never drawn. The spec already holds both
decisions (D9 "Count line", the DOM contract, the scenario's steps): read D8, D9, "DOM contract" and "The scenario" first.
Colours only from `@theme` tokens. Lint and format only the paths you touched (`npx eslint <paths>`,
`npx prettier --check <paths>`), and never run prettier on `scripts/**/*.mjs`. Commits carry no attribution trailer.

**Spec:** `docs/superpowers/specs/2026-12-16-kael-sync-conductor-tree-row-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/waveobj/... ./pkg/wshrpc/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs conductor-tree run-nesting`

### Task 1: The conductor's count on a line of its own, drawn whole, and back once the kickoff is handed off
**Depends on:** none
**Model:** opus
**Files:** `frontend/app/view/agents/agenttree.tsx`, `frontend/app/view/agents/conductorrowmodel.ts`, `frontend/app/view/agents/conductorrowmodel.test.ts`, `scripts/cdp/scenarios-conductor-tree.mjs`, `docs/guide/jarvis.md`

Two defects, both in `ParentRow`'s second line (`agenttree.tsx`, the non-lead branch that draws `runsChip`,
`BrainstormTreeLine` and `ConductorCount`):

1. **The count is cut.** The tree is a fixed 280px (`AGENT_TREE_PX`) and the RAM, tokens and age columns hold their width
   even when empty. In the Final's shots the check-in reads `plan grew from 2 to …`, a driving row `2/6 chu…`, a finished
   one `2/6 c…`, and the folded row beside `1 asking` has no count at all: its button is squeezed to nothing, and with it
   the click that opens the initiative.
2. **The count never comes back after a kickoff.** `brainstormFile != null` draws `BrainstormTreeLine` in place of the
   count. Nothing clears `session:brainstorm` after Hand off (only `dismissBrainstorm`, the person's Close), so a conductor
   that had a kickoff keeps its file, and its row reads `in progress` (`treeLine`'s last case) instead of its count for the
   whole initiative. No fixture has a brainstorm, so no step showed it.

What to build:

- **`conductorrowmodel.ts`:** a pure `conductorLines(f: BrainstormFile | null): { brainstorm: boolean; count: boolean }`,
  which says which of the two lines a conductor's row draws. Use `kickoffHandedOff` from `brainstormmodel.ts`; don't
  restate it.

  | the attached file | `brainstorm` | `count` |
  |---|---|---|
  | none | false | true |
  | a kickoff still open | true | false |
  | a kickoff handed off | false | true |
  | any other brainstorm | true | true |

- **`agenttree.tsx`, the second line:** on a conductor's row `BrainstormTreeLine` draws when `conductorLines` says so, and
  the count is no longer on this line. Everything else there stays as it is: the moved mark, where label, draft word,
  notes, `waiting on`, runs chip with its asking badge, checks, subagents and tasks chips, and the columns. A row that is
  no conductor's draws exactly what it draws today.
- **`agenttree.tsx`, the count line:** directly under the second line and above the dev servers' line, a
  `cn(CONVERSATION_META, "mt-[3px]")` line holding `ConductorCount` alone. It draws when the row is a conductor's, has a
  `line` and an `effortKey`, and `conductorLines` says `count`. The button, its tone, title and click do not change.
  Say in a comment why it has a line of its own, as the dev servers' line does. Correct the comments that still put the
  count on the second line (`ConductorCount`, and the one over `runsChip` in the second line).
- **`scripts/cdp/scenarios-conductor-tree.mjs`:**
  - `readCond`'s `line` also returns the button's `clientWidth` and whether its text span is clipped
    (`scrollWidth > clientWidth`). One shared check asks for a width over 0 and no clipping, and steps 1, 2 (the folded
    row, beside `1 asking`), 4, 6 and 7 use it on the row whose count they read. Step 2's folded row also has to read the
    count's text, which it does not check today.
  - A new step 8, "Kickoff", and "Gone" becomes step 9 (its shot name and the header comment's list too). Step 8 gives B's
    conductor a kickoff brainstorm in the page's store (`mod("app/view/agents/brainstormstore.ts")`: `attachBrainstorm`,
    then `updateBrainstorm` with a `file` that carries `kickoff`). While it is open the row has
    `[data-brainstorm-tree-line]` and no `button[data-conductor-line]`. With `handedOff: true` and the file still attached,
    the brainstorm's line is gone and the count reads `plan grew from 2 to 5 chunks`, drawn whole. Detach it at the end of
    the step and in teardown.
  - Two traps in that step. The poller reads an attached brainstorm's file every few seconds and sets `handedOff` by itself
    when the initiative's record was handed off, as B's is (`brainstormpoller.ts` `readHandedOff`), so a real file could not
    stay open; a state with `removed: true` is not polled (`pollAndMerge`). And the file has to be one the row can draw: take
    its shape from `scripts/cdp/scenarios-conductor-kickoff.mjs`.
- **`docs/guide/jarvis.md`:** the Agent tree sentences of the bullet "Hàng, band và thẻ agent" put the count on the second
  line. Say it sits on a line of its own under the runs chip. Keep the rest of the bullet.

You are an agent of an Arc run, so you run no CDP: the run's Final runs the scenario. Do `arc:ux-check`'s code steps on
the row.

- Acceptance:
  - `conductorrowmodel.test.ts` covers the four rows of the table, and no existing case changes.
    `npx vitest run frontend/app/view/agents/conductorrowmodel.test.ts` passes.
  - On a conductor's row the count is never on the line that holds the chips and the columns, and a row that is no
    conductor's is unchanged.
  - `node --check scripts/cdp/scenarios-conductor-tree.mjs` passes, and `SCENARIOS` still imports.
  - The Final's `conductor-tree` shows both: steps 1, 2, 4, 6 and 7 the count drawn whole, step 8 the count back after the
    hand-off.
  - `task check:ts` is clean; `npx eslint` is clean on the touched files and `npx prettier --check` on the touched
    `.ts` / `.tsx` files.
