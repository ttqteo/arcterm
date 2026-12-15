# Board: the clean look of the Claude whiteboard — implementation plan

**Spec:** `docs/superpowers/specs/2026-12-15-board-clean-look-design.md` — its last section, "Decisions made in planning"
(§1–§9), holds the formats the tasks share: kinds and fills (§1), style and the clean face (§2), the add entries (§3),
roles and layout (§4), the drawer's lines and grid edits (§5), `wsh` (§6), answers (§7), prompt and skill (§8), what is
left out (§9). Where a task says "§N", read it.
**Verify:** `node scripts/verify.mjs ./pkg/boardkind/... ./pkg/boarddrawer/... ./pkg/boardforward/... ./pkg/wshrpc/... ./cmd/wsh/... ./skills/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs board-clean-look board-graph-layout board-new-shapes boards-chat`

Goal: drawings on the arc board can be clean (no roughness, rounded, a real sans with Vietnamese), and the drawer gains
three add entries laid out by Arc — lane boards of status cards, tables and answer boxes — whose answers reach the
board's agent as a board turn. Go checks and normalizes the entries; TypeScript lays them out over measured text; the
forwarder carries answers.

Shared contracts (Task 1 lands the Go and wire ones; the rest are fixed here and in the spec):

- `pkg/boardkind`: `Kinds []string` (`done`, `bad`, `active`, `waiting`) and `Fill(kind string) (string, bool)` with the
  §1 hex. The only map from a kind to a color; TypeScript never maps one.
- `boarddrawer.Scene` gains `Grids map[string]Grid`, `GridOf map[string]string`, `Cards map[string]bool`, and
  `type Grid struct { Type string; X, Y float64; Members []string }` (§5).
- The wire (`pkg/wshrpc/wshrpctypes_board.go`): `BoardAnswer.Style string \`json:"style,omitempty"\``,
  `BoardTurn.AnswerTo string \`json:"answerto,omitempty"\``, `CommandBoardAnswerSendData{Project, BoardId, ShapeId,
  DrawingId, Question, Words}` (json `project`, `boardid`, `shapeid`, `drawingid`, `question`, `words`) and
  `BoardAnswerSendCommand(ctx, CommandBoardAnswerSendData) error` on `BoardCommands`; `boarddrawer.KindAnswer = "answer"`.
- `boardforward.AnswerMarker(board, question, turnId, words string) string` writes
  `[Answer on board "<board>" · <question> · turn <id>]\n<words>` (§7).
- The clean face is Excalidraw family 9 ("Liberation Sans"), which the app serves as Arimo (§2).
- `boardgrid.ts`: `type MeasureAt = (text: string, fontSize: number) => { width: number; height: number }` and
  `layoutGrids(add: readonly ExcalidrawElementSkeleton[], measure: MeasureAt, newGroup: (id: string) => string):
  ExcalidrawElementSkeleton[]` — `add` with every `lanes`, `table` and `answer` entry replaced by its skeletons (§4),
  every other entry untouched and in place.
