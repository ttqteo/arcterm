# Fix round 1: the browser shim answers drag_pasteboard_paths

**Effort:** effort:38355234-6a5f-48e5-a016-5b03ca90a394
**Spec:** `docs/superpowers/specs/2026-12-15-scenario-fixtures-offline-design.md` (decisions D1–D6)
**Verify:** `node scripts/verify.mjs ./pkg/claudeaccount ./cmd/server`
**Check:** `node --check scripts/cdp/scenarios.mjs && node --check scripts/cdp/final-verify.mjs`
**Final:** `node scripts/cdp/final-verify.mjs settings-claude-account launcher sidebar-review app-bar-narrow`

### Task 1: take main's browser-shim stand-in for drag_pasteboard_paths (base failure in Verify)
**Depends on:** none
**Files:** `frontend/tauri/browsershim/core.ts`, `frontend/tauri/browsershim/browsershim.test.ts`

Round 1's Verify failed on the base, not on this run's work. Since d313860b5, `frontend/app/view/agents/droppaths.ts` invokes `drag_pasteboard_paths`, and the browser shim does not answer it. That fails `browsershim.test.ts` > "answers every Tauri command the frontend invokes". main already fixed it in bec4ba100 ("fix(browsershim): answer drag_pasteboard_paths with no paths"), which this branch does not hold.

Acceptance:
- Apply bec4ba100's change as it is: `git cherry-pick --no-commit bec4ba100`, which touches only these two files. Commit it with a message of its own that names bec4ba100, with no attribution trailer.
  - `core.ts` lists `drag_pasteboard_paths` in `BROWSER_COMMANDS`. Its `invoke` returns `[]` for it: the host's answer for a drag that holds no file, so the drop is copied.
  - `browsershim.test.ts` gains main's case "reads no drag pasteboard: a page's drop holds no paths, so it is copied".
- `git diff main -- frontend/tauri/browsershim/` is empty after the commit, so a later merge of main finds nothing to resolve.
- `npx vitest run frontend/tauri/browsershim/browsershim.test.ts` passes. "answers every Tauri command the frontend invokes" is the check that fails on the old code: round 1's Verify shows it. The new case fails on the old code with "the browser app answers no Tauri command drag_pasteboard_paths".
- No other file changes; no CHANGELOG line, since the browser app is dev-only.
