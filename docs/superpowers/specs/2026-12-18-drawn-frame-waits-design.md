# Done-line steps that read before the page has drawn

Initiative `effort:9e12d56c` chunk 17. On main at `ed0eecfd2`, 358 of 360 steps of the initiative's 25 scenarios passed;
`chat-pair-worker` 4 and `agent-chat` 83 failed. Each full check so far has failed on a different step of one kind: the
step waits a fixed time and then reads something that changes only when the page draws a frame. This spec gives the cause
with its proof, the one wait that replaces the guess, and the steps it goes into. The app is right in both failures. No
app code changes, no assertion or bound changes, and no step is removed.

## How it was measured

A run's agent may not drive the app, so the mechanism was measured on a throwaway page in `chrome-headless-shell` 150
started with `--enable-begin-frame-control`: the page draws a frame only when `HeadlessExperimental.beginFrame` is sent,
so "no frame for 300 ms" is exact. The page holds copies of the two things the steps read: the editor and its ghost layer
with GhostScroll's sync on the editor's `scroll` event (`frontend/app/view/agents/chateditor.tsx:1159-1187`), and a
button at `opacity: 0` that a `:hover` on its card raises to 1 with the app's transition (140 ms,
`cubic-bezier(0.22, 1, 0.36, 1)`, `frontend/tailwindsetup.css:9-10`). Scripts and output are kept out of the repo, in
`%TEMP%/claude/60d7aafb5206c907/de866fe5-1c80-42c6-abec-4de5e615c6d6/scratchpad/measure/`
(`page.html`, `measure.mjs`, `measure-still.mjs`, `run40.txt`, `run-still.txt`). The readings of the failed steps come from the done-line
Finals' `shots.json` (`final-main-1`, `final-main-3`) and the earlier Finals under `dev.arc.app/data/final-shots`.

### 1. With no frame drawn, the reads give exactly the failed values

| action | 300-400 ms later, no frame | after one frame |
|---|---|---|
| editor `scrollTop = 40` | editor 40, layer 0 | layer 40 |
| editor scrolled to its end (96) | editor 96, **layer 40** | layer 96 |
| `Input.dispatchMouseEvent` mouseMoved onto the card | the CDP call has not answered after 1.5 s; `:hover` false, opacity 0 | `:hover` true, opacity 0; then 0.85-0.96, 0.99, 1 on the next three frames |

- A `scroll` event is sent with the next frame. GhostScroll copies the editor's `scrollTop` in it, so until a frame
  comes the layer keeps the last value: step 83's `back83` (editor 96.36, layer 40) is this row.
- A synthetic mouse move is delivered with the next frame (Chromium aligns mouse moves to frames), and the CDP call
  answers only then. The hover applies at that frame, the fade starts there, and its value moves only as frames are
  drawn.

### 2. The failed fades were read with no frame drawn after the hover's

The app's fade reaches 0.404366 at 14 ms of its 140 ms, and 0.000489682 (run 35d6beaa's failure on 12-16) at 0.02 ms.
Both were read 400 ms after the mouse move's call answered, which is the frame that started the fade. So the page drew
at most one more frame, 14 ms later, and then none for the rest of the 400 ms. Nothing else in the step moves the
pointer or the button.

### 3. With frames drawn now and then, the fixed waits fail and the drawn wait does not

A pacing loop sent frames with gaps of 16-60 ms, and 30% of the time a stall of 250-900 ms (1,052 frames, median gap 48
ms). Each read 40 times:

| read | right |
|---|---|
| scroll to the end, read after 300 ms (step 83 as it is) | 27 / 40 |
| the same, then the drawn wait (below) | 40 / 40 |
| hover, read after 400 ms (step 4 as it is) | 20 / 40 (wrong: 0 ten times, 0.72-0.998 ten times) |
| the same, then the drawn wait | 40 / 40 |
| hover over a card with no hover rule, then the drawn wait (a state that never arrives) | read as shown 0 / 40: still fails |

The drawn wait took a median of 569 ms and at most 1,666 ms under those stalls.

