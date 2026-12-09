# Board model mode follow-ups: Final fix, round 1

**Effort:** effort:d59a11ce-a680-43a5-a536-c11ba3921e97
**Spec:** `docs/superpowers/specs/2026-12-09-board-model-mode-follow-ups-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/boarddrawer/... ./pkg/wshrpc/... ./cmd/wsh/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs boards-chat board-model-frame`

Final round 1 passed 27 of 28 steps. The one failure is `board-model-frame` step 5 ("an Undo pressed while a turn waits
is refused"). Its detail: `{"toasted":true,"begins":1,"dones":0,"held":false,"rev":["rev-8","rev-8"],"toasts":["Undid the
turn…","Undid the turn…","Couldn't undo the turn…a turn is drawing on this board: undo once its drawing has landed"]}`.
The refusal itself is right: the refusal toast, one begin, no done, no hold, the file unchanged. The only failing check
is `!all.some((t) => t.includes("Undid the turn"))`. The two "Undid the turn" toasts are the ones steps 3 and 4 raised.
The step clears `toastsAtom` and presses Undo at once, but `NotificationToasts` (`frontend/app/cockpit/notificationtoasts.tsx`)
keeps a cleared toast in the DOM under `AnimatePresence` while its slot plays its `springReveal` exit, and `until`
returns as soon as the refusal toast shows, inside that exit. The step reads toasts that are leaving, not ones this
Undo raised. No product change: the undo did not run (no done, no file change, and `undoBoardTurn` toasts "Undid the
turn" only after a done).

### Task 1: board-model-frame step 5 waits for the cleared toasts to leave before it presses Undo
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-boards-model.mjs`, `docs/hand-checks.md`

In step 5 of `scripts/cdp/scenarios-boards-model.mjs` (~L410-446), after the `globalStore.set(N.toastsAtom, [])` call and
before `undoBoardTurn`, wait with the step's own `until` (default `WAIT_MS`, no longer timeout) until `toasts()` reads an
empty list, and keep that result as `cleared`. Add `cleared` to the step's pass condition and to its detail, so a stack
that never empties fails the step by name instead of being read as this Undo's toast. Keep every other check of the
step as it is, including `!all.some((t) => t.includes("Undid the turn"))`: once the stack is empty first, any "Undid the
turn" toast in it can only come from this Undo, which is the bug the check exists to catch. Do not change the
`[data-notification-toast]` selector or the toast component.

Also add one `- [ ]` line to `docs/hand-checks.md` (in the arcterm format the file uses, "(arcterm) …", at the top of
today's section) for the motion Final cannot watch: when a later agent turn draws on a board, the older Chat card's
Undo leaves on its `microFade` exit, with no jump of the card's row.

Acceptance:
- `node --check scripts/cdp/scenarios-boards-model.mjs` passes.
- Final: `board-model-frame` step "5. an Undo pressed while a turn waits is refused: the toast says why, no
  BoardUndoDoneCommand, the file unchanged" passes, with `cleared: true` in its detail. A run agent runs no CDP: Final
  is the live pass.
