# Board model mode: assemble one model in one frame

Fast track (4 tasks). Task 1 lands the wire (types, generated bindings, undo storage, `--model`); Task 2 (Go drawer)
and Task 3 (frontend scene logic) then run side by side; Task 4 wires the UI and the scenario. Every design call is in
the spec's "Decisions made while planning" section; a task names the decisions it carries out.

**Spec:** `docs/superpowers/specs/2026-11-30-board-model-mode-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/boarddrawer/... ./pkg/wshrpc/... ./cmd/wsh/... ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs board-model-frame boards-chat boards-split`

### Task 1: The wire: model flag, undo snapshot storage, `wsh board draw --model`
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/wshrpc/wshrpctypes_board.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`, `pkg/wshrpc/wshserver/wshserver_board.go`, `pkg/wshrpc/wshserver/wshserver_board_test.go`, `pkg/wshrpc/wshserver/wshserver_boarddrawer.go`, `pkg/wshrpc/wshserver/wshserver_boarddrawer_test.go`, `pkg/boarddrawer/drawer.go`, `pkg/boarddrawer/drawer_test.go`, `cmd/wsh/cmd/wshcmd-board.go`, `cmd/wsh/cmd/wshcmd-board_test.go`

Spec decisions 1 and 4. Interface other tasks rely on (names exact; json tags lowercase like their neighbours):
- `CommandBoardAgentDrawData.Model bool` (`model`), `BoardTurn.Model bool` (`model`), `BoardTurn.UndoneTs int64` (`undonets`),
  `BoardAnswer.Model bool` (`model`: mark the frame this answer lands in as the model frame),
  `CommandBoardAnswerAckData.Undo string` (`undo`: the landing's undo snapshot, JSON text opaque to Go),
  `type BoardUndo struct { TurnId string \`json:"turnid"\`; Data string \`json:"data"\` }`, `BoardTalk.Undo *BoardUndo` (`undo,omitempty`),
  and `BoardUndoDoneCommand(ctx, CommandBoardTurnData) error` on `BoardCommands`. Run `task generate`; never hand-edit the generated files.
- `Drawer.Answered(b, turnId, shapeIds, undo string)`: the same talk write that marks the turn answered sets
  `talk.Undo = {turnId, undo}`, or clears it when `undo` is "" (the latest drawn turn is the only undoable one).
- `BoardUndoDoneCommand`: when `talk.Undo.TurnId` is the named turn, clears `talk.Undo`, sets that turn's `UndoneTs`, and
  publishes the turn; a turn that is not the snapshot's is refused with an error saying only the latest drawn turn can be undone.
- `BoardAgentDrawCommand` puts `data.Model` on the request turn, and `Drawer.Ask` (`drawer.go:144-150`, which copies the
  turn's fields one by one) copies `Model: in.Model` into the stored turn; its doc comment lists Model. `wsh board draw --model` sets it; `boardDrawLong` documents it
  (makes this request's drawing the model frame on a board with none; later requests assemble into it without naming it).
- Leave `BoardAnswer.Model` unset in `deliver`: Task 2 sets it.

Acceptance (focused tests): `go test ./pkg/wshrpc/wshserver -run 'TestBoardAnswerAck|TestBoardUndoDone|TestBoardAgentDraw'`
(an ack with undo stores it on the talk; a later drawn turn's ack replaces it; UndoDone clears it and stamps UndoneTs; UndoDone
of another turn is refused; `--model`'s flag reaches the request turn's `Model`), `go test ./pkg/boarddrawer -run 'TestAnswered'`,
`go test ./cmd/wsh/cmd -run 'TestBoardDraw'` (`--model` parsed into the RPC data). Every existing `Answered(` call compiles with the new argument.

### Task 2: The drawer: model frame in the scene, prompt, caps and locked shapes
**Depends on:** Task 1
**Model:** sonnet
**Files:** `pkg/boarddrawer/scene.go`, `pkg/boarddrawer/scene_test.go`, `pkg/boarddrawer/answer.go`, `pkg/boarddrawer/answer_test.go`, `pkg/boarddrawer/prompt.go`, `pkg/boarddrawer/prompt_test.go`, `pkg/boarddrawer/drawer-prompt.md`, `pkg/boarddrawer/drawer.go`, `pkg/boarddrawer/drawer_test.go`, `skills/cockpit/SKILL.md`

Spec sections 2, 3, 4 (locked guard), 6; decisions 4, 5, 6, 7.
- `SceneSummary`: `Scene.Model string` (the frame with `customData.main == true`, first in element order) and
  `Scene.Locked map[string]bool` (elements with `locked: true`); the frame's line carries `"model":true`, a locked shape's `"locked":true`.
- Caps: delete `MaxDrawingAdds` and its check. With `scene.Model != ""` no cap applies (`MaxShapes`, `MaxLabelWords`, the move cap);
  an ordinary board keeps 200 and 12.
- Locked: ParseAnswer refuses (with a reason the fix prompt can act on) an update or remove of a locked id, and a drawing delete
  whose drawing holds a locked shape. Adds beside it and moving a drawing whole are fine.
- Default drawing: in `drawer.answer`, a person's ask whose `DrawingId` is not a live frame uses `scene.Model` when set
  (prompt and `checkAnswer` both see it). On an agent's request, ParseAnswer with `pick` takes `scene.Model` when an edit's
  `drawing` key is empty and the board has a model frame.
- `deliver` (or `answer`) sets `BoardAnswer.Model` when the turn's `Model` is true and the scene has no model frame.
- Prompt: `turnPrompt` names the model frame when there is one (title and id), says every turn assembles into it as an edit and a
  separate drawing is only for a line that asks for one, and on a model board the request line says the same instead of
  `requestDrawingLine`. `drawer-prompt.md`: the "Keep every drawing short…" paragraph and the "At most 40… 12 words" bullet apply to
  ordinary boards only; a model board gets the assembly rule (place new parts to fit the model, connect them to what is there, move
  or rearrange existing shapes with `update` x/y when needed, no cap), and a locked shape is never updated or removed. Keep the
  model-board text out of ordinary boards' prompts (put it in `turnPrompt` where it depends on the board).
- `skills/cockpit/SKILL.md`: a short paragraph: when the person wants one model assembled (a system, an architecture, a thesis
  method), pass `--model` on the first request; later requests on that board assemble into the model without naming it.

Acceptance: `go test ./pkg/boarddrawer -run 'TestParseAnswer|TestSceneSummary|TestPrompt|TestAnswer' (new tests named to match these prefixes)` covering:
no cap on a model board (300 adds, a 20-word label pass), 41+ adds pass on an ordinary board, 201 entries and a 13-word label
still refused there, a locked shape's update/remove/drawing delete refused, `main` and `locked` read and shown, the model frame
named and the assembly rule present only on a model board, an ask with no drawing in view edits the model frame, a request edit
with no `drawing` key lands in the model frame, `BoardAnswer.Model` set only when the board has no model frame.

### Task 3: Scene logic: model mark, neighbours pushed aside, turn undo
**Depends on:** Task 1 (uses the generated `BoardAnswer.model` and `BoardTalk.undo` types)
**Model:** sonnet
**Files:** `frontend/app/view/boards/boardundo.ts`, `frontend/app/view/boards/boardundo.test.ts`, `frontend/app/view/boards/boardmodel.ts`, `frontend/app/view/boards/boardmodel.test.ts`, `frontend/app/view/boards/boarddrawings.ts`, `frontend/app/view/boards/boarddrawings.test.ts`, `frontend/app/view/boards/boardconvert.ts`

Pure modules only (no React, no RPC). Spec sections 2, 4 (undo), 5; decisions 2, 3, 4, 8.
- `boarddrawings.ts`: `isModelFrame(el)` (`customData.main === true`), `Drawing.main?: boolean` from `drawingsOf` (optional, so
  the `Drawing` literals other tests build, e.g. `boardcommands.test.ts:30`, still typecheck; `drawingsOf` always sets it), and
  `markModelFrame(elements, drawingId | null, now): ExcalidrawElement[]` which sets `main` on that frame (keeping `arcDrawing`) and
  removes it from every other frame, each changed frame bumped; `null` clears every mark.
- `boardundo.ts`: `export interface TurnUndo` (added ids with landed versions; before-copies of changed or deleted elements with their
  landed version and deleted flag), `turnUndo(before, after): TurnUndo` (the diff), and
  `undoTurn(elements, undo, now): { elements: ExcalidrawElement[]; kept: number }`: adds deleted, changes restored, removes brought
  back, each restored element's version above the current one with a new `versionNonce`; an element edited or deleted by hand since
  (decision 3) is left and counted in `kept`. It works on a scene read from a file (removed elements absent) and on the open canvas
  (removed elements present as deleted).
- `boardmodel.ts` `applyAnswer`: after an edit lands, push overlapping drawings right (decision 8, reuse `moveDrawings`'s whole-drawing
  move, gap 120); with `answer.model`, `markModelFrame` the landed frame; return `AnswerResult.undo: TurnUndo` = `turnUndo(scene.elements,
  final elements)`. A move-only answer returns one too. `boardconvert.ts` `landAnswer` passes `undo` through.

Acceptance: `npx vitest run frontend/app/view/boards/boardundo.test.ts frontend/app/view/boards/boardmodel.test.ts frontend/app/view/boards/boarddrawings.test.ts`
covering: marking one frame unmarks the other (one per board); an answer with `model` marks its new frame and an edit's frame; an edit
whose frame grows over the next drawing moves that drawing (and one it then overlaps) to 120 past it, whole; undo of a turn with adds,
updates and removes on a scene read from a file restores the before scene; undo on a canvas-style scene (deleted kept) does the same;
a shape edited by hand after landing is kept and counted; a re-measured text with the same words is not counted as kept; a move answer
and a drawing delete undo whole.

### Task 4: UI: Model frame toggle, Undo on History and the Chat card, scenario
**Depends on:** Task 3 (uses `TurnUndo`, `undoTurn`, `markModelFrame`, `Drawing.main` and `AnswerResult.undo` it adds)
**Model:** sonnet
**Files:** `frontend/app/view/boards/boardstore.ts`, `frontend/app/view/boards/boardstore.test.ts`, `frontend/app/view/boards/boardapplier.ts`, `frontend/app/view/boards/boardapplier.test.ts`, `frontend/app/view/boards/boardcanvas.tsx`, `frontend/app/view/boards/boardcommands.ts`, `frontend/app/view/boards/boardcommands.test.ts`, `frontend/app/view/boards/boardstrip.tsx`, `frontend/app/view/boards/boardhistory.tsx`, `frontend/app/view/boards/boardtalkmodel.ts`, `frontend/app/view/boards/boardtalkmodel.test.ts`, `frontend/app/view/agents/chatboard.ts`, `frontend/app/view/agents/chatboard.test.ts`, `frontend/app/view/agents/chatboardcard.tsx`, `scripts/cdp/boards-fixtures.mjs`, `scripts/cdp/scenarios-boards-model.mjs`, `scripts/cdp/scenarios-boards-chat.mjs`, `scripts/cdp/scenarios.mjs`, `CHANGELOG.md`, `docs/hand-checks.md`

Spec sections 2 (toggle), 4 (undo UI); decisions 1, 9, 10. Read DESIGN.md and use the `arc:ux-check` skill's code steps (no CDP: the run's Final is the live pass).
- Landing carries the undo: the live canvas's apply and `saveToFile` return `{ shapeIds, undo }`; the ack sends `undo: JSON.stringify(undo)`,
  kept for a re-ack of an answer already landed. The live registry in `boardstore.ts` becomes one object per open canvas with `apply` and
  `undo(u: TurnUndo): Promise<number>` (kept count; one Excalidraw step, `CaptureUpdateAction.IMMEDIATELY`, then save).
- `undoBoardTurn(project, boardId)` (boardapplier.ts): reads `talk.undo`, undoes on the open canvas if one is registered, else read-undo-save
  under the rev with retries like `saveToFile`; then `BoardUndoDoneCommand`; toasts "Undid the turn" or "Undid the turn; kept N shapes you
  edited"; an error toasts and leaves the snapshot.
- `boardtalkmodel.ts`: a pure `undoableTurn(talk)` (the turn id of `talk.undo`, if that turn is answered) and an `undone` mark on a History
  row whose turn has `undonets`. History (`boardhistory.tsx`): an Undo button on that row (`data-board-undo`), the row shows "undone" after.
  Chat card (`chatboardcard.tsx`, view from `chatboard.ts`): an Undo button (`data-chat-board-undo`) while the board's latest drawn turn is undoable.
- Toggle: `BoardCommands.setModelFrame(drawingId, on): boolean`, registered by the canvas with `markModelFrame` (one undo step, saved); the
  drawings row the canvas publishes carries `main`; `boardstrip.tsx` shows "Model frame" (`data-board-model-toggle`, `aria-pressed`) beside
  Export for the drawing in view, in View and Edit, pressed when that drawing is the model. Tokens and motion per DESIGN.md.
- CDP: `boards-fixtures.mjs` stubs `BoardUndoDoneCommand` (clears `talk.undo`, stamps `undonets`, publishes) and its ack stub stores
  `d.undo` on the talk. New `scripts/cdp/scenarios-boards-model.mjs`, registered in `scenarios.mjs`, scenario `board-model-frame`, steps:
  (1) a fixture board with two drawings opens; pressing "Model frame" on the drawing in view marks it `main` in the saved fixture file and the
  toggle shows pressed, and pressing it on the other drawing moves the mark; (2) an edit answer into the model frame (adds, an update, a
  remove) that grows it over its neighbour lands, the neighbour sits 120 right of it, the ack carried an undo; (3) History's Undo on that turn
  restores the file's elements as before step 2 (neighbour back too), calls `BoardUndoDoneCommand` and the row shows undone; (4) the same
  with the board closed (answer lands in the file; Undo from History works on the file). In `scenarios-boards-chat.mjs` `boards-chat`, add a
  step: the board card's Undo takes back the agent's last drawn turn and the button goes.
- `CHANGELOG.md`: one `Added` line under Unreleased (not big): boards can assemble one model in one frame (`wsh board draw --model`, the Model
  frame toggle), with no cap on a model board, and any drawn turn can be undone from History or its Chat card. `docs/hand-checks.md`: a
  `- [ ] (arcterm) …` line for each motion the worker could not watch (the toggle's press, the Undo button appearing/going).

Acceptance: `npx vitest run frontend/app/view/boards/boardtalkmodel.test.ts frontend/app/view/boards/boardapplier.test.ts frontend/app/view/boards/boardstore.test.ts frontend/app/view/boards/boardcommands.test.ts frontend/app/view/agents/chatboard.test.ts`
(undoable turn and undone rows; the ack carries undo; Undo on a closed board reads, undoes and saves under the rev; the live registry's
undo is used when a canvas is open; the card offers Undo only for the latest drawn turn), `task check:ts`, `npx eslint` and
`npx prettier --check` on the touched TS paths, and Final's `board-model-frame` steps 1-4 and `boards-chat`'s new Undo step.
