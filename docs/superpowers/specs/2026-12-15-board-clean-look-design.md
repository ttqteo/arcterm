# Board: the clean look of the Claude whiteboard

Date: 2026-12-15. Status: design, from a brainstorm (`.superpowers/brainstorm/board-clean-look/brainstorm.json`). The
decisions made while planning the build are in the last section, "Decisions made in planning"; where it is more exact
than the sections above, it stands.

## Why

The person drew a status board of their thesis experiments on the claude.ai Whiteboard: lanes in a grid, clean cards
with a bold status line, four status colors, a table and an answer box under a question. The same board drawn on the
arc board (`thesis-status`, `board:aa4506c0`, 18 cards in 6 groups) reads much worse. The arc board should read as
clearly, and stay what it is: local, in the project, drawn from an agent's Chat.

## What the board does today

- Every shape gets `roughness: 1` and sharp corners (`frontend/app/view/boards/boardmodel.ts:132-138`).
- A `graph` is placed by dagre (`boardlayout.ts:11`, `runDagre`, `compound: true`, `setParent` per node): one long flow
  along the arrows, each group drawn around wherever its nodes land. Lanes in a grid can't be asked for; a group with no
  arrows to the rest floats to an edge.
- An Excalidraw label has one size and one weight, so a card can't have a bold status line.
- The drawer is a sonnet session (`pkg/boarddrawer/runner.go:90`). Its prompt (`drawer-prompt.md`) asks for short
  drawings with a handful of boxes, and has no rules on color or style.
- The dark theme is Excalidraw's own: it inverts the whole canvas with a CSS filter (`boardcanvas.tsx:1557`,
  `boardshot.ts:6`). A scene stores colors as hex, so `@theme` tokens can't reach a shape. The pastel fills on the
  thesis-status board turn dull and dark under the filter.
- A chart is an `add` entry that Arc lays out itself, as plain shapes in one Excalidraw group
  (`pkg/boarddrawer/chart.go`, `chartShapes`). That is the pattern the new elements follow.

What the claude.ai Whiteboard does, for reference (its type's instructions, read with `describe_type`): the main model
places every element by arithmetic from fixed gaps (24 between neighbours, 64 where an arrow runs, 144 where it carries
a label); a title and a summary come first; at most four color meanings, each named in words; one strong fill; a
comparison is a table, never a grid of boxes. Its renderer has sections, tables, bold text and answer fields. Arc takes
the ideas, written in its own words, not the text.

## The design

### Scope

All four: drawer rules, lane boards with a clean style and status cards, tables, and answer boxes.

### Style per drawing

Each drawing has a style, `clean` or `hand-drawn`. The drawer picks it: clean for status boards, tables and dashboards;
hand-drawn for flows and ideas. The agent can ask for one in its request. The style is kept on the drawing's frame, and
every shape the drawing gets later, by edit or graph redraw, takes it.

A clean drawing draws every shape with `roughness: 0`, rounded corners on rectangles, a 1px stroke, and text in Nunito
(the board already uses Nunito for Vietnamese text, `boardmodel.ts:201`). [Changed in planning: the app serves Nunito
as a hand-drawn face, so clean text is in Liberation Sans served as Arimo; see "Decisions made in planning", §2.] Icons
stay hand-drawn, so a clean drawing
uses no icons. A hand-drawn drawing is today's look.

**Agent's call (builder question 4):** an edit may switch a drawing's style (the answer carries the new style), and the
switch restyles every shape the drawing already has: roughness, corners, stroke width and font. Icons in a drawing
switched to clean keep their own look. "Every shape the drawing gets later" means the drawer's and a graph's shapes
only; shapes the person draws by hand in Edit mode keep Excalidraw's own defaults. The `thesis-status` board is fixed by
drawing a new lane board, since a graph and a lane board are different elements.

### Lane board

A new `add` element. The drawer lists the lanes and each lane's cards in order; it gives no `x`, `y`, `width` or
`height` inside it. Arc places the lanes on a grid with fixed gaps and measured text (`breakLabel`, `MeasureLabel` in
`boardlayout.ts`), with no graph engine, as plain shapes in one Excalidraw group that moves as one, the way a chart is
built. Arrows run inside a lane or between named cards, as straight bound arrows. A lane board is always clean.

**Agent's call (builder question 1, second half):** a lane board is fixed once drawn. It keeps its spec (lanes, cards,
kinds, arrows) in `customData` on its shapes, so the drawer sees it in the board it reads. Adding or removing a card or
a lane, or a title that outgrows its card, is a drawer edit that sends the whole lane board again, as a table's new row
does; Arc lays it out again in the same place, and a card the person moved by hand goes back to its slot.