### 4. The window does draw that sparsely

The done-line Final measured 22.8 frames a second at its start; other check runs on disk measured 17.8 and 76, and
earlier Finals 38.7 to 48.8. The Final app's window is off screen.
`chat-redesign` 16 measured a p95 frame gap of 322.9 ms and a worst of 889.7 ms in run 131a6b02's second Final.

## Is the app wrong?

- **agent-chat 83.** Ruled out: a scroll after which the layer never catches up. The layer follows on the next frame in
  every case measured (both rows of table 1, and 40 of 40 under stalls), whatever the order of scrolls. The failed run's
  `end83` shows the layer can reach the editor's end (96.36). A person scrolls with the wheel or the caret, and the
  frame that draws the new scroll is the one that sends the event, so the ghost is drawn in step with the text.
- **chat-pair-worker 4.** The press after the read worked (seen count 3), the reading is a point on the fade's way, and
  the fade starts at the hover. A person sees the button as the frames draw it.

Nothing to fix in the app.

## Decision 1: one shared wait, `waitDrawn`, in `scripts/cdp/drawn.mjs`

A new module, imported by the scenario files that use it (as they import `checks.mjs`):

```js
// frames the page draws after the call before it reads: a scroll event and a mouse move come with the first, an
// IntersectionObserver's callback is a task queued after it
export const DRAWN_FRAMES = 2;
// with a still probe: the frames on which its value must be the same, the last ones seen
export const STILL_FRAMES = 3;
// the most it waits; past it the step reads anyway, so a state that never arrives still fails
export const DRAWN_MAX_MS = 5000;
// a page expression (for h.ev) that resolves once the page has drawn DRAWN_FRAMES frames since it was called and, from
// then on, no finite animation (CSS transition or animation, Web Animation) runs under root and, when still is given, the
// value of still (JSON) was the same on the last STILL_FRAMES frames; or after DRAWN_MAX_MS, settled false.
// root is a page expression for an element or document (the default); one that evaluates to null waits for frames only.
// still is a page expression, read once a frame.
export function waitDrawnExpr(root = "document", still = null): string
// await h.ev(waitDrawnExpr(root, still)): { frames, settled, ms, running, still }  (still: the last value read, or null)
export async function waitDrawn(h, root = "document", still = null): Promise<{ frames, settled, ms, running, still }>
```

The page expression (`ROOT` and `STILL` are the two expressions, `STILL_GIVEN` whether a `still` was given), the timeout
path stopping the frame loop. The second measurement ran it as written; the first ran it without `still` and without the
`over` guard, which only matters once it has timed out:

```js
new Promise((resolve) => {
    const t0 = performance.now();
    const scope = ROOT;
    const running = () =>
        (scope?.getAnimations?.({ subtree: true }) ?? [])
            .filter((a) => a.playState === "running" && Number.isFinite(a.effect?.getComputedTiming?.().endTime ?? Infinity)).length;
    const seen = [];
    let n = 0;
    let over = false;
    const done = (settled) => {
        if (over) return;
        over = true;
        resolve({ frames: n, settled, ms: Math.round(performance.now() - t0), running: running(), still: seen.at(-1) ?? null });
    };
    const timer = setTimeout(() => done(false), DRAWN_MAX_MS);
    const tick = () => {
        if (over) return;
        n++;
        if (STILL_GIVEN) seen.push(JSON.stringify(STILL));
        // with no still given (STILL_GIVEN false), nothing is read and held is true
        const held = !STILL_GIVEN || (seen.length >= STILL_FRAMES && seen.slice(-STILL_FRAMES).every((v) => v === seen.at(-1)));
        if (n >= DRAWN_FRAMES && running() === 0 && held) {
            clearTimeout(timer);
            return done(true);
        }
        requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
})
```

