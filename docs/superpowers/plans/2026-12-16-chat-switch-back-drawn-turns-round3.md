# Back on a long agent, Chat draws its earlier turns again: round 3 (state still named by raw key)

**Effort:** effort:9e12d56c-2528-489a-ae4c-80e8cb95261d
**Spec:** `docs/superpowers/specs/2026-12-16-chat-switch-back-drawn-turns-design.md` (decisions 1–8; round 2's decisions
9–12 are in `docs/superpowers/plans/2026-12-16-chat-switch-back-drawn-turns-round2.md`)
**Verify:** `node scripts/verify.mjs ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs chat-switch-back chat-calm-work chat-earlier-lazy chat-scroll-keep chat-unread-turns agent-chat chat-steps chat-judge-reply`

Workers run no CDP (`ARC_RUN_AGENT`): the Final is the only live check. Run `node --check` on every changed `.mjs` file
and read each new page expression against the DOM the code draws. A step that exists is never weakened or removed.
Lint and format only the files you touched; never run prettier on `scripts/*.mjs`.

Round 2's Final passed 135 of 135 steps (`final-shots/682da901-c8bf-42bd-a902-0ce9ad479f7d/2`). Its tasks reported
what still names an item by its raw key (`kind:<entry index>`) across a load in front, which renumbers every key:

- `opened` (`chatconversation.tsx` about line 2069): the person's press on a stretch of tools ("Worked", `ChatSteps`,
  the `work` case of the part switch at about 2839) is kept under `${item.key}#${p}`, read by `opened.get(key)` and
  `openedFor(opened, item.key)`. When whole turns are loaded in front (each Show earlier press from a window that
  starts on a prompt loads exactly 10 turns: 300 entries in `chat-switch-back`'s fixture, 30 a turn), every raw key
  names an entry of the same kind again, so a stretch the person opened closes and the same stretch 10 turns up opens.
  The turn folds (`chatfoldstore.ts`, `foldStoreKey(f, keyOffset)`) already name entries across a load; `opened` is
  the one left.
- `quoteJump.key` (about 2432, found at about 2458 by `items.findIndex`): the same flaw, met only when a load in front
  lands between the click and the jump.
- `keyIndex` (`chatwindow.ts`) reads `Number(after the first colon)`, which is NaN for `you:<n>.ran<k>` (a `!`
  command that ran while the agent slept, `chatmodel.ts` about 467) and for `you:lost:<sentAt>` (`chatlostbash.ts`
  about 139), as for a side chat's link (`you:btw:<id>`). `itemHolding` stops at the first such item before the
  entry (`!(NaN <= entry)` breaks its loop), and a `.ran` item first in the window leaves the drawn-from effect an
  `anchorOf(entries, NaN)` (the kept place forgotten).

### Task 1: Chat names opened stretches, the quote jump and every item by entry across a load in front
**Depends on:** none
**Model:** sonnet
**Chunk:** chat-switch-back 2-3: back on the long agent, Chat draws 30 items / 15 questions instead of the 65 turns
**Files:** `frontend/app/view/agents/chatwindow.ts`, `frontend/app/view/agents/chatwindow.test.ts`, `frontend/app/view/agents/chatconversation.tsx`

- `chatwindow.ts`: `keyIndex` returns the entry index a key starts with, `you:12.ran3` → 12, and NaN for a key that
  starts at no entry (`you:btw:…`, `you:lost:…`). A new pure `stableKey(key: string, keyOffset: number): string`
  rewrites the index after the kind to the index less `keyOffset`, keeping the kind and any suffix
  (`agent:340#2` at offset 300 → `agent:40#2`, `you:312.ran1` → `you:12.ran1`), and returns a key with no index as it
  is. `itemHolding` and `itemAtEntry` pass over every item whose key has no index (today they test `isBtwLink`), and
  so does every "first drawn item" lookup in `chatconversation.tsx` that names an entry (the drawn-from effect's
  `drawnFirst`, `firstVisible`).
- `chatconversation.tsx`: `opened` is kept under `stableKey` of its key (`toggle` writes `stableKey(key, keyOffset)`,
  the `work` case reads `opened.get(stableKey(key, keyOffset))`, `openedFor` matches the item's `stableKey` prefix), and
  `quoteJump` holds `stableKey(items[found].key, keyOffset)` and finds its item by comparing `stableKey` of each item's
  key; its `data-chat-item` selector uses the item's raw key found that way. Update the comments that say how they are
  keyed. Leave the React keys of the rows as they are.
- `npx prettier --check frontend/app/view/agents/chatconversation.tsx` passes (round 2 left one finding on HEAD, the
  `toggle` line at about 2122, which this task rewrites anyway).

Acceptance:
- `npx vitest run frontend/app/view/agents/chatwindow.test.ts` passes with new cases: `keyIndex` of `agent:12`,
  `you:12.ran3`, `you:btw:x`, `you:lost:1700000000000`; `stableKey` of each at two offsets, and that the same entry's
  item after a load of 300 entries in front has the same `stableKey` as before it while its raw key names another
  entry (the fixture `chatwindow.test.ts` builds, a press from a window that starts on a prompt); `itemHolding` and
  `itemAtEntry` pass over a lost and a btw item placed before the entry.
- `task check:ts` is clean; `npx eslint` and `npx prettier --check` pass on the files you touched.
- Final: `chat-switch-back` step 6 (task 2) passes, and every other step of the Final still passes.

### Task 2: chat-switch-back shows a stretch the reader opened staying open across Show earlier
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-chat-switch-back.mjs`

A new step after step 5, steps 1–5 and the teardown unchanged; it fails on HEAD (see above) and passes once `opened`
is kept by entry (task 1).

- Step "6. a stretch the reader opened stays open across Show earlier": scroll the long agent's scroller to the top
  by code (as step 4 does). In the first drawn turn whose `Worked` row is in view, press that row (read the
  `ChatSteps` toggle's element and its open state from `chatsteps.tsx` and the `work` case in `chatconversation.tsx`;
  name the turn by its reply's `Turn N,` text), and wait until it reads open. Press `[data-chat-earlier]` and wait
  until more questions are drawn (20 s), nap 800. After step 4 the window starts on a prompt, so this load is of
  whole turns and realigns the raw keys (fewer than 10 may be left above: wait for any increase, not for 10).
  Passes when turn N's stretch still reads open and it is the only open stretch drawn. Detail: N, the questions
  before and after, the open stretches' turns before and after. Shot `cdp-shots/chat-switch-back-6-opened-stays.png`.
- If Show earlier is gone after step 5 (the window already starts the file), the step says so in its failure detail
  rather than passing.
- The header comment names step 6. `node --check scripts/cdp/scenarios-chat-switch-back.mjs` passes.
- Final: step 6 passes, and steps 1–5 still pass.