### Status cards

A card has a kind: `done`, `bad`, `active` or `waiting`. Arc maps each kind to one fill, chosen as hex that reads well
in the light theme and under the dark theme's inversion. The drawer names a kind, never a hex. The status word on the
card stays free text (Xong, Đã rút, Chờ).

A card is a rounded box holding up to three text elements: the title, the status word one size larger, and a detail
line (a number, a date). All sit in the lane board's group. Words change with `wsh board set-text`, as today.

A status change after the lane board lands (Chờ → Xong) keeps to the card. Each card keeps its kind in `customData`.
`wsh board set-text` takes an optional kind with the new word (for example `--kind done`), and a drawer `update` may
give `kind` in place of a color. Arc maps the kind to its fill and refills the card's box; neither path ever carries a
hex. The common edit stays one cheap `set-text`, with no drawer turn. (Builder question 1, your answer.)

### Tables

A new `add` element: `{type: "table", columns, rows, fills}`. Arc sizes each column to its longest measured text,
draws the header row with a soft fill and a thin line between rows, and fills a cell by one of the four kinds when
asked. It is one Excalidraw group of rectangles and texts, like a chart, and is always clean. A word in a cell changes
with `set-text`; a new row or column is a drawer edit that sends the whole table again. The table shares its grid code
with the lane board.

### Answer boxes

The drawer adds an `answer` element: a question line and, under it, an empty box with grey hint text ("A number"). The
person double-clicks the box and types, as they edit any Excalidraw text. When they leave the box with new words in it,
the answer stays on the board and one message goes to the board's agent in Chat:
`[Answer on board <name> · <question>] <their words>`. A board whose agent has ended only keeps the answer; the next
agent that takes the board over reads it with the shapes.

**Agent's call (builder question 2, second half):** "ended" is the forward's `agentgone` case: the agent's tab is
closed. An agent that is idle or asleep still gets the answer.

**Agent's call (builder question 3):** the answer element marks its parts in `customData` (`role: answer`, the
question's text, the last words sent). `wsh board shapes` and the board the drawer reads show it as one line,
`<id> answer to "<question>": <words>`, or `<id> answer to "<question>": (unanswered)` while the box holds only its
hint. An answer edited after it was sent is sent again when its words differ from the last words sent.

**How it reaches the agent (builder question 2, your answer): reuse the board forward.** An answer is a turn in the
board talk, sent through `pkg/boardforward` like any other board turn, with a new turn kind for answers and the
`[Answer on board …]` heading as its own marker format. It waits while the agent has a question or permission prompt
open, so no answer is lost. Chat shows it with the board-turn chip. The agent's reply is copied back onto the board turn,
so the person sees it on the board.

### Drawer rules

`drawer-prompt.md` gets a short style section, in Arc's own words:

- A drawing that reports (a status board, results) starts with a one-line summary under the frame title: the main
  point and any conclusion.
- At most four color meanings in one drawing, each named in words on the thing or in its lane title. What has no
  meaning stays plain.
- Fixed gaps: about 24 between neighbours, 64 where an arrow runs, 144 where the arrow has a label.
- One strong fill, on what matters most.
- A point-by-point comparison is a table, never a grid of boxes.
- Pick the style: clean for status boards, tables and dashboards; hand-drawn for flows and ideas.

The one-idea, handful-of-boxes rule stays for hand-drawn drawings. A lane board or a table may hold more, up to the
200-entry cap (a lane board, a table and an answer each count as one entry, as a chart does).

The cockpit skill (`skills/cockpit/SKILL.md`, "Drawing on a board") gets one line: a status or progress summary is
asked for as a lane board, with each card's kind.

## For the builder

- **The fills per kind.** Pick the exact hex for `done`, `bad`, `active`, `waiting` and the table header, and check them
  in the light theme and under the dark inversion.
- **Schemas and checks in Go.** The `add` schemas for `lanes`, `table` and `answer`, and their checks in
  `pkg/boarddrawer` next to `chart.go`, with Go tests. A wrong entry is refused with a reason the drawer can fix.
