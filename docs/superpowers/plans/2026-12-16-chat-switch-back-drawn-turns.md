# Back on a long agent, Chat draws its earlier turns again

**Effort:** effort:9e12d56c-2528-489a-ae4c-80e8cb95261d
**Spec:** `docs/superpowers/specs/2026-12-16-chat-switch-back-drawn-turns-design.md` (cause, evidence and decisions 1–8; `2026-12-16-chat-calm-work-design.md`'s Builder decisions still hold)
**Verify:** `node scripts/verify.mjs ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs chat-switch-back chat-calm-work chat-earlier-lazy chat-scroll-keep chat-unread-turns agent-chat chat-steps chat-judge-reply`

Workers run no CDP (`ARC_RUN_AGENT`): the Final is the only live check. Run `node --check` on every changed `.mjs` file
and read each new step's page expression against the DOM the code draws. A step that exists is never weakened or
removed. Lint and format only the files you touched.

### Task 1: The window names an entry by its index less keyOffset (chatwindow.ts)
**Depends on:** none
**Model:** sonnet
**Chunk:** chat-switch-back 2-3: back on the long agent, Chat draws 30 items / 15 questions instead of the 65 turns
**Files:** `frontend/app/view/agents/chatwindow.ts`, `frontend/app/view/agents/chatwindow.test.ts`, `frontend/app/view/agents/chatconversation.tsx`, `CHANGELOG.md`

Goal (spec decisions 1–5): Chat keeps how far up the reader drew it across every Show earlier press, tells an append
from a load in front by `keyOffset`, and holds the view across a Show earlier, by naming entries as `keyIndex − keyOffset`.

Interface (new `chatwindow.ts`, pure; Task 2 does not use it):
- `keyIndex(key: string): number` and `itemHolding(items: readonly ChatItem[], entry: number): number` move here from
  `chatconversation.tsx` unchanged (it imports them; no local copies stay).
- `entryKey(key: string, keyOffset: number): number` = `keyIndex(key) − keyOffset`.
- `interface ChatWindow { shown: number; len: number; offset: number; asked: boolean; exact: boolean; reach?: PlaceAnchor }`
  (`offset` replaces the state's `head`: the `keyOffset` the window was last fitted to).
- `openWindow(items, entries, keyOffset, kept: PlaceAnchor | undefined): ChatWindow`: today's `useState` initializer.
- `windowOnItems(win, items, entries, keyOffset, isTurn: (item: ChatItem) => boolean): ChatWindow`: today's render-time
  update with `win.offset !== keyOffset` where it tested `win.head !== entries[0]` (an ask outlasts appends while the
  offset is the same). Returns `win` itself when `items.length === win.len` and `keyOffset === win.offset`.
- `drawnCount(win: ChatWindow, itemCount: number): number`: `exact ? shown : max(shown, min(CHAT_RENDER_STEP, itemCount))`.
- In `chatconversation.tsx`: the state uses these three; the drawn-from effect's dep is `entryKey(drawnFirst, keyOffset)`
  (its body unchanged); `heightBeforeGrow.first`, and the layout effect it feeds, compare `entryKey` of the first visible
  item that is not a side chat's link (`isBtwLink`), in `showEarlier` and in the reach note alike. Update the comments
  that say what is compared. Nothing else in the component changes.

Acceptance:
- `npx vitest run frontend/app/view/agents/chatwindow.test.ts` passes. The test builds the `chat-switch-back` fixture as
  JSONL (90 turns: "Question N: …" typed, 28 Read tool_use/tool_result pairs, a reply; every record with a uuid), and
  replays the reads the app makes through `projectTranscript`, `chatItems`, `keyOffsetAfter` and the module: the last 50
  lines, the fill to 300, Show earlier as a read of the 10 turns before the window start that begins on a prompt line
  (`transcriptindex.go` `turnWindow`), the 2,000-line tail kept on leaving, a 2,000-line earlier read for `reach`, and an
  append (the whole window projected again, `keyOffset` unchanged). Cases:
  - six presses: `entryKey` of the first drawn item differs after every press while its raw key is `"you:0"` each
    time; `anchorOf` at it after the sixth press names Question 26's record (HEAD's raw-key dep kept Question 76's);
  - `openWindow` over the 2,000-line tail with that anchor sets `reach`; after one 2,000-line earlier read
    `windowOnItems` draws 130 items, 65 of them questions, `exact` set and `reach` cleared (HEAD drew 30 / 15);
  - an append of turn 91 keeps the first drawn item and draws 132 items (HEAD's head check drew 130, from turn 27);
  - an append while `asked` keeps `asked`; the load in front then draws exactly 10 more turns and clears it;
  - `windowOnItems` returns the same object when neither the item count nor `keyOffset` changed; the first load
    (`len` 0) draws `CHAT_RENDER_STEP`.
- `task check:ts` is clean; `npx eslint` and `npx prettier --check` pass on the files you touched.
- Final: every `chat-switch-back` step passes (2 and 3 unchanged; 4 and 5 are Task 2's), and every step of the other
  Final scenarios still passes.
- `CHANGELOG.md`, `## Unreleased` → `### Fixed`: one line for the user, e.g. "Chat keeps the turns you drew with Show
  earlier: back on the agent they are all drawn again, a new turn no longer drops one from the top, and each press
  leaves the turn you were reading where it was."

### Task 2: chat-switch-back shows Show earlier holding the view, and a new turn dropping none
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-chat-switch-back.mjs`

Goal (spec decision 6): two new steps after step 3, each failing on HEAD's logic; steps 1–3 and the teardown unchanged.

- `seen()` also returns `firstQuestion` and `lastQuestion` (the numbers of the first and last drawn `Question N` items),
  and a helper reads the top, against the scroller's top, of the drawn item whose text starts with `Question N:`.
- Step "4. Show earlier at the top keeps the turn that headed the view in place": twice, scroll the long agent's
  scroller to the top by code (`scrollTop = 0`, no wheel, so the lazy draw stays unarmed), nap 500, read
  `firstQuestion` and its row's top, press `[data-chat-earlier]`, wait until more questions are drawn (20 s), nap 600,
  read that row's top again. Passes when, on both presses, the question count grew by exactly 10 and the row moved
  less than 3 px. The comment says why two: in this fixture the second press loads a window that starts on a prompt
  and draws from the same raw index as before the press, which the old code took for no change (spec decision 4).
  Detail per press: before and after counts, the question, both tops. Shot `cdp-shots/chat-switch-back-4-show-earlier.png`.
- Step "5. a turn that ends while the agent is drawn far up adds a turn and drops none": scroll to the end
  (`toEnd`), nap 500, read; append `turnLines(ctx.dir, TURNS + 2)` (Question 92) to the transcript; wait until more
  questions are drawn (20 s); nap 800. Passes when the count grew by exactly 1, `firstQuestion` is unchanged and
  `lastQuestion` is 92. Shot `cdp-shots/chat-switch-back-5-turn-ends.png`.
- The header comment names steps 4 and 5. `node --check scripts/cdp/scenarios-chat-switch-back.mjs` passes.
- Final: both new steps pass.
