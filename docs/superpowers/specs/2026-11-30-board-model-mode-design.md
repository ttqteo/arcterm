# Board model mode: assemble one model in one frame

Date: 2026-11-30. Status: design, from a brainstorm (`.superpowers/brainstorm/board-model-mode/`).

## Why

Today every drawer turn on a board is either a new drawing (a new frame placed beside the others: "Part 1", "Part 2"…)
or an edit of one drawing. An agent's request is a new drawing unless its `--ask` names a drawing to fix, and the drawer
prompt asks for "one idea, a handful of boxes… never a denser one". So a board splits a subject into many small frames.

The person wants the opposite on some boards: draw the parts inside one large frame, assembling and finishing one model
turn by turn, instead of splitting it. And no cap on how much a turn may draw.

## What exists today

- An answer is a new drawing (adds only; Arc frames it and places it beside the others) or an edit (`"edit": true`:
  add/update/remove inside that drawing's frame, in board coordinates). An edit's frame refits to its children
  (`frontend/app/view/boards/boardmodel.ts:517-532`).
- A person's ask carries the drawing in view as `DrawingId` (`pkg/wshrpc/wshserver/wshserver_board.go:290`); the turn
  carries it into the prompt (`pkg/boarddrawer/drawer.go:492`, `pkg/boarddrawer/prompt.go:100-104`) and ParseAnswer
  checks an edit stays in that frame (`pkg/boarddrawer/answer.go:238`). An agent's request has no drawing in view: it is a
  new drawing unless it names one (`prompt.go:21-23`).
- Drawer prompt: `pkg/boarddrawer/drawer-prompt.md:38-55` (new drawing vs edit), `:72-74` (keep every drawing short).
  Cockpit skill says the same to agents (`skills/cockpit/SKILL.md:70-71`).
- Caps (`pkg/boarddrawer/answer.go:18-23`, from commit `a50a317b7`, 2026-11-25): `MaxDrawingAdds` 40 adds per answer,
  `MaxShapes` 200 entries per answer, `MaxLabelWords` 12 words per text or label.
- Arc's frames carry their number in `customData` (`frontend/app/view/boards/boarddrawings.ts:44-51`,
  `boardmodel.ts:467`). The board's `arc` record holds only `name` and `createdts`
  (`pkg/wshrpc/wshrpctypes_board.go:131-135`).
- An answer that lands while the board shows is one Excalidraw undo step (`boardcanvas.tsx:616`), but Ctrl+Z reaches
  Excalidraw only in Edit; an answer landed while the board is closed is written to the file
  (`boardapplier.ts:6`) and cannot be undone.
- Reading a dense drawing: parts are computed inside the drawing in view, as clusters of nearby shapes
  (`boardcanvas.tsx:323-327`, `boardparts.ts:4-11`), and each opens at a readable zoom. A single large model frame keeps
  its stepper; no work is needed there.
- The drawer is `claude --model sonnet` (`runner.go:90`); its session restarts past 100k context tokens
  (`drawer.go:25-27`). `wsh board draw` waits up to 10 minutes; wavesrv answers "answering" after 9 and the drawing lands
  later through its Chat card (`cmd/wsh/cmd/wshcmd-board.go:21-24`).

## Design

### 1. What a model board holds

A board is a model board when one of its frames is marked as the model. Every turn, the person's and the agent's,
assembles into that frame by default. Only a line that clearly asks for a separate drawing (a detail drawing linked from
a box in the model, say) gets a new frame beside it. Links, Back, delete and move work as today.

### 2. Marking the model frame

- The model frame carries `customData` `main: true`, beside its drawing number. At most one frame per board is marked.
- `wsh board draw --model` makes this request's drawing the model frame: on a new board (or one with no model frame)
  the drawing it draws is marked. With a model frame already there, `--model` changes nothing.
- A toggle for the drawing in view, "Model frame", sits in the drawing's control strip
  (`frontend/app/view/boards/boardstrip.tsx`, beside Export). Turning it on for one drawing turns it off on any other.
- Go reads the mark: `pkg/boarddrawer/scene.go` reads `customData.main` (and `locked`, below), and the Scene names the
  model frame. The prompt tells the drawer which frame is the model and that a separate drawing is only for a line that
  asks for one.
