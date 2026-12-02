# Memory lint card, round 1: the phone page's projectors bundle

**Spec:** `docs/superpowers/specs/2026-12-02-memory-lint-card-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/memlintsnooze ./pkg/wshrpc/... ./claude/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs chat-memlint-card surface-smoke`

### Task 1: regenerate the committed projectors bundle
**Depends on:** none
**Files:** `pkg/remotemode/web/static/projectors.js`

The final stage's Verify failed in `pkg/remotemode/web/projectors.test.js` ("the committed bundle is current"). The
phone page's `pkg/remotemode/web/static/projectors.js` is bundled by esbuild from
`frontend/app/view/agents/remoteprojectors.ts`, which pulls in `transcriptprojection.ts`. Task 4 of the run taught
that projection to read the memory lint notice (`parseMemlintNotice` from `claude/arc-mod/hooks/memlint-core.ts`, and
the `memlint` entry), but the committed bundle was not regenerated. The file is generated: never hand-edit it. Run
`node scripts/sync-remote-web.mjs` from the repo root (the `task sync:remoteweb` command) and commit only
`pkg/remotemode/web/static/projectors.js`. If the script also rewrites another file under `pkg/remotemode/web/static`
(tokens.css, markdown.js, fonts, icon.png), that is drift unrelated to this run: restore it with
`git checkout -- <file>` and say so in the result. Do not change the phone page's own code: its `chatItems`
(`pkg/remotemode/web/static/chatmodel.js`) keeps only user, action and message entries, so a `memlint` entry is
dropped on the phone, as the cockpit's Terminal views drop it (the spec's Builder's call 11).

Acceptance: `npx vitest run pkg/remotemode/web/projectors.test.js` passes all 4 tests, and `git diff --stat` of the
commit names only `pkg/remotemode/web/static/projectors.js`.
