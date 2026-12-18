# Done-line steps wait for what the page has drawn: round 2, the Final's seven failed steps

**Effort:** effort:9e12d56c-2528-489a-ae4c-80e8cb95261d
**Spec:** `docs/superpowers/specs/2026-12-18-drawn-frame-waits-design.md` (round 1's design; this round's causes and proof are below, under each task)
**Verify:** `node scripts/verify.mjs`
**Final:** `node scripts/cdp/final-verify.mjs chat-calm-work agent-chat chat-steps chat-redesign chat-canvas-peek chat-read-picture chat-web-results chat-sections chat-quote-source chat-pair-worker chat-judge-reply pair-header rail-ask-side-chat save-later study-chat-add chat-unread-turns chat-unread-unfocused chat-switch-back chat-scroll-keep chat-council chat-judge study-chat rail-transcript-tab launcher-resume agent-header-redesign`

Round 1's Final (`final-shots/99103537-73bd-4a1a-acfc-7fe5f89054ad/1`) passed 387 of 394 steps. The 7 that failed have two
causes, and neither is round 1's waits: the six agent-header-redesign steps fail because of a change on main, and
chat-pair-worker 3 failed the same way in both earlier Finals that ran it (26defed2 rounds 1 and 3, 2026-12-16). Both fixes are
in the scenarios: no app code, no step name, and no step's want or bound changes. Lint only the file you touch
(`npx eslint <file>`, `node --check <file>`); never run a formatter over a `scripts/*.mjs` file. No changelog or hand-check line.

### Task 1: agent-header-redesign reads the header without the person's live quota beside it
**Depends on:** none
**Files:** `scripts/cdp/scenarios-agent-header.mjs`

Cause, from the Final's `shots.json` and shots. Head, Rail, States-asking, States-ship, Width-1 and Width-back read the
header in its 1560 px window (`MAIN_PX`) and want the wide row: "sonnet 4.5", Ship with its word, the header's slot over the
rail (`slotBox.right > rail.left`), `full.width` wide, the step back to 0. The header's slot now ends at 1011.9 px (634 px wide,
under the header's 720 px breakpoint, so `data-header-width` is narrow) where the last passing Final (49cc1dd1 round 3,
2026-12-17 17:54) had 1296.8 px (919 px). The 284.9 px is the quota button beside New: main's `54a20356e` and `b2bb955af`
(2026-12-17 21:49 and 21:58, after that Final) put it back in the bar with its bars on a wide window, and the Main shot shows it
there ("5h … 0% 59m wk … 31%"). It draws the person's own account: `claudequota.ts` polls `GetClaudeQuotaCommand` every
5 min and `savedRateLimitsAtom` holds the reading (the header fixture has none), so the header's room in this scenario depends
on the account that day (no reading, one provider, or two).

The person asked for the bars on 2026-12-17, after the header was designed, and the hand check that came with it asks only
that "the agent's header still fits", so the app stays as it is. The scenario reads the header with the quota pinned to
no reading, the room its steps were written for. How the header fits in less room is still checked: Small (1280 px) and
Width-1 to Width-5 at fixed header widths. The quota's own layout is `app-bar-narrow`'s to check.

- A helper beside `setQueue` (the file's pattern: `pageEval` with the file's `mod()`): in the page, install a mock RPC client
  on `RpcApi` (`mod("app/store/wshclientapi.ts")`, `setMockRpcClient` / `mockClient`) that answers `getclaudequota` and
  `refreshclaudequota` with `{}` (`quotaUsage` gives null for it, so the poll records nothing) and passes every other call to
  the client that was there before (`prev.mockWshRpcCall(...)` when there was one, else `client.wshRpcCall(...)`; the same for
  `mockWshRpcStream`), as `installAppBarMock` in `scripts/cdp/scenarios.mjs` (around line 60777) does; keep the previous
  client on a `window` key so teardown can put it back. Then set `savedRateLimitsAtom` (`mod("app/view/agents/ratelimitstore.ts")`)
  to `{}` and give back the value it held.
