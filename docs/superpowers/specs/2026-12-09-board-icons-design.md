# Icons on the board

Brainstorm: `.superpowers/brainstorm/board-icons/brainstorm.json`. Mockup: `.superpowers/design/board-icons/project/Placement.dc.html`.

## Intent

A board's drawings are boxes with words in them today. The drawer gets an icon vocabulary so a drawing reads at a
glance and looks less uniform. Two sources are merged into one table: hand-drawn Excalidraw libraries first, Lucide
icons redrawn as hand-drawn shapes for every name the libraries lack.

## What exists today

- The drawer's `add` types are `rectangle`, `ellipse`, `diamond`, `text`, `line`, `arrow`, `chart`
  (`pkg/boarddrawer/answer.go:32`); graph nodes take `rectangle`, `ellipse`, `diamond` (`pkg/boarddrawer/graph.go:18`).
- `chart` is the precedent: one `add` entry that is not an Excalidraw skeleton, expanded in Go into plain shapes that
  share one group and count as one entry toward the 200-entry cap (`pkg/boarddrawer/chart.go`).
- Graphs are laid out in the frontend (`frontend/app/view/boards/boardlayout.ts`: `NodeShape`, `SHAPE_SCALE`).
- Excalidraw 0.18.1 binds arrows to rectangle, diamond, ellipse, image, frame and free text, never to a line or a group
  (`isBindableElement`).
- `lucide-react` 0.542 is a dependency; every icon exports `__iconNode`, a list of `path`/`circle`/`rect`/`ellipse`
  on a 24×24 grid (`node_modules/lucide-react/dist/esm/icons/*.js`).
- The board inverts its canvas in dark mode, so default black strokes show light.

## Decisions

### When the drawer uses an icon

The drawer adds icons on its own, without being asked, but only to a few main boxes of a drawing (usually 2–5), where
an icon fits the meaning (database, user, agent…). The other boxes stay plain labelled boxes.

### Placement

A box that gets an icon loses its outline: it becomes a large icon with its label underneath, and arrows join the
icon. Boxes without an icon are drawn as today. (Mockup: `Placement.dc.html`.)

### Sources and how they merge

One table of hand-drawn icons, built ahead of time. A name present in the chosen `.excalidrawlib` files takes that
library item; any other name takes the Lucide icon converted to Excalidraw `line`/`ellipse`/`rectangle` elements, so
every icon is made of ordinary, editable, rough-stroked elements. No images.

The drawer writes one entry per icon; Go expands it the way it expands a chart.

### The catalog

About 100 icons covering three areas:

- software and architecture: server, database, queue, API, browser, terminal, file, folder, cloud, git branch…
- AI and agents: bot, brain, prompt, tool, model, sparkles, chat…
- security and verification: shield, bug, lock, key, check, test tube, patch, target…

### The libraries

From `github.com/excalidraw/excalidraw-libraries` (MIT), two sets:

- `mateuszbaransanok/it-icons` (48 items): Document, Folder, Email, Model, Network, User, Firewall, Cloud, Database,
  Server, Host, Settings, Key, Timer…
- `dwelle/network-topology-icons` (10 items): Computer (three variants), VPN, Firewall, Server, Switch, Hub, Router,
  Client.

Downloaded copies, with the repo's LICENSE, are in `.superpowers/design/board-icons/libs/` (gitignored); the build
commits the two files it uses together with that LICENSE. Both are built only from `rectangle`, `ellipse`, `diamond`,
`line` and `text`. Several items carry words inside (the IT icons label themselves): those `text` elements are dropped,
since the label sits under the icon.

### Color

The node's (or the icon entry's) `strokeColor` colors every stroke of the icon and its label; its `backgroundColor`,
when given, fills the icon's closed areas. With neither, the icon keeps the board's default colors.

**Agent's call (builder question 4):** the generator normalizes roughness (1) and stroke width across all three
sources. With no `strokeColor`, strokes take the board's default color. An item's own fills (Network topology's 3D
shading) stay unless a `backgroundColor` is given, which replaces every fill.

### How the drawer writes an icon

- In a `graph`: a node takes an optional `icon` key, a name from the table. A node with an icon is laid out as a taller
  cell (icon 64×64, label under it) and drawn without the box outline.
