# Chat's folded turns: no empty last row, and a long fold moves only what is near the view

**Effort:** effort:9e12d56c-2528-489a-ae4c-80e8cb95261d
**Spec:** `docs/superpowers/specs/2026-12-16-chat-fold-follow-ups-design.md` (causes, evidence, decisions 1–8 and the DOM contract; `2026-12-16-chat-calm-work-design.md`'s Builder decisions 1–16 still hold)
**Verify:** `node scripts/verify.mjs ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs chat-calm-work chat-quote-source chat-unread-turns chat-scroll-keep chat-switch-back chat-read-picture chat-web-results pair-header chat-redesign agent-chat`

The Final names 10 scenarios, over the usual 8: each one presses a fold open or reads a turn's last row, and the goal
asks for every Chat scenario the change touches. Workers run no CDP (`ARC_RUN_AGENT`), so the Final is the only live
check. An existing scenario step is never changed, weakened or removed here. Keep it simple (KISS, YAGNI, DRY, one source
of truth), handle errors at boundaries, and pass these principles on to any subagent. Lint and format only the files you
touched, and never run prettier on `scripts/*.mjs`. Commit messages carry no attribution trailer.

### Task 1: A turn's last row folds whole when nothing hangs under it
**Depends on:** none
**Model:** sonnet
**Chunk:** A turn whose last agent item folds whole and has no files leaves an empty row with its 16px gap
**Files:** `frontend/app/view/agents/chatfold.ts`, `frontend/app/view/agents/chatfold.test.ts`, `frontend/app/view/agents/chatconversation.tsx`, `CHANGELOG.md`

Goal: spec decisions 1 and 2.

Interface: `foldTurns`' options gain `drawsUnder?: (parts: readonly AgentPart[]) => boolean` (default: true), asked only
when the turn's last agent row would otherwise fold whole. `chatconversation.tsx` answers it and draws the boards, canvas
peek and file line from one shared reading, and the folds' memo lists what that reading depends on.

Acceptance:
- `npx vitest run frontend/app/view/agents/chatfold.test.ts` passes, every existing case unchanged, with new cases (the
  first fails on HEAD):
  - `[you, agent(prose, work), compaction, agent(work)]` with `drawsUnder: () => false`: `Fold.items` is the marker and
    the last agent row, `byItem` has that row, `turns` and `endOf` still name it as the turn's end;
  - the same with `drawsUnder` true or left out: the last row is not in `items`;
  - a last row that holds the fold's line, or a part that does not fold (an answer, a card that stays out), never folds
    whole, and `drawsUnder` is not asked;
  - `drawsUnder` is given the parts of every agent item of the turn, so an edit made before the compaction keeps the row.
- The comments that say the turn's last agent item never folds (`Fold.items`, `rowsOf`) say the new rule.
- `task check:ts` is clean; `npx eslint` and `npx prettier --check` pass on the touched `.ts` and `.tsx` files, apart from
  findings already on HEAD.
- Final: `chat-calm-work` "9. no empty row" (Task 3) passes, and steps 1–8b still pass.
- `CHANGELOG.md`, `## Unreleased` → `### Fixed`: one line for the user about the blank gap under a "Worked for" line when
  the turn ended on a tool after a compaction.

### Task 2: Opening a long fold moves only the members near the view
**Depends on:** Task 1
**Model:** sonnet
**Chunk:** Opening a very long fold springs almost every member; cap the members that move
**Files:** `frontend/app/view/agents/chatfoldmotion.ts`, `frontend/app/view/agents/chatfoldmotion.test.ts`, `frontend/app/view/agents/chatfoldrun.ts`, `frontend/app/view/agents/chatfoldrun.test.ts`, `frontend/app/view/agents/chatconversation.tsx`, `frontend/app/view/agents/chatpane.tsx`, `frontend/app/view/agents/endedtranscript.tsx`, `frontend/app/view/agents/subagentinterior.tsx`, `docs/superpowers/specs/2026-12-16-chat-calm-work-design.md`, `docs/hand-checks.md`, `CHANGELOG.md`

Goal: spec decisions 3–8.

Interface:
- `chatfoldmotion.ts` (pure) gains the choice for a whole commit: from each member's box in the open layout, whether it
  closes and whether it is drawn now, plus the view, it answers per member `"move"`, `"now"` (drawn or hidden at once) or
  `"wait"`. A second pure function gives the view: the scroller's box, or the last screenful of the open layout while the
  scroller follows its tail. `foldSpan` and `foldFrom` keep their signatures.
- `chatfoldrun.ts` (new) holds what touches elements: `FoldRun`, `readFoldFrom` and `moveFold` move there from
  `chatconversation.tsx` (no copy stays), beside the function that handles one commit's members.
- `ChatConversation` gains `isStuck?: () => boolean`, passed by its three callers; left out, the tail is not followed.

Acceptance:
- `npx vitest run frontend/app/view/agents/chatfoldmotion.test.ts frontend/app/view/agents/chatfoldrun.test.ts` passes,
  every existing case unchanged, with these new cases:
  - 100 members of 60 px opening under a line near the top of an 800 px view: only those within 320 px of the view move,
    the rest wait; a 1,000-member fold moves the same number;
  - following the tail: the members nearest the end move, the first ones wait;
  - no member near the view: all `"now"`, and none waits;
  - closing: those in the view move, the others are `"now"`; a member not drawn when its fold closes is `"now"`;
  - on fake elements: every box is read after the last display write and before the first height write; the waiting
    members are drawn once, when the last mover is over; a mover stopped without its `finished` settling still releases
    them; a press that reverses the fold mid-opening draws none of them and moves the near ones on from where they were;
    a waiting member that unmounts is not written to again.
- With no fold changing, a commit of the conversation reads no layout for this.
- The comments over `Arriving` and `moveFold` say the new rule, and the calm spec's decisions 1 and 10 each gain one
  sentence that points to this spec.
- `task check:ts` is clean; `npx eslint` and `npx prettier --check` pass on the touched `.ts` and `.tsx` files, apart from
  findings already on HEAD.
- Final: `chat-calm-work` "10. a long fold opens calmly" and "11. a long fold at the end of Chat" (Task 3) pass, with
  steps 2, 6 and 7 and `chat-quote-source` "jump opens a closed fold".
- `docs/hand-checks.md`, at the top of `## 2026-12-16`: one `- [ ] (arcterm)` line for the motion nobody watched. In a
  long finished turn, press "Worked for …" with the line near the top of the view, and again with Chat at its end; press
  it twice quickly; scroll down while it opens. Say what should be seen each time.
- `CHANGELOG.md`, `## Unreleased` → `### Fixed`: one line for the user about opening a long "Worked for" line.

### Task 3: chat-calm-work shows the empty row gone and a long fold opening calmly
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-chat-calm-work.mjs`

Goal: three new steps after 8b, written against the spec's DOM contract. Steps 1–8b and the teardown keep their code.

Fixture:
- Earlier turn 5 ends on a tool after a compaction: no text after the divider, no answer, no edit.
- Earlier turn 4 is long: 24 rounds of a reply of two short paragraphs and one Read, then its answer, inside its 600 s
  slot and with no edit. One helper writes it, and writes step 11's turn too.
- `PROMPTS` also holds step 11's prompt. The header comment describes the new turns and steps. The transcript stays under
  300 lines, the window's fill (`FILL_LINES`), step 11's turn included.

Acceptance:
- "9. no empty row": with turn 5 in view and folded, its last agent row has no client rects and carries its fold's key in
  `data-chat-folded`, and the next turn's row starts 16 px (±1) under the row holding the line. Pressed, the row and its
  tool stretch are drawn and are the nodes tagged before the press; pressed again, the row is hidden and the 16 px are
  back. Shot `cdp-shots/chat-calm-work-9-no-empty-row.png`.
- "10. a long fold opens calmly": turn 4's line is put about 60 px under the top of the view, Chat not at its end. The
  step samples every frame from the press until all members are drawn and at rest, reading after the frame's paint (an
  animation frame, then a macrotask). It passes when:
  - the first sample has at least one member with an inline height and at most half of them, and every other member has no
    client rects;
  - the line's top stays within 2 px in every sample;
  - in the first sample that draws the waiting members, each of them starts at or below the bottom of the view;
  - at the end every member is drawn and none has an inline `height`, `margin-top`, `opacity`, `overflow` or `display`.
  The detail holds the counts, the number of samples and the time. A second press folds the turn again. Shots
  `cdp-shots/chat-calm-work-10-long-fold-opening.png` (mid-motion if one lands, else just after) and `-10-long-fold.png`.
- "11. a long fold at the end of Chat": a long turn is appended to the transcript while the agent is idle. Once it is
  drawn and folded, Chat goes to its end and the line is pressed, sampled as in step 10. It passes when:
  - the first sample has at least one and at most half of the members with an inline height, the last member among them,
    and the first member has no client rects;
  - the answer's bottom stays within 2 px in every sample;
  - in the first sample that draws the waiting members, each of them ends at or above the top of the view;
  - at the end every member is drawn and at rest, and Chat is still at its end.
  Shot `cdp-shots/chat-calm-work-11-long-fold-at-the-end.png`.
- A step that cannot find its turn, line or row fails and says so; it never passes on missing nodes.
- `node --check scripts/cdp/scenarios-chat-calm-work.mjs` passes, and each page expression was read against the DOM the
  code draws.
- Final: steps 1–8b pass unchanged, and 9, 10 and 11 pass.