- **Where the style lives.** On the frame; a graph redraw and an edit keep it.
- **Layout as pure `.ts`** with tests beside it: lane board, table, card stacking, clean styling.
- **Answers.** Catch an answer edit through Excalidraw's change on that element, once per leave, and send it as a board
  turn through `pkg/boardforward` (new turn kind, its own marker format, the Chat chip for it). Nothing is sent for a
  box left empty or unchanged.
- **Check on screen.** A CDP scenario of its own draws a lane board, a table and an answer box, types an answer, and
  finds the Chat message.
- **CHANGELOG.** Lines under Added: clean status boards with lanes, tables, and answer boxes on the board.

## Decisions made in planning

Made by the lead of the autonomous run that builds this (2026-12-15), each with why. The formats here are contracts
between the plan's tasks: Go writes and checks them, TypeScript lays them out, `wsh` and the drawer read them back.

### 1. The fills per kind

| kind | fill | light theme, text on it | dark theme (after `invert(93%) hue-rotate(180deg)`) |
|---|---|---|---|
| `done` | `#8ce99a` | 11.3:1 | `#01510d`, text 6.5:1, 1.9× the ground |
| `bad` | `#ffa8a8` | 9.1:1 | `#883d3d`, text 5.1:1, 2.5× the ground |
| `active` | `#74c0fc` | 8.5:1 | `#1b5c90`, text 4.7:1, 2.7× the ground |
| `waiting` | `#fcc419` | 10.4:1 | `#754500`, text 5.4:1, 2.3× the ground |
| table header | `#dee2e6` | 12.8:1 | `#282c2f`, text 9.5:1 (soft on purpose) |

Text stays `#1e1e1e`; outlines are `#868e96`; a detail line and an answer's hint are `#868e96`.

Why: Excalidraw's dark theme inverts the canvas. The pastels the thesis board used (`#b2f2bb`, `#ffc9c9`, `#d0ebff`)
keep their text contrast under it but land within 1.1–1.5× of the dark ground, which is the "dull and dark" the person
saw. One step stronger (Open Color 3–4, yellow 6) keeps text above 4.5:1 in both themes and stands 1.9–2.7× off the dark
ground. The numbers come from the CSS filter's matrices on sRGB (computed in planning; the table is pinned by a Go test).

**Where the kinds live:** a leaf Go package, `pkg/boardkind` (`Fill(kind) (hex string, ok bool)`, `Kinds`), the one
source. Go writes the hex into every entry it hands the board (`fill` on a card or a table fill, `backgroundColor` on an
update), and `wsh board set-text --kind` reads it there. TypeScript never maps a kind to a color. Why: `wsh` cannot import
`pkg/boarddrawer` (it pulls in `consult` and `agentobserve`), and the file must be right without the frontend.

### 2. Style per drawing

- The drawer's reply takes a top-level `"style": "clean" | "hand-drawn"` (optional). Go refuses any other value and
  carries it on `Answer.Style` and the wire's `BoardAnswer.Style` (`style`). Ignored on a move or a question.
- The style lives on the drawing's frame: `customData.arcStyle = "clean"`. No key means hand-drawn, so every drawing on
  the board today reads as it does.
- The style a landing draws in: the answer's `style`, else (an edit, a graph redraw) the frame's, else hand-drawn.
- **Clean** is `roughness: 0`, rectangles `roundness: {type: 3}` (Excalidraw's adaptive radius), `strokeWidth: 1` unless
  the entry sets one, and text (free text and labels) in the clean face, Excalidraw's family 9 ("Liberation Sans"),
  which the app serves as Arimo (below). **Hand-drawn** is today's skeleton as it comes; restyling an existing shape to
  hand-drawn sets `roughness: 1`, `roundness: null` on rectangles, `strokeWidth: 2` and Excalifont (5), and
  `withReadableFont` then turns Vietnamese text to Nunito as it does today.
- **The clean face (changed in plan review, replacing "Nunito" above and in "Style per drawing").** The app serves
  Nunito's files as Shantell Sans, a hand-drawn marker face (`frontend/tauri/vite.config.ts`), so text in family 6 reads
  hand-written: Nunito cannot be the clean face. Excalidraw's Liberation Sans file has no ơ ư ạ ế… (checked: 92 of the 134
  Vietnamese letters, both cases, missing), and its Helvetica (2) is a `local` system face that Windows may not resolve. So the app
  serves Arimo in place of `Liberation/LiberationSans-Regular.woff2`, the way it serves Shantell Sans for Nunito: Arimo
  (SIL OFL 1.1, `@fontsource/arimo` 5.3.1) is metric-compatible with Liberation Sans (2048 units, ascent 1854, descent
  −434, checked), so Excalidraw's own metrics for family 9 lay it out right, and its latin, latin-ext and vietnamese
  subsets merged into one woff2 (Liberation is registered as one file with no unicode range) hold every Vietnamese
  letter in about 60 KB. `withReadableFont` turns only families 1 and 5, so clean text stays in 9.
