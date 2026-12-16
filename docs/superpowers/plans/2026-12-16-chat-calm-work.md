# Calmer work lines in Chat

**Spec:** `docs/superpowers/specs/2026-12-16-chat-calm-work-design.md` (read its "Builder decisions" section: every task follows it)
**Verify:** `node scripts/verify.mjs ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs chat-calm-work agent-chat chat-steps chat-redesign chat-canvas-peek chat-read-picture chat-web-results chat-sections chat-quote-source chat-pair-worker chat-judge-reply pair-header rail-ask-side-chat save-later study-chat-add chat-unread-turns chat-unread-unfocused chat-switch-back chat-scroll-keep chat-council chat-judge study-chat rail-transcript-tab`

Goal: a finished Chat turn reads as one "Worked for 3m 12s +225 −118 ›" line and its final answer, with the edited files
as a light line under it; the live turn is unchanged. Fast track: 4 tasks; Tasks 1 and 3 start at once, Task 2 follows
Task 1, Task 4 follows Task 3. The Final runs every scenario that reads a finished Chat turn, its rows or its kept place;
the `remote-*` scenarios are left out because they read the phone page's own renderer (`pkg/remotemode/web/static`),
which this plan does not change (spec decision 16).

## Contracts (the tasks rely on these exactly)

**`frontend/app/view/agents/chatfold.ts` (Task 1 writes, Task 2 reads):**

```ts
export interface Fold {
    key: string; // the opening item's key, plus `.${side}` for side > 0
    turn: string; // the key of the item that opened the turn (a you / sent item, a notification marker), else the turn's first item
    side: number; // 0 for the turn's first fold; n for the fold after the n-th outside card
    line: string; // part key "<item key>#<p>": the line draws just before this part, in its item
    parts: readonly string[]; // the part keys it folds, in order
    items: readonly string[]; // whole rows it folds (markers, a /btw, its side-chat link, an agent item every part of which folds, never the line's own item)
    steps: string | null; // the prose part key whose step list draws above the line (lifted), or null
    time: string; // workedFor(...) per spec decision 5
    edits: { adds: number; dels: number } | null; // null when nothing it holds edited
    failed: number;
}
export interface TurnFolds {
    folds: readonly Fold[];
    byPart: ReadonlyMap<string, Fold>; // a folded part's key -> its fold
    byItem: ReadonlyMap<string, Fold>; // a folded row's item key -> its fold
    lineAt: ReadonlyMap<string, Fold>; // a part key -> the fold whose line draws before it
    turns: ReadonlyMap<string, { parts: readonly AgentPart[]; live: boolean }>; // each turn's last agent item key -> every agent part of the turn
    endOf: ReadonlyMap<string, string>; // every agent item key -> its turn's last agent item key
}
export function foldTurns(
    items: readonly ChatItem[],
    opts: {
        live: boolean; // Chat's `active`: the last turn is under way
        placed?: ReadonlyMap<string, PlacedSteps | null>; // placeStepLists' result, for `steps`
        staysOut?: (part: AgentPart, partKey: string) => boolean; // default: verdict, handoff, docreview, ask, runstart
    }
): TurnFolds;
export function withoutLifted(
    placed: ReadonlyMap<string, PlacedSteps | null>,
    folds: TurnFolds
): ReadonlyMap<string, PlacedSteps | null>; // each lifted part key set to null
export function foldStoreKey(fold: Fold, keyOffset: number): string; // `${entry index of fold.turn - keyOffset}` plus `.${side}` for side > 0
```

**`frontend/app/view/agents/workedline.tsx` (Task 1 writes, Task 2 reads):**
`export function WorkedLine(props: { time: string; edits: { adds: number; dels: number } | null; failed: number; open: boolean; onToggle: () => void; attrs?: Record<string, string> })`:
one `<button aria-expanded={open}>` carrying `attrs`, in ChatSteps' folded-line style (13.5px, `text-muted`,
`hover:text-secondary`): `[data-worked-time]` the time, `[data-worked-counts]` `+N` (`text-success`) and `−N`
(`text-error`, left out at 0) when `edits` is not null, `[data-worked-failed]` "· N failed" (muted) when `failed > 0`,
then the right/down chevron. `ChatTurnFiles` keeps its export name and props (`files`, `cwd`, `onOpen`).

