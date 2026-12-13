# Verify's frontend typecheck: give tsc the heap check:ts gives it

**Effort:** effort:0ab0fe28-b25a-4769-8c62-c1963dc1aabc
**Verify:** `node scripts/verify.mjs ./pkg/agentsessions`

### Task 1: Run verify.mjs's tsc with a 4 GB heap, as `task check:ts` does
**Depends on:** none
**Files:** `scripts/verify.mjs`

The final stage of this run failed in Verify, not in the run's change: `node scripts/verify.mjs ./pkg/agentsessions`
passed its Go tests, then ran the whole-frontend typecheck as `node --stack-size=4000 node_modules/typescript/lib/tsc.js
--noEmit` (the `TSC` constant, `scripts/verify.mjs:509`), and tsc died at V8's default heap limit ("FATAL ERROR:
Reached heap limit Allocation failed - JavaScript heap out of memory", ~2,030 MB after 90 s). On this 8 GB Mac node's
default heap limit is 2,096 MB (`node -e 'console.log(require("v8").getHeapStatistics().heap_size_limit/1048576)'`).
`task check:ts` (`Taskfile.yml:555-556`) already runs the same tsc with `--max-old-space-size=4096` for exactly this
reason; `verify.mjs` never got the flag.

1. In `scripts/verify.mjs`, add `--max-old-space-size=4096` to the `TSC` argument list, before `--stack-size=4000`,
   so the command matches `Taskfile.yml`'s `check:ts` line. Add a one-line comment above `TSC` saying why (the
   default V8 heap is too small for this repo on an 8 GB Mac), in the file's comment style. Change nothing else.
2. Show it works on this tree: run `node --max-old-space-size=4096 --stack-size=4000
   node_modules/typescript/lib/tsc.js --noEmit` (about 2 minutes; give it a 10-minute timeout) and confirm it exits 0
   with no errors. Then run `npx vitest run scripts/verify.test.mjs` and confirm it passes.
3. Lint only the touched file with `npx eslint scripts/verify.mjs`. Do not run prettier on it (`scripts/*.mjs` are
   hand-formatted 4-space files).

Acceptance: `TSC` in `scripts/verify.mjs` carries `--max-old-space-size=4096`; the tsc command above exits 0 on this
tree; `scripts/verify.test.mjs` passes; `git diff` touches only `scripts/verify.mjs`.
