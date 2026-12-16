# Show earlier keeps the reader's place: fix round 1, the last scroll before the draw

**Effort:** effort:9e12d56c-2528-489a-ae4c-80e8cb95261d
**Spec:** `docs/superpowers/specs/2026-12-17-chat-show-earlier-hold-design.md` (causes 4 and 5, decisions 3, 7, 8 and 9 are this round's)
**Verify:** `node scripts/verify.mjs ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs chat-switch-back chat-calm-work chat-scroll-keep chat-unread-turns chat-quote-source chat-steps chat-redesign chat-judge chat-judge-reply study-chat`

The Final passed 126 of 128 steps. Both failures are understood and reproduced or proven from the stored Finals:

- `chat-switch-back` step 7 is right and the code is wrong. The reader's 120 px scroll was undone: the hold wrote from a note
  older than the scroll, since a `scroll` event comes a frame after the scroll and the lines landed in between. On a page of
  its own with the real `ChatConversation`, a 20 px scroll on each of six frames moves the heading by 100.1 instead of 120
  when the lines take 20 or 40 ms; with Task 1's change it moves by 120.1 at 0, 20, 40 and 300 ms, and every other case of
  the spec's table still holds (0.3 px or less).
- `chat-judge` step 4 fails only on the first chip's `title`, which reads `""`: the pointer `study-chat` left there is over
  the chip, and the title tip takes the title off the element under the pointer. The app is right and the setup is wrong.

A third thing the Final passed but showed: step 4 and step 6 moved by 1.7 px, where they moved by 0.1 to 0.8 before this run.
It grows with what is loaded, and is fixed here too (decision 7).

Workers run no CDP (`ARC_RUN_AGENT`); the Final is the only live check. No check of a scenario is weakened or removed. Keep it
simple (KISS, YAGNI, DRY, one source of truth), handle errors at boundaries, and pass these principles on to any subagent.
Lint and format only the files you touched, and never run prettier on `scripts/*.mjs`. Commit messages carry no attribution
trailer.

### Task 1: The hold notes the place as the items are drawn, and a rounding is no scale
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/chatconversation.tsx`, `frontend/app/view/agents/chathold.ts`, `frontend/app/view/agents/transcriptplace.ts`, `frontend/app/view/agents/transcriptplace.test.ts`, `frontend/app/view/agents/chatwindow.test.ts`

Goal: spec decisions 3 and 7.

Acceptance:
- `chatconversation.tsx`: in the render body, after `firstEntry` and `noteHere`, a waiting hold whose `first` is not this
  render's `firstEntry` is noted again from the page as it stands, keeping the `first` it waits for. When the page cannot be
  read (no root, no scroller), the note it had stays. The render that draws the items is the one before the layout effect
  that calls `holdScroll`, so the note is never older than a scroll.
- The `useEffect` that adds the `scroll` listener to note the place again is gone; nothing else listened through it. The
  three other uses of `hold` (the press, each commit while `win.reach` is set, the layout effect on `firstEntry`) stay.
- A render with no hold waiting, or with the same first entry, reads nothing of the page.
- `layoutPerScreenPx` returns 1 when the two heights differ by less than one px, and says why in its comment (`offsetHeight`
  is a whole number, the rect's height is not). `transcriptplace.test.ts` gains the case, with 780 against 780.4 and 779.6,
  and the one at exactly 1 px, still a ratio; its present cases are unchanged.
- Comments say what is true now: the header of `chathold.ts` ("at the press and at each scroll after it"), the one over the
  `hold` ref and the one over the layout effect. The new code says in a line or two why a render reads the page (the spec's
  decision 3 has the reason).
- `chatwindow.test.ts`: its header says the chat-switch-back fixture has 90 turns; the scenario has 100 now and this test
  builds its own with 90. Only that sentence changes, no case.
- `npx vitest run frontend/app/view/agents/chathold.test.ts frontend/app/view/agents/transcriptplace.test.ts frontend/app/view/agents/chatwindow.test.ts frontend/app/view/agents/chatrows.test.ts` passes.
- `task check:ts` is clean; `npx eslint` and `npx prettier --check` pass on the touched files, apart from findings already on
  HEAD.
- Final: `chat-switch-back` steps 4, 6 and 7 pass, and the top read in steps 4 and 6 moves by under 1 px (in their detail).

### Task 2: Step 7 scrolls across the draw, and chat-judge puts the pointer aside first
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-chat-switch-back.mjs`, `scripts/cdp/scenarios-chat-judge.mjs`

Goal: spec decisions 8 and 9.

Acceptance:
- `chat-switch-back` step 7, in `pressOpeningThenScroll`: Show earlier is pressed and the view scrolled down 20 px in the
  same task; then 20 px more on each of the next five animation frames (the frame wait with its 1 s stall guard stays), 120
  px in all, whether or not the lines have landed. Each scroll's own move is read around its write, and the sum is
  `scrolled`.
- The step passes on every condition it has now, with the sum as the scroll: the heading turn's top is the one read at the
  press less `scrolled`, under 3 px; both stretches open and shown and no other; Question 1 drawn and Show earlier gone. Its
  "made while the lines were being read" condition is read at the first scroll, which is made in the press's own task, so it
  no longer depends on when the lines land. `scrolled` must be 100 px or more.
- The detail holds how many items were drawn at each of the six scrolls, so a reader sees where the lines landed. The step's
  name and comments say what it does now, and why it scrolls on every frame: a `scroll` event comes a frame after the
  scroll, so the last scroll before the draw is the one a hold can undo.
- Steps 1 to 6 are unchanged.
- `chat-judge`: its arrange moves the pointer to the same corner `leaveName` uses (4, 4) before the fixture's tab is drawn,
  through one helper both use, with a comment that says why (the title tip takes the `title` off the element under the
  pointer, and an earlier scenario leaves the pointer where the first chip is drawn). No step and no check of it changes.
- `node --check` passes on both files.
- Final: `chat-switch-back` step 7 and every step of `chat-judge` pass, `chat-judge` running after `study-chat` as it did.
