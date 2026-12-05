# Phone chat steps: fix round

**Effort:** effort:e6cc6bed-4af4-40ca-897f-3fcddc3e8ba2
**Spec:** `docs/superpowers/specs/2026-12-04-phone-chat-desk-steps-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/remotemode/... ./cmd/remotepreview/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs remote-chat-steps remote-phone-stream remote-phone remote-phone-new remote-hand`

One open issue from the run's tasks, in the phone code the run built. Phone JS tests run with
`npx vitest run pkg/remotemode/web/<file>` (node, no DOM).

### Task 1: A finished call with no result is settled, not pending
**Depends on:** none
**Chunk:** Phone chat draws the desk's Chat steps (bundle chatsteps/chatstepsummary into projectors.js)
**Files:** `pkg/remotemode/web/static/chatstepsmodel.js`, `pkg/remotemode/web/static/chatsteps.js`, `pkg/remotemode/web/static/phone.css`, `pkg/remotemode/web/chatstepsmodel.test.js`, `scripts/cdp/scenarios-remote.mjs`, `scripts/sync-remote-web.mjs`
The defect: `markOf` (`pkg/remotemode/web/static/chatstepsmodel.js:251`) gives `"pending"` to every call whose
`outcome` is null, live or not, so the rows of a finished, idle chat draw the pending `·`. A pi `read` or `grep` that
succeeded has no `outcome` (`frontend/app/view/agents/pitranscriptprojection.ts:258-260` sets one only for bash and
failures; `pitranscriptprojection.test.ts:200`), so `remote-phone` step 8's vault-sync chat draws `·` on its Searched
and Read rows after their results arrived (`vault-sync.jsonl` lines 4 and 6). The desk's rule
(`frontend/app/view/agents/chatstepsview.tsx:345`, `:465`): a call that is not running in a stretch that is not live
and has no outcome is *settled*, neither running nor passed.
- `markOf` takes the stretch's `live` (`rowView` already has it): `"fail"` when any call failed or was blocked;
  `"ok"` when every call is ok; `"pending"` only while the stretch is live; otherwise `"settled"`. The live row and the
  permission left-out row keep `"pending"`, as `remote-phone` step 9 asserts (`scenarios-remote.mjs:1176`).
- `chatsteps.js` draws a settled row with an empty mark (`MARKS`, `chatsteps.js:12`) that keeps the mark column's
  width, so the rows' text stays aligned; `phone.css` needs a rule only if the empty mark collapses.
- Grep every reader of `mark` / `data-mark` (chat.js, chatsteps.js, the scenarios) before changing the value set.
- Tests in `chatstepsmodel.test.js`: a pi transcript's finished read and grep rows are `"settled"`; a claude call cut
  off by an interrupt in a finished turn is `"settled"`; a live stretch's unanswered call stays `"pending"`; a fold mixing
  ok and no-outcome calls in a finished stretch is `"settled"`; any failure is still `"fail"`. Watch them fail first.
- `remote-phone` step 8 (`scenarios-remote.mjs:1139`, where it reads the vault-sync rows) also asserts the marks of all
  four rows: `["settled", "settled", "ok", "ok"]`, and its step text says so.
- `scripts/sync-remote-web.mjs`'s header comment (line 6) says `projectors.js` is "the cockpit's claude and pi
  transcript projectors"; it now also carries the desk's Chat model (`chatItemsFor`) and step helpers. Say so in one
  line. Nothing else in the script changes.
- Acceptance: `npx vitest run pkg/remotemode/web/chatstepsmodel.test.js pkg/remotemode/web/projectors.test.js`; Check
  passes; `node --check scripts/cdp/scenarios-remote.mjs`.
