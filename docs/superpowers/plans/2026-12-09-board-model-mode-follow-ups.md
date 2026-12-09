# Board model mode follow-ups (chunks 22 to 25)

**Effort:** effort:d59a11ce-a680-43a5-a536-c11ba3921e97
**Spec:** `docs/superpowers/specs/2026-12-09-board-model-mode-follow-ups-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/boarddrawer/... ./pkg/wshrpc/... ./cmd/wsh/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs boards-chat board-model-frame`

Every chunk was checked against main at `1675760fb`: none is fixed there. Design calls are the spec's, with why. A bug
fix's test must fail on the old code. A run agent runs no CDP: the named scenario steps run in Final.

### Task 1: Only the newest Chat card of a board offers Undo
**Depends on:** none
**Model:** sonnet
**Chunk:** Board model mode: every older Chat card of a board shows Undo and each undoes the board's latest drawn turn (ChatBoardCard does not know its turn; chatconversation.tsx boardsDrawn draws one per board per turn). Mark the newest card per board so only it offers Undo (run 3afaaacc t-4)
**Files:** `frontend/app/view/agents/chatboard.ts`, `frontend/app/view/agents/chatboard.test.ts`, `frontend/app/view/agents/chatboardcard.tsx`, `frontend/app/view/agents/chatconversation.tsx`, `scripts/cdp/scenarios-boards-chat.mjs`

Spec section 22. Pure `newestBoardCards(items)` in `chatboard.ts` (board name key → key of the last agent item that drew
on it); `boardCardView(info, talk, now, newest)` is `undoable` only when `newest` and `undoableTurn` agree;
`chatconversation.tsx` memoizes the map on `items` and passes `newest` through `ChatBoardCard`. Export `nameKey` from
`chatboard.ts`. The item's newest-board flags (the board keys it is newest for, joined into one string) join the item
keep in `chatconversation.tsx` (~L2746-2776): a `DrawnItem` field, in `from` and in `reuse`, as `newest` and `cards` are,
so an older item (not the previous last, a "you" row between) is drawn again when a later turn draws on its board.

Acceptance:
- `npx vitest run frontend/app/view/agents/chatboard.test.ts`: `newestBoardCards` picks the last item per board (any
  case/spacing of the name, two boards, a board drawn in an older turn only); `boardCardView` with `newest=false` is
  not undoable even with an undoable talk (fails on the old code).
- New step in scenario `boards-chat`: "6c. an older turn's card of the same board offers no Undo; only the newest card
  does". Start from a transcript whose agent turn drew on the board (its card offers Undo), with a "you" row after it;
  then append the later agent turn that draws on the same board live (`append(ctx, ...)`), so a kept stale element fails
  the step; check the older card has no `[data-chat-board-undo]` and the newest has one. Keep every other step's checks passing (a step that reads `cards()[0]` must read the card it meant).

### Task 2: An Undo holds the board server-side, so a landing cannot race it
**Depends on:** none
**Model:** sonnet
**Chunk:** Board model mode: an Undo racing a new landing (snapshot read, then the landing replaces it) changes the board and then BoardUndoDoneCommand refuses; undoableTurn hides Undo while a turn waits or answers but cannot close the race without a server-side busy check (run 3afaaacc end review)
**Files:** `pkg/boarddrawer/drawer.go`, `pkg/boarddrawer/drawer_test.go`, `pkg/wshrpc/wshrpctypes_board.go`, `pkg/wshrpc/wshserver/wshserver_board.go`, `pkg/wshrpc/wshserver/wshserver_board_test.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`, `frontend/app/view/boards/boardapplier.ts`, `frontend/app/view/boards/boardapplier.test.ts`, `frontend/app/view/boards/boardtalkmodel.ts`, `scripts/cdp/boards-fixtures.mjs`, `scripts/cdp/scenarios-boards-model.mjs`

Spec section 23. Interfaces: `BoardUndoBeginCommand(ctx, CommandBoardRefData) (*BoardUndo, error)`;
`BoardUndoDoneCommand(ctx, CommandBoardUndoDoneData) error` with `CommandBoardUndoDoneData{Project, BoardId, TurnId,
Error}`; `Drawer.UndoBegin(b) (wshrpc.BoardUndo, error)`, `Drawer.UndoDone(b, turnId, failed string) error`; the hold is a
`boardRun` with no turn, released by UndoDone always, or after `UndoHoldMax` (1 min, a Drawer field) with a log line;
the expiry timer releases only the hold it was started for, never a newer one. Begin is also refused while the board's
answer inbox is non-empty (`boardstore.Answers`: an un-acked answer from before a restart could land mid-undo). The
wshserver `BoardUndoDoneCommand` releases the hold (by project and board id) even when `boardOf` fails.
Move the talk update now in `wshserver_board.go BoardUndoDoneCommand` into `Drawer.UndoDone`. Run `task generate` after
the type change; never hand-edit the generated files. `boardtalkmodel.ts`: only `undoableTurn`'s comment, to say the
server now holds the board.

