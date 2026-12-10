# Icons on the board

The drawer gets ~100 hand-drawn icons: a generated table (`pkg/boarddrawer/icons.json`) that Go embeds and expands into
plain Excalidraw shapes for an `add` `icon` entry and for a graph node's `icon` key; the board lays an icon node out as
a large icon with its label under it, arrows bound to a transparent holder. Every decision the tasks rely on (table
shape, catalog, colors, sizes, wire keys, summary line) is in the spec's "The builder's decisions" section: follow it
exactly. The design folder's `Libraries.dc.html` is reference material (the survey of 13 downloaded libraries the
two used ones were picked from), not a board the result must match: the plan has no Prototype line, and only
`Placement.dc.html` describes the result, which step 4 of `board-graph-layout` shows.

**Spec:** `docs/superpowers/specs/2026-12-09-board-icons-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/boarddrawer`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs board-graph-layout`

### Task 1: The icon table and its generator
**Depends on:** none
**Files:** `scripts/gen-board-icons.mjs`, `scripts/gen-board-icons.test.mjs`, `scripts/board-icons/mateuszbaransanok_it-icons.excalidrawlib`, `scripts/board-icons/dwelle_network-topology-icons.excalidrawlib`, `scripts/board-icons/LICENSE`, `pkg/boarddrawer/icons.json`

Copy the two libraries and `LICENSE-excalidraw-libraries` (as `LICENSE`) from
`D:/work/arcterm/.superpowers/design/board-icons/libs/` into `scripts/board-icons/`. Write the generator (4-space,
hand-formatted, no prettier) with its pure parts exported for the test: SVG path parsing and flattening, Lucide node
to elements, library item to elements (text dropped), normalization into the 64×64 box, and the table build from the
spec's two name maps. `node scripts/gen-board-icons.mjs` writes `pkg/boarddrawer/icons.json` in the spec's shape
(sorted keys, 2-decimal numbers, no stroke style, ids or groups). Commit the generated file.

Acceptance (`npx vitest run scripts/gen-board-icons.test.mjs`):
- a path with `A` and `C` commands flattens to the expected point count, a relative path matches its absolute twin, `Z`
  closes the line; `circle`→`ellipse`, `rect rx`→`rectangle` with `roundness`, an unknown tag throws
- a library item's `text` elements are dropped and an item left empty throws
- every element of every icon lies inside 0..64 on both axes, and each icon's bounds touch 0 and 64 on its longer axis
- the table has exactly the spec's 106 names, each `^[a-z0-9]+(-[a-z0-9]+)*$`, with the spec's source for each (server
  and firewall from `it-icons`)
- rebuilding the table in the test equals the committed `pkg/boarddrawer/icons.json` (a drift check)

### Task 2: Go expands icons in add and in graph nodes, and the drawer prompt names them
**Depends on:** Task 1 (embeds `pkg/boarddrawer/icons.json`)
**Files:** `pkg/boarddrawer/icon.go`, `pkg/boarddrawer/icon_test.go`, `pkg/boarddrawer/answer.go`, `pkg/boarddrawer/answer_test.go`, `pkg/boarddrawer/graph.go`, `pkg/boarddrawer/graph_test.go`, `pkg/boarddrawer/prompt.go`, `pkg/boarddrawer/prompt_test.go`, `pkg/boarddrawer/drawer-prompt.md`, `CHANGELOG.md`

`icon.go` embeds the table (`//go:embed icons.json`) and owns one expansion function used by both paths: name, origin,
size, stroke, fill → skeletons with `strokeWidth: 2`, `roughness: 1` and the spec's color rule. `ParseAnswer` accepts
`type: "icon"` in `add` (add it to `skeletonTypes` and the refusal message), counts it as one entry, and expands it after
`expandCharts` the way a chart is. Trap: `skeletonEntry.Label` is `*struct{Text}`, and an icon entry's `label` is a
plain string, so `checkAdd`'s decode would refuse it as "not a shape"; decode `label` as `json.RawMessage` (or decode
icon entries apart) so a string label on an icon passes and a box's or arrow's `{"text"}` label still reads (holder with `customData: {"icon": name}`, strokes `<id>-icon-<n>`, label `<id>-label`
wrapped at 16 characters, one group `<id>-<hex>` from `groupSuffix`; a made id already in `add` is refused; unknown name
→ the labelled rectangle and a `log.Printf`). A graph node may carry `icon`: `checkGraph` stays as is; before
`a.Graph` is compacted, rewrite the graph JSON (nodes as `map[string]json.RawMessage`, every other key kept) to add
`iconElements` and `iconGroup` for a known name, or drop `icon` for an unknown one, logging it. `drawer-prompt.md` gains
the "Icons" part the spec describes (when: only a few main boxes, a fitting name; `add` entry and graph key with one
example each; edit: remove holder, label and every `parts` id and add a new entry to move or restyle, `update` the label's
`text` to reword) and an `[ICONS]` placeholder that `firstPrompt` fills with the sorted names. CHANGELOG: one plain
`Added` line under the top section, written for the person (the drawer draws a few main boxes as hand-drawn icons).

