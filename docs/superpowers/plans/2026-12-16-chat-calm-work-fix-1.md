# Calmer work lines in Chat: fix round 1

**Spec:** `docs/superpowers/specs/2026-12-16-chat-calm-work-design.md` (its "Builder decisions" section holds)
**Verify:** `node scripts/verify.mjs ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs chat-calm-work agent-chat chat-steps chat-redesign chat-canvas-peek chat-read-picture chat-web-results chat-sections chat-quote-source chat-pair-worker chat-judge-reply pair-header rail-ask-side-chat save-later study-chat-add chat-unread-turns chat-unread-unfocused chat-switch-back chat-scroll-keep chat-council chat-judge study-chat rail-transcript-tab`

Goal: the Final on the merged result passes. Round 1's Final failed 33 of 313 steps, and its end review found two motion bugs
in the fold. Each task below owns its files and starts at once (4 tasks, no edge). Each failing step's recorded detail is in
`C:/Users/me/AppData/Local/arc-wt/0b3a8217/cdp-shots/shots.json` (state "fail"), with its screenshots beside it, until
the next final stage overwrites them. Each task quotes what matters. Many failures are older than
this run: the scenarios were never brought up to a later commit on main. Those keep the code as main has it (each named
below), and the scenario is changed to read it. A worker that finds a cause other than the one named here fixes that cause
and says so in its report. Every task follows these rules:

- Check the named cause in the code (and `git log -S` / `git show` for the commit named) before changing anything.
- A scenario keeps the intent its step text states. Where a step's words no longer match the product, reword the step text with the check.
- A closed fold member is `display: none` only once its motion ends. A step that reads "no client rects" polls with `polishWaitFor` until they are gone, and does not read on the next nap.
- No worker runs CDP (`ARC_RUN_AGENT`): the Final is the only live check. Run `node --check` on every changed `.mjs` file, and read each changed step's page expression against the DOM the code draws.

### Task 1: Fold motion and the cost of a landing block
**Depends on:** none
**Files:** `frontend/app/view/agents/chatconversation.tsx`, `frontend/app/view/agents/chatfoldmotion.ts`, `frontend/app/view/agents/chatfoldmotion.test.ts`, `frontend/app/view/agents/chatfold.ts`, `frontend/app/view/agents/chatfold.test.ts`, `frontend/app/view/agents/chatarrival.ts`, `frontend/app/view/agents/chatarrival.test.ts`

The end review's findings on `moveFold` / `Arriving` in `chatconversation.tsx` (spec section 2 and decision 10: no jump of
the answer):
1. A member taller than `ARRIVAL_CAP_PX` (320) closes from full height to `full - 320` and then snaps to `display: none`,
   which leaves a blank gap for the length of the spring before the answer jumps up. Close it from
   `min(from?.height ?? full, ARRIVAL_CAP_PX)` to 0, as `reviewlistview.tsx`'s `FoldBody` does. The rest height is kept
   for opening only. Fix the comment above `moveFold`.
2. `foldRun.current` is never cleared when a run ends by itself, so the next toggle takes the finished run for one that
   was cut short. After any animated close, the next open springs from height 0 with no fade, over the member's whole
   height. Read `from` only while the run is still going: an `over` flag on `FoldRun`, or clear the ref when the run ends.
3. `FoldFrom` carries no margin, so a press mid-motion restarts `margin-top` at 0 or at −gap, a hop of up to 8 px per part
   and 16 px per row. Carry the current `margin-top` too.

Move the choice of start and end (shut, full, gap, from) into a pure helper in a new `chatfoldmotion.ts`, tested in
`chatfoldmotion.test.ts`. It may instead go beside `arrivalFrom` in `chatarrival.ts`, where `ARRIVAL_CAP_PX` lives, if it
reads better there. Cover these cases: a tall close, a tall open, a short close and open, a finished run, and a run
cut short mid-motion (height, opacity and margin carried). `moveFold` calls the helper. It keeps the "outside the view
changes at once" rule and the reduced-motion and catch-up rules (decision 10).

