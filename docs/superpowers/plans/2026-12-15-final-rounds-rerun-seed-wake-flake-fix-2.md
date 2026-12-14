# Final rounds, the final-rerun seed race, and the wake settle flake: final-stage fix, round 2

**Verify:** `node scripts/verify.mjs ./pkg/orchestrate ./pkg/jarvis ./pkg/wshrpc/... ./cmd/wsh/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs final-rerun`

The final stage's Verify failed on one vitest test that the run never touched:
`frontend/tauri/browsershim/browsershim.test.ts` > "answers every Tauri command the frontend invokes" fails with
"core.ts answers no drag_pasteboard_paths". It fails on the base too: `d313860b5` (feat(drop), on main and merged into
the base 35a72dfae) made `frontend/app/view/agents/droppaths.ts:112` invoke `drag_pasteboard_paths` and did not add it
to the browser shim. Every Go package of the Verify passed, and the other 25461 vitest tests passed.

### Task 1: the browser shim answers drag_pasteboard_paths with no paths
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/tauri/browsershim/core.ts`, `frontend/tauri/browsershim/browsershim.test.ts`

`frontend/tauri/browsershim/core.ts` is the stand-in for `@tauri-apps/api/core` in the browser app the CDP scenarios
drive. It must answer every command the frontend invokes (`BROWSER_COMMANDS`, pinned by the failing test).

Add `drag_pasteboard_paths` to `BROWSER_COMMANDS` and give it its own `case` in `invoke` that returns `[]`, with a
one-line comment in the file's style: a page has no drag pasteboard, so it gets the host's answer for a drag that
holds no file. Why `[]` and not a throw: the host itself returns an empty list off macOS and for a drag with no file
(`src-tauri/src/droppaths.rs:43-47`). `dragPathsFor([], names)` returns null (`droppaths.ts:88-90`), so the drop is
copied, which is what `droppaths.ts`'s header says the dev browser does. A throw would reach the same null, but only
through `pasteboardPaths`'s `console.warn` on every drop. `sidecar_pids` and `file_window_pids` already answer `[]` in
the same way. Do not touch `droppaths.ts` or the Rust side.

In `browsershim.test.ts`'s `describe("core stand-in")`, add one test: `invoke("drag_pasteboard_paths")` resolves to
`[]`. Name it in the file's style, for example "reads no drag pasteboard: a page's drop holds no paths, so it is
copied".

Acceptance:
- `npx vitest run frontend/tauri/browsershim/browsershim.test.ts` passes, every test in the file.
- Show that the coverage test still guards the rule: with `drag_pasteboard_paths` taken out of `BROWSER_COMMANDS`
  again (a temporary edit, reverted), "answers every Tauri command the frontend invokes" fails naming it. Say in your
  report that you did this and what it printed.
- `npx eslint frontend/tauri/browsershim/core.ts frontend/tauri/browsershim/browsershim.test.ts` and
  `npx prettier --check` on the same two files are clean.
- No CHANGELOG line and no hand-check: nothing a user of the app would notice changes, and there is no motion.