- `boardconvert.ts` exports `measureTexts(elements, textIds): ExcalidrawElement[]` (today's private `measure`).
- customData roles (§4): `lanes`, `lane`, `lane-title`, `card`, `card-title`, `card-status`, `card-detail`,
  `lane-arrow`, `table`, `table-header`, `table-line`, `cell`, `cell-fill`, `answer`, `answer-question`; 1-based
  `lane`/`card`/`row`/`col`, header row 0; a grid's members share `groupIds[0]` with its holder. A frame's style:
  `customData.arcStyle = "clean"`.
- Selectors the scenario reads: `[data-board-answer-input="<box id>"]` (the answer field), `[data-board-answer-error]`
  (a failed send, under the box), `[data-chat-board-chip-answer]` (the Chat chip over an answer); History rows as
  `boardhistory.tsx` marks them today.

The scenario `board-clean-look` (Task 12) shows every view this plan changes. Its steps, which the UI tasks name:

1. A new clean drawing lands through the real applier: a lane board (5 lanes over two grid rows, a Vietnamese card
   title, cards of all four kinds and one with none, a labelled arrow between two cards of one lane and one between
   adjacent lanes), a table (header, a filled cell, a filled row) and an answer box. The frame has `arcStyle: "clean"`;
   every shape of the drawing has roughness 0 and stroke 1, its rectangles are rounded, its text is family 9; each
   card's fill is its kind's §1 hex and its `customData.kind` the kind; each grid is one group whose parts carry their
   roles; the gaps are §4's; `textOverlaps` finds nothing. The page's fetch of
   `/excalidraw/fonts/Liberation/LiberationSans-Regular.woff2` returns as many bytes as the committed Arimo file.
   Screenshot in the light theme, and `h.whatsnewShot("board-clean-look", { selector })` on the lane board (§9).
2. The same drawing with the board's dark theme: screenshot.
3. An edit with `"style":"clean"` on a hand-drawn drawing holding a box, a caption and an icon: the box and caption are
   restyled (roughness 0, family 9, rounded), the icon's strokes keep theirs, the frame is marked clean. A graph redraw
   of that drawing with no `style` lands clean.
4. An edit whose update gives a card `kind` (as Go rewrites it: `kind` and `backgroundColor`): the card's fill and
   `customData.kind` change, nothing else does.
5. A double-click on the answer box, in view mode, opens `[data-board-answer-input]` over it and no Excalidraw text
   editor; typing `12` and Enter puts `12` in the box in dark text and calls `BoardAnswerSendCommand` once with the
   question and `12`, and the box's `customData.sent` becomes `12`; opening it again and pressing Enter sends nothing;
   clearing it brings the hint back and sends nothing. Screenshot.
6. A send that fails (the stub throws once): `[data-board-answer-error]` shows under the box, `sent` stays; the next
   commit of new words sends again and the error line goes.
7. The fixture agent's transcript holds the user entry `AnswerMarker` writes: Chat shows `[data-chat-board-chip-answer]`
   reading `answer on <board> · to <question>` over the words, without the marker line. The board's History lists the
   answer turn as `Answer: <question>` with the words as its brief, in three talks the stub feeds in turn: sent with no
   reply (the forwarded state, no detail), replied (the reply as its detail), and `agentgone` (its reason).

### Task 1: The shared interfaces: kinds, grid types, the wire and the answer marker
**Depends on:** none
**Model:** sonnet
**Files:** `pkg/boardkind/boardkind.go`, `pkg/boardkind/boardkind_test.go`, `pkg/boarddrawer/scene.go`, `pkg/boarddrawer/drawer.go`, `pkg/wshrpc/wshrpctypes_board.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`, `pkg/wshrpc/wshserver/wshserver_board.go`, `pkg/boardforward/boardforward.go`, `pkg/boardforward/boardforward_test.go`, `pkg/boardforward/doc.go`

Land every contract the other Go and frontend tasks build on, small, so they start at once:

- `pkg/boardkind` (standard library only: `wsh` imports it): `Kinds`, `Fill`, a doc comment saying why the hex are
  these (§1).
- In `scene.go`, the `Grid` type and the three `Scene` fields, declared with their doc comments; `SceneSummary` leaves
  them empty (Task 2 fills them).
- `KindAnswer` beside `KindAsk`/`KindRequest` in `drawer.go`.
- The wire fields and the command of the shared contracts in `wshrpctypes_board.go`, then `task generate` (never edit
  the generated files by hand). `BoardAnswerSendCommand` in `wshserver_board.go` is a stub that returns the error
  "answers on boards are not wired yet" (Task 3 builds it).
- `AnswerMarker` in `pkg/boardforward`, and `marks` reading both heads, so `ReplyAfter` finds the reply to an answer;
  the package doc names both markers.

Acceptance: `go test ./pkg/boardkind -run 'TestFill'` (the four §1 hex; an unknown kind is not ok);
`go test ./pkg/boardforward -run 'TestAnswerMarker|TestReplyAfterAnswer'` (the exact marker text with a one-lined
question; `ReplyAfter` finds the agent text after an answer marker, not after another turn's, and the question-marker
tests still pass); `go build ./...` succeeds; a second `task generate` changes nothing.

### Task 2: The drawer's grid lines
**Depends on:** Task 1
**Model:** sonnet
**Files:** `pkg/boarddrawer/scene.go`, `pkg/boarddrawer/scene_test.go`

In `SceneSummary`, read `customData.role` and its keys (alongside `main` and `icon`; anything malformed reads as no mark
and never fails the scene), fold each grid into one line at its holder as §5 shows, keep every member in `Types`,
`FrameOf` and `Locked`, set the holder's type to `lanes`, `table` or `answer`, and fill `Grids`, `GridOf` and `Cards`.
The lane board's line is rebuilt from the live members (titles, words, kinds, arrows by their bindings), ordered by the
1-based indices, so a word changed with `set-text` reads as it is; a selected or locked member marks the line. A frame
line of a clean drawing carries `"style":"clean"`. A member whose group lost its holder (deleted) is listed as a plain
line, as an icon's strokes are.

Acceptance: `go test ./pkg/boarddrawer -run 'TestSceneSummaryGrids|TestSceneSummaryAnswerLine|TestSceneSummaryCleanFrame'`:
a fixture board holding a lane board (2 lanes, 3 cards, an arrow), a table with a fill and two answer boxes (one
unanswered, one answered) summarizes to exactly the §5 lines, one per grid, with `Grids`/`GridOf`/`Cards` filled and
members in `Types` and `FrameOf`; a word changed on a card text shows in the line; a holder deleted leaves its parts as
plain lines; every existing scene test still passes unchanged.

### Task 3: Answers as board turns on the server
**Depends on:** Task 1
**Model:** sonnet
**Files:** `pkg/wshrpc/wshserver/wshserver_board.go`, `pkg/wshrpc/wshserver/wshserver_board_test.go`, `pkg/wshrpc/wshserver/wshserver_boardforward.go`, `pkg/wshrpc/wshserver/wshserver_boardforward_test.go`

Replace Task 1's stub. `BoardAnswerSendCommand` refuses empty words or question, an invalid board id or a board that
won't load; makes the §7 turn (`Kind: answer`, `Question` = words, `AnswerTo` = question, `SelectedIds` = [ShapeId],
`DrawingId`, `State: forwarded`, `Forward: waiting`), appends it, publishes it and calls `forwardBoardTurn`, as
`rerouteToAgent` does; no drawer runs and the board need not be idle. The forwarder (`send`) types `AnswerMarker` for an
answer turn and `Marker` for the rest; held while the agent asks, sent when free, `agentgone` with no agent or a closed
tab, reply copied at its turn end, exactly as a forwarded question. `BoardRerouteCommand` refuses an answer turn ("an
answer is not sent the other way").

Acceptance: `go test ./pkg/wshrpc/wshserver -run 'TestBoardAnswerSend|TestBoardForwardAnswer|TestBoardRerouteRefusesAnswer|TestBoardCommandsRefuseBadIdsAndNoProject'`:
the turn is saved and published with its fields; a free agent gets the answer marker typed in; an asking agent holds it
until its prompt is answered; a board with no agent and one whose tab is gone end `agentgone` with the answer turn kept;
the reply is copied onto the turn at the agent's turn end; reroute refuses it; the bad-id test covers the new command.

### Task 4: The clean face: Arimo served as Liberation Sans
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/tauri/excalidraw-fonts/Arimo/arimo-400-normal.woff2`, `frontend/tauri/excalidraw-fonts/Arimo/LICENSE.txt`, `frontend/tauri/excalidrawfonts.ts`, `frontend/tauri/excalidrawfonts.test.ts`, `frontend/tauri/vite.config.ts`

§2's clean face. Make one woff2 of Arimo Regular holding its latin, latin-ext and vietnamese subsets: `npm pack
@fontsource/arimo@5.3.1` into a scratch folder outside the repo (not a dependency), then merge
`arimo-{latin,latin-ext,vietnamese}-400-normal.woff2` with fontTools (`fontTools.merge.Merger` over the three decoded to
TTF, saved as woff2; planning did this: 60 KB, every Vietnamese letter, 2048 units, ascent 1854, descent −434, as
Liberation Sans). Commit it with Arimo's license (Apache 2.0) beside it. Move the font override map out of
`vite.config.ts` into `excalidrawfonts.ts` (served path → the file served in its place, absolute), keeping the five
Nunito → Shantell Sans entries and adding `Liberation/LiberationSans-Regular.woff2` → the Arimo file; the dev
middleware and `writeBundle` serve and copy from it as today. Say why in a comment, as the Shantell one does.

Acceptance: `npx vitest run frontend/tauri/excalidrawfonts.test.ts`: every override names a file that exists, the
Liberation path maps to the Arimo file and the five Nunito subsets to Shantell Sans as before, and the Arimo file starts
with the woff2 signature (`wOF2`) and is under 120 KB; the merge's fontTools check (in the task's report) lists no
Vietnamese letter missing. Scenario `board-clean-look` step 1 shows the face served and drawn.

### Task 5: Lane boards, tables and answer boxes laid out
**Depends on:** none
**Model:** sonnet
**Files:** `frontend/app/view/boards/boardgrid.ts`, `frontend/app/view/boards/boardgrid.test.ts`, `frontend/app/view/boards/boardlayout.ts`

A pure module (no Excalidraw runtime import, as `boardlayout.ts`), `layoutGrids` and `MeasureAt` of the shared
contracts, laying each entry out per §4 (gaps, sizes, roles, one group per entry from `newGroup(entry.id)`, part ids made
from that group so they cannot meet another add id, the holder keeping the entry's id, every part clean: roughness 0,
rounded rectangles, stroke 1, text in family 9, `#1e1e1e` text, `#868e96` outlines, grey detail and hint, a card's and a
fill's `fill` as Go gave it). Lane arrows are straight skeleton arrows bound by `start`/`end` to their cards' ids;
`routeArrows` routes them on landing. Export `breakLabel` from `boardlayout.ts` and use it.

Acceptance: `npx vitest run frontend/app/view/boards/boardgrid.test.ts`, with a fake `MeasureAt` (width = chars × size ×
0.55): 5 lanes default to 3 columns, 4 to one row, `columns` is honoured; cards in a lane are 24 apart, 64 when an arrow
joins them, 144 when it is labelled; adjacent columns are 24 apart and 64/144 when an arrow crosses; every card text
lies inside its card, every card inside its lane, lanes of a row share a height and of a column a width; card widths
stay 200–320 and long titles break; a card with a kind is filled with the `fill` given, one without is not; a table's
columns fit their widest text, its header row is filled `#dee2e6`, a whole-row fill spans the row, lines sit between rows
and none under the last; an answer box stands `width` wide under its question, holds the hint in grey, and carries
`question`, `hint` and `sent: ""`; every text is family 9; every part has its role and indices, all share
`groupIds[0]`, and an entry of another type passes through untouched. Scenario `board-clean-look` steps 1 and 2 show it.

### Task 6: The drawer's add entries, style key and grid edits
**Depends on:** Task 1, Task 2 (its tests read grids through `SceneSummary`, which Task 2 fills)
**Model:** sonnet
**Files:** `pkg/boarddrawer/lanes.go`, `pkg/boarddrawer/lanes_test.go`, `pkg/boarddrawer/table.go`, `pkg/boarddrawer/table_test.go`, `pkg/boarddrawer/answerbox.go`, `pkg/boarddrawer/answerbox_test.go`, `pkg/boarddrawer/answer.go`, `pkg/boarddrawer/answer_test.go`, `pkg/boarddrawer/drawer.go`, `pkg/boarddrawer/drawer_test.go`

Next to `chart.go`: the checks and normalization of the three entries (§3), each refused with a reason that names the
entry and what to fix. In `ParseAnswer`: accept the three types in `checkAdd` (each one entry against the cap), the
top-level `style` key (§2) onto `Answer.Style`, and the grid edits of §5 — replace by id (members added to `Remove`, not
counted in `Removed`, `x`/`y` filled from the old holder), remove by holder id, a member's removal refused, updates on
members limited to `text`, `link` and `kind`, `kind` on a card only and rewritten to `kind` + `backgroundColor` from
`boardkind`, `kind` with `backgroundColor` refused. The expanded removes go through the existing locked and scope checks;
deleting a drawing still removes everything. `drawer.go` hands `Answer.Style` to `BoardAnswer.Style`.

Acceptance: `go test ./pkg/boarddrawer -run 'TestLanes|TestTable|TestAnswerBox|TestParseAnswerStyle|TestParseAnswerGridReplace|TestParseAnswerGridRemove|TestParseAnswerGridUpdate|TestDrawerDeliversStyle'`:
each schema rule of §3 has a refusing case and the normalized entry carries `fill` and defaults; a `style` other than
the two is refused; a replace removes every member and keeps the old place, a lanes entry naming a table's id is
refused, one outside the edited drawing or holding a locked member is refused; removing a holder removes its members,
removing one card is refused with the §5 reason; `kind` on a card becomes kind + the §1 hex, on a non-card or with a
color is refused, a move of a member is refused; the delivered answer carries the style. Every existing test in the
package still passes.

### Task 7: The drawer prompt and the cockpit skill
**Depends on:** Task 6 (its example replies must pass `ParseAnswer`, which Task 6 teaches the new entries)
**Model:** sonnet
**Files:** `pkg/boarddrawer/drawer-prompt.md`, `pkg/boarddrawer/prompt_test.go`, `skills/cockpit/SKILL.md`

Write §8 into `drawer-prompt.md` in Arc's own words: the style section of the spec's "Drawer rules", the `style` key,
the three entries with one example reply each (a status board as a lane board with a one-line summary text over it,
`"style":"clean"`), how they read on the board (§5 lines) and how to change them (replace by id, remove by id, `kind` in
an update; `set-text` stays the agent's), and the size rule lifted for lane boards and tables (a lane board, a table
and an answer count as one entry). Keep the hand-drawn rules as they are. In `skills/cockpit/SKILL.md`, the line on
lane boards and `set-text --kind` in "Drawing on a board", and, beside the line on `[From board …]` messages, what an
`[Answer on board "<name>" · <question> · turn <id>]` message is and how to treat it (§8).

Acceptance: `go test ./pkg/boarddrawer -run 'TestPromptGridExamples|TestPromptStyleRules'`: every example reply with a
`lanes`, `table` or `answer` entry or a `style` key is a usable answer under `ParseAnswer`, and the first prompt states the
four rules (summary line, at most four color meanings named in words, the 24/64/144 gaps, a comparison is a table);
`go test ./pkg/boarddrawer -run 'TestPrompt'` and `go test ./skills/...` still pass.

### Task 8: `wsh board set-text --kind` and the answer row
**Depends on:** Task 1 (uses `boardkind.Fill`)
**Model:** sonnet
**Files:** `cmd/wsh/cmd/wshcmd-boardsettext.go`, `cmd/wsh/cmd/wshcmd-boardsettext_test.go`, `cmd/wsh/cmd/wshcmd-boardshapes.go`, `cmd/wsh/cmd/wshcmd-boardshapes_test.go`

§6. `--kind` is checked before any RPC (an unknown kind names the four); `boardSetTexts` takes the kind and refills each
named text's card box (version bumped, `updated` set, `customData.kind` set, other keys and their order kept), refusing
the whole call when a named shape is in no card. `set-text` refuses an answer box's row (its words are the person's).
The long help gains the flag with an example. `wsh board shapes` lists an answer box as its one row and drops its
question text; `boardDrawnLines` and `set-text`'s id matching keep working over the new rows.