`chat-redesign` step 16 failed on frame timing: while 30 blocks land 150 ms apart, p95 was 36.9 ms (budget 20 ms), p50
13.4 ms, and the worst frame 191.7 ms. A live turn folds nothing, so a landing block should cost the fold path almost
nothing. Measure before cutting. Time `foldTurns` + `foldsDrawn` + `withoutLifted` on a conversation the size of
chat-redesign's fixture in a vitest case, then read what a render does with their results. Two things to check first:
- `foldsDrawn(allFolds, new Set(visibleKeys))` builds a new `TurnFolds` on every render, so `openKeys` and `liftedLists`
  (fed to `ChatStepsHost`) are new on every render too.
- `allFolds` is recomputed on every change to `items`, and returns new `Fold` objects for turns that did not change.

Make what a landing block changes no more than the live item's own drawing. An item's kept element must not redraw
because a fold object or map was rebuilt with the same contents. Say in the report what you measured, before and after.

Acceptance:
- `task check:ts` is clean.
- `npx vitest run frontend/app/view/agents/chatfoldmotion.test.ts frontend/app/view/agents/chatfold.test.ts` passes.
- Shown by `chat-redesign` step 16 (frame timing), by `chat-calm-work` steps "turn opened" and "folds at turn end" (the
  members are the same nodes and end hidden), and by `agent-chat` step 5c (a closed fold's stretch has no rects once the
  turn ends; Task 2 makes that step poll).

### Task 2: agent-chat reads the current Chat
**Depends on:** none
**Files:** `scripts/cdp/scenarios.mjs`