- Which frame a turn edits (Agent's call, builder question 1): a person's ask edits the drawing in view when that is a
  live frame, as today, so a detail drawing keeps its follow-ups. The model frame's id stands in as the turn's
  `DrawingId` when nothing is in view, and for an agent's request that names no drawing. Either way the turn goes
  through the existing edit path and its checks (`checkScope`: one frame per edit).
- A model frame deleted by hand leaves the board an ordinary board again.

### 3. Caps

- `MaxDrawingAdds` (40) is removed on every board.
- On a model board there is no cap at all: no 200-entry cap, no 12-word cap.
- An ordinary board keeps `MaxShapes` (200) and `MaxLabelWords` (12), and its prompt keeps "one idea per drawing".

Known risk, accepted: an answer of hundreds of shapes can run past the 9-minute wait (it still lands through its Chat
card) or come back as broken JSON (the drawer is asked to fix it once in the same session, `fixPrompt`,
`prompt.go:76-80`).

### 4. Assembling: free layout, with two guards

On a model board the drawer may move or rearrange existing shapes in the model frame so a new part fits (the existing
`update` with `x`/`y`). The prompt's "one idea, a handful of boxes" rule is replaced, on model boards only, by an
assembly rule: place new parts so they fit the model, connect them to what is there, rearrange when needed.

Two guards, on every board, not only model boards (Agent's call, builder question 3):

- **Undo a whole turn.** One press on the turn's Chat card and on its History row (`boardhistory.tsx`) takes back
  everything that turn did: its adds removed, its updates restored to their earlier values, its removes brought back.
  It covers every kind of drawn turn: add/update/remove, `move`, and deleting drawings, the model frame included
  (Agent's call, builder question 2). It works whether the board is open or closed, so the before-values of every
  shape an answer updates, moves or removes are kept when the answer lands.
  Only the board's latest drawn turn can be undone: one snapshot per board, replaced by each new drawn turn and dropped
  once used. The snapshot also keeps each touched shape's Excalidraw `version` as landed. A shape edited by hand since
  (its `version` moved on, or it was deleted by hand) is left as it is; the rest of the turn is undone, and the toast
  says how many shapes were kept ("Undid the turn; kept 3 shapes you edited").
- **Locked shapes.** A shape the person locked in Excalidraw (`locked: true`) is off limits: the Scene marks it locked,
  the prompt tells the drawer not to touch it, and ParseAnswer refuses an answer that updates or removes it (the drawer
  is asked to fix the answer, as for any refused answer). Adding shapes next to it is fine.

### 5. Neighbours of a growing frame

An edit refits its frame to its children, and an uncapped assembling turn can grow the model frame over the drawings
beside it. When a landed edit leaves its frame overlapping another drawing, Arc moves each overlapped drawing right,
whole, so it sits at least 120 from the grown frame (the gap the drawer's `move` keeps), in the same landing, on every
board (Agent's call, builder question 4).

### 6. Agents

`skills/cockpit/SKILL.md` gains a short paragraph: when the person wants one model assembled (a system, an architecture,
a thesis method), pass `--model` on the first request; later requests on that board assemble into the model without
naming it. The `wsh board draw` long help documents `--model`.

## Out of scope

- Merging drawings already on a board into one frame as they are. A board drawn before this feature is redrawn as a
  model instead.
- A board-level mode flag in the `arc` record.

## Testing

- Go: `answer_test.go` (no caps on a model board, 40 gone everywhere, 200/12 kept on ordinary boards, a locked shape
  refused), `scene_test.go` (main and locked read and shown), `prompt_test.go` (model frame named, assembly rule only on
  model boards, a turn defaults to the model frame), `wshcmd-board_test.go` (`--model`).
- Frontend: `boardmodel.test.ts` for marking the model frame (one per board) and for undoing a turn (adds, updates,
  removes; board closed).
- CDP: a scenario that turns "Model frame" on for a drawing, lands an answer into it and undoes that turn from History.
- `CHANGELOG.md`: one `Added` line.

## After it ships

Redraw the mit-thesis board "harnesspov-method-retrace" (12 drawings, 486 shapes) as one model on a new board with
`--model`, using the old drawings as material; the old board stays.

## Decisions made while planning (2026-11-30, autonomous run)

Calls the spec left open, each with why. The plan (`docs/superpowers/plans/2026-11-30-board-model-mode.md`) follows
these.

1. **The undo snapshot lives in the board's talk sidecar, not in the board file.** `BoardTalk.Undo` is
   `{turnid, data}`, `data` an opaque JSON text only the frontend reads. The frontend computes it while landing the
   answer and sends it with the ack (`CommandBoardAnswerAckData.Undo`); `Answered` stores it in the same talk write
   that marks the turn answered, replacing the one before (an ack with no undo clears it). A new
   `BoardUndoDoneCommand` (turn ref) drops it once used and stamps the turn `UndoneTs`. Why: wavesrv already owns and
   publishes the talk, so History and the Chat card know which turn is undoable with no new store; it works whether the
   board is open or closed; the board file keeps the Excalidraw shape and the open canvas's saves cannot drop it.
2. **The snapshot is a diff, not a list of what the answer named.** It is computed from the elements before and after
   the landing: every element the landing added (id and landed version), and for every element it changed or deleted
   a full copy as it was before plus its landed version and deleted flag. So it covers updates, removes, moves, bound
   text, a refitted frame, neighbours pushed aside (section 5) and the model mark, with no per-kind code. Full copies
   are needed because a saved file drops deleted elements.
3. **"Edited by hand since"** is: the element's version moved on from the landed one, or it was deleted by hand. Text
   is judged by its words (`text`/`originalText`) and deleted flag instead of its version, because the open canvas
   re-measures Nunito text after a landing (`refitText`), which bumps the version with no hand edit. Bound text
   follows its container's verdict. Restored elements get a version above the current one and a new `versionNonce`,
   so Excalidraw and the rev-guarded save take them.
4. **`--model` travels as data on the turn.** `CommandBoardAgentDrawData.Model` → `BoardTurn.Model` (so Retry keeps
   it) → when the scene has no model frame, `BoardAnswer.Model` → the frontend marks the frame the answer landed in
   (new or edited) `main: true` and unmarks any other. With a model frame already there, nothing is marked.
5. **The Scene names the model frame and locked shapes.** `Scene.Model` (the frame with `customData.main`; the first
   in element order if a hand edit left two) and `Scene.Locked` (ids with `locked: true`); each scene line carries
   `"model":true` / `"locked":true`. A board is a model board when `Scene.Model != ""`: no cap of any kind applies
   to it (`MaxShapes`, `MaxLabelWords`, a move's 200-drawing cap), and `MaxDrawingAdds` is deleted everywhere.
6. **Which frame a turn edits is settled in Go, before the prompt.** In `drawer.answer`, a person's ask whose
   `DrawingId` is not a live frame takes `Scene.Model` (when there is one) as its drawing in view. An agent's request
   on a model board is told the model frame; its edit may leave the `drawing` key out, and ParseAnswer then takes the
   model frame. Everything still goes through `checkScope`.
7. **Locked shapes:** ParseAnswer refuses an update or remove naming a locked id, and a drawing delete whose drawing
   holds one (the delete would remove it). Moving a drawing whole is allowed: it changes no shape's content.
8. **Neighbours:** after an edit lands and its frame refits, every other live frame whose box overlaps the grown frame
   moves right, whole (frame, shapes, bound text), to 120 past the grown frame's right edge; a frame that move makes
   overlap is pushed the same way, left to right, until none overlaps. Only edits grow frames, so only edits push.
9. **The "Model frame" toggle** is a `BoardCommands.setModelFrame(drawingId, on)` the open canvas registers, like
   Delete: the strip shows it for the drawing in view in both View and Edit (it is a board setting, not a hand edit),
   pressed when that drawing is the model. The drawings row (`boardDrawingsAtom`) carries each drawing's `main`.
10. **Snapshot size, accepted:** the talk sidecar is rewritten on every talk write and read whole by
    `BoardTalkCommand`, and a turn that restructures a large model stores full copies of every element it touched
    (hundreds on a 486-shape model, roughly a few hundred KB). Accepted for now: one snapshot per board, dropped once
    used or replaced by the next drawn turn. If talk reads turn slow, move the snapshot to a file of its own.
11. **CHANGELOG:** one `Added` line, not `<!-- big -->`: it is a mode of the existing boards, and a run agent cannot
    take the What's new shot a big line needs.