- `arrange`: call it with the other pins (after `setHeaderButtons`), keep the value it gives back on `ctx`, then
  `wait(h, '!document.querySelector("[data-app-usage]")')`. If the quota is still drawn, set `ctx.arrangeError` to say so,
  so step 0 fails with that reason and nothing else runs on a header that has the wrong room.
- `teardown`: an `attempt("restore the quota", ...)` that puts the previous RPC client back and sets `savedRateLimitsAtom` to
  the value kept on `ctx` (only when the pin ran).
- Nothing else changes: no step's reads, wants or words.

Acceptance: `node --check scripts/cdp/scenarios-agent-header.mjs` and `npx eslint scripts/cdp/scenarios-agent-header.mjs`;
in the Final every agent-header-redesign step passes, among them Head (`model` "sonnet 4.5·118k", `width` wide), Rail
(`slot.right` over `rail.left`), States-asking, States-ship (Ship with its word), Width-1 (`full.width` wide) and Width-back
(`wb.step` 0, `seen` never rising), and step 0 passes (the quota pinned out).

### Task 2: chat-pair-worker 3 presses the counter of a band that stays
**Depends on:** none
**Files:** `scripts/cdp/scenarios-chat-pair-worker.mjs`

Cause, from the Final's detail and its `3-jump-list` shot. Step 3 wants the band on your prompt ("Judge & you (1 of 4)"),
opens its list and reads it. It scrolls the first judge reply to the middle (`scrollTo('[data-chat-relay-msg="judge"]')`,
`block: "center"`). In the Final's 950 px high window that place is near the top of the transcript: the shot shows your prompt
"Plan the pilot with the judge." in view with the transcript at its top and no band, which is right: Chat pins with
`topTurnPromptIndex` (`usePinnedPrompt(rootRef, "always")`, `chatconversation.tsx:2080`), which gives -1 while the view's top
is above the first entry, your prompt. The band from step 2's place ("1 of 4") was still leaving: its exit (`springPop`: opacity
over 0.14 s, scale on the 0.35 s spring, so about 20 frames at 60 fps) keeps one `[data-pinned-prompt]` with one counter and
the same label, so
`bandStill` saw 10 equal frames and answered true (`settled: true`, `banded` 1 band "1 of 4"). The press opened the list on the
leaving band (`opened: true`); the band unmounted and took the list with it, so 500 ms later the list was gone (`opening`
null, `list` null).

- Step 3's scroll: replace `scrollTo('[data-chat-relay-msg="judge"]')` with a scroll of the Chat's scroller to the middle of
  the gap between your prompt and the first judge reply. In the page: the layer's first two `[data-user-prompt]` elements
  (`${layerOf(w)}`), the scroller as `usePinnedPrompt` finds it (the nearest ancestor whose `overflow-y` is `auto` or `scroll`,
  `pinnedpromptbar.tsx` `scrollParent`), each element's top and bottom in the scroller's content
  (`rect.top - scroller.getBoundingClientRect().top + scroller.scrollTop`), then
  `scroller.scrollTop = (first.bottom + second.top) / 2`. Give back what was measured (both anchors and the scrollTop set) and
  put it in the step's detail as `place`. There the view's top is past your prompt's top and short of the first judge reply's,
  so the band is on your prompt at rest (index 0) whatever the window's height. The two anchors are your prompt
  (`chatconversation.tsx:894`) and the first judge reply (`chatpairrelay.tsx:214`), the list's first two entries.
- `bandStill`: count a frame only when the one band is fully shown, its card (`[data-pinned-prompt]`'s first element child,
  the `springPop` element) at computed opacity `"1"`, so a band that is leaving or arriving never reads as still. A band that
  never settles still answers false at `WAIT_MS`, and the step's "band still before the press" check fails as before.
- Nothing else in the step changes: the press, the reads, the wants and the close.

Acceptance: `node --check scripts/cdp/scenarios-chat-pair-worker.mjs` and `npx eslint scripts/cdp/scenarios-chat-pair-worker.mjs`;
in the Final chat-pair-worker step 3 passes with `settled` true, `banded.label` "Judge & you (1 of 4)", `opened` true, the
list titled "Judge & you" with 4 entries and rows `You:0, Judge:1, Judge:1, Judge:1`, and steps 1, 1b, 2, 4, 5 and 6 still pass.