Only the `agent-chat` scenario in `scripts/cdp/scenarios.mjs` changes. Failing steps, with their causes:
- **1a, 14, 15, 16, 34, 35.** The steps compare the whole `textContent` of `[data-chat-you]` / `[data-chat-prose]` with
  the message text, for example `"add a retry to the sync client"`. Since `09185f60a` ("the row under a message says when
  it was sent", on main before this run), that element also holds the reply's button row (`[data-chat-copy]`), which ends
  with the "1 hour ago" stamp (`SentAgo`). So the read is `"add a retry to the sync client1 hour ago"`. Keep the stamp.
  Read the message text without the `[data-chat-copy]` row, with one helper that these steps share.
- **6, 23, 33a, 33b.** `acHeader` / `acHeaderClick` find the view control's options by their text, `Chat` and
  `Terminal`. Once step 5b opens a file in the rail, the cell is narrower, and the header draws the options as icons
  only (`agentheader.tsx`, `words`): step 6 reads `buttons: [{text:""},{text:""}]` and step 33a reads "no control or
  option". Steps 6, 23, 33a and 33b then fail on that. Find each option by what it always carries: its `title` ("Chat
  (…)", "Terminal…") or the Segmented option's key. Read the words only where a step means the words (1a: "the control
  reads Chat | Terminal").
- **5c.** The third turn's one-command stretch, inside its closed fold, still had 1 client rect (`rects: 1`) 450 ms
  after the agent went idle. The turn folds with a spring at turn end (decision 10). Poll until the rects are gone (up
  to `AC_WAIT_MS`) before reading. Task 1 fixes the closing motion itself.
- **28b.** The "More models" list now holds 11 ids: `claude-mythos-5-2` and `claude-mythos-5-1` were added on main. The
  step expects 9. Compare with the list the code holds, read from its module, not with a count written into the step.
  Then the step does not go stale on the next model.
- **88.** The step still reads the boxed "Edited N files" card, which the light file line replaced (spec section 6, the
  Contracts DOM `[data-chat-turn-files…]`). As recorded: `file88: false`; See all stayed on the agent surface. Open the
  light line's `›` (`[data-chat-turn-files-toggle]`), click the `client.ts` row (`[data-chat-turn-file]`), and expect
  the File tab in the rail. Then press See all (`[data-chat-turn-files-all]`) and expect the Diff on agent A's working
  tree, as the step text says.

Acceptance:
- `node --check scripts/cdp/scenarios.mjs` passes.
- Each changed step's page expression reads the DOM `chatconversation.tsx`, `chatturnfiles.tsx` and `agentheader.tsx` draw.
- Shown by `agent-chat` steps 1a, 5c, 6, 14, 15, 16, 23, 28b, 33a, 33b, 34, 35 and 88 in the Final.

### Task 3: pair and study scenarios read the current Chat
**Depends on:** none
**Files:** `scripts/cdp/scenarios-pair-header.mjs`, `scripts/cdp/scenarios-chat-pair-worker.mjs`, `scripts/cdp/scenarios-study-chat.mjs`, `scripts/cdp/scenarios-study-chat-add.mjs`, `frontend/app/view/agents/chatquotemenu.tsx`, `frontend/app/view/agents/pairrelay.ts`, `frontend/app/view/agents/pairrelay.test.ts`

Failing steps, with their causes:
- **pair-header reply-judge-hover.** `readReply` names the children of the reply's row (`[data-chat-copy]`) and expects
  `kids.at(-2) === "fork"` and `kids.at(-1) === "judge"`. The row now reads `copy, initiative, copy, copy, judge, copy`,
  for three reasons:
  - Fork sits inside its `Tooltip`'s wrapper `div`, so the attribute is not on the child itself.
  - Mark unread and Listen joined the row.
  - The `SentAgo` stamp ends the left-aligned row (`09185f60a`).

  Classify each child by the attribute it holds or contains. Check the order Copy, Add to initiative, Fork, ⚖ among the
  buttons, with the stamp last.
- **pair-header paired-button, no-judge-left, narrow-header.** The Pair button's new count is one lower than expected:
  "· 1 new" for "· 2 new", and none for "· 1 new". `setSeen(…, 3)` is set, and then one judge reply is counted as read:
  a relayed judge card that comes on screen is read (`useSeenOnScreen` in `chatpairrelay.tsx`). With finished turns
  folded, the worker's Chat is shorter, so a card that used to sit below the view is now on screen. The code is right: a
  card on screen is read. Have the scenario keep the judge cards off screen while it reads the count, or set the seen
  count after the view has settled where the step wants it. Keep each step's stated count.
- **chat-pair-worker 1 and 1b.** Two relayed judge cards, and the brief line, show the judge as `notes`, not
  "Judge: thesis-draft": `names: ["notes","notes","Judge: thesis-draft"]`, brief "arcterm paired this agent with notes".
  The live name comes from `liveSenderName(name, relaySenderTabIn(pairs, …), roster)` (`pairrelay.ts`). Find where
  `notes` comes from: the pair that `relaySenderTabIn` takes first, or a roster or pair mock left by a scenario that ran
  earlier in the same app. The Final runs chat-calm-work, agent-chat, chat-steps, chat-redesign, chat-canvas-peek,
  chat-read-picture, chat-web-results, chat-sections and chat-quote-source before it. If the lookup can take another
  pair's judge of the same name, make it prefer this agent's own pair, with a `pairrelay.test.ts` case. If the cause is
  a leak, fix it in the scenario or the scenario that leaks.
- **chat-pair-worker 3.** The jump list did not open: `list: null`. Check whether the pinned prompt's band, and its
  list, is still drawn now that finished turns fold and the conversation is shorter. If it is not, make the fixture's
  Chat tall enough, or open its folds, as `agent-chat` step 36 does. The step still shows "Judge & you" with your prompt
  and the three judge replies.
- **study-chat 6 and 7.** The step expects `[data-chat-study-listen]` to be the row's last child (`last: false`). The
  `SentAgo` stamp now ends the row. Check that Listen is the last *button* in the row.
- **study-chat-add 1.** The hints read `q,c,a`; the step expects `q,,a`. Since `68515fd06` ("c copies a Chat
  selection"), a bare `c` copies, and the bar hints it. Keep that, and expect `q,c,a` (reword the step).
- **study-chat-add 2 and 4.** After `w` (step 2), and after the six-word refusal toast (step 4), the selection is empty
  and, in step 2, the bar is gone. The steps expect both to stay. `chatquotemenu.tsx`'s capture handler takes q, c and
  a and lets every other key through to the cockpit's single-letter keys. Find what takes `w`, or what clears the
  selection after the toast, and the commit that brought it in.
  - If that commit meant `w` to act there, keep it and change the step to say so.
  - Otherwise keep the selection and the bar, as the step says: the bar's handler leaves a key it does not use alone.

  Record which call you made, and why.

Acceptance:
- `node --check` passes on each changed `.mjs` file.
- `task check:ts` is clean.
- `npx vitest run frontend/app/view/agents/pairrelay.test.ts` passes (if `pairrelay.ts` changed).
- Shown by `pair-header` steps reply-judge-hover, paired-button, no-judge-left and narrow-header, `chat-pair-worker`
  steps 1, 1b and 3, `study-chat` steps 6 and 7, and `study-chat-add` steps 1, 2 and 4 in the Final.

### Task 4: unread, transcript and switch-back scenarios read the current rules
**Depends on:** none
**Files:** `scripts/cdp/scenarios-chat-unread-turns.mjs`, `scripts/cdp/scenarios-chat-unread-unfocused.mjs`, `scripts/cdp/scenarios-rail-transcript.mjs`, `scripts/cdp/scenarios-chat-switch-back.mjs`, `scripts/cdp/agent-page-fixtures.mjs`

Failing steps, with their causes:
- **chat-unread-turns 1, 2, 3 and 6.** The rule always reads "2 new turns", over Question 3. The fixture writes 3 turns
  you asked, then 3 turns that background tasks woke, one after another. Since `0136a3b7c` ("wakes from a background task
  that follow each other count as one unread turn"), those 3 are one turn, so only 2 turns follow your last question
  (`chatTurns` in `unreadturns.ts`, `useUnreadChatTurns` in `chatunread.ts`). Keep that rule. Rebuild the fixture from
  item kinds that start separate turns under the current `startsTurn`, so the steps still show:
  - 1: Chat opens at the first unread turn under an "N new turns" rule.
  - 2: reading one turn drops the count by one, and the rule keeps its N.
  - 3: at the end the count is 0.
  - 6: with more unread than the turns since your last message, Chat opens at that message, never above it.

  Derive N and the turn numbers in the step text from the fixture, not from constants that no longer match.
- **chat-unread-unfocused C.** Two turns end while the agent is away (`count: 2`). The rule says 1 (`rule: 1`), and the
  step expects 2. Both away turns start with a question of yours (`AC.userText`), and Chat never opens above your last
  message (`useUnreadChatTurns`, since your last). So only the last turn can be under the rule. Make the step's two away
  turns ones the rule can cover, for example your question and then a background wake. Then "Chat opens at the first of
  the 2 turns that ended while it was away" holds under the current rules. Steps A and B must keep passing.
- **rail-transcript-tab 1.** It expects the first read to be 300 lines (`first.lines === 300`). Since `85eade7d4`, a
  switch reads the last `FIRST_LINES` (50) first, then fills to `FILL_LINES` (300) (`transcriptviewcache.ts`). The step
  text already says so; the check does not. Check the first read against `FIRST_LINES` and the filled count against
  `FILL_LINES`, both read from the module.
- **chat-switch-back arrange.** `object.GetObject: error getting object: context deadline exceeded`, inside
  `tabFixtures().makeTab` (`agent-page-fixtures.mjs`), right after `CreateTab`. This is the backend timing out under
  load, not a step's check. In `makeTab`, retry `GetObject` once, and only on that deadline error. Throw with both
  errors if the retry fails too: nothing is swallowed. Every scenario that makes a tab gets the same retry.

Acceptance:
- `node --check` passes on each changed `.mjs` file.
- Shown by `chat-unread-turns` steps 1, 2, 3 and 6, `chat-unread-unfocused` step C (A and B still pass),
  `rail-transcript-tab` step 1 and `chat-switch-back` in the Final.
