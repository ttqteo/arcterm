# Back on a long agent, Chat draws its earlier turns again: round 2 (the round-1 Final's four failures)

**Effort:** effort:9e12d56c-2528-489a-ae4c-80e8cb95261d
**Spec:** `docs/superpowers/specs/2026-12-16-chat-switch-back-drawn-turns-design.md` (decisions 1–8 stand; this plan adds
the round-1 Final's evidence and the round's decisions below)
**Verify:** `node scripts/verify.mjs ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs chat-switch-back chat-calm-work chat-earlier-lazy chat-scroll-keep chat-unread-turns agent-chat chat-steps chat-judge-reply`

Workers run no CDP (`ARC_RUN_AGENT`): the Final is the only live check. Run `node --check` on every changed `.mjs` file
and read each changed page expression against the DOM the code draws. A step that exists is never weakened or removed:
its assertions stay as they are. Lint and format only the files you touched; never run prettier on `scripts/*.mjs`.

The round-1 Final (`final-shots/682da901-c8bf-42bd-a902-0ce9ad479f7d/1`, commit cce659a) passed 131 of 135 steps. Back on
the long agent, the turns drawn with Show earlier now come back (step 2, and step 3's 132 items / 66 questions from
Question 26). Four steps failed:

1. `chat-switch-back` 3: no unread rule (`rule: null`). The jump did run (`[chat-unread] opens at 1 of 1`), put the rule
   at the top (scroll 18876 of 19645, under the end), and the reach then read earlier lines in front, holding the view
   (`18876→35134`). The rule's state names its turn by the raw item key (`rule.key`, "you:K"), which a load in front
   renumbers, so no item matches it after the first read in front and the row is gone. The same raw-key flaw as the
   run's decisions 1–5, met now that the reach runs on a mount that also opens at unread turns.
