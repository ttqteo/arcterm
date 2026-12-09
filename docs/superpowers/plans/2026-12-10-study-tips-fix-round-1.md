# Study tips: fix round 1

**Spec:** `docs/superpowers/specs/2026-12-09-study-tips-design.md` — its "Builder decisions" section is binding (D1…D22).
**Verify:** `node scripts/verify.mjs ./pkg/study/... ./pkg/wshrpc/... ./pkg/wconfig/... ./cmd/server/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs study-surface-overview study-surface-words study-surface-tips study-rail study-chat study-toggle`

The Final on the merged result (round 1, out
`C:/Users/user/AppData/Local/dev.arc.app/data/final-shots/3f8eec5d-93a8-4e8f-b1e0-fe2c3d3dc84b/1/shots.json`) passed
51 of 55 steps. These tasks fix the four failing steps, plus one small defect a review left for later.

Rules for every task:

- An agent an Arc run started runs no CDP: fix the scenario or the code by reading them against the step's recorded
  detail in `shots.json` above; the Final reruns the step.
- A scenario fix corrects how the step reads the page, never what it expects the person to see: an expectation that
  the spec or the plan sets (a label, a call, a focus) stays as it is.
- Never prettier on `scripts/*.mjs` (hand-formatted 4-space files). Lint/format only touched paths.
- Go tests on Windows: prefix with `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"`.

### Task 1: study-toggle reads the chip's tip while the pointer is on it
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-study-toggle.mjs`

Steps 5 and 6 fail only on the tip: the recorded detail has `title: ""` while the text, state, level and calls all
match. The step has just clicked the chip, so the pointer rests on it, and `TitleTipHost`
(`frontend/app/element/titletiphost.tsx`, `STASH = "data-arc-title"`) has moved the `title` into `data-arc-title` while
its tip shows. The chip's `title={view.title}` (`studytogglechip.tsx`) is right.

Decision: the reader takes the tip from `title`, or from `data-arc-title` when `title` is absent, the way
`scenarios-pair-tree.mjs` (`readActions`, around line 664) already does, with a comment saying why. Step 5 still requires
the tip to name 18:00, and step 6 still requires "turns back on" and 09:00. The chip and `studytoggle.ts` are not touched.

Acceptance: `node --check scripts/cdp/scenarios-study-toggle.mjs`; the reader's expression compiles; steps 1–7 keep
their expectations; the Final's `study-toggle` passes 7/7.

### Task 2: study-rail reads the English hours row as it is drawn
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-study-rail.mjs`

Step 14 fails only on the row's text. Every editor field, call and state in the detail matches, but the row reads
`English hours:Mon–Fri 9:00–18:00·Change`, where the step expects `English hours: Mon–Fri 9:00–18:00 · Change`. The row
(`studytodayview.tsx`, `[data-study-hours]`) is a flex line whose spans are spaced by `gap-x-[6px]`, with no space text
nodes, so `textContent` runs them together. On screen they are spaced.

Decision: `HOURS_READ` builds `row` from the row's child elements, each flattened, joined with one space (the same
words a person sees). The three expected row strings stay as written. `studytodayview.tsx` is not touched.

Acceptance: `node --check scripts/cdp/scenarios-study-rail.mjs`; `HOURS_READ` compiles; the Final's `study-rail`
passes 17/17.

### Task 3: study-surface-words step 3 (use it) passes, and says which part failed
**Depends on:** none
**Model:** opus
**Files:** `scripts/cdp/scenarios-study-surface.mjs`, `frontend/app/view/study/studywordsview.tsx`, `frontend/app/view/study/studyuseit.ts`, `frontend/app/view/study/studyuseit.test.ts`, `frontend/app/view/study/studywords.ts`, `frontend/app/view/study/studywords.test.ts`

Step `3. use it` of `study-surface-words` failed. Every value its recorded detail prints matches the assertion,
including all the fields of `easy`, `focused`, `errored`, `answered`, `chip`, `round1`, `second.input` and
`left.input`, plus `tabAfterEsc`, `answered2`, `after` and both call lists. So the failing condition is one the
detail does not print. These are `own`, `top.card.answer`, `next.useit == null`, `next.card.answer`,
`second.card.word`, `left.useit.state` and `after.useit == null`. The suspects are the three that read a card right
after it moves on (`next.useit`, `after.useit`, `next.card.answer`): the old card's use-it box may still be in the DOM,
or the box may stay on the new card.

Decisions:
- The step's detail prints every field its assertion reads (`own`, `top.card`, `next.useit`, `next.card.answer`,
  `second.card`, `left.useit.state`, `after.useit`), so a later failure names itself.
- Find the failing condition by reading `studywordsview.tsx`, `studyuseit.ts` and the queue (`reviewQueue` with
  `holding`) against the step's keys. Fix it where it is wrong. If the app is wrong (D12: after Space or Enter on Next
  card, the next card comes face down with no use-it box), fix the app and pin the behavior in the `.test.ts` beside the
  pure logic. If only the reader is wrong (it reads an element that is leaving, or waits too little), make the step
  wait for the end state the assertion names. Do not drop or loosen an expectation.
- The completion report says which condition failed and why, or, if no condition can be proven from the code, which
  ones are left as candidates. In that case the widened detail decides it on the Final's rerun.

Acceptance: `npx vitest run frontend/app/view/study/studyuseit.test.ts frontend/app/view/study/studywords.test.ts`
passes; `node --check scripts/cdp/scenarios-study-surface.mjs`; the step's expectations are unchanged; the Final's
`study-surface-words` passes every step.

### Task 4: a word repeated in one add counts as seen once
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/study/words.go`, `pkg/study/words_test.go`

The review of the earlier Task 5 found this. `Vault.addWords` (`words.go`, `recs[i].Seen++` around line 143) bumps `Seen`
once for each occurrence. A word the notebook already has, sent twice in one call, therefore gains 2, while the
comment above it and the task report say a repeat in one call counts once. Decision: a word counts as seen at most
once per call, whether it is new in that call or already in the notebook.

Acceptance: a new test in `words_test.go` (name starting `TestWords`) adds a notebook word twice in one call and checks
`Seen` went up by one; `go test ./pkg/study -run 'TestWords'` passes.
