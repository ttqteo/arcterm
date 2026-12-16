# Calmer work lines in Chat: fix round 2

**Spec:** `docs/superpowers/specs/2026-12-16-chat-calm-work-design.md`
**Verify:** `node scripts/verify.mjs ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs chat-calm-work agent-chat chat-steps chat-redesign chat-canvas-peek chat-read-picture chat-web-results chat-sections chat-quote-source chat-pair-worker chat-judge-reply pair-header rail-ask-side-chat save-later study-chat-add chat-unread-turns chat-unread-unfocused chat-switch-back chat-scroll-keep chat-council chat-judge study-chat rail-transcript-tab`

Goal: the Final runs to its end, under the engine's 30-minute `FinalTimeout`, and passes. Round 2's Final ran out of time
(30 m) before it wrote any step results, so no step was reported as failing.

Its log shows why. The first 13 scenarios ran in their usual time: 6–60 s each, 134 s for rail-transcript-tab and 145 s
for agent-chat. From save-later on, each scenario took 123–167 s: save-later, chat-sections, chat-canvas-peek,
chat-redesign, chat-quote-source, chat-council, study-chat and study-chat-add. Agent 97dc9c89 looked at this Final's app
while it ran (CDP :9250, vite :5195, build slot 1):
- At about 13:10 the app drew about one frame a second. A screenshot did not answer in 15 s.
- The cause is the app's window being covered by the person's arcterm, or minimized. Windows then tells WebView2 not to
  draw, so `Page.captureScreenshot` waits for a frame until `scripts/cdp/attach.mjs`'s 120 s limit.
- A screenshot that times out fails its scenario: the shot runs inside the scenario's `try`.

So the failure came from the window, not from the Chat code. With the window drawing, the 24 scenarios take about 20
minutes. Round 1 ran the same line in about 21 minutes, start included.

The Final line keeps all 24 scenarios, more than the 8 that `docs/reference/dev-workflow.md` on main now allows:
- Round 2's Chat changes (fold motion, fold state, the reply's row reads) touch every view these scenarios read.
- None of round 2's fixes has run in the app yet.
- The land needs every step to pass.

Agent 97dc9c89 agreed with this.

### Task 1: The Final app keeps drawing while covered or minimized
**Depends on:** none
**Files:** `scripts/cdp/final-verify.mjs`, `scripts/cdp/final-verify.test.mjs`, `src-tauri/src/pagevisible.rs`

Agent 97dc9c89 has written this fix and committed it as `0da3e298d` ("fix(cdp): a Final app keeps drawing while its
window is covered or minimized, so its screenshots stop timing out"). The commit is on branch `fix/final-keeps-drawing`, in
the worktree `D:/work/arcterm/.worktrees/final-keeps-drawing`, and touches only these three files.
- Bring it into this run as the same change, so the land merges it cleanly with the copy that reaches main.
- Take it with `git cherry-pick 0da3e298d`. The lead checked that its diff applies cleanly to this run's tree.
- If the cherry-pick conflicts, stop and say so in the report. Do not write a version of your own.
- Keep the commit's subject, and add this run's trailers.

What the change does (check the diff against this):
- `final-verify.mjs` gains `finalWebviewArgs(port)`. The Final app's `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` then carry:
  - `--remote-debugging-port`;
  - wry's default `--disable-features` list, plus `CalculateNativeWinOcclusion`;
  - `--disable-backgrounding-occluded-windows`.
- `final-verify.mjs` also sets `ARC_KEEP_PAGE_SHOWN=1` for the dev app.
- `pagevisible.rs`: with `ARC_KEEP_PAGE_SHOWN` set (not empty, not "0"), `follow_window` leaves the page shown and logs
  one line saying so. A plain app still hides its page when the window is minimized.
- Tests:
  - `final-verify.test.mjs` asserts the flags and the env.
  - `pagevisible.rs` gains `a_final_stage_keeps_the_page_shown`.

Leave the other agent's worktree and branch untouched: read them only.

Acceptance:
- `npx vitest run scripts/cdp/final-verify.test.mjs` passes.
- `cargo test --manifest-path src-tauri/Cargo.toml pagevisible` passes.
- `task check:ts` is clean.
- Shown by the Final itself. Its log has a timing line for every scenario on the Final line. No screenshot fails on
  `CDP Page.captureScreenshot timed out`, even if the app's window is covered or minimized. The dev app's log
  (`ARC_FINAL_OUT/dev-app.log`) holds the line "page stays shown when its window is minimized".
