# Board model mode follow-ups (chunks 22 to 25)

Follow-ups of run 3afaaacc (`docs/superpowers/specs/2026-11-30-board-model-mode-design.md`), initiative d59a11ce
(Kael sync: bugs and polish). Each chunk was checked against main at `1675760fb`: none is fixed there. Chunk 21 (an
ask with a detail in view edits the model through the `drawing` key) is already on main and is not redone.

Kickoff weighed: only the fixes the chunks name; a race is closed, not hidden (no swallowed error, no longer timeout).

## 22. Only the newest Chat card of a board offers Undo

**Now.** `chatconversation.tsx` draws one `ChatBoardCard` per board per agent turn (`chatboard.ts boardsDrawn`). Every
card reads the same board talk, so every card of that board, however old, shows Undo, and each takes back the board's
latest drawn turn.

**Decision.** A pure `newestBoardCards(items)` in `chatboard.ts` returns, per board name key (the `nameKey` the cards
already use), the key of the last agent item that drew on it. `chatconversation.tsx` memoizes it on `items` (as it does
`newestReplyCard`) and passes `newest` to `ChatBoardCard`. `boardCardView` takes `newest` and is `undoable` only when
`newest && undoableTurn(talk) != null`. The older cards keep the name, the facts and Open.

An item's element is kept while its `DrawnItem` keep (`from`/`reuse`: last, judge, cards, newest...) holds. The item's
newest-board flags (the board name keys it is newest for, as one string) join that keep, as `newest` and `cards` do, so
an older item whose board a later turn drew on is drawn again and loses its Undo even when it is not the previous last
item. `nameKey` is exported from `chatboard.ts` for it. (Plan review finding 1.)

Why not tie each card to its turn id: the transcript knows no board turn ids (the `wsh board draw` call's output is
free text), and Undo only ever takes the board's latest drawn turn, which the newest card is the closest to. If the
person drew on the board themselves after the agent's turn, the newest card's Undo takes that turn, as History's does;
this was already so and is out of scope.

## 23. An Undo racing a new landing: a server-side hold

**Now.** `undoBoardTurn` reads the snapshot (`BoardTalkCommand`), changes the board (canvas or file), then calls
`BoardUndoDoneCommand`, which checks that the snapshot is still that turn's. Between the read and the done, the drawer
can deliver and the applier land a new turn, replacing the snapshot: the board is changed, then the done is refused.
`undoableTurn` only hides the button.

**Decision.** The undo takes the board from the drawer for its length, the way a turn does:

- `BoardUndoBeginCommand(CommandBoardRefData) (*BoardUndo, error)` (new). In `boarddrawer.Drawer.UndoBegin`, under
  `d.mu`: refused while a turn runs or waits on the board (`UndoBusyReason`), while another undo holds it, or when the
  talk has no snapshot, or while the board's answer inbox holds an answer (`boardstore.Answers` non-empty: after a
  wavesrv restart an un-acked answer can still land, and `Answered` takes a turn failed by the restart, which would
  replace the snapshot mid-undo; plan review finding 3). Otherwise it holds the board and returns the snapshot it read under that hold. The frontend
  undoes from this snapshot, never from a talk it read before.
- While the hold stands: the person's ask and Retry are refused (`UndoingReason`), and the agent's request queues as
  `waiting`, as behind a running turn, and starts when the hold ends. Nothing can deliver or land meanwhile, since the
  drawer only lands what a running turn delivered, and no turn runs.
- `BoardUndoDoneCommand(CommandBoardUndoDoneData{Project, BoardId, TurnId, Error})` (data type changed). Done with no
  Error drops the snapshot and stamps `UndoneTs` (today's check stays), then releases. Done with an Error (the frontend
  could not undo: nothing changed) keeps the snapshot and releases. It always releases the hold, even when the talk
  check refuses, so a board is never held by a refused done; the refusal is returned. The wshserver wrapper releases
  the hold even when the board itself can no longer be read (`boardOf` fails: the board was deleted mid-undo, which
  `Busy` does not stop for a hold alone), keyed by project and board id.
- The hold is in memory (like `boardRun`), modelled as a `boardRun` with no turn: `Busy` (list state, delete) reports
  running turns only, and `Stop` on a hold alone refuses as "not answering".
- **Crash net:** a hold the frontend never ends (the window reloaded mid-undo) is released after `UndoHoldMax`
  (1 minute; a Drawer field so tests can shorten it), with a log line. This is not the race fix: an undo takes well
  under a second (one canvas step, or at most three read/save rounds), so a live undo never reaches it. A done that
  arrives after the expiry still runs today's snapshot check. The expiry timer belongs to its own hold: a late timer
  releases only the hold it was started for, never a newer one on the same board.
- A refused begin is a visible state: the error toast "Couldn't undo the turn" with the reason, and nothing changed. A
  `board-model-frame` step shows it.
- The frontend's `undoBoardTurn`: begin, undo, done. An error after begin is sent as done's Error (that call's own
  failure is logged), and the toast says the first error. `undoableTurn` stays as the button's hint.

## 24. The first `--model` request is drawn under model rules

**Now.** `Scene.Model` is empty until a model frame exists, so the first `wsh board draw --model` request gets the
ordinary prompt (short drawings, the 200-entry limit) and `ParseAnswer` caps it at 200 entries. (The 12-word label cap
the chunk names is already gone everywhere.)

**Decision.** The turn's `--model` reaches the Scene, the one thing both the prompt and the checks read:
`Scene.ModelTurn bool`, set in `drawer.answer` as `turn.Model && scene.Model == ""`, and `Scene.ModelBoard()`
(`Model != "" || ModelTurn`). The two caps in `answer.go` (`ParseAnswer`, `moveDrawings`) read `!scene.ModelBoard()`.
`drawingLines` on a `ModelTurn` scene writes a model-start line in place of `requestDrawingLine` ("This request starts
the board's model: the drawing it lands in, new or the one it edits, becomes the model frame every later turn
assembles into") followed by `modelAssemblyRule`. `ParseAnswer`'s signature stays (93 callers).

Why the Scene and not a `turnInput.Model`: the cap is checked in `ParseAnswer`, which sees the Scene and not the turn
input; one field read by both keeps one source of truth.

## 25. The agent's request line on a model board

**Decision.** `requestSection` writes `modelRequestLine` when `Scene.Model != ""`: "This is the agent's own request:
draw it into the model, as an edit of the model frame, unless it asks for a separate drawing (a detail of one of its
boxes, say). Never flag it as a question." The ordinary board and the model-start turn keep `agentRequestLine`, whose
"a new drawing or an edit" matches the start line.

## CHANGELOG

One `Fixed` line each for 22, 23 and 24 (25 is prompt wording the person does not see apart from 24's effect; it
rides on 24's line).
