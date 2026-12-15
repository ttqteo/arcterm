# Board: show where new shapes landed — fix round 1

The final stage of round 1 failed in Verify on one test, `pkg/remotemode/web/projectors.test.js` >
"sync:remoteweb lists every bundled module of the repo as a source":

```
- Expected: []
+ Received: [ "frontend/app/view/boards/boardmarks.ts" ]
```

Why: the phone page's `projectors.js` bundle already takes `frontend/app/view/boards/boardtalkmodel.ts` (through
`frontend/app/view/agents/chatboard.ts`), and the run's Task 6 made `boardtalkmodel.ts` import `turnMarks` from
`./boardmarks`. esbuild now lists `boardmarks.ts` among the bundle's inputs, so the `sync:remoteweb` task in
`Taskfile.yml` must list it among its `sources`, as the comment above that list says. The bundle's output did not change
(the test "the committed bundle is current" passes: `turnMarks` is not reached from the entry and is shaken out), and
`boardmarks.ts` imports only an Excalidraw type, so the "holds no UI framework" test passes too.

**Spec:** `docs/superpowers/specs/2026-12-15-board-new-shapes-marks-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/boarddrawer ./pkg/wshrpc/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs board-new-shapes boards-split`

### Task 1: sync:remoteweb lists boardmarks.ts as a source of the phone bundle
**Depends on:** none
**Files:** `Taskfile.yml`

- In `Taskfile.yml`, task `sync:remoteweb`, `sources:` list, add the line
  `            - frontend/app/view/boards/boardmarks.ts` between `frontend/app/view/boards/boardforwardmarker.ts` and
  `frontend/app/view/boards/boardtalkmodel.ts` (the list is in path order). Same indentation as its neighbours.
- Change nothing else: do not regenerate `pkg/remotemode/web/static/projectors.js` (it is current) and do not move
  `turnMarks` out of `boardmarks.ts` (the spec and Task 3 put it there, and the bundle's output is unchanged).

**Acceptance:**
- `node node_modules/vitest/vitest.mjs run pkg/remotemode/web/projectors.test.js` passes all eight tests, including
  "sync:remoteweb lists every bundled module of the repo as a source" and "the committed bundle is current".
- `git diff` shows one added line in `Taskfile.yml` and nothing else.