- **Frames, then animations.** A frame is what delivers a scroll event, a mouse move, a rAF measure, an observer's
  callback; an animation's end is what a fade or a slide needs. Two frames because the first delivers the event and the
  second comes after any task queued from it (an IntersectionObserver's callback). The measurement needed one for scroll
  and hover.
- **Animations under a root, finite only.** `root.getAnimations({ subtree: true })` lists the CSS transitions and
  animations and the Web Animations (motion 12 runs `opacity`, `clipPath`, `filter` and a whole `transform` that way,
  `motion-dom/dist/es/animation/waapi/utils/accelerated-values.mjs`). An infinite one (a
  spinner, a pulsing dot) never ends, so it is left out. A root keeps an unrelated animation elsewhere on the page from
  holding the step. It is evaluated once per frame.
- **Never throws on its own.** The page expression resolves on its timer when no frame comes. A failed evaluate (a
  destroyed context) throws as `h.ev` does, so the step reports it as it reports any other error.
- **It goes after the step's nap, which stays.** The nap covers what is not drawn (a store update, an RPC answer). The
  wait is added after it and before the read. The read, the assertion and its bound are unchanged.
- **What it cannot see.** A motion animation run by JS frames (motion's `x`, `y`, `scale`, `height`, `width`) is not
  in `getAnimations`. Where a step reads one, the site gives `still` (Decision 2).

Considered and left out:

- **Changing `polishNap` itself.** It is shared by every scenario in `scripts/cdp`, and some steps nap briefly on
  purpose to read a state on its way (a layer that leaves, a cross-fade sampled while it runs). Waiting there for
  animations to end would read past what they test. The goal keeps the change to the 25 scenarios.
- **Waiting for each step's own end condition.** It works step by step (step 4 could wait for opacity "1"), but it is
  one edit of a different shape per step, and a condition written next to the assertion tends to drift from it. One
  wait that knows nothing of the step is the single source of what "drawn" means.
- **More frames for safety.** Each frame costs about 45 ms at the Final's rate; one was measured to be enough for a scroll
  event and a hover, and the second covers a task queued after the first.
- **Waiting for each step's own end condition** where `still` is used. The probe is the geometry the step reads, not its
  assertion: it says "the page has stopped moving", and the assertion then judges the place it stopped.

## Decision 2: `still`, for motion run by JS frames

`waitDrawn(h, root, still)`: `still` is an optional page expression. When it is given, the wait also needs its value
(`JSON.stringify`) to be the same on the last three frames it saw. It is for what `getAnimations` cannot see: motion's
`x`, `y`, `scale`, `height` and `width`, a layout that a ResizeObserver changes, a smooth scroll. A site's `still` reads
the geometry the step then reads (a rect, a height, a `scrollTop`), never only text: a leaving band keeps its text while it
shrinks, so text alone would hold still while the thing moves.

- **Three frames, not two.** Each hop of a chain of frame-bound steps (a ResizeObserver, then a scroll event, then a rAF
  measure, then a mounted band's spring) moves the geometry one frame later. Two equal frames can fall between two hops
  when a hop changes nothing that is read; three costs one frame more (about 45 ms at the Final's rate).
- **Measured** the same way as table 3, with a height spring run by JS frames (20 to 120 px over 350 ms, started on the
  first frame after the call, as motion starts one), 30 times each (`measure/run-still.txt`):

  | read | right |
  |---|---|
  | height read 400 ms after the spring was started | 2 / 30 (read 20 fourteen times, 54-118 the rest) |
  | the same, then `waitDrawn` with `still` on the height | 30 / 30 |
  | no spring started, then `waitDrawn` with `still` (a state that never arrives) | read as 120 0 / 30: still fails |

  The wait took a median of 811 ms and at most 2,201 ms under those stalls.

## Decision 3: where it goes

The six-part sweep of the 25 scenarios (every fixed wait followed by an asserted read, 523 waits in all) found the sites
below. Each change adds `await waitDrawn(h, root, still?)` after the step's existing nap and before its read, or replaces a
wait that checks for stillness by a timer with `waitDrawn`. A site in a shared helper is changed once in the helper. Line
numbers are of main at `25af0be84`.

### Changed

| scenario, step | file:line (the nap or the wait) | what is read, why it needs frames | root, `still` |
|---|---|---|---|
| agent-chat 26 (idle Copy row) | scenarios.mjs:51037 | Copy row's opacity after the pointer moves away: `group-hover` and a 140 ms fade | the reply's prose |
| agent-chat 26 (settled row) | scenarios.mjs:51017 | whether `[data-tool-settled]` is there decides a click; the stretch leaves on a height spring (AnimatePresence) | the chat layer; heights of `[data-chat-tools]` and the count of `[data-tool-settled]` |
| agent-chat 27b | scenarios.mjs:51165-51175 (the stillness poll) | the menu's box against the band's: both `springPop` (scale by JS frames); the poll calls two reads 250 ms apart still, which a window that draws nothing also gives | document; the menu's and the band's rects (replaces the poll) |
| agent-chat 36 | scenarios.mjs:51591 | the scroll event that releases the tail before the send (else the step passes without testing the jump) | the chat scroller |
| agent-chat 63b | scenarios.mjs:52197, 52207 | the bubble's height on a height spring run by JS frames | the bubble; its height |
| agent-chat 71, 71b, 75 | scenarios.mjs:52297, 52326, 52424, 52429 | the pick puts the caret back in a rAF (`filemention.tsx:242-245`); a key sent before it runs is undone | the composer |
| agent-chat 80 | scenarios.mjs:52849 | the rail's width: motion applies even a `duration: 0` width on a frame | the rail's aside; its width |
| agent-chat 83 | scenarios.mjs:53029, 53034, 53037 | the ghost layer's `scrollTop`, copied on the editor's scroll event (the failure) | the composer |
| chat-pair-worker 4 | scenarios-chat-pair-worker.mjs:376, 381 | the mail button's opacity before and after the hover (the failure) | the judge card |
| chat-pair-worker 5 | scenarios-chat-pair-worker.mjs:402, 411 | the hover row's opacity; the unread count that a scroll must not clear (an rAF check: with no frame it passes untested) | the prose; the chat layer |
| chat-judge-reply session-root, session-root-folded | scenarios-chat-judge-reply.mjs:490, 576 (after the poll) | the first band in the page: a leaving band stays first until its exit ends | the chat layer; each band's rect and its root's text |
| chat-judge-reply session-root, session-root-folded (scroll back) | scenarios-chat-judge-reply.mjs:530-534, 617-621 | a smooth scroll moves only with frames; after the ten samples, one more is taken once the row holds still and is the `last` read | the chat layer; the row's top and the band's bottom |
| chat-judge-reply ended-mark, two-rounds | scenarios-chat-judge-reply.mjs:727, 778 | the bar's colour on a 360 ms `::before` transition | the chat layer |
| chat-judge-reply motion, motion (reduced) | scenarios-chat-judge-reply.mjs:822, 829 (in `opening`, `ending`) | the sampler's last frame: rows, colour, the text left after the cross-fade | the chat layer; the values the end-state checks read |
| pair-header reply-judge-hover, reply-judge-dimmed | scenarios-pair-header.mjs:449, 671, 687 | a row's opacity under hover; the ⚖ button's own opacity (every button fades opacity in 140 ms) | the reply's row |
| pair-header menu-motion | scenarios-pair-header.mjs:580 | the copy of the menu left by a double press, gone only when its exit ends | document; count and rects of `[data-pair-judge-menu]` |
| save-later 3, 5, 6 | scenarios-save-later.mjs:324 (in `pickerUp`) | the picker's box while it scales in from 0.96 | the picker; its rect |
| save-later 4 | scenarios-save-later.mjs:415 (before the press) | the toast's Open button, on a slot that opens on a height spring | the toast; the button's rect |
| rail-ask-side-chat (every rail width) | scenarios-rail-ask.mjs:633-642 (`width()`) | the rail's width: the helper stops at two equal reads 40 ms apart, which a window that draws nothing also gives | the rail's aside; its width (replaces the loop) |
| rail-ask-side-chat 8 | scenarios-rail-ask.mjs:1468, 1472 | the quote's height on a spring | the quote; its body's height |
| rail-ask-side-chat 9 | scenarios-rail-ask.mjs:1511 | the tab strip: widths on a spring, and the strip scrolled in `onAnimationComplete` | the strip; the `STRIP` read |
| chat-calm-work 7, 8 | scenarios-chat-calm-work.mjs:459 (in `awayAndBack`) | the place put back by a ResizeObserver when the surface shows again | the chat layer; the scroller's `scrollTop` |
| chat-redesign 8 | scenarios-chat-redesign.mjs:774 | the stretch's rows, gone only when their exit ends; the stretch's fold closing | the chat layer; the step count and the stretch's height |
| chat-redesign 15 | scenarios-chat-redesign.mjs:1117 | the jump pill's height while it scales in (31 for 32) | the pill; its rect |
| chat-redesign 18, 18b, 18d | scenarios-chat-redesign.mjs:1272, 1327, 1492, 1497, 1509 | the box's height (ResizeObserver, then a spring) and which chips fit (ResizeObserver, then exits) | the composer; its box rect and the chips' tops |
| chat-unread-turns 1, 4, 6 | scenarios-chat-unread-turns.mjs:177, 230, 246 | the jump to the rule waits for a ResizeObserver; the band for a scroll event, a rAF and a spring | the chat layer; the rule's top, the band's rect, the scroller's `scrollTop` |
| chat-unread-unfocused A, B, C | scenarios-chat-unread-unfocused.mjs:161, 183, 219 | the count read in an rAF check (A); the view put back by a ResizeObserver (B); the jump and the band (C) | the chat layer; as above |
| chat-switch-back 2 | scenarios-chat-switch-back.mjs:374 | the place kept as "at the end" is written one rAF after the scroll; the step leaves the agent after it | the chat scroller |
| chat-switch-back 3 | scenarios-chat-switch-back.mjs:402 | the rule against the band | the chat layer; the rule's top and the band's rect |
| chat-judge 11 (no tooltip) | scenarios-chat-judge.mjs:816 | the absence of a tip after a hover: the tip shows from a rAF and a fade, so with no frame it passes untested | document |
| study-chat 17 | scenarios-study-chat.mjs:909, 934 | the paragraph's tint, a 140 ms `background-color` transition | the paragraph read |
| rail-transcript-tab 1 | scenarios-rail-transcript.mjs:337 (before the read), 354 | the rail's width (a motion snap lands on a frame) | the rail's aside; its width |
| rail-transcript-tab 8, 11, 12, 13 | scenarios-rail-transcript.mjs:577, 658, 676, 706 | the scroll event that releases the stick before the append the step makes | the transcript scroller |
| agent-header-redesign Small, Cell, States-failed-narrow | scenarios-agent-header.mjs:377 (in `sized`) | the viewport's `resize` event and the header's ResizeObserver | document; the header's rect and fit attributes |
| agent-header-redesign Width-1 to Width-5, Width-back, Safeguard, States-failed-narrow | scenarios-agent-header.mjs:432-442 (`settle`) | the header's fit, from a ResizeObserver; `settle` counts four equal reads 120 ms apart, which a window that draws nothing also gives | the header; `data-header-step`, `-width`, `-labels` and its width (replaces the loop) |
| agent-header-redesign States-asking, -ship, -asleep, -failed | scenarios-agent-header.mjs:955 (in `state`), 1032 | the state word's colour, a 140 ms transition | the header |

### Left as they are

| scenario, step | why |
|---|---|
| agent-chat 33a | It reads the fill 80 ms into its slide to prove it slides: a timed read. A window that draws nothing then fails it; a wait would read past what it tests. |
| agent-chat 33b | It reads the chat layer while it leaves, on purpose. A stall only makes the leaving longer. |
| agent-chat 40-44, 85 | `acClickFrame` already waits for 3 drawn frames (run 2ad217fa). |
| chat-redesign 16 | Frame timing is what it measures. |
| chat-judge 11 (cross-fade) | It samples the fade while it runs and counts frames: mid-way and timed by design. |
| chat-judge-reply motion (the mid-way counts) | At least 2 heights and 4 colours on the way: counts of frames, by design. Only the end-state half gets the wait. |
| rail-ask-side-chat 9 (the motion block in the page) | Counts widths on the way and reads after 900-1000 ms in the page; a frame count by design. |
| rail-ask-side-chat 12, 12b (press on Ask the whole session) | The button has stood through a screenshot and an answer before the press; no path found where it still moves. |
| chat-calm-work 8b, 11 | 8b's place is put back in a layout effect at mount (no frame); 11's naps come before a press whose frames the step itself samples. |
| agent-header-redesign Lights, Type | The first measure of the lights is synchronous, and the typed key reaches the box without a frame, as far as traced. |
| launcher-resume, chat-council, chat-steps, chat-read-picture, chat-web-results, chat-sections, chat-quote-source | No fixed wait before a read that moves with frames: their reads are text and attributes React wrote, a `scrollTop` set by code, a timer, or already polled. |
| Earlier failures not of this kind | chat-calm-work 8 read `scrollTop` 1472, a real place restored wrong (chunk 1). chat-redesign 4a, 9, 14c read nothing that moves with frames. chat-judge 4 was a pointer left on a chip. pair-header's labels-on-icons failures were answered by a wider window. Each sweep report lists them. |

## Decision 4: what a step reports, and what else changes

- The two failed steps add the wait's answer to their detail (`drawn4` and `drawnAfter4` in chat-pair-worker 4;
  `drawn83` with the three answers in agent-chat 83), so a next failure says whether frames came. Other sites add
  nothing to their detail: one line each, as the goal asks.
- No app code changes, no changelog line (nothing a user sees changes), no hand-check line (no motion changes).
- No step name, assertion, bound or check is changed; a stillness wait in a helper (`width()`, `settle`, 27b's poll) is
  replaced by `waitDrawn`, and its caller reads the same value as before.

## How it is checked

- `scripts/cdp/drawn.test.mjs` runs `waitDrawnExpr` in a fake page (a hand-stepped `requestAnimationFrame`, a fake
  `getAnimations` and timers): it settles on the second frame with nothing running and not on the first; a finite
  animation holds it until it finishes; an infinite one does not; `still` holds it while its value moves and lets go on
  the third equal frame; with no frame it answers `settled: false` at `DRAWN_MAX_MS` and asks for no frame after that;
  a root that is null waits for frames only.
- The Final runs the 25 scenarios of the done-line check.

## Not covered

- The mechanism is measured in `chrome-headless-shell` 150, not WebView2. Both are Chromium's renderer; the Final is
  the first live run of the wait.
- Sites left alone are listed with the reason, so the next failure of that kind can be checked against the list.

## Round 2: the Final's other failures

Round 1's Final passed 387 of 394 steps; the 7 left were not of this kind, and round 2 fixed them in the scenarios. Its
Final passed 394 of 394 (`final-shots/99103537-73bd-4a1a-acfc-7fe5f89054ad/2`), at about 75 fps, so the waits settled
in 2 frames there; the slow-window case rests on the measurement above.

- agent-header-redesign Head, Rail, States-asking, States-ship, Width-1, Width-back: main's `54a20356e` and `b2bb955af`
  (2026-12-17) put the quota with its bars beside New on a wide window, about 285 px of the bar, and it draws the
  person's own account. The header's slot at the scenario's 1560 px fell from 919 to 634 px, under its 720 px
  breakpoint. The app stays as the person asked; the scenario pins the quota to no reading (`pinQuotaOut`) and step 0
  fails if it is still drawn. How the header fits in less room stays Small's and Width-1 to Width-5's.
- chat-pair-worker 3, as main had it after chunk 4's change (96c6774, which passed in run 35d6beaa's own runs): in this
  Final's window its scroll put your prompt back in view, where Chat pins no band, and `bandStill` took the band of step
  2's place, still leaving, for a still one; the list opened on it went with it. The step now scrolls into the gap
  between your prompt and the first judge reply, and `bandStill` counts only a band whose card is fully shown.