Acceptance (`go test ./pkg/boarddrawer -run 'TestIcon|TestParseAnswerIcon|TestGraphIcon|TestPrompt'`):
- an `add` icon of a Lucide name and of an `it-icons` name lands as holder + parts + label, all in one group; the holder
  keeps the entry's id, is transparent and carries `customData.icon`; parts sit inside the holder at `size / 64` scale
  (`size: 128` doubles them, `size: 500` clamps to 160); the label sits under the icon, inside the holder
- an `add` icon with a string `label` passes `checkAdd` and lands with that label; a rectangle's `{"text"}` label
  still lands as before
- an `add` arrow bound to an icon's id passes `checkAdd`; the icon counts as one toward `MaxShapes`
- `strokeColor` reaches every part and the label; `backgroundColor` fills closed parts `solid` and replaces table fills;
  with neither, no part has `strokeColor` and table fills stay
- an unknown name in `add` becomes one labelled rectangle; a made id clashing with an `add` id is refused
- a graph node with a known icon comes back in `Answer.Graph` with `iconElements` (64 box, colors applied, no ids) and
  `iconGroup`, its other keys (`strokeColor`, `link`, `group`) unchanged; an unknown icon key is dropped and the answer
  is not refused
- the first prompt lists every table name and keeps no literal `[ICONS]`

### Task 3: The scene summary lists an icon as one line
**Depends on:** none
**Files:** `pkg/boarddrawer/scene.go`, `pkg/boarddrawer/scene_test.go`

`customData` gains `Icon string` (read from `customData.icon`). `SceneSummary` writes the spec's one icon line for each
live holder in place of the holder, its parts and its label (`type: "icon"`, `icon`, `label`, `text`, `parts`, `group`,
`frame`, `locked`), while `Types`, `FrameOf`, `Locked` and `Shapes` still cover every element. Members are found by the
holder's innermost group (`groupIds[0]`); the line's `group` is the holder's outermost group, as on every other
line (the icon's own group unless the person grouped it with more by hand). `selected` is set when the holder or any
member is among the selected ids. A stroke whose group was taken apart by hand is listed as a plain line again.

Acceptance (`go test ./pkg/boarddrawer -run 'TestSceneSummaryIcon'`):
- a board with one icon (holder, 3 strokes, label) and a plain box gives two lines: the icon line with the label's text
  and id, the 3 part ids and the group, and the box's line
- `Types` and `FrameOf` hold all five icon ids; a selected part (holder not selected) marks the icon line `selected`;
  an icon grouped by hand with a box carries the outer group on its line; a locked part marks the icon line `locked` and is in `Locked`
- a stroke not in the holder's group is its own line; a deleted holder lists its live strokes as plain lines

### Task 4: The board lays out icon nodes, and the graph scenario shows them
**Depends on:** Task 1 (the scenario fixture reads `pkg/boarddrawer/icons.json`)
**Files:** `frontend/app/view/boards/boardlayout.ts`, `frontend/app/view/boards/boardlayout.test.ts`, `frontend/app/view/boards/boardconvert.ts`, `scripts/cdp/scenarios-boards-graph.mjs`, `scripts/cdp/boards-fixtures.mjs`

`GraphNode` gains `icon?: string`, `iconElements?` (skeletons without ids) and `iconGroup?: string`; `parseBoardGraph`
keeps them (an `iconElements` that is not an array drops all three). For a node with `iconElements`, `nodeSize` gives
the holder's size (label broken at `ICON_LABEL_MAX_WIDTH = 160`) and `toSkeletons` emits the transparent holder (node
id, `customData: {icon}`, the node's `link`), the elements offset into the cell, and the centred free-text label, all
with `groupIds: [iconGroup]`; other nodes are unchanged. Edges keep binding to the node id. Make sure `customData` on a
skeleton survives `convertToExcalidrawElements` with `regenerateIds` (change `boardconvert.ts` only if it does not): no vitest loads the Excalidraw runtime
(`boardapplier.test.ts` mocks `./boardconvert`), so the CDP step is what shows survival and binding.

Acceptance:
- `npx vitest run frontend/app/view/boards/boardlayout.test.ts`: an icon node's holder is the dagre cell, every icon
  element and the label lie inside it, the label is below every icon element, all share `iconGroup`; a plain node in the
  same graph is unchanged; `parseBoardGraph` keeps the icon keys and drops malformed ones; on `layoutAnswer`'s output
  the holder's id is the node id and carries `customData: {icon}`, and an edge's arrow has `start.id`/`end.id` equal to
  the icon node's id
- scenario `board-graph-layout` gains step 4, "a graph with icon nodes and an add icon lands": its fixture builds a graph
  answer whose 3 icon nodes (`database`, `bot`, `shield-check`; one with `strokeColor`) carry `iconElements` from
  `pkg/boarddrawer/icons.json` as Go sends them, plus 2 plain nodes, and one `add` icon expanded as Go expands it, joined
  by an `add` arrow. It checks on the landed file (the only place `customData` surviving conversion and arrow binding are shown): each holder is transparent with `customData.icon`, its strokes share
  its group, its label sits below the strokes, every arrow touching an icon node is bound to its holder, the colored
  icon's strokes carry the color, and `textOverlaps` finds nothing; it takes the shot `board-graph-layout-icons.png`.
  Steps 1–3 still pass.
