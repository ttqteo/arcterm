# Done-line steps wait for what the page has drawn

**Effort:** effort:9e12d56c-2528-489a-ae4c-80e8cb95261d
**Spec:** `docs/superpowers/specs/2026-12-18-drawn-frame-waits-design.md` (the cause, the measured proof, the wait's interface, and in Decision 3 the table of sites to change and of sites left alone)
**Verify:** `node scripts/verify.mjs`
**Final:** `node scripts/cdp/final-verify.mjs chat-calm-work agent-chat chat-steps chat-redesign chat-canvas-peek chat-read-picture chat-web-results chat-sections chat-quote-source chat-pair-worker chat-judge-reply pair-header rail-ask-side-chat save-later study-chat-add chat-unread-turns chat-unread-unfocused chat-switch-back chat-scroll-keep chat-council chat-judge study-chat rail-transcript-tab launcher-resume agent-header-redesign`

Rules for every task: no app code changes; no assertion, bound, step name or check changes; a state that never arrives
still fails. Each site gets `await waitDrawn(h, root, still?)` after its existing nap and before its read, or has a timer-based
stillness wait replaced by `waitDrawn` (spec Decision 3 names which). Lint only the files you touch (`npx eslint <files>`,
`node --check <file>`); never `--write` a formatter over a whole file. No changelog or hand-check line.

### Task 1: the shared wait, `waitDrawn`
**Depends on:** none
**Files:** `scripts/cdp/drawn.mjs`, `scripts/cdp/drawn.test.mjs`

`DRAWN_FRAMES` (2), `STILL_FRAMES` (3), `DRAWN_MAX_MS` (5000), `waitDrawnExpr(root = "document", still = null)` and
`waitDrawn(h, root = "document", still = null)` exactly as spec Decisions 1-2 give them: the expression resolves
`{ frames, settled, ms, running, still }`, stops asking for frames once it has answered, and never rejects on its own;
`waitDrawn` is `h.ev(waitDrawnExpr(root, still))` and lets an `h.ev` error through.

Acceptance: `npx vitest run scripts/cdp/drawn.test.mjs` passes with the cases of spec "How it is checked", run on the
expression in a fake page (hand-stepped `requestAnimationFrame`, fake `getAnimations`, fake timers): settles on frame 2 and
not on frame 1 with nothing running; a finite running animation holds it until its `playState` is `finished`; an infinite
one does not; a moving `still` value holds it and the third equal frame lets go; with no frame it answers
`settled: false` at `DRAWN_MAX_MS` and requests no frame after that; a root that evaluates to null waits for frames only.

### Task 2: agent-chat's sites
**Depends on:** Task 1 (imports `waitDrawn` from `scripts/cdp/drawn.mjs`)
**Files:** `scripts/cdp/scenarios.mjs`

The spec's Decision 3 rows for `scenarios.mjs`: agent-chat 26 (both sites), 27b (replaces the stillness poll at
51165-51175; `menu27b` reads as before), 36, 63b (both reads), 71, 71b, 75 (both naps), 80 and 83 (three reads). Step 83's
detail gains `drawn83` (the three answers). Nothing else in `scenarios.mjs` changes; 33a, 33b and the `acClickFrame` steps
stay as they are.

Acceptance: `node --check scripts/cdp/scenarios.mjs`; the Final's `agent-chat` steps all pass, among them 26, 27b, 36, 63b,
71, 71b, 75, 80 and 83, with step 83's detail showing `drawn83` settled for `end`, `up` and `back` and `back83.layerTop`
within 1 px of `back83.scrollTop`.

### Task 3: Chat, pair and side-chat scenarios
**Depends on:** Task 1 (imports `waitDrawn` from `scripts/cdp/drawn.mjs`)
**Files:** `scripts/cdp/scenarios-chat-pair-worker.mjs`, `scripts/cdp/scenarios-chat-judge-reply.mjs`, `scripts/cdp/scenarios-pair-header.mjs`, `scripts/cdp/scenarios-save-later.mjs`, `scripts/cdp/scenarios-rail-ask.mjs`, `scripts/cdp/scenarios-chat-calm-work.mjs`, `scripts/cdp/scenarios-chat-redesign.mjs`

The spec's Decision 3 rows for these files: chat-pair-worker 4 (both reads; detail gains `drawn4` and `drawnAfter4`) and 5
(both); chat-judge-reply session-root and session-root-folded (the band read, and the scroll back: one more sample after
`waitDrawn`, which is the `last` read), ended-mark, two-rounds, motion and motion (reduced) (in `opening` and `ending`, before
the sampler stops; the mid-way counts unchanged); pair-header reply-judge-hover, reply-judge-dimmed (both reads),
menu-motion; save-later `pickerUp` and step 4's press; rail-ask `width()` (its loop replaced), steps 8 (both reads) and 9
(the strip read; the in-page motion block stays); chat-calm-work `awayAndBack`; chat-redesign 8, 15, 18, 18b, 18d (three
reads).

Acceptance: `node --check` on each file; the Final's steps pass: chat-pair-worker 1-6 (step 4's detail with `after` "1"
and both drawn answers settled), every chat-judge-reply step, every pair-header step, save-later 1-6, every
rail-ask-side-chat step, every chat-calm-work step and every chat-redesign step (16, which measures frame timing, is not touched).

### Task 4: unread, switch-back, judge, study, transcript and header scenarios
**Depends on:** Task 1 (imports `waitDrawn` from `scripts/cdp/drawn.mjs`)
**Files:** `scripts/cdp/scenarios-chat-unread-turns.mjs`, `scripts/cdp/scenarios-chat-unread-unfocused.mjs`, `scripts/cdp/scenarios-chat-switch-back.mjs`, `scripts/cdp/scenarios-chat-judge.mjs`, `scripts/cdp/scenarios-study-chat.mjs`, `scripts/cdp/scenarios-rail-transcript.mjs`, `scripts/cdp/scenarios-agent-header.mjs`

The spec's Decision 3 rows for these files: chat-unread-turns 1, 4, 6; chat-unread-unfocused A, B, C; chat-switch-back 2
(after step 1's `toEnd` nap) and 3; chat-judge 11's no-tooltip read (the cross-fade sample stays); study-chat 17 (both
reads); rail-transcript-tab 1 (both width reads), 8, 11, 12, 13; agent-header-redesign `sized`, `settle` (its loop
replaced; it still returns the header's `data-header-step`), `state` and States-failed.

Acceptance: `node --check` on each file; the Final's steps pass: every chat-unread-turns, chat-unread-unfocused,
chat-switch-back, chat-judge, study-chat, rail-transcript-tab and agent-header-redesign step.