- In `add`: `{"type":"icon","id","name","x","y","size"?,"label"?,"strokeColor"?,"backgroundColor"?}`, counting as one
  entry toward the 200 cap, like `chart`.
- Go expands the entry into: the icon's elements, sharing one group; a transparent `rectangle` that carries the
  entry's own `id`, so arrows bind to it (in `add` and in graph edges alike); and a `text` label under the icon.
- The drawer prompt (`pkg/boarddrawer/drawer-prompt.md`) gains the list of names and the rule: icons only on a few
  main boxes, a name that fits the meaning.
- **Agent's call (builder question 1):** Go is the table's only reader. A graph is laid out in the frontend, so for a
  graph node with an `icon`, Go attaches the icon's normalized elements to that node in the graph JSON it passes on, and
  `toSkeletons` (`boardlayout.ts`) moves them into the node's cell after dagre places it. The frontend does not bundle
  the table. Expansion tests are Go tests for `add` and for the attached graph JSON, plus a vitest beside
  `boardlayout.ts` for the placement.
- **Agent's call (builder question 3):** the transparent rectangle covers the icon and its label together, so in a
  top-to-bottom layout an incoming arrow meets the icon's top and an outgoing one leaves below the label, never
  through it. `nodeSize` gives dagre that whole cell.

### The table: generated and stored

- A node script, `scripts/gen-board-icons.mjs`, reads the two `.excalidrawlib` files and `__iconNode` from
  `lucide-react`, and writes the table (name → Excalidraw elements normalized into a 64×64 box) to a JSON file that Go
  embeds with `go:embed`. It runs when the table changes, never at app run time.
- Names are English, lowercase, hyphenated (`database`, `server`, `git-branch`). Where both libraries have a name
  (Server, Firewall) the IT icons item wins, for its flat style; Network topology contributes computer, vpn, switch,
  hub, router, client.
- Lucide fills the rest of the ~100 names: `path`, `circle`, `rect`, `ellipse` become `line`/`ellipse`/`rectangle`;
  arc (`A`) and curve commands are flattened into points.

### A name not in the table

Arc draws that node as a plain labelled rectangle, as today, and logs a line. The answer is not refused, since a
refusal costs a whole redraw.

**Agent's call (builder question 1):** Go checks names for `add` and `graph` alike: a graph node with an unknown name
loses its `icon` key, an `add` icon entry with one becomes a labelled rectangle.

### Editing an icon on the board

Decided (builder question 2): a landed icon is a group of loose shapes, like a chart.

- The expansion marks the transparent rectangle with `customData: {"icon": "<name>"}`; the frontend keeps the mark
  through conversion (ids are regenerated, `customData` is not).
- `SceneSummary` (`pkg/boarddrawer/scene.go`) lists each icon as one line: its name, its label, its group id and the
  id of its label `text`, instead of every stroke.
- The drawer prompt says, as it does for a chart: to move or remove an icon, move or remove every shape of its group;
  to change its words, `update` the label's `text`. `answer.go` gains no new edit rules.

## Left to the builder

- The exact ~100 names, and which source each comes from.
- The exact wording of an icon's summary line in `SceneSummary`.
- Icon size, how a long label wraps, and the spacing `boardlayout.ts` gives a node with an icon.
- Tests: Go tests for the expansion (like `chart_test.go`), a test for the table generator, and the board's CDP
  scenario updated to show a drawing with icons.
- `CHANGELOG.md`: one `Added` line for icons on the board.

## The builder's decisions (2026-12-09, autonomous run)

Each settles a point the sections above leave open; the reason follows each.

### The libraries in the repo

The two `.excalidrawlib` files and the excalidraw-libraries `LICENSE` are committed under `scripts/board-icons/`
(`mateuszbaransanok_it-icons.excalidrawlib`, `dwelle_network-topology-icons.excalidrawlib`, `LICENSE`). They are the
generator's input, not something Go or the frontend reads, so they sit beside the script.

### The table's shape

`pkg/boarddrawer/icons.json`, written by `scripts/gen-board-icons.mjs` with sorted keys and 2-decimal coordinates (so a
regeneration diffs cleanly):

