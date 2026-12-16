# Show earlier keeps the reader's place with a Worked stretch open

**Effort:** effort:9e12d56c-2528-489a-ae4c-80e8cb95261d
**Spec:** `docs/superpowers/specs/2026-12-17-chat-show-earlier-hold-design.md` (measurements, cause, decisions 1–6)
**Verify:** `node scripts/verify.mjs ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs chat-switch-back chat-calm-work chat-scroll-keep chat-unread-turns chat-quote-source chat-steps chat-redesign chat-judge chat-judge-reply study-chat`

The Final names 10 scenarios, over the usual 8: the goal asks for every Chat scenario the change touches, and each of these
draws a row, part or line whose React key changes. Workers run no CDP (`ARC_RUN_AGENT`), so the Final is the only live
check. No existing scenario check is changed, weakened or removed. Keep it simple (KISS, YAGNI, DRY, one source of truth),
handle errors at boundaries, and pass these principles on to any subagent. Lint and format only the files you touched, and
never run prettier on `scripts/*.mjs`. Commit messages carry no attribution trailer.

### Task 1: Chat's rows keep their element across a load in front, and the scroll is held by the rows in view
**Depends on:** none
**Model:** sonnet
**Chunk:** Show earlier with a 'Worked' stretch open below the turn heading the view: the view moves up by about the stretch's height (chat-switch-back step 6's shot, run 7d966e4f round 3: turns 3-4 in view after the press, turn 6 headed it before). Rows are keyed by raw index, so after a load of whole turns React reuses the open stretch's element for another turn and the stretch opens anew elsewhere while the hold measures scrollHeight. Key rows by stableKey (chatwindow.ts), or hold by the head row's offset; add the hold to step 6
**Files:** `frontend/app/view/agents/chatconversation.tsx`, `frontend/app/view/agents/chathold.ts`, `frontend/app/view/agents/chathold.test.ts`, `frontend/app/view/agents/chatstepsview.tsx`, `frontend/app/view/study/chatstudyview.tsx`, `frontend/app/view/agents/chatwindow.ts`, `docs/hand-checks.md`, `CHANGELOG.md`

Goal: spec decisions 1–5.

Interface:
- `chathold.ts` (new) notes the place and puts it back: `noteHold(scroller, root, first)` returns a `Hold` (the drawn rows
  in view with their tops, and today's `top`, `height` and `first`), `holdScroll(scroller, hold)` writes the scroll. It
  reads rows through `chatrows.ts` and `transcriptplace.ts` (`firstItemBelow`, `layoutPerScreenPx`), and uses no
  `instanceof`, so its test runs in node on fake elements. `heightBeforeGrow`'s three uses (the press, each commit while
  `win.reach` is set, the layout effect on `firstEntry`) go through it, and no copy of the old sums stays outside it.
- `chatStudyBefore` and `chatStudyAfter` take the item's stable name for their React key, beside the raw `itemKey` their
  look-ups and data attributes keep.

Acceptance:
- `npx vitest run frontend/app/view/agents/chathold.test.ts` passes, with these cases:
  - rows put in front: the row that headed the view is back at its top;
  - the page also grew below it (a turn landed, a stretch went on opening): the same scroll as without it;
  - the heading row is gone after the load: the next noted row is held; a noted row that is hidden now is passed over;
  - no noted row is left: the scroll is the old top plus the page's growth;
  - a hidden row at the head of the view is not noted; a scaled scroller is corrected by `layoutPerScreenPx`.
- A scroll while a hold is pending notes it again, keeping its `first`; with no hold pending, a scroll reads nothing more
  than it does today.
- No React key in the conversation's rows, parts, fold lines, judge and round lines, study rows or initiative cards holds a
  raw item key. `data-chat-item` and every look-up by it are unchanged. `grep -n 'key={' chatconversation.tsx` was read
  line by line for this, and the report lists what was left raw and why.
- `StepList` in `chatstepsview.tsx` names its rows by their place in the stretch, for the key, `opened` and `folds` alike.
- The comments that say how rows are keyed are true: the header of `chatwindow.ts`, the note over `toggle`, the one over
  `heightBeforeGrow`, and "one wrapper per item, keyed by its first entry".
- `npx vitest run frontend/app/view/agents/chatwindow.test.ts frontend/app/view/agents/chatarrival.test.ts frontend/app/view/agents/chatrows.test.ts` passes, no case changed.
- `task check:ts` is clean; `npx eslint` and `npx prettier --check` pass on the touched `.ts` and `.tsx` files, apart from
  findings already on HEAD.
- Final: `chat-switch-back` steps 6 and 7 (Task 2) pass, with steps 1–5 and every step of the other nine.
- `docs/hand-checks.md`: the line "Show earlier leaves the end of a long Chat still" loses its closing parenthesis about
  the stretch's height and gains what to watch now: on the press the open stretch does not fold or open again, and a scroll
  made while the lines are read is not pulled back.
- `CHANGELOG.md`, `## Unreleased` → `### Fixed`: one line for the user.

### Task 2: chat-switch-back shows the place held with a stretch open
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-chat-switch-back.mjs`

Goal: spec decision 6. Steps 1–5 keep their code; step 6 keeps every check it has.

Acceptance:
- `TURNS` is 100. The header and step 6's comment say what is true now (the question numbers, 10 turns loaded by step 6).
- Step 6 also checks, each with its own words in the step's name or detail:
  - the turn that heads the view (the first question drawn) stands where it stood, under 3 px, read with `topOf` after the
    stretch is open and the view is at the top, and again after the load, as step 4 does;
  - the stretch's box (`[data-chat-tools]`) and its first row (`[data-chat-step]`) are the nodes tagged before the press.
  The detail gains the two tops and the scroller's writes (`RECORD`).
- "7. Show earlier pressed while a stretch is still opening, and the view scrolled while the lines are read": at the top
  again, the first turn's Worked line is opened and left to settle. Then, in one page expression: press the stretch's line,
  wait two animation frames, read the heading turn's top and the stretch's height, press Show earlier, and on the next
  frame scroll down 120 px and read by how much the scroll moved. Once the turns are drawn and at rest, it passes when:
  - the heading turn's top is the one read less that scroll, under 3 px;
  - that turn's stretch reads open and shown, and so does the one step 6 opened, and no other does;
  - Show earlier is gone and Question 1 is drawn: the press reached the start of the file.
  The detail holds the tops, the scroll, the stretch's height at the press and at the end, and the scroller's writes. Shot
  `cdp-shots/chat-switch-back-7-opening-and-scrolled.png`.
- A step that cannot find its turn, line or button fails and says so; it never passes on missing nodes.
- `node --check scripts/cdp/scenarios-chat-switch-back.mjs` passes, and each page expression was read against the DOM the
  code draws.
- Final: `chat-switch-back` steps 1–7 pass.