**The DOM (Tasks 1 and 2 draw it, Tasks 3 and 4's scenarios read it):**

- The folded line: `button[data-chat-turn-fold="<fold key>"]` with `aria-expanded`, holding `[data-worked-time]`,
  `[data-worked-counts]`, `[data-worked-failed]`. Never inside `[data-chat-work]`.
- Every folded part wrapper and folded row carries `data-chat-folded="<fold key>"`: no client rects while its fold is
  closed (`display: none`), drawn when it is open, its prose in `text-secondary`.
- The lifted step list: `[data-chat-fold-steps="<fold key>"]` holding the usual `[data-chat-steps]` list, just above the
  line.
- The light file line `[data-chat-turn-files="<n>"]` (no border, no box): `[data-chat-turn-files-name="<path>"]` per
  named file (a button where files open), `[data-chat-turn-files-more]` ("N more", a button opening the list),
  `[data-chat-turn-files-total]` (the line's `+N −N`), `[data-chat-turn-files-toggle]` (the `›`, `aria-expanded`, two
  files or more); open, `[data-chat-turn-files-list]` holds the rows `[data-chat-turn-file="<path>"]` with
  `[data-chat-turn-file-name]`, `[data-chat-turn-file-folder]`, `[data-chat-turn-files-counts]`, and
  `[data-chat-turn-files-all]` (See all, where files open).
- The compact transcript's line: the same `WorkedLine`, its button keeping `data-fold`.

### Task 1: The fold rules, the worked line and the light file line
**Depends on:** none
**Files:** `frontend/app/view/agents/chatfold.ts`, `frontend/app/view/agents/chatfold.test.ts`, `frontend/app/view/agents/chatsteplist.ts`, `frontend/app/view/agents/workedline.tsx`, `frontend/app/view/agents/compacttranscript.tsx`, `frontend/app/view/agents/chatturnfiles.tsx`, `frontend/app/view/agents/turnfileline.ts`, `frontend/app/view/agents/turnfileline.test.ts`, `scripts/cdp/scenarios-rail-transcript.mjs`

Write `chatfold.ts` and `workedline.tsx` exactly to the Contracts section of this plan
(`docs/superpowers/plans/2026-12-16-chat-calm-work.md`), following spec section 0 and Builder decisions 1–7: a turn
starts at `startsTurn` (export it from `chatsteplist.ts` unchanged; `placeStepLists` keeps its behaviour) or at a
`notification` marker; counts use `editCounts` and `succeeded` (`chatsteps.ts`), the time `workedFor`. The compact
transcript's `WorkLine` draws through `WorkedLine` (decision 13): `workedFor(work.durationMs)`, the stretch's
`adds`/`dels` (null with no file edited), `failed`, keeping `data-fold`; its tool count and red failed count go, its
files bar and find stay, `toolCountLabel` stays (subagentline.ts uses it). Rewrite `ChatTurnFiles` as the light line
(spec section 6, decision 12; DOM per the Contracts section), its naming rule pure in `turnfileline.ts`:
`turnFileLine(files: readonly TurnFile[], maxChars?: number): { named: TurnFile[]; more: number; adds: number; dels: number }`;
its list opens on `springReveal`. Tokens only, DESIGN.md.

Acceptance (`npx vitest run frontend/app/view/agents/chatfold.test.ts frontend/app/view/agents/turnfileline.test.ts`), one test each:
- A finished turn `you, agent[prose, work, prose, work, prose]` folds the first four parts into one fold whose line
  sits at the first part; the last prose is the answer; `key`/`turn` are the you item's key.
- A prose-only turn makes no fold; a turn ending on a work part folds everything and has no answer.
- The last turn with `live: true` makes no fold and its `turns` entry is `live: true`; with `live: false` it folds.
- An `ask` (and a `verdict`, `handoff`, `docreview`, `runstart`) between works splits the turn into side 0 and side 1
  (`.1` key); a `staysOut` returning false for a runstart keeps one fold; `councilstart`/`boarddraw` never split.
- A side with no work part does not fold; every prose part after the last work part stays out, cards between them too.
- A turn spanning `agent, compaction marker, /btw command, agent` folds as one: the marker and the /btw are in
  `items`, a middle agent item whose every part folds is in `items`, an `interrupted` marker after the turn's last
  part is not; `endOf` maps both agent items to the last; `turns` holds every part of the turn under the last.
- A `notification` marker starts a new turn (two folds, two `turns` entries); a `sideChat` link does not.
- Time: wall clock from the you item's `at` to the answer's `at`; a split fold measures its own side; no timestamps
  falls back to summed `durationMs`; none at all reads "Worked".
- Counts sum only succeeded edits, `edits` is null with none, `failed` counts `fail` outcomes.
- `steps` names the first folded prose part whose `placed` entry is a list; `withoutLifted` nulls exactly those keys.
- `foldStoreKey` for `you:12` with `keyOffset` 2 is `"10"`, side 1 `"10.1"`.
- `turnFileLine` names up to three basenames within 48 characters (at least one, even when the first alone is
  longer), `more` counts the rest, the totals sum every file.
- Scenario `rail-transcript-tab` gains a step reading a finished stretch's line in the Transcript tab: "Worked for …"
  text, `[data-worked-counts]` where it edited, no tool count, the chevron after the text; with a shot.
- The light line is shown by Task 3's `chat-calm-work` step "light file line".

### Task 2: Chat folds finished turns
**Depends on:** Task 1 (uses foldTurns, withoutLifted, foldStoreKey, WorkedLine and the light ChatTurnFiles)
**Files:** `frontend/app/view/agents/chatconversation.tsx`, `frontend/app/view/agents/chatfoldstore.ts`, `frontend/app/view/agents/chatunread.ts`, `frontend/app/view/agents/chatquotejump.ts`

Wire the fold into `ChatConversation` as a thin render of `foldTurns`, drawing the DOM in the Contracts section of
`docs/superpowers/plans/2026-12-16-chat-calm-work.md` (spec sections 1–5, Builder decisions 2 and 7–15).
`chatfoldstore.ts` keeps opened folds per scope (decision 9) in the pattern of `judgefoldstore.ts`:
`useOpenFolds(scope)`, `toggleFold(scope, key)`, `openFold(scope, key)` (idempotent), `clearChatFolds()`. Feed
`withoutLifted(...)` to `ChatStepsHost`; draw files, boards and the canvas peek from `turns` at each turn's last agent
item and compare `newestBoardCards` through `endOf` (decision 8). An item's fold state goes into its
`DrawnItem`/`DrawnPart` keep so no kept element is stale. Rows that hang off an item (judge lines, study cards, run or
council cards placed after it, the unread rule) do not fold.
- Hidden rows (decision 14): one exported helper measures a row's bottom, a hidden one as the nearest shown row above
  it; the place keeper's `firstItemBelow` callback and `chatunread.ts`'s `endBottom` both use it, and a place found on
  a hidden row is kept on that shown row (`transcriptplace.ts` is unchanged: the bottoms stay in order).
- Quote jump (decision 15): `chatquotejump.ts` gains `closedFoldAt(range: Range): string | null`, the fold key of a
  closed `[data-chat-folded]` member holding the range's start; the jump in `chatconversation.tsx` opens that fold
  with `openFold` and looks again on the next frame before centring and painting.

Acceptance:
- `task check:ts` clean; `npx vitest run frontend/app/view/agents/chatfold.test.ts frontend/app/view/agents/chatsteplist.test.ts frontend/app/view/agents/chatboard.test.ts frontend/app/view/agents/unreadturns.test.ts frontend/app/view/agents/transcriptplace.test.ts` pass.
- One element shape for folded and unfolded parts and rows, so nothing remounts at turn end or on a toggle
  (decision 10), shown by the node-identity checks in Task 3's "turn opened" and "folds at turn end".
- Shown by Task 3's `chat-calm-work` steps "folded turn", "turn opened", "card splits the fold", "live turn stays",
  "folds at turn end", "open survives a surface switch" and "place kept over folded rows", and by Task 4's
  `chat-quote-source` step "jump opens a closed fold"; `chat-unread-turns` and `chat-scroll-keep` still pass.

### Task 3: The chat-calm-work scenario, changelog and hand-check
**Depends on:** none
**Files:** `scripts/cdp/scenarios-chat-calm-work.mjs`, `scripts/cdp/scenarios.mjs`, `CHANGELOG.md`, `docs/hand-checks.md`

Write scenario `chat-calm-work` against the DOM in the Contracts section of
`docs/superpowers/plans/2026-12-16-chat-calm-work.md` only, built like `scenarios-chat-steps.mjs` (a fixture Claude agent
over a temp transcript with timestamps), and register it in `scenarios.mjs` (its import and spread only). Fixture: turn 1
with an arc-steps list, reads, a failed Bash, an update reply, edits to four files and a final answer; turn 2 with work,
an answered AskUserQuestion, more work and an answer; enough earlier turns to scroll. A fold found open from an earlier
run is closed first. One `Changed` line in `CHANGELOG.md` (spec build notes; markup per dev-workflow "CHANGELOG
markup"); one `- [ ] (arcterm) …` line in `docs/hand-checks.md` for the fold's motion at turn end and on open/close.

Acceptance, steps of `chat-calm-work`, each with a shot:
- "folded turn": turn 1 shows `[data-chat-fold-steps]` above one `[data-chat-turn-fold]` reading the fixture's wall
  clock, `+N −N` and "· 1 failed"; the answer is in view; the update reply and every `[data-chat-work]` of turn 1 have
  no client rects.
- "turn opened": tag a folded member and the line's row with a JS property first; a click shows the update reply and
  the step lines in order (`aria-expanded` true), a step line opens to its calls, and both tagged nodes are the same
  nodes; a second click folds it again.
- "light file line": `[data-chat-turn-files="4"]` has a zero border, names files then `[data-chat-turn-files-more]`,
  shows its total; the `›` opens `[data-chat-turn-files-list]` with four rows.
- "card splits the fold": turn 2 shows one line before the ask card and one after it.
- "live turn stays": with the agent working, the last turn's step lines and replies show and it has no fold line.
- "folds at turn end": tag the live turn's update reply and its item row, then set the agent idle: the line appears,
  the reply loses its client rects, and both tagged nodes are the same nodes.
- "open survives a surface switch": an opened fold is still open after switching to another surface and back.
- "place kept over folded rows": scrolled so a folded turn sits at the top, a surface switch and back keeps the same
  row at the same offset (±2 px).

### Task 4: Existing scenarios read folded turns
**Depends on:** Task 3
**Files:** `scripts/cdp/scenarios.mjs`, `scripts/cdp/scenarios-chat-steps.mjs`, `scripts/cdp/scenarios-chat-redesign.mjs`, `scripts/cdp/scenarios-chat-read-picture.mjs`, `scripts/cdp/scenarios-chat-web-results.mjs`, `scripts/cdp/scenarios-chat-sections.mjs`, `scripts/cdp/scenarios-chat-quote-source.mjs`, `scripts/cdp/scenarios-chat-pair-worker.mjs`, `scripts/cdp/scenarios-chat-judge-reply.mjs`, `scripts/cdp/scenarios-pair-header.mjs`, `scripts/cdp/scenarios-rail-ask.mjs`, `scripts/cdp/scenarios-save-later.mjs`, `scripts/cdp/scenarios-study-chat-add.mjs`, `scripts/cdp/scenarios-chat-unread-turns.mjs`, `scripts/cdp/scenarios-chat-unread-unfocused.mjs`, `scripts/cdp/scenarios-chat-switch-back.mjs`, `scripts/cdp/scenarios-chat-council.mjs`, `scripts/cdp/scenarios-chat-judge.mjs`, `scripts/cdp/scenarios-study-chat.mjs`

Read every scenario on the Final line other than `chat-calm-work` and `rail-transcript-tab` (in `scenarios.mjs`:
`agent-chat`, `chat-canvas-peek`, `chat-scroll-keep`) against the DOM in the Contracts section of
`docs/superpowers/plans/2026-12-16-chat-calm-work.md` and Builder decisions 1–15 of the spec. Where a step reads a
finished turn's mid-turn reply, step line, row or files card, or measures rows, change it to the folded form: open the
fold where the step is about the hidden content, read `[data-chat-turn-fold]` or the light line where it is about the
summary, and update the files-card reads to the light line. Leave a scenario that reads only live turns or answers as it
is, and say so in the task's report, scenario by scenario.

Acceptance:
- `chat-quote-source` gains the step "jump opens a closed fold": a quote whose source is a mid-turn reply of a finished
  turn; the jump opens that turn's fold (`aria-expanded` true) and paints the passage in view; with a shot.
- `agent-chat`'s files-card steps read the light line (`[data-chat-turn-files]`, its list and See all).
- Every scenario on the Final line passes.