Acceptance: `go test ./cmd/wsh/cmd -run 'TestBoardSetTexts|TestBoardSetTextArgs|TestBoardShapeLines'` with new cases:
`--kind done` on a card's status text sets its word and the box's fill `#8ce99a` and `customData.kind`, leaving the other
cards; on a text in no card it fails and writes nothing; an unknown kind fails in the args; `set-text` on an answer box
fails and writes nothing; an answer box lists as `<id> answer to "<question>": (unanswered)` and, answered, with its
words, and its question text is not a row of its own.

### Task 9: Clean style and grids on landing
**Depends on:** Task 5 (uses `layoutGrids`, `MeasureAt`), Task 1 (uses `BoardAnswer.style` in `gotypes.d.ts`)
**Model:** sonnet
**Files:** `frontend/app/view/boards/boardstyle.ts`, `frontend/app/view/boards/boardstyle.test.ts`, `frontend/app/view/boards/boardconvert.ts`, `frontend/app/view/boards/boardmodel.ts`, `frontend/app/view/boards/boardmodel.test.ts`, `frontend/app/view/boards/boardcanvas.tsx`

A pure `boardstyle.ts` (§2): the style a landing draws in (the answer's, else the edited frame's, else hand-drawn),
clean styling of skeletons before conversion (icon holders and parts and grid parts left alone; a skeleton's own
`strokeWidth` kept), and restyling a drawing's existing elements on a switch (either way, icons and grid parts left
alone), returning the text ids to measure again. In `boardconvert.addedOf`: lay out grids (`layoutGrids`, measured in
family 9 at size through a `MeasureAt` built on `convertToExcalidrawElements`), style the skeletons, measure a graph in
family 9 when the drawing is clean, then convert. Export `measureTexts`. In `applyAnswer`: a new drawing's frame gets
`arcStyle` when clean; an edit whose style differs restyles the drawing and re-marks the frame, its text measured with
the answer's; an update's `kind` sets `customData.kind` (Go already set `backgroundColor`); a label an update adds in a
clean drawing is in family 9. `facesToLoad` loads family 9 and the letters of grid entries and of a clean drawing's
text; its callers (`boardconvert.ts`, `boardcanvas.tsx`) pass what it needs. A hand-drawn landing is unchanged.