- **Changed after use (2026-12-15): the clean face is Be Vietnam Pro, and hand-drawn text is always Nunito.** Arimo
  read as Arial. Excalidraw measures a line's width in the loaded face (`canvas.measureText`) and takes only the
  baseline and line height from its numbers for family 9, so the face need not be metric-compatible: Be Vietnam Pro
  Regular (OFL 1.1, google/fonts) cut to fontsource's latin, latin-ext and vietnamese ranges, 35 KB, sits 0.02 em off
  that baseline. And a hand-drawn board read in Excalifont when its text was English and in Shantell Sans (Nunito) when
  any was Vietnamese: `withReadableFont` now turns every text in families 1 and 5 to Nunito, and a text the person adds
  starts in it (`currentItemFontFamily`), so a hand-drawn board has one face whatever its language. A restyle to
  hand-drawn still sets Excalifont, which the same pass turns.
- **Changed again (2026-12-16): the clean face is Shantell Sans too.** The person wanted one face on every board, the
  hand-written one. Family 9 stays the clean text's family (the restyles and `withReadableFont` tell the styles apart by
  it); only the file served for Liberation Sans changed: Shantell Sans instanced at Regular and cut to one 60 KB woff2
  of the latin, latin-ext and vietnamese ranges. Centred in family 9's 1.15 line, its baseline is 0.004 em from where
  its own metrics would put it. A clean drawing now differs from a hand-drawn one by its shapes (roughness 0, stroke 1,
  rounded) and the grid layouts, not its letters.
- Clean styling is applied to the skeletons before they are converted (so text is measured in the clean face when it
  lands); icon holders and their parts, and the parts of a lane board, table or answer box (always clean already), are
  left alone.
- An edit whose `style` differs from its frame's switches the drawing: every shape the drawing already holds is
  restyled (roughness, corners, stroke width, font; icons and grid parts excepted), its text is measured again, and the
  frame's mark changes. A label an update adds in a clean drawing is in the clean face.
- The drawer reads a clean drawing's frame line with `"style":"clean"`, so it knows what an edit draws in.

### 3. Lane boards, tables and answer boxes: the add entries

