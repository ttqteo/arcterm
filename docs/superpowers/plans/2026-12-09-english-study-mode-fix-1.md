# English study mode: final-stage fix, round 1

**Spec:** `docs/superpowers/specs/2026-12-09-english-study-mode-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/study/... ./pkg/wshrpc/... ./pkg/wps/... ./pkg/tsgen/... ./pkg/wconfig/... ./cmd/wsh/... ./skills/... ./claude/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs study-toggle study-chat study-rail study-surface-overview study-surface-words`

The round-1 Final passed 30 of 34 steps. The four that failed are scenario defects, not view defects: the views draw
what the steps ask for (checked against the final's shots and detail in
`C:/Users/user/AppData/Local/dev.arc.app/data/final-shots/f2a886c5-ef07-49be-bab7-dfc202988af7/1/`). No product
code changes in this round unless the rerun proves a view wrong.

### Task 1: the study scenarios press what is on screen and read block text with its spaces

**Depends on:** none
**Files:** `scripts/cdp/scenarios-study-chat.mjs`, `scripts/cdp/scenarios-study-surface.mjs`

These are hand-formatted 4-space `.mjs` files: never run prettier on them.

1. `study-chat` steps "7. vi open" and "10. short open" fail with `clicked: true`, both folds still
   `aria-expanded="false"` and no `StudyCount` call. In the step-7 shot the reply "The Windows build fails because
   zig…" and its summary row are scrolled above the top of the conversation, under the sticky question bar
   ("what happen if we keep the old cache…", `4/7`). The scenario's `click(h, expr)` (around line 177) measures the
   element's centre with `getBoundingClientRect` and sends a mouse press there without bringing it into view, so the
   press lands on the sticky bar. The selector also takes the first `[data-chat-study-summary]` in the layer, not the
   summary under the reply the step then reads.
   - In `click`, scroll the element into view (`el.scrollIntoView({ block: "center" })`) before the steady-box
     measuring loop, and treat a centre that is not the element or inside it (`document.elementFromPoint(x, y)`) as
     not clickable, so a covered target fails as `clicked: false` instead of a silent miss.
   - Steps 7 and 10 select the fold inside the summary row that follows the reply holding the step's needle, using
     the same row lookup `readExpr` uses (rows `[data-chat-conversation] > [data-chat-item]`, the row whose text holds
     the needle, its `nextElementSibling` when it has `data-chat-study-summary`). Factor that lookup into one helper
     both use, rather than a second copy.
2. `study-surface-overview` step "5. empty" and `study-surface-words` step "3. done" fail only on text joining.
   `FLAT` (line 181) reads `textContent`, which runs a block title into its body with no space: the shots' detail
   reads `"Nothing to show yetTurn on English only in any chat. …"` and `"No cards leftThe next one is in 3 days."`,
   while the assertions expect `"Nothing to show yet Turn on English only in any chat."` and
   `"No cards left The next one is "`. Every other value in both details matches its assertion (header, button,
   the `StudySet{englishonly: true}` call, the on text; `0 left`, 11 rows, no calls, the same text after Space and a
   digit), so the fix is the read, not the views (`studyoverview.tsx` `EmptyOverview`, `studywordsview.tsx` done
   box).
   - Read those two elements as their block children joined with one space (a `flatBlocks` helper beside `FLAT`:
     the element's children each through `FLAT`, empty ones dropped, joined with `" "`), and keep `FLAT` for every
     other read, so the steps that pass now are untouched (for example the Words tab's `"Words6 due"`, which other
     steps assert).
   - Leave the assertions' expected strings as they are.

Acceptance: `node --check scripts/cdp/scenarios-study-chat.mjs` and
`node --check scripts/cdp/scenarios-study-surface.mjs` pass. No other step's expected value changes. The
Final reruns all five scenarios: `study-chat` steps 7 and 10, `study-surface-overview` step 5 and
`study-surface-words` step 3 must pass with the other 30 steps still passing.