```json
{ "<name>": { "source": "it-icons" | "network-topology" | "lucide",
              "elements": [ { "type": "rectangle|ellipse|diamond|line", "x": 0, "y": 0, "width": 0, "height": 0,
                              "points": [[0,0]], "angle": 0, "roundness": {"type": 3},
                              "backgroundColor": "#…", "fillStyle": "solid|hachure|cross-hatch" } ] } }
```

- Coordinates sit in a 64×64 box: the item's bounding box (its non-text elements) is scaled to fit, aspect ratio kept,
  and centered. `points` only on `line` (relative to its `x`, `y`, as Excalidraw keeps them); `angle`, `roundness`,
  `backgroundColor` and `fillStyle` only when the source sets them (a library item's non-transparent fill; a Lucide
  `rect` with `rx` gets `roundness: {"type": 3}`).
- No stroke color, stroke width, roughness, ids or groups in the table: Go stamps `strokeWidth: 2` and `roughness: 1` on
  every element, and the colors below. That is the normalization across the three sources: one place sets it.
- Why a stored 64 box: Go scales by `size / 64` for an `add` entry, and a graph node uses it as is.

### The catalog (106 names)

- From `it-icons` (24): document, image, folder, email, video, microphone, camera, model, network, internet, user, home,
  pie-chart, bar-chart, firewall, cloud, database, drive, server, host, device, settings, key, timer. The library's
  BPMN/UML items (Yes, No, Event, Message, Link, Signal, Error, Gateway, Lifeline, Pool…) are left out: they are
  notation, not pictures of things.
- From `network-topology` (6): computer (the plain "Computer (3D)"), vpn, switch, hub, router, client.
- From Lucide, table name ← Lucide icon (76):
  - software: queue←rows-3, api←webhook, browser←app-window, terminal←square-terminal, file←file, file-code←file-code,
    file-text←file-text, json←file-json, git-branch←git-branch, git-merge←git-merge, git-commit←git-commit-horizontal,
    pull-request←git-pull-request, globe←globe, cpu←cpu, memory←memory-stick, plug←plug, layers←layers,
    package←package, container←container, workflow←workflow, clock←clock, calendar←calendar, code←code-xml,
    table←table, search←search, laptop←laptop, monitor←monitor, building←building-2, users←users, activity←activity,
    line-chart←chart-line, gauge←gauge, cache←database-zap, refresh←refresh-cw, rocket←rocket, zap←zap,
    book←book-open, checklist←list-checks, link←link, inbox←inbox, send←send, bell←bell, phone←smartphone,
    filter←filter (44)
  - AI and agents: bot←bot, brain←brain, neural-net←brain-circuit, prompt←message-square, chat←messages-square,
    sparkles←sparkles, magic←wand-sparkles, tool←wrench, hammer←hammer, notebook←notebook-pen, scroll←scroll-text,
    lightbulb←lightbulb (12)
  - security and verification: shield←shield, shield-check←shield-check, shield-alert←shield-alert, bug←bug,
    lock←lock, unlock←lock-open, check←check, check-circle←circle-check, x-circle←circle-x, test-tube←test-tube,
    flask←flask-conical, patch←bandage, target←target, crosshair←crosshair, scan←scan-search, eye←eye,
    fingerprint←fingerprint, warning←triangle-alert, badge←badge-check, clipboard-check←clipboard-check (20)
- The generator holds this list as two maps (library item name → table name, table name → Lucide name). An item left
  with no element once its text is dropped fails the generator loudly rather than writing an empty icon.

### Lucide conversion

`path` `d` is parsed with every SVG command, absolute and relative (`M L H V C S Q T A Z`); each subpath becomes one
`line`. Béziers are flattened to 8 segments, arcs (endpoint form converted to center form) to one segment per 15°
(at least 2). `Z`, or a subpath ending where it began, closes the line (its last point equals its first). `circle` and
`ellipse` become `ellipse`; `rect` becomes `rectangle`; `line`, `polyline` and `polygon` become `line`. Any other tag
fails the generator.

### Colors

