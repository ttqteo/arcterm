# Board model mode: fix round 1

Round 1 after the final stage failed in Verify. Task 1 is the failing step, a test on the base that a base commit left
stale. Task 2 is the end review's first follow-up: on a Nunito board, a turn's Undo leaves label shapes in place and
counts them as hand edits.

**Spec:** `docs/superpowers/specs/2026-11-30-board-model-mode-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/boarddrawer/... ./pkg/wshrpc/... ./cmd/wsh/... ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs board-model-frame boards-chat boards-split`

### Task 1: cdp-shot's test expects attach's current "no arcterm page" message
**Depends on:** none
**Model:** haiku
**Files:** `scripts/cdp-shot.test.mjs`

Commit `304ca7d20` ("attach only to a local page") changed the error `attach()` throws when `/json/list` holds no local
page (`scripts/cdp/attach.mjs:164-169`). It used to say "no page target" and now says
`no arcterm page on :<port> (only a local page counts) — is the dev app running with the debug flag? …`.
`scripts/cdp-shot.test.mjs:56` still matches `/no page target/i`, so the test fails on the base and in this run's Verify.
Change that one assertion to match the current message (`/no arcterm page/i`) and rename the test to say a port with no
local page. Don't change `attach.mjs`: its message is the right one. Keep the 4-space hand formatting, and don't run
prettier on the file.

Acceptance: `node node_modules/vitest/vitest.mjs run scripts/cdp-shot.test.mjs` passes both tests.

### Task 2: Undo does not count a Nunito refit as a hand edit
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/boards/boardundo.ts`, `frontend/app/view/boards/boardundo.test.ts`

Spec decision 3 judges a text by its words, because the open canvas measures Nunito text again after a landing
(`refitNunitoText`, `frontend/app/view/boards/boardconvert.ts:142`). That measuring has two effects `undoTurn` still reads
as hand edits (`boardundo.ts`, `editedOwn`):
- **A bound text is re-wrapped.** Its `text` changes (new line breaks) and its `originalText` stays the same. `editedOwn`
  compares both, so the label counts as edited.
- **The container grows.** `fitContainers` (`frontend/app/view/boards/boardfit.ts:30-60`) raises the container's
  `height` and bumps its `version`. `editedOwn` compares versions, so the container counts as edited.

Both effects keep the whole unit. The turn's added box and its label stay on the board after Undo, and the toast says
"kept N shapes you edited" when the person edited nothing. The person's boards are Vietnamese, so they use Nunito and
hit this.

Fix, with these rules:
- **Judge a text by `originalText` alone.** Fall back to `text` only when `originalText` is absent. A re-wrap is then not
  an edit, and a change of words still is.
- **A container that changed only by growing taller is not a hand edit.** That means the version moved, the height is
  greater than or equal to the landed height, and nothing else that a person can change differs from how the turn left
  it: position, width, angle, colours, stroke, fill, link, locked, `boundElements`. Moving, resizing (other than that
  growth) or restyling it by hand is still an edit.
  - What the snapshot needs: record only what this judgment requires, and only for elements that have a bound text
    (`boundElements` holding a text). Keep it plain JSON. The size note in spec decision 10 still holds, so don't copy
    every element whole.
  - Older snapshots that lack the new field must keep today's judgment, which is a version compare.
- **Text the person edits is still kept.** That covers a changed `originalText` and a text they deleted, and its
  container is kept with it as today.

Tests in `boardundo.test.ts`:
- A turn adds a box with a bound text, then the canvas re-wraps the text and grows the box (new `text`, same
  `originalText`, taller box, versions bumped). Undo removes both, with `kept` 0.
- The same turn, then the person moves the box. It is kept, with `kept` 1.
- The same turn, then the person changes the label's words. It is kept, with `kept` 1.
- The same turn, then the person recolours the box after the refit growth. It is kept.
- A snapshot without the new field judges by version, as before.

Acceptance: `npx vitest run frontend/app/view/boards/boardundo.test.ts` passes, and `task check:ts` is clean.
