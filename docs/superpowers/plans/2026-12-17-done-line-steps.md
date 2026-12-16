# Three scenario steps that failed the done-line check on main

**Effort:** effort:9e12d56c-2528-489a-ae4c-80e8cb95261d
**Spec:** `docs/superpowers/specs/2026-12-17-done-line-steps-design.md` (causes with their proof, decisions 1–5)
**Verify:** `node scripts/verify.mjs ./skills/...`
**Check:** `node --check scripts/cdp/scenarios.mjs && node --check scripts/cdp/scenarios-chat-switch-back.mjs && node --check scripts/cdp/scenarios-rail-transcript.mjs`
**Final:** `node scripts/cdp/final-verify.mjs rail-transcript-tab chat-switch-back agent-chat chat-unread-turns chat-unread-unfocused`

Only scenario scripts change; no app code does. Each change below is one the spec proves the step needed. No existing check is
removed, loosened or renamed. Workers run no CDP (`ARC_RUN_AGENT`), so the Final is the only live check. Keep it simple (KISS,
YAGNI, DRY), and pass that on to any subagent. Never run prettier on `scripts/*.mjs`. Commit messages carry no attribution
trailer.

### Task 1: chat-switch-back's new turn is taller than the pane
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-chat-switch-back.mjs`

Goal: spec decisions 1 and 2.

Acceptance:
- `turnLines` takes the number of reply lines, 12 unless told otherwise. The turn step 3 appends (Question `TURNS + 1`) has
  40, from one named constant whose comment says why: a turn shorter than the pane leaves the view at its end, and the
  rule as far down as the pane has room. Step 5's turn and the fixture's 100 keep 12.
- `seen` also returns the scroller's `clientHeight`, as detail only.
- Step 3's conditions, its 40 px bound and its name are unchanged, and so is every other step: `git diff` shows no change
  inside any `rec(...)` condition.
- The file's header comment says the turn that ends while away is the long one.
- `node --check` passes on the file.
- Final: `chat-switch-back` steps 1–7 pass; step 3's detail has `atEnd: false` and `ruleTop` within 40 px under `bandBottom`.

### Task 2: rail-transcript-tab step 9 reads the band that stays
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-rail-transcript.mjs`

Goal: spec decision 3.

Acceptance:
- Step 9's `PROBE` also returns `standsFor`: the first number of the first band's `[data-prompt-counter]` ("32/68" is 32),
  null without one.
- Between the `covered9` wait and the 300 ms nap, a `polishWaitFor` of up to 6 s waits until `pinnedNodes === 1` and
  `standsFor === above`, read in one call of `PROBE`. Its answer is in the detail.
- The pass needs all it needs today, and also that this wait answered yes and that the probe read `pinnedNodes === 1`.
- A comment says why: a jump draws the old prompt's band beside the new one for about 0.43 s, invisible after the first part
  of it, with the padding it had.
- Step 9's name, step 10 and every other step are unchanged.
- `node --check` passes on the file.
- Final: every `rail-transcript-tab` step passes; step 9's detail has `pinnedNodes: 1`.

### Task 3: agent-chat's click on a visual waits until the visual is drawn where it is
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios.mjs`

Goal: spec decisions 4 and 5. The file has 83,801 lines: read around `acFrameRect` and `acClickFrame` (about line 47,948) and
steps 40–44 (about 50,155–50,325) and 85 (about 51,575–51,625) only.

Acceptance:
- `acClickFrame` waits, after `acFrameRect` and before the first mouse event, for 3 `requestAnimationFrame` callbacks in the
  page, for at most 5 s by a timer in the same page expression, and then clicks either way. It returns `drawn` (whether they
  came) beside `x`, `y` and `at`. Its comment says why: the visual is in another process, and a press is routed by the last
  frame drawn, so one made before the scrolled view is drawn goes to the page around it.
- Step 42: the first wait's answer is kept as `bubble42`. The detail gains it and `why`: null when neither applies, else one
  of the three sentences of decision 5. The app's gap is a named constant, 1500, whose comment names `PROMPT_GAP_MS` in
  `chatvisual.ts`.
- Step 42's conditions and name, its 3,000 ms limit, and every other step are unchanged; the retries of steps 44 and 85 stay,
  and their comments name this cause instead of guessing at one.
- `node --check` passes on the file.
- Final: every `agent-chat` step passes; step 42's detail has `click42.drawn: true`, `bubble42: true`, `why: null` and a
  `gapMs` under 1,500.