Each is one `add` entry (one entry against the 200 cap, as a chart is). Go checks it and normalizes it (trims, adds the
kind's `fill`, fills in defaults) and leaves it in `add`; the board lays it out in TypeScript (`boardgrid.ts`) over text
measured in the clean face, before the add is converted, the way a graph is laid out. Go never expands it. Why: the spec wants
measured text (`breakLabel`, `MeasureLabel`), which only the canvas has; a chart's guessed widths are fine for a chart's
short labels, not for card titles in Vietnamese.

**Lane board**, as the drawer writes it:

```json
{"type":"lanes","id":"s","x":0,"y":0,"columns":3,
 "lanes":[{"title":"RQ1 · baseline","cards":[{"id":"c1","title":"Run 1","status":"Xong","kind":"done","detail":"42%"}]}],
 "arrows":[{"from":"c1","to":"c2","label":"feeds"}]}
```

- `x`, `y` required (the top-left), except on a replace (below). `columns` optional, 1–6: lanes per grid row; absent, a
  board of up to 4 lanes is one row, more go 3 to a row.
- 1–12 lanes, each with a non-empty `title` and 0–40 cards; at most 100 cards in all.
- A card: `id` (non-empty, unique in the lane board), `title` (non-empty), optional `status`, `detail`, `kind` (`done`,
  `bad`, `active`, `waiting`). Unknown keys on a card are ignored, so the drawer can copy a card from the board's line.
- `arrows` optional: each names two different cards of this lane board by `from` and `to`, with an optional `label`.
- Normalized: each card with a kind gets `fill` (its hex); `columns` filled in.

**Table:**

```json
{"type":"table","id":"t","x":0,"y":0,"columns":["Run","Pass","Note"],
 "rows":[["baseline","42%",""],["LLM","61%","best"]],"fills":[{"row":2,"col":2,"kind":"done"},{"row":1,"kind":"bad"}]}
```

- `x`, `y` required except on a replace. 1–10 `columns`, each a non-empty string. 1–60 `rows`, each exactly as many
  strings as there are columns (a cell may be ""). `fills` optional: `row` 1-based among the data rows, `col` 1-based
  (absent: the whole row), `kind` one of the four. Normalized: each fill gets `fill` (its hex).

**Answer box:**

```json
{"type":"answer","id":"a","x":0,"y":0,"question":"How many runs a day?","hint":"A number","width":320}
```

- `x`, `y`, `question` (non-empty) required; `hint` optional (default `Type here`); `width` optional, 160–640, default
  320. Normalized with the defaults filled in.

Every reason Go gives for a refused entry names the entry and what to fix (`the lane board "s" has a card with no
title`), as `parseChart`'s do.

### 4. How they land: shapes, groups and roles

`boardgrid.ts` turns an entry into skeletons: plain rectangles, texts, lines and arrows in one Excalidraw group
(`groupIds: [<group>]`, the group made unique per landing, as a chart's is), all clean, all text in the clean face (9). Each part
carries `customData.role`, the contract Go and `wsh` read back. Indices are 1-based; the table's header row is row 0.

| role | element | other customData |
|---|---|---|
| `lanes` | the lane board's holder: a transparent rectangle over the whole board, keeps the entry's id | `columns` |
| `lane` | a lane's box (rounded rectangle, no fill) | `lane` |
| `lane-title` | a lane's title (text, 20) | `lane` |
| `card` | a card's box (rounded rectangle, filled by its kind, none without one) | `lane`, `card`, `kind` (when it has one) |
| `card-title`, `card-status`, `card-detail` | a card's texts: title 16, status 20 (the bold status line), detail 14 in grey | `lane`, `card` |
| `lane-arrow` | an arrow between two cards, bound at both ends, straight | (its label is bound text) |
| `table` | the table's holder: a transparent rectangle over the table, keeps the entry's id | |
| `table-header` | the header row's fill | |
| `table-line` | the line under a row (not under the last) | |
| `cell` | a cell's text (16, left-aligned) | `row`, `col` |
| `cell-fill` | a filled cell's or row's box, no stroke | `row`, `col` (absent for a whole row), `kind` |
| `answer` | the answer box (rounded rectangle), its holder, keeps the entry's id | `question`, `hint`, `sent` (`""` until sent) |
| `answer-question` | the question's text over the box (16) | |

The answer's words are the box's bound text: the hint, in grey, until the person answers; their words, in `#1e1e1e`,
after. A grid's members are the live elements whose first group (`groupIds[0]`) is its holder's, its bound text going
with its container.

**Layout** (`boardgrid.ts`, pure, measured through a `MeasureAt = (text, fontSize) => {width, height}` the caller
supplies in the clean face; `breakLabel` is exported from `boardlayout.ts` for it):

- Gaps, from the Whiteboard's rule: 24 between neighbours, 64 where an arrow runs between them, 144 where that arrow has
  a label. In a lane, two cards an arrow joins are 64 (144) apart, others 24. Lanes in a grid are 24 apart, and the gap
  between two adjacent columns (or rows) grows to 64 (144) when an arrow joins cards across it. An arrow between lanes
  that are not neighbours keeps the gaps and may cross a lane.
- A card holds its texts stacked with 12 padding and 6 between lines; its words break at 296 (a card is 200–320
  wide). The cards of a lane, and the lanes of a grid column, share one width; the lanes of a grid row share one height.
  A lane has 16 padding, its title on top and its first card 16 under it.
- A table's column is as wide as its widest text (broken at 280) plus 12 a side; a row is as tall as its tallest text
  plus 8 a side.
- An answer: the question, broken at `width`, then 8 below it the box, `width` wide and at least 44 tall, its words
  left-aligned in it with 12 padding.

### 5. What the drawer reads, and how it changes them

`SceneSummary` folds each grid into one line at its holder (as it folds an icon), and keeps every member in `Types`,
`FrameOf` and `Locked`. The holder's type in `Types` becomes `lanes`, `table` or `answer`. `Scene` gains:

```go
// Grid is a lane board, a table or an answer box on the board: the shapes one add entry laid out, read as one line.
type Grid struct {
	Type    string   // "lanes" | "table" | "answer"
	X, Y    float64  // its holder's top-left, in board coordinates
	Members []string // its live elements, holder included, bound text left out (it goes with its container)
}
// Scene fields:
Grids  map[string]Grid   // holder id -> its grid
GridOf map[string]string // member id (holder included) -> holder id
Cards  map[string]bool   // the ids of lane-board cards (role card): what an update may give a kind
```

The lines (JSON keys in this order; `frame`, `group`, `selected`, `locked` as on any line):

```json
{"id":"<holder>","type":"lanes","x":0,"y":0,"w":900,"h":420,"columns":3,
 "lanes":[{"title":"RQ1","cards":[{"id":"<card box id>","title":"Run 1","status":"Xong","detail":"42%","kind":"done",
   "texts":{"title":"<id>","status":"<id>","detail":"<id>"}}]}],
 "arrows":[{"from":"<card box id>","to":"<card box id>","label":"feeds"}]}
{"id":"<holder>","type":"table","x":0,"y":0,"w":400,"h":120,"columns":["Run","Pass"],"rows":[["baseline","42%"]],
 "fills":[{"row":1,"col":2,"kind":"done"}],"ids":[["<header text id>","<id>"],["<cell text id>","<id>"]]}
{"id":"<box>","type":"answer","x":0,"y":0,"w":320,"h":44,"label":"answer to \"How many runs a day?\": 12"}
```

An unanswered box reads `answer to "<question>": (unanswered)` (its bound text still equals its `hint`). A frame line of a
clean drawing carries `"style":"clean"`.

**Changing a grid** (Go, in `ParseAnswer`):

- **Replace.** In an edit, a `lanes` or `table` add entry whose `id` names a grid of the same type in the edited drawing
  replaces it: Go adds every member to `remove` (not counted in `Removed`, so the turn does not read "90 removed") and,
  when the entry has no `x`/`y`, sets them to the old holder's. A card moved by hand goes back to its slot. An id that
  names a grid of another type is refused.
- **Remove.** Removing a holder's id removes the whole grid (Go adds its members). Removing one member is refused: "to
  remove it remove the lane board's id `<holder>`; to change its cards send the lane board again". Deleting a drawing
  still removes everything in it.
- **Update.** On a grid member only `text` (on its text elements), `link`, and `kind` (on a card) are allowed; any other
  key (a move, a size, a label, a color) is refused with "send the lane board (table) again". `kind` is allowed on a
  card only, must be one of the four, and never comes with `backgroundColor` ("give the kind, never a color"); Go
  rewrites it to `{"id","kind","backgroundColor":"<hex>"}`, and the board sets the card's fill and `customData.kind`.
  The answer box's words are the person's: an update cannot set them (`label` on an answer box is refused).

### 6. `wsh board set-text --kind` and `wsh board shapes`

- `--kind <done|bad|active|waiting>` applies to every pair of the call: each named shape must be a text of a lane-board
  card (`card-title`, `card-status`, `card-detail`); the card's box (same group, same `lane` and `card`) gets the kind's
  fill and `customData.kind`, its version bumped. A shape in no card, or an unknown kind, is an error and nothing is
  written.
- `wsh board shapes` lists an answer box as one row, `<box id> answer to "<question>": <words>` (or `(unanswered)`), and
  leaves its question text out. Every other row is as today.
- `wsh board set-text` refuses an answer box's row (added in plan review): its words are the person's answer, and
  writing them there would change the board without sending anything or moving `sent`. The error says so, and nothing
  is written.

### 7. Answers reach the agent

- **The input.** Boards open in view mode, where Excalidraw edits no text, so the answer box has an input of its own:
  a double-click on an answer box (view or edit mode) opens a text field over the box, drawn by the canvas like the
  pointer glow (following pan and zoom), with the words in it; Excalidraw's own text editor does not open there. Enter
  (Shift+Enter is a new line) or leaving the field commits; Escape closes it unchanged. Why not Excalidraw's own editor:
  view mode blocks it, and Excalidraw has no public call that starts editing a text, so the spec's double-click could
  not work on a board in its default mode. While the pointer is over an answer box, the zoomed-out "Read <part>" label
  does not show (`partUnder`), so a double-click there opens the field at any zoom (decided in the run's first fix
  round: the label covered a small box and took the double-click's first press, opening the part instead).
- **The commit** (pure, `boardanswerbox.ts`): words trimmed. Empty: the hint comes back, nothing is sent. The same as the
  box shows: nothing changes. New words: the box's bound text takes them (dark), measured again so the box grows to hold
  them, the board saves; when they differ from `sent`, one answer goes out, and `sent` is set once the call returns. A
  failed call shows to the person on the board and leaves `sent` as it was, so the next leave sends again.
- **The wire.** A new RPC, `BoardAnswerSendCommand(CommandBoardAnswerSendData{Project, BoardId, ShapeId, DrawingId,
  Question, Words})`. wavesrv makes a turn `Kind: "answer"` (`boarddrawer.KindAnswer`), `Question` = the words,
  `AnswerTo` = the question (a new `BoardTurn.AnswerTo`, `answerto`), `SelectedIds` = the box, `State: forwarded`,
  `Forward: {State: waiting}`, appends it to the talk, publishes it and calls `forwardBoardTurn`, as `rerouteToAgent`
  does. No drawer turn runs. A board with no agent, or one whose tab is gone, ends `agentgone` (the forwarder's own
  rule); the answer stays on the board either way.
- **The marker** (`boardforward.AnswerMarker(board, question, turnId, words)`):
  `[Answer on board "<board>" · <question> · turn <id>]` then a newline and the words. The question is one-lined. It
  keeps the spec's head and adds the board's quotes and the turn id, so `ReplyAfter` finds the agent's reply to it and
  the frontend reads it with the same rules as the board-question marker. The forwarder types the marker its turn's kind
  needs; `marks` knows both heads.
- A board-question reroute ("send the other way") and Retry refuse an answer turn.
- **Chat** reads the answer marker with `parseBoardForward` (its result gains `answerTo`) and draws the same chip over
  the person's words, reading `answer on <board> · to <question>`, marked `data-chat-board-chip-answer` for the scenario.
- **The board** shows an answer turn in History: `Answer: <question>` (in curly quotes, as History quotes the person's
  rows), the words as its brief, by you. Its state reads `Sent to the agent` while the forward waits or is sent,
  `Replied` with the agent's reply (copied onto the turn by the forwarder) as its detail, and `Not delivered` with the
  forward's reason when the agent is gone. Other forwarded rows read as before (decided by the lead when plan review's
  round 2 found History read neither the reply nor the reason). The status line under the canvas is left as it is:
  it shows only waiting, answering and failed turns, and a forwarded turn shows nothing there by design (changed in
  plan review; the first draft had the status line read the answer too).

### 8. The drawer prompt and the skill

`drawer-prompt.md` gets the style section of "Drawer rules" above, the three add entries with an example each, the
grid lines it reads and how to change them (replace by id, remove by id, `kind` in an update), the `style` key, and the
lifted size rule for lane boards and tables. Each new example reply must pass `ParseAnswer` (a test, as the icon
examples have). The cockpit skill's "Drawing on a board" gets the one line: a status or progress summary is asked for as
a lane board with each card's kind, and a status change is `wsh board set-text --kind <kind> <id> "<word>"`. Beside
its line on `[From board "<name>" · … · turn <id>]` messages, it says what a message headed
`[Answer on board "<name>" · <question> · turn <id>]` is: the person's answer, typed into an answer box on that board,
to the question the head names; treat it as their own message and reply in words (added in plan review).

### 9. What is not built here

- The `thesis-status` board is not redrawn: that needs the person's board and a real drawer turn. Once this lands, the
  person (or their agent) asks for it again as a lane board.
- The What's new line lands as `<!-- big --> <!-- shot: none -->`. The scenario takes the picture in Final
  (`h.whatsnewShot("board-clean-look", { selector })` on the landed lane board, as `scenarios-btw-side-chat.mjs` does),
  and a `docs/hand-checks.md` line swaps `shot: none` for the file it wrote: the run's workers run no CDP, so no task
  can commit the picture (changed in plan review).