Acceptance: `npx vitest run frontend/app/view/boards/boardstyle.test.ts frontend/app/view/boards/boardmodel.test.ts`:
the style picked for a new drawing, an edit with and without `style`, and a graph redraw; clean skeleton props (roughness
0, rounded rectangles, stroke 1, family 9 on text and labels) with icon and grid parts untouched; a switch either way
restyles box and caption, leaves icon strokes, returns their text ids and re-marks the frame; a new clean frame carries
`arcStyle`, a hand-drawn one none; an update with `kind` sets `customData.kind`; `facesToLoad` includes family 9 and
every letter of a lanes entry; `withReadableFont` leaves family 9 alone. Scenario `board-clean-look` steps 1, 3 and 4
show it; `board-graph-layout` still passes.

### Task 10: The answer box's input on the canvas
**Depends on:** Task 9 (uses `measureTexts`), Task 1 (uses `RpcApi.BoardAnswerSendCommand`)
**Model:** sonnet
**Files:** `frontend/app/view/boards/boardanswerbox.ts`, `frontend/app/view/boards/boardanswerbox.test.ts`, `frontend/app/view/boards/boardanswerinput.tsx`, `frontend/app/view/boards/boardcanvas.tsx`

§7's input. Pure `boardanswerbox.ts`: the answer box under a scene point, an answer box's parts (box, words text,
question, hint, sent, unanswered), and the commit (trim; empty → hint back in grey; unchanged → nothing; new words →
words in `#1e1e1e` with versions bumped, and a send when they differ from `sent`), and marking `sent`.
`boardanswerinput.tsx`: the field `[data-board-answer-input="<box id>"]` drawn over the box like the pointer glow,
following pan and zoom through the canvas's view store, Enter / Shift+Enter / blur / Escape as §7 says, in theme tokens
(no raw colors in the component). `boardcanvas.tsx`: a double-click on an answer box, in view or edit mode, opens it and
keeps Excalidraw's own text editor shut; the commit updates the scene (measured with `measureTexts` so the box grows),
saves, calls `BoardAnswerSendCommand` with the box's frame as `drawingid`, sets `sent` once it returns; a failure shows
`[data-board-answer-error]` under the box with the reason until the next commit, and `sent` stays.

