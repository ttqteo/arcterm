# Chat's folded turns: fix round 1, a quote clicked while its fold is still opening

**Effort:** effort:9e12d56c-2528-489a-ae4c-80e8cb95261d
**Spec:** `docs/superpowers/specs/2026-12-16-chat-fold-follow-ups-design.md` (decision 9 is this round; decisions 1–8 have landed)
**Verify:** `node scripts/verify.mjs ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs chat-calm-work chat-quote-source chat-unread-turns chat-scroll-keep chat-switch-back chat-read-picture chat-web-results pair-header chat-redesign agent-chat`

The first round's end review passed the merged result and found one defect the run brought in. Its Final ran no scenario:
the CDP socket failed as it attached. So this round's Final is also the first live run of `chat-calm-work` steps 9–11.
Workers run no CDP (`ARC_RUN_AGENT`). No existing scenario step is changed, weakened or removed. Keep it simple (KISS,
YAGNI, DRY, one source of truth), handle errors at boundaries, and pass these principles on to any subagent. Lint and
format only the files you touched, and never run prettier on `scripts/*.mjs`. Commit messages carry no attribution trailer.

### Task 1: A quote clicked while its fold is still opening goes to its passage
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/agents/chatconversation.tsx`, `frontend/app/view/agents/chatfoldrun.ts`, `scripts/cdp/scenarios-chat-quote-source.mjs`

Goal: spec decision 9.

Cause: the quote jump's `go` (`chatconversation.tsx`) asks `closedFoldAt` whether the passage is in a closed fold, and
gives up after `QUOTE_FOLD_FRAMES` (20) frames. A member that waits for the movers of a long fold (`chatfoldrun.ts`
`waitFold`) has no client rects either, so it reads as closed. It is drawn only when the last spring is over: 518 ms for a
40 px member, 549 ms for 60 px, 640 ms for 200 px (motion's `spring` generator, `visualDuration` 0.35, `bounce` 0). At
60 Hz, 20 frames are 333 ms. The click then scrolls nothing, paints nothing and says nothing.

Change:
- The jump waits by time, not by frames: one constant of 1,000 ms in place of `QUOTE_FOLD_FRAMES`, its comment saying what
  it outlasts (the springs of a fold that is opening, at any frame rate).
- `quoteOpensFold` is set only when the jump opens the fold itself. A fold that is already open and still springing keeps
  its motion, and a fold pressed during the wait still glides.
- `moveFolds` in `chatfoldrun.ts` has the comment line "a run that is over holds no motion: …" twice; one goes.

Scenario, `chat-quote-source`, a new step 7 after step 6. Steps 1–6 and the teardown keep their code.
- Fixture: one more finished turn, between the filler and the turn step 6 reads. It has 24 rounds of a reply of two short
  paragraphs and one Read, then its answer, with no edit. The reply of its last round holds a passage that stands nowhere
  else, and one more bubble at the end quotes that passage. The transcript stays under 300 lines, and the header comment
  describes the turn and the step.
- The step puts the long turn's closed line near the top of the view, with Chat not at its end. It presses the line, lets
  two frames pass, reads the passage's member and clicks the quote, all inside one page expression, so the click lands
  while the springs still run.

Acceptance:
- "7. jump into a fold still opening": at the click the line is `aria-expanded="true"`, at least one member of the fold
  has an inline height, and the passage's member has no client rects. If any of those does not hold, the step fails and
  says which, since it would test nothing. Then the passage is painted, is in view, and is still in view once every member
  of the fold is drawn and none has an inline height. Shot `cdp-shots/chat-quote-source-7-fold-still-opening.png`.
- A step that cannot find its turn, line or quote fails and says so.
- `npx vitest run frontend/app/view/agents/chatfoldrun.test.ts frontend/app/view/agents/chatquotejump.test.ts` passes with
  every existing case unchanged (leave out a file that does not exist).
- `task check:ts` is clean; `npx eslint` and `npx prettier --check` pass on the touched `.ts` and `.tsx` files, apart from
  findings already on HEAD; `node --check scripts/cdp/scenarios-chat-quote-source.mjs` passes.
- Final: `chat-quote-source` steps 1–6 pass unchanged and 7 passes; `chat-calm-work` passes whole.
- No CHANGELOG line: the defect never shipped.