Go applies them at expansion, in one function used by `add` and by the graph: `strokeColor`, when given, on every
element (and on the label); `backgroundColor`, when given, replaces every element's fill and fills each closed element
(rectangle, ellipse, diamond, and a `line` whose last point equals its first) with `fillStyle: "solid"`. With neither,
elements carry no `strokeColor` (the board's default) and keep the table's fills.

### Size, label and holder

- An icon is 64×64; an `add` entry's `size` is clamped to 32–160. The label is a free `text` (font size 20,
  `textAlign: "center"`), 8 below the icon, centred on it. A free text, not the holder's bound label, because a bound
  label would be centred over the icon.
- In `add`, Go wraps the label at word boundaries to lines of at most 16 characters (the chart's `textWidth` guess sizes
  it; the canvas measures it for real). In a graph the frontend breaks it with `breakLabel` at `ICON_LABEL_MAX_WIDTH =
  160` px.
- The holder (the transparent rectangle carrying the entry's or node's id) covers the icon and its label with 8 of
  padding: width `max(size, labelWidth) + 16`, height `size + 8 + labelHeight + 16`. In a graph that is the node's
  dagre size. `strokeColor` and `backgroundColor` `"transparent"`, `customData: {"icon": "<name>"}`, and a node's
  `link` goes on it.
- Every element of one icon (strokes, label, holder) shares one group, `<id>-<random hex>`, made in Go as a chart's is,
  so it outlives the answer's ids. For a graph node Go sends it as `iconGroup`.

### The graph wire

Go rewrites the answer's graph JSON for a node with a known `icon`: it keeps every key it had and adds
`"iconElements"` (the expanded elements at the origin, size 64, colors applied, no ids, no groups) and `"iconGroup"`.
A node with an unknown name loses its `icon` key. `parseBoardGraph` keeps the three keys; `toSkeletons` draws such a
node as the holder (id = node id), the elements moved so the icon's top centre sits 8 below the holder's top centre,
and the label. The rewrite preserves unknown node keys (nodes are read as `map[string]json.RawMessage`).

### An `add` icon entry

`{"type":"icon","id","name","x","y","size"?,"label"?,"strokeColor"?,"backgroundColor"?,"link"?}`: `x`, `y` are the
holder's top-left corner. `label` is a plain string, unlike a box's `{"text"}` label, so `checkAdd` decodes `label`
loosely (plan review, round 1). Ids it makes are `<id>-icon-<n>` and `<id>-label`; the holder keeps `<id>`. A made id that
`add` already uses is refused, as a chart's is. Unknown name: one labelled `rectangle` (id, x, y, 160×64, label =
`label` or the name) with the entry's colors and link, and a `log.Printf` line.

### The scene summary line

For a holder (`customData.icon` set, live), the summary writes one line in place of the holder, its strokes and its
label, keyed as the other lines:

```json
{"id":"<holder>","type":"icon","icon":"database","x":0,"y":0,"w":80,"h":110,"label":"Orders DB","text":"<label id>","parts":["<stroke id>",…],"group":"<group>","frame":"<frame>"}
```

- The icon's members are the live elements whose `groupIds` hold the holder's innermost group (`groupIds[0]`); the
  label is the member `text`, the parts are the others. `locked` is set when the holder or any member is locked, and
  `selected` when the holder or any member is selected. `group` is the holder's outermost group, as on every other
  line (plan review, round 1).
- `Types`, `FrameOf`, `Locked` and `Shapes` still count every element, so remove and scope checks work on part ids
  unchanged.
- **Why `parts` (the spec said "instead of every stroke"):** the drawer can only remove what it can name, and
  `answer.go` gains no rule that expands a group. A list of ids is still far shorter than a line per stroke.
- **Moving or restyling an icon** is done by removing the holder, the label and every part, and adding a new `icon`
  entry (and the arrows joined to it again): an `update` of each stroke's `x`/`y` needs coordinates the line does not
  give. The prompt says so; to change only the words, `update` the label's `text`.

### The prompt

`drawer-prompt.md` gains an "Icons" part (when, how in `add` and in a graph, how to edit one) and an `[ICONS]`
placeholder that `firstPrompt` fills with the table's names, sorted, comma-separated, so the list never drifts from the
table.

### CHANGELOG

One plain `Added` line, not `<!-- big -->`: icons show up in drawings the person already opens; there is no new view
to try.