Acceptance:
- `go test ./pkg/boarddrawer -run 'TestUndo'`: begin while a turn runs or waits is refused; begin with no snapshot is
  refused and holds nothing; during a hold the person's ask and Retry are refused and an agent's request stays `waiting`
  and runs once UndoDone comes; UndoDone with an error keeps the snapshot and releases; a refused done still releases;
  an expired hold releases; a late expiry timer of an ended hold does not release a newer hold; `Busy` is false for a
  hold alone.
- `go test ./pkg/wshrpc/wshserver -run 'TestBoardUndo|TestBoardAnswerAck'`: the existing undo tests pass on the new
  type; a begin refused while a turn answers; a begin refused while the inbox holds an answer; a done for a board whose
  file is gone still releases the hold.
- `npx vitest run frontend/app/view/boards/boardapplier.test.ts`: `undoBoardTurn` begins, undoes from the begin's
  snapshot (no `BoardTalkCommand`), then dones; a failed undo sends done with the error and toasts the first error; a
  refused begin changes nothing and calls no done.
- `boards-fixtures.mjs` stubs `BoardUndoBeginCommand` (the snapshot, or a refusal while a turn waits or answers or no
  snapshot), lists it in `BOARD_COMMANDS` (so `removeBoardStubs` removes it), and takes the done's Error; it keeps recording the done as `BoardUndoDoneCommand` with `turnid` and `boardid`,
  which `scenarios-boards-chat.mjs` and `scenarios-boards-model.mjs` read (so neither needs a change). Scenario steps `boards-chat` "6b" and `board-model-frame` "3" (and the later Undo step
  in that scenario) pass through the new calls in Final.
- New step in scenario `board-model-frame`: "an Undo pressed while a turn waits is refused: the toast says why, no
  BoardUndoDoneCommand, the file unchanged". Stage a board with an undo snapshot and a waiting turn, call
  `undoBoardTurn` through the board page, and check the error toast with the refusal's reason, no
  `BoardUndoDoneCommand` call and the file's elements as before.

### Task 3: The first `--model` request is drawn as a model turn, and the request line branches on model boards
**Depends on:** Task 2
**Model:** sonnet
**Chunk:** Board model mode: the first wsh board draw --model request is drawn under ordinary rules (one idea, 200 entries / 12 words) because Scene.Model is empty until a model frame exists; only later turns assemble uncapped. turnInput would need the turn's Model (run 3afaaacc t-2)
**Chunk:** Board model mode: agentRequestLine still tells the drawer 'a new drawing or an edit of the drawing it asks to change' on model boards; the model section above it overrides it, branch the line if the drawer favours new drawings there (run 3afaaacc t-2)
**Files:** `pkg/boarddrawer/scene.go`, `pkg/boarddrawer/answer.go`, `pkg/boarddrawer/prompt.go`, `pkg/boarddrawer/drawer.go`, `pkg/boarddrawer/answer_test.go`, `pkg/boarddrawer/prompt_test.go`, `pkg/boarddrawer/drawer_test.go`, `CHANGELOG.md`

Spec sections 24 and 25. `Scene.ModelTurn` (set in `drawer.answer`: `turn.Model && scene.Model == ""`) and
`Scene.ModelBoard()`; the caps in `ParseAnswer` and `moveDrawings` read `!scene.ModelBoard()`; `drawingLines` writes the
model-start line plus `modelAssemblyRule` on a `ModelTurn` scene; `requestSection` writes `modelRequestLine` when
`Scene.Model != ""`. `ParseAnswer`'s signature stays. CHANGELOG `Fixed`, under Unreleased, one line each:
- "Only the newest Chat card of a board offers Undo; an older card of the same board no longer takes back its latest turn."
- "Undo on a board can no longer race a drawing that lands meanwhile: the board waits for the undo, and an Undo pressed while the drawer is drawing says so and changes nothing."
- "A board's first `wsh board draw --model` request is drawn as the model, with no size cap and the assembly rule, not as an ordinary short drawing."

Acceptance:
- `go test ./pkg/boarddrawer -run 'TestPrompt|TestParseAnswer|TestModel|TestAnswer'` with new tests (each fails on the old
  code): a `ModelTurn` scene takes a 201-entry answer (and an ordinary one still refuses it); the first `--model`
  request's prompt holds the model-start line and the assembly rule, not `requestDrawingLine`; a model board's request
  prompt holds `modelRequestLine` and not "as a new drawing or as an edit"; an ordinary board's request prompt is
  unchanged; through the drawer, a first `--model` request answered with 201 entries lands.