2. `chat-switch-back` 4, second press: Question 16 moved from 57.5 px to 4007.6 px (press 1 held to 0.1 px). The
   rows that spring as they arrive (`tailArrivals`, `chatarrival.ts`) are found by comparing raw keys with the last
   render's. Press 2 loads exactly 10 whole turns (300 entries, 30 a turn) in front, so every old raw key names an
   entry of the same kind again and the keys past the old end (the last 10 turns' rows) read as arrivals: they open from
   0 or their last 320 px down, so the page is ~4000 px short when the scroll hold measures it, and the hold
   (`before.top + scrollHeight − before.height`) falls short by that much. A vitest replay of the fixture through
   `projectTranscript`/`chatItems` gives `tailArrivals` 0 keys on press 1 (a window from mid-turn 22, no realignment)
   and 20 keys on press 2 (`you:2370` … `agent:2641`, the last 10 turns' you/agent rows). The spec's out-of-scope
   note on tail arrivals is this defect; it now fails a step, so it is in this round.
3. `chat-judge-reply` session-root-folded: the band read `"Pick the pilot cases. 3/6"` with no root, 600 ms after
   the scroll. The shot taken ~300 ms later (`chat-judge-reply-session-root-folded.png`) shows the expected band (the
   root "Picked 6 pilot cases…" over "Run the pilot. 4/6"), with no scroll of Chat's scroller in between. The app log
   has `[stall]` frames of 1.2–1.6 s with 7–20 ms of script at 18:00:55–18:01:01, during this scenario: the read
   came before a starved frame drew the band. The run's change does not touch a 12-item conversation (everything is
   drawn; no load in front). It passed in run 531db0e1's Final on the base.
4. `agent-chat` 15: "the engine left t-1 running after 240000ms". `acArrangeRun` marks t-1's stand-in child run done
   and waits up to 240 s for the engine's watchdog (`watchdogInterval` 30 s, `pkg/orchestrate/watchdog.go:21`) to
   move t-1 to done. Already filed: chunk 12 of effort `8cc46fa3` ("waits on the engine tick to move t-1 to done;
   under load it outlasts the 240 s wait. Make it not depend on tick speed"). It passed in dag c1f1f074's two Finals
   (2026-12-09) and in run 0b3a8217's round-3 Final.

Round decisions: 9. The unread rule names its turn by `entryKey` (task 1). 10. No row arrives in a render where
`keyOffset` moved: a load in front renumbers every key, and `chatarrival.ts`'s own header already says the items Show
earlier draws in front open at once (task 1). 11. The two judge-reply band reads wait for the band, bounded, instead of
reading after a fixed nap; the assertions stay (task 2). 12. agent-chat 15's arrange gets t-1 to done without waiting
on the watchdog's tick; its assertions stay (task 3). Any other state that holds a raw item key across a load in front
(the opened stretches `opened`, the quote jump) is reported, not fixed, in this round.

### Task 1: The unread rule and the arriving rows name items by entry across a load in front
**Depends on:** none
**Model:** sonnet
**Chunk:** chat-switch-back 2-3: back on the long agent, Chat draws 30 items / 15 questions instead of the 65 turns
**Files:** `frontend/app/view/agents/chatconversation.tsx`, `frontend/app/view/agents/chatwindow.ts`, `frontend/app/view/agents/chatwindow.test.ts`, `frontend/app/view/agents/chatarrival.ts`, `frontend/app/view/agents/chatarrival.test.ts`

Goal (round decisions 9 and 10, failures 1 and 2 above).

- `chatwindow.ts`: `itemAtEntry(items: readonly ChatItem[], entry: number, keyOffset: number): number`, the index of
  the item that is not a side chat's link (`isBtwLink`: its key, `you:btw:<id>`, has no index) whose
  `entryKey(key, keyOffset)` is `entry`, −1 when none.
- The rule's state in `chatconversation.tsx` holds `entry: number | null` in place of `key: string`: the
  `entryKey` of the first unread turn's start item (`ChatTurn.start`, an item key) at the `keyOffset` of the render
  that fixes it, null when no turn was found (today's `""`). `ruleBefore` draws the rule over the item (not a side
  chat's link) whose `entryKey` is `rule.entry`; the jump finds `at` with `itemAtEntry`, and its `first` is
  `{ key: rule.entry, anchor: anchorOf(entries, keyIndex(items[at].key)) }` (the same values as today). The jump's
  logic, deps and logs are otherwise unchanged.
- `chatarrival.ts`: `drawnStill(o: { reduceMotion: boolean; catchingUp: boolean; wasCatchingUp: boolean; keyOffset:
  number; drawnAtOffset: number }): boolean`, true when any of today's three holds or `keyOffset !== drawnAtOffset`.
  `lastDrawn` gains `offset` (the `keyOffset` of the render it was written in, set in the same layout effect, starting
  at the first render's `keyOffset`), and `still` is `drawnStill(...)`. Every `arrive` and `glide` that reads `still`
  keeps reading it. Say in the header comment of `chatarrival.ts` why: a load in front renumbers every key, and whole
  turns loaded in front realign them, so the last rows would read as arrivals.
- Update the comments that say what is compared.

Acceptance:
- `npx vitest run frontend/app/view/agents/chatwindow.test.ts frontend/app/view/agents/chatarrival.test.ts` passes,
  with new cases:
  - `chatwindow.test.ts`, on the fixture it already builds: after the 2,000-line tail and one 2,000-line read in
    front, `itemAtEntry` with the `entryKey` of Question 91's item, taken before the read, finds Question 91's item
    after it, while its raw key from before the read names no item or another one; a side chat's link is never
    returned;
  - `chatarrival.test.ts`: raw keys of two whole turns (30 entries a turn, e.g. `you:30`, `agent:59`, `you:60`,
    `agent:89`) and the same window after 30 entries were loaded in front: `tailArrivals` reports the last turn's keys
    (the trap); `drawnStill` is true for that render (`keyOffset` 30, `drawnAtOffset` 0) and false for an append
    (offsets equal, nothing else set), where `tailArrivals` reports only the appended keys.
- `task check:ts` is clean; `npx eslint` and `npx prettier --check` pass on the files you touched.
- Final: `chat-switch-back` steps 1–5 pass (3 and 4 failed in round 1), and every step of the other Final scenarios
  still passes.

### Task 2: The judge-reply band reads wait for the band; switch-back step 4 carries the scroll writes
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-chat-judge-reply.mjs`, `scripts/cdp/scenarios-chat-switch-back.mjs`

Goal (round decision 11, failure 3 above; and a detail for step 4 if it fails again).

- `scenarios-chat-judge-reply.mjs`, steps `session-root` and `session-root-folded`: after the scroll that puts the
  fourth reply at the top, wait with `polishWaitFor` (up to 5 s) until the layer's `[data-pinned-prompt]` holds a
  `[data-prompt-round-root]`, then read `shown` as today. Keep the 600 ms nap before the wait. Everything the steps
  assert stays as it is; a band that never shows a root still fails them. A comment says why: a Final under load
  drew frames 1.2–1.6 s apart, and the band read 600 ms after the scroll was the frame before (run 7d966e4f round 1).
- `scenarios-chat-switch-back.mjs`, step 4: before each press run `RECORD` (it resets the log), and add each press's
  `window.__switchBackLog` (the scroller's writes, as step 3 records them) to that press's detail. Nothing the step
  asserts changes.
- `node --check` passes on both files.
- Final: every `chat-judge-reply` step passes; `chat-switch-back` step 4 passes and its detail lists the writes.

### Task 3: agent-chat step 15's arrange gets t-1 to done without waiting on the engine's tick
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios.mjs`

Goal (round decision 12, failure 4 above; chunk 12 of effort `8cc46fa3-d33d-4093-a51e-40781761be48`).

- Read how the engine moves a dag task whose child run is done to done (`pkg/orchestrate`: the watchdog tick, the
  child-outcome hook in `outcome.go`, and what writes the run and the task), and find from the code why t-1 can still
  read running after 240 s of 30 s ticks: for example a write of the engine's that lands over the fixture's `status:
  done` on the stand-in run, a condition the tick needs that the stand-in lacks, or a lock. Write what you found in
  your report.
- Change `acArrangeRun` (`scripts/cdp/scenarios.mjs`, around line 47268) so t-1 reaches done whatever the tick's
  timing: through the engine's own path where the code offers one to the fixture (a write or call that makes it act
  now), or by seeding t-1 done with `seedDag` with the fields the engine's own transition writes, so the page reads
  the same ended worker. The staged `held.txt` still keeps the lane unmerged; t-2 stays the live worker. Keep a
  bounded wait for `dagstatus` to read t-1 done, and the step's failure detail when it does not.
- Step 15 and every other agent-chat step assert what they assert today. Do not change `pkg/orchestrate`: an engine
  defect you find goes in your report's Found not fixed.
- `node --check scripts/cdp/scenarios.mjs` passes.
- Final: agent-chat step 15 passes, and every other agent-chat step still passes.