Acceptance: `npx vitest run frontend/app/view/boards/boardanswerbox.test.ts`: the hit test finds a box at its edges and
not its question; the commit cases above, each with what it sends (none for empty, unchanged, or words equal to
`sent`); `sent` marking bumps the box's version. Scenario `board-clean-look` steps 5 and 6 show it.

### Task 11: Answers in Chat and in the board's History
**Depends on:** Task 1 (uses `BoardTurn.answerto` in `gotypes.d.ts` and the strings `AnswerMarker` writes)
**Model:** sonnet
**Files:** `frontend/app/view/boards/boardforwardmarker.ts`, `frontend/app/view/boards/boardforwardmarker.test.ts`, `frontend/app/view/agents/chatboard.ts`, `frontend/app/view/agents/chatboard.test.ts`, `frontend/app/view/agents/chatboardcard.tsx`, `frontend/app/view/boards/boardtalkmodel.ts`, `frontend/app/view/boards/boardtalkmodel.test.ts`, `frontend/app/view/boards/boardhistory.tsx`

`parseBoardForward` also reads the answer marker (§7), returning `answerTo` and the words as `question`, with the same
rules for a quote or ` · turn ` in the board name; `wordsOf` drops either marker line. `forwardChip` reads
`answer on <board> · to <question>` for an answer, and the chip carries `data-chat-board-chip-answer`. The board's History
row reads an answer turn (`kind: "answer"`) as `Answer: <question>`, its words as the brief, by you, the agent's reply
as its detail once `forward.reply` is in, and the forwarded and agent-gone states as a forwarded question's. The status
line is left as it is (§7).

Acceptance: `npx vitest run frontend/app/view/boards/boardforwardmarker.test.ts frontend/app/view/agents/chatboard.test.ts frontend/app/view/boards/boardtalkmodel.test.ts`:
the exact strings `AnswerMarker` writes (taken from `pkg/boardforward/boardforward_test.go`) parse, a malformed one does
not, the board-question cases still pass; the answer chip text; an answer turn's History row in each state (sent with no
reply, replied, agentgone with its reason). Scenario `board-clean-look` step 7 shows it; `boards-chat` still passes.

### Task 12: The scenario, CHANGELOG and hand-checks
**Depends on:** none
**Model:** sonnet
**Files:** `scripts/cdp/scenarios-board-clean-look.mjs`, `scripts/cdp/scenarios.mjs`, `scripts/cdp/boards-fixtures.mjs`, `CHANGELOG.md`, `docs/hand-checks.md`

Write scenario `board-clean-look` with the seven steps listed in this plan's header, on the pattern of
`scenarios-boards-graph.mjs` and `scenarios-board-new-shapes.mjs` (fixture agent, stubbed board commands, answers as Go
normalizes them, with the §1 hex written out literally), using the selectors the shared contracts fix; register it in
`scenarios.mjs`; stub `BoardAnswerSendCommand` in `boards-fixtures.mjs` (recorded, able to fail once on request,
appending the answer turn to the fixture talk as wavesrv does). Step 1 takes the What's new picture with
`h.whatsnewShot("board-clean-look", { selector })`, guarded as `scenarios-btw-side-chat.mjs` guards it. Step 7 puts the
marker into the fixture agent's transcript the way `boards-chat` does for a forwarded question. CHANGELOG under
Unreleased → Added: one line, for the person, on clean status boards with lanes, tables and answer boxes on the board,
ending `<!-- big --> <!-- shot: none -->` (§9). `docs/hand-checks.md`: `(arcterm)` lines to swap `shot: none` for the
picture Final wrote (`public/whatsnew/<version>-board-clean-look.webp`), and to ask the `thesis-status` board again as a
lane board and judge it against the claude.ai whiteboard.

Acceptance: `node --check scripts/cdp/scenarios-board-clean-look.mjs`; `npx vitest run frontend/app/cockpit/whatsnew.test.ts`
passes with the new line; `node -e "import('./scripts/cdp/scenarios.mjs').then((m) => process.exit(m.SCENARIOS.some((s) => s.name === 'board-clean-look') ? 0 : 1))"`
exits 0. The scenario itself runs in Final.
