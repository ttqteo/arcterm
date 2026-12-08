# Gom nhóm agent trong rail: dải phân cách, pinned ghim cố định

**Spec:** `docs/superpowers/specs/2026-12-08-gom-nhom-agent-design.md`
**Verify:** `node scripts/verify.mjs ./pkg/agentgroup/... ./pkg/wshrpc/... ./pkg/waveobj/...`
**Check:** `task check:ts`
**Final:** `node scripts/cdp/final-verify.mjs rail-blocks rail-pinned agent-list-flat`
**Prototype:** .superpowers/design/sidebar-grouping/project/Sidebar.dc.html

## Decisions made beyond the spec

The spec's "Để lại cho người dựng" list, plus what round 1 of plan review turned up, settled here so every task
builds against one answer. Each is a lead's call in an autonomous run; nobody was asked.

1. **Where the grouping turn runs, and what it is asked.** A Go package `pkg/agentgroup` behind one wshrpc command
   `agentgroup`, like every other background AI feature: `consult.HeadlessSpecForTier(consult.TierCheap)`, so the
   `headless:runtime` setting picks the engine and the cheap-tier model id picks the model (haiku-class on the
   default openrouter runtime). 10 s timeout, one call for the whole batch, no tools. The prompt gives one line per
   session (`<id> · <title> · <activity>`) plus the labels already in use, and asks for JSON `{"<id>": "<label>"}`
   putting a session into an existing label when it fits, a new short label otherwise, in the language of the titles
   it reads. Why a batch and not one call per agent: the spec asks for newly opened agents to be gathered into one
   turn, and a single call is also what lets the model reuse a label it has just coined.
2. **Where a session's block lives.** `session:groups` on the workspace, beside `session:pins`, keyed by session id
   the same way (`laterKey`), and **declared like every other workspace key** in `pkg/waveobj/wtypemeta.go` — the
   generated `metaconsts.go` and the closed TS `MetaType` are what make `SetMetaCommand` typecheck. The value is a
   block key, not a label (decision 7): `{ "<session id>": { "block": "label:Luận văn", "by": "model", "at": … } }`.
   Why workspace meta: the spec requires a block to survive closing an agent and resuming its session, which is what
   keying by session id on the workspace buys (`pinmodel.ts`). The block **order** is a separate list of block keys
   in localStorage, `agent.tree.blockorder`, beside `agent.tree.order` — a layout preference of this machine.
3. **The debounce.** 3 s. Agents that open together (a run's workers, a New dialog burst) land in one turn, and a
   single agent opened on its own waits no longer than it takes to read its first activity line.
4. **One third of the rail: CSS, not `ResizeObserver`.** The pinned block is `max-h-[33%] overflow-y-auto` inside a
   flex column. It needs no measurement, no re-render on resize and no second source of truth for the rail's height,
   and the rule it enforces is exactly "never more than a third", which `max-height` states directly.
5. **Changing the default `appearance.treemode`.** `treeviewstore.ts:12` is
   `atomWithStorage<string>("agent.tree.mode", "flat", …, { getOnInit: true })`: an absent key reads back the
   fallback, so today an absent key and a chosen `"flat"` are the same value. The migration is therefore one word —
   **the fallback becomes `"work"`** — and `treeModeAtom` keeps a stored `"flat"` or `"project"` as it is. Someone
   who ever picked a mode has the string in `localStorage` and keeps it; someone who never picked has no key and
   opens on By work, which is what the spec asks. Nothing is written on read, so the distinction survives.
6. **The pin cap counts live pinned agents, not stored entries.** `session:pins` keeps the pin of a closed agent so
   a resume brings it back, so a count over the raw map would read `5 / 5` over three visible rows and refuse a pin
   naming a session nobody can see. `pinCount` and `oldestPin` therefore run over `pinnedAgentIds(marks, agents)` —
   the pins with a row — and the refusal names that agent's title. A dormant pin costs no slot; reopening its
   session puts it back in the count, and over the cap the header says `8 / 5` as the spec requires.
7. **A hand move stores a block key, and hand beats every machine rule.** `blockKeyOf` reads a hand entry first,
   then `effortId`, then a model entry. Spec §2 says a drag overrides the machine's choice, and an initiative is a
   machine rule — so dragging an agent out of its initiative block, or into one, both work, which a label-only store
   could not express. A key is `effort:<oid>`, `label:<text>` or `*other`; renaming rewrites `label:<old>` to
   `label:<new>` across the places and the order list, merging rewrites one label key to another.
8. **No folder icon.** Spec §3 names "a folder for a project or worktree" block, but By work has no project block —
   project folders are By project's business, and By work never cuts by project. The sources a divider can have are
   `effort` (the initiative mark), `model` (the spark), `hand` (the arrows marker the board draws on a moved row)
   and `other` (no icon). If a project-shaped block is ever wanted, it is a new source, not a missing icon.
9. **`session:groups` stays bounded.** The stored map is pruned on write to the 200 most recent entries by `at`, so
   a block survives a closed session (the spec requires that) without the map growing forever. What the turn sends
   as `Known` is narrower still: only the labels the items now drawn carry, so the prompt never grows with history.
10. **The rail scenarios set By work themselves.** `scripts/cdp/verify.mjs:92-101` pins every scenario to By project
    and reloads, and puts the person's value back at the end. `rail-blocks` and `rail-pinned` therefore set the mode
    and reload in their own `arrange`, as `agent-list-flat` already does, and restore it in `teardown`.
11. **The CHANGELOG picture.** The big line ships with `<!-- shot: none -->`, as the other Unreleased big line in
    this repo does: `whatsnewShot` writes into `ARC_FINAL_OUT` while the Final stage runs, not into
    `public/whatsnew/`, and an agent an Arc run started runs no CDP of its own — so no worker here can produce the
    file the comment would name. The scenario still takes the picture into the run's output for the person.

## Task 1: The By work tree mode

**Depends on:** none
**Files:** `frontend/app/view/agents/treeorder.ts`, `frontend/app/view/agents/treeorder.test.ts`, `frontend/app/view/agents/treeviewstore.ts`, `frontend/app/view/agents/treeviewstore.test.ts`, `frontend/app/view/agents/flatlist.ts`, `frontend/app/view/agents/settingspages/appearance.tsx`, `frontend/app/view/agents/settingsmodel.ts`, `frontend/app/view/agents/settingsmodel.test.ts`, `frontend/app/view/agents/settingssurface.tsx`

`TreeMode` becomes `"work" | "flat" | "project"` (spec §8).

In `treeviewstore.ts` the `atomWithStorage` fallback for `agent.tree.mode` changes from `"flat"` to `"work"`, and
`treeModeAtom` reads a stored `"flat"` as `"flat"`, `"project"` as `"project"` and anything else as `"work"`
(decision 5). That one word is the whole migration. Add `blockOrderAtom`, the block keys in the order the person
set: `atomWithStorage<string[]>("agent.tree.blockorder", [], undefined, { getOnInit: true })`, beside
`treeOrderAtom`.

`sidebarRows` routes `"work"` down the flat path for now — its condition becomes `view.mode !== "project"` — so the
rail behaves as Flat until Task 7 cuts the blocks. `canDrop`'s `mode !== "project"` already admits the new value,
and a cross-block drop needs nothing further: it is a drop between two unpinned items, which it already allows.
Do not touch `agenttree.tsx`; the one place there that branches on `"flat"` is Task 9's to fix.

Settings → Appearance offers three options in this order: By work, Flat, By project. `settingssurface.tsx`'s revert
for `appearance.treemode` points at the new default (`treeMode !== "work"`, `revert: () => setTreeMode("work")`).
`settingsmodel.ts`'s description says what the three do, naming that By work cuts the rail into blocks.

Acceptance:
- `npx vitest run frontend/app/view/agents/treeviewstore.test.ts` — with `localStorage` empty `treeModeAtom` reads
  `"work"`; with a stored `"flat"` it reads `"flat"`; with `"project"`, `"project"`; with an unknown string,
  `"work"`; and reading never writes the key, so an untouched profile stays untouched.
- `npx vitest run frontend/app/view/agents/treeorder.test.ts` — `canDrop` admits a work-mode gap across projects as
  Flat does, and still refuses a cross-folder gap in By project and a pinned/unpinned mismatch.
- `npx vitest run frontend/app/view/agents/settingsmodel.test.ts` — the row list and the search index keep their
  shape with the new copy.
- Scenario step `rail-blocks`: "Settings → Appearance offers By work, Flat and By project, and a profile with no
  stored `agent.tree.mode` opens on By work".

## Task 2: The block model, pure

**Depends on:** none
**Files:** `frontend/app/view/agents/agentblocks.ts`, `frontend/app/view/agents/agentblocks.test.ts`

A new pure module: no React, no jotai, and no import from `flatlist.ts` or `agentsidebarmodel.ts`. It works over a
minimal item shape, so the list and the store both reach it:

```ts
/** One item of the rail as the block model reads it: the key flatlist/treeorder gave it, the agents it holds (a
 *  run's lead and its workers, a board and its bubbles), what decides its block, and the longest-blocked agent
 *  among them that is asking — any of them, at any depth, so a worker asking inside a run lifts its block. */
export interface BlockItem {
    key: string;
    sessionId?: string;     // laterKey of the head agent's transcript: how its place is filed
    effortId?: string;      // the head agent's initiative
    agentIds: readonly string[];
    pinned: boolean;        // the head agent is pinned: it counts for its block, it is not drawn in it
    askingMs?: number;      // the largest blockedMs among its asking agents, absent when none asks
}
/** Where a session was put: a block key, by the model or by hand, and when. */
export interface BlockPlace { block: string; by: "model" | "hand"; at: number }
export type BlockPlaces = Readonly<Record<string, BlockPlace>>;
export const OTHER_BLOCK = "*other";
export const LABEL_PREFIX = "label:";
export const EFFORT_PREFIX = "effort:";
export interface AgentBlock {
    key: string;            // `effort:<oid>`, `label:<text>` or OTHER_BLOCK
    label: string;
    count: number;          // items, pinned ones included
    source: "effort" | "model" | "hand" | "other";
    items: BlockItem[];     // the unpinned items drawn under its divider, in input order
}
```

- `blockKeyOf(item, places)`: a **hand** place wins; else `effort:<effortId>` when the item has one — the
  initiative beats a run that came out of it (spec "Khối run và thứ tự ưu tiên"); else a **model** place; else
  undefined (decision 7).
- `blockLabel(key, effortTitles)`: the title for an `effort:` key (the oid when it is not loaded), the text after
  `label:`, and "Other" for `OTHER_BLOCK`.
- `cutBlocks(items, { places, effortTitles, order, now })`: items by key; a key holding fewer than **2 items**
  (items, not agents — a run with five workers is one) falls into `OTHER_BLOCK`, which is always last, even when it
  holds an asking agent (spec §4). Of the rest: a block holding an **unpinned** item with `askingMs` comes first,
  ties by the largest `askingMs`; then the stored `order` (`applyBlockOrder` semantics: a key the list does not hold
  goes in front, in input order). `source` is `effort` for an `effort:` key, `hand` when every place behind the key
  was set by hand, `model` otherwise, `other` for `OTHER_BLOCK`. `now` is the clock the caller reads ages on, so the
  function stays pure.
- `applyBlockOrder(keys, stored)` and `moveBlock(stored, key, before)`: the block order list. Mirror `applyOrder`
  and `moveKey` in `treeorder.ts` rather than reusing them, so the two orders never share a store.
- `blockDropTarget(rows, index)`: the block key a gap at `index` falls inside, for a cross-block drag, and the
  divider key a drag of a divider would land before. Reads the `divider` rows' `block` field; it needs nothing from
  `treeorder.ts`.
- `placeInBlock(places, sessionId, blockKey, by, now)`, `renameBlock(places, from, to, now)` and
  `mergeBlocks(places, from, into, now)`: the pure halves of the hand operations (spec §2), each stamping
  `by: "hand"` so a later model turn leaves those sessions alone. `prunePlaces(places, cap)` drops all but the
  `cap` most recent by `at` (decision 9).
- `ungrouped(items, places)`: the session ids a grouping turn should ask about — items with no `effortId` and no
  place at all. A session already placed is frozen (spec "Nhãn do model đặt là đóng băng").
- `knownLabels(blocks)`: the labels the drawn blocks carry, which is all a turn ever sends as `Known` (decision 9).

Acceptance — `npx vitest run frontend/app/view/agents/agentblocks.test.ts`, covering:
- an initiative beats a run: a lead and its workers carrying `effortId` land in the initiative block, as one item;
- a hand place beats the initiative, in both directions — an agent dragged out of its initiative block stays out,
  and one dragged into it stays in;
- a key with one item falls into Other, and Other is last even when it holds the asking agent;
- a block whose **worker** is asking, nested inside a run item, rises to the top;
- two asking blocks order by `askingMs`, longest first;
- a pinned asking agent does **not** lift its block, and a pinned item still counts toward `count` while staying
  out of `items`;
- a renamed block restamps every place behind it `by: "hand"`, and a merge folds one label key into another;
- `ungrouped` never names a placed session, however its title changed;
- `prunePlaces` keeps the newest `cap` entries and drops the rest;
- `applyBlockOrder` puts an unknown key in front and keeps stored keys in their stored order.

## Task 3: The divider says which block, and a sleeper with unread turns keeps its row

**Depends on:** none
**Files:** `frontend/app/view/agents/agentsidebarmodel.ts`, `frontend/app/view/agents/agentsidebarmodel.test.ts`

Two changes to the sidebar's pure model, both small, no new row kind (spec "Khối run và thứ tự ưu tiên": the cut
happens at the item layer).

1. The `divider` row gains one optional field:
   `{ kind: "divider"; project: string; block?: { key: string; label: string; count: number; source: "effort" | "model" | "hand" | "other" } }`.
   The divider that separates agents from terminals keeps carrying none, and nothing in `projectTree` writes
   `block` — Task 7 does.
2. `sleeperIds` takes one more set after `runs`:
   `sleeperIds(body, waking, pinned?, now?, runs?, kept?)`, where `kept` holds the agents with an unread turn or a
   mark for later (spec §7). An agent in `kept` is never gathered, however long it has slept — the same shape as
   `runs.held`, and with no expiry. Update the one call site, `agentsidebarmodel.ts:920`
   (`sleeperIds(body, waking, pinnedAgents, input.now, input.runs)`), to pass it, and give `projectTree`'s input
   `keptAgents?: ReadonlySet<string>` for `fold` to hand down. The gathered row keeps summing the unread turns of
   the agents it still hides.

Acceptance — `npx vitest run frontend/app/view/agents/agentsidebarmodel.test.ts`, covering:
- a sleeper asleep 30 minutes whose id is in `kept` stays a row of its folder; the same sleeper with an empty
  `kept` is gathered;
- `kept` rescues no nested agent and no worker — the rule still looks only at plain top-level agents;
- `projectTree` given `keptAgents` leaves that agent's row in the folder and drops it from the asleep row's `count`
  and `ids`;
- the shorter existing calls still typecheck and behave (`sleeperIds(body, new Set())` at
  `agentsidebarmodel.test.ts:2571`), and the five-argument call at line 920 keeps its present behaviour when no
  `kept` is passed.
- Scenario step `rail-blocks`: "An agent asleep past 5 minutes with an unread turn keeps its row in its block
  instead of joining the `N asleep` row, and joins it once the agent is opened".

## Task 4: Five pins, and the sixth refused

**Depends on:** none
**Files:** `frontend/app/view/agents/pinmodel.ts`, `frontend/app/view/agents/pinmodel.test.ts`, `frontend/app/view/agents/pinstore.ts`

`pinmodel.ts` gains the cap and its pure rules (spec §6), counting **live** pinned agents, not stored entries
(decision 6):

- `export const PIN_CAP = 5;`
- `pinCount(marks, agents)`: how many of `agents` are pinned — `pinnedAgentIds(marks, agents).size`. A pin whose
  session has no live agent is dormant and costs no slot.
- `canPin(marks, agents, key)`: false when `key` is not already pinned and `pinCount(marks, agents) >= PIN_CAP`.
  Unpinning is always allowed, so someone over the cap can always come down.
- `oldestPin(marks, agents)`: the live pinned agent with the smallest timestamp, as `{ id, title }`, so the
  message names something the person can see.
- `pinRefusedMessage(marks, agents)`: the one line shown when a pin is refused, naming the cap and that agent.

A person over the cap before this ships keeps every pin: nothing truncates (spec §6). `pinCount` may exceed
`PIN_CAP`, and the header prints `8 / 5` unchanged — the number is the nudge.

`pinstore.ts`'s `setPinned` takes the roster it needs to count (an argument, so the model stays pure), consults
`canPin`, and on a refusal raises `pinRefusedMessage` as a toast and writes nothing.

`scripts/cdp/scenarios.mjs` already drives `setPinned` in a scenario (search `ALF_PIN_TRANSCRIPT`), pinning one
session in a fresh fixture workspace: that is inside the cap. If the new signature makes that call fail, say so in
your task note rather than editing the file — Task 10 owns it and will carry the fix.

Acceptance — `npx vitest run frontend/app/view/agents/pinmodel.test.ts`, covering:
- `canPin` allows the fifth and refuses the sixth, and allows re-pinning a session already pinned at the cap;
- five pins of which two have no live agent count as three, so a fourth live pin is allowed;
- `canPin` refuses while eight are live-pinned, and unpinning stays allowed there;
- `oldestPin` picks the earliest live pin and `pinRefusedMessage` names its title.
- Scenario step `rail-pinned`: "Pinning a sixth agent is refused with a line that names the oldest pin to drop, and
  the pinned block still shows five rows".

## Task 5: The wire: the agentgroup command, the meta key, the prompt and the parser

**Depends on:** none
**Files:** `pkg/agentgroup/agentgroup.go`, `pkg/agentgroup/agentgroup_test.go`, `pkg/wshrpc/wshrpctypes_agentgroup.go`, `pkg/wshrpc/wshrpctypes.go`, `pkg/wshrpc/wshserver/wshserver_agentgroup.go`, `pkg/wshrpc/wshserver/wshserver_agentgroup_test.go`, `pkg/waveobj/wtypemeta.go`, `pkg/waveobj/metaconsts.go`, `pkg/wshrpc/wshclient/wshclient.go`, `frontend/app/store/wshclientapi.ts`, `frontend/types/gotypes.d.ts`

Everything the frontend needs in order to compile against this feature, so Task 8 does not wait on the model call.

The workspace key, declared like `session:pins` beside it in `pkg/waveobj/wtypemeta.go` — without it
`SetMetaCommand` fails `task check:ts`, since `MetaType` is closed:

```go
SessionGroups map[string]any `json:"session:groups,omitempty"` // workspace (session id -> the block it was put in: {block, by, at})
```

The wire types (`wshrpctypes_agentgroup.go`), with `AgentGroupCommands` added to the interface list in
`wshrpctypes.go`:

```go
type AgentGroupSession struct {
    SessionID string `json:"sessionid"`
    Title     string `json:"title"`
    Activity  string `json:"activity"`
}
// Known are the labels the rail is drawing now, so a new session joins an existing block when it fits.
type CommandAgentGroupData struct {
    Sessions []AgentGroupSession `json:"sessions"`
    Known    []string            `json:"known,omitempty"`
}
// Labels is session id -> block label, holding only the sessions the model placed. Unavailable is "nokey"
// when the headless runtime is openrouter and no key is stored: the rail says the feature is off rather
// than dropping every session into Other in silence (spec §1). "" when the turn ran.
type AgentGroupRtnData struct {
    Labels      map[string]string `json:"labels"`
    Unavailable string            `json:"unavailable,omitempty"`
}
type AgentGroupCommands interface {
    AgentGroupCommand(ctx context.Context, data CommandAgentGroupData) (*AgentGroupRtnData, error)
}
```

`pkg/agentgroup` lands here with its pure halves and no model call yet: `BuildPrompt(sessions, known)` and
`ParseLabels(reply, asked)`. `wshserver_agentgroup.go` holds the command with the no-key check only — with no
sessions, or with `consult.HeadlessRuntime() == "openrouter"` and `consult.OpenRouterKeyConfigured()` false, it
returns the empty map or `{Unavailable: "nokey"}`; otherwise it returns an empty map for now, with a `// Task 6`
note. Nothing waits and nothing errors.

Run `task generate` once the Go types are in and commit what it writes; never hand-edit `metaconsts.go`,
`wshclient.go`, `wshclientapi.ts` or `gotypes.d.ts`.

Acceptance:
- `go test ./pkg/agentgroup -run '^TestBuildPrompt|^TestParseLabels'` — the prompt names every session and every
  known label; a reply as bare JSON, as fenced JSON and with prose around it all parse to the same map; a reply
  naming a session that was not asked about is dropped; an unparseable reply gives an empty map and no error.
- `go test ./pkg/wshrpc/wshserver -run '^TestAgentGroupCommand'` — no sessions gives an empty map and no error;
  openrouter with no key gives `Unavailable: "nokey"`.
- `task generate` run twice leaves no diff, and `task check:ts` passes with `session:groups` readable from the
  workspace meta in TypeScript.
- On Windows prefix Go test commands with `CGO_ENABLED=1 CC="zig cc -target x86_64-windows-gnu"`.

## Task 6: The grouping turn calls the model

**Depends on:** Task 5
**Files:** `pkg/agentgroup/agentgroup.go`, `pkg/agentgroup/agentgroup_test.go`, `pkg/wshrpc/wshserver/wshserver_agentgroup.go`, `pkg/wshrpc/wshserver/wshserver_agentgroup_test.go`

`pkg/agentgroup` gains `Group(ctx, sessions, known)`, in the shape `pkg/jarvis/classify.go` and
`wshserver/pititle.go` already use: `consult.HeadlessSpecForTier(consult.TierCheap)`, a `context.WithTimeout`, no
tools, and `BuildPrompt` / `ParseLabels` around the call (decision 1). Never `chatsuggest.RunClaude`, which pins
the claude runtime.

Two seams, so the tests do not pay what production does:

- the runner is an **exported** package var (`var RunFn = consult.Run`), so `wshserver_agentgroup_test.go`, in
  another package, can inject a fake;
- the deadline is an exported `var CallTimeout = 10 * time.Second`, so the test of the blocking path sets it to a
  few milliseconds instead of waiting ten seconds. Both are restored by the test with `defer`.

`wshserver_agentgroup.go`'s command loses its `// Task 6` stub and calls `Group`. A spec that does not resolve, a
timeout, a transport error or an unparseable reply all return an empty map and **no** error, so the rail leaves
those agents unplaced and never waits (spec §1).

Acceptance:
- `go test ./pkg/agentgroup -run '^TestGroup'` — a fake runner's reply becomes the map; a runner that errors gives
  an empty map and no error; a runner that blocks past `CallTimeout` gives an empty map and no error, and that test
  runs in milliseconds, not ten seconds.
- `go test ./pkg/wshrpc/wshserver -run '^TestAgentGroupCommand'` — with a key present and the fake runner injected
  the command returns the fake's labels; Task 5's no-session and no-key cases still hold and never call the runner.

## Task 7: The list cuts itself into blocks

**Depends on:** Task 1, Task 2 (the block model it calls: cutBlocks, blockLabel, OTHER_BLOCK), Task 3 (the divider's `block` field and sleeperIds' `kept` set)
**Files:** `frontend/app/view/agents/flatlist.ts`, `frontend/app/view/agents/flatlist.test.ts`

`FlatView` gains what the blocks need, all optional so Flat is unchanged when they are absent:

```ts
blocks?: {
    places: BlockPlaces;
    effortTitles: ReadonlyMap<string, string>;  // effort oid -> title; the caller supplies it (Task 9)
    order: readonly string[];                   // blockOrderAtom
    now: number;                                // the clock cutBlocks reads
};
```

`sidebarRows`'s view argument gains the same field, and By work passes it while Flat passes none.

In `flatTree`, after the items are cut and the pinned ones lifted — the order the spec fixes, so membership is read
before pinning and a pin never breaks a block — By work maps the unpinned items to `BlockItem`s (`askingMs` is the
largest `blockedMs` among the item's asking agents at any depth), calls `cutBlocks`, and emits for each block a
`divider` row carrying its `block` field, followed by that block's items. Items that are not agents — council,
board, queued plan, starting run, parked launch, split — stay above the first divider in their present order (spec
"Những mục không phải agent"); a board travels with its bubbles as one item, which `cutItems` already gives. The
`Other` divider is last, right above the `N asleep` row. Services and terminals keep the plain divider they have.

Flat is unchanged: no block view, no block dividers, the drag order still runs over the whole list. By project is
untouched (`orderFolders`).

Also export, for the rail to split its scroll areas (Task 9):

```ts
/** Pure: how many of flatTree's leading rows make up the pinned block — the pinned agent items with everything
 *  nested under them. 0 when nothing is pinned. */
export function pinnedRowCount(rows: readonly ProjectTreeRow[], pinnedAgents: ReadonlySet<string>): number;
```

Acceptance — `npx vitest run frontend/app/view/agents/flatlist.test.ts`, covering:
- By work emits one labelled divider per block, each with its label, its item count and its source, and that
  block's items under it;
- a block of one item is not emitted: its item sits under the `Other` divider, which is last, above the asleep row;
- an initiative block holds a lead and its workers nested as they were, as one item;
- an item whose **worker** is asking lifts its block to the top, and the block drops back when the ask is answered;
- a council, a board with its bubbles, a queued plan and a split stay above the first divider in their order, and a
  board's bubbles never cross a divider;
- a pinned agent still counts in its block's `count` and is not drawn under its divider;
- Flat emits no labelled divider, and By project is identical to today's output for the same input;
- `pinnedRowCount` gives the number of leading rows of the pinned items, and 0 with no pin.
- Scenario steps `rail-blocks`: "By work cuts the rail into blocks, each under a divider showing its icon, label
  and count"; "A block with one item falls into Other, which sits last, right above the `N asleep` row"; "The
  block holding the agent that is asking rises to the top of the list, and drops back when it is answered".

## Task 8: The grouping store

**Depends on:** Task 2 (the places map and `ungrouped` it writes through), Task 5 (the generated `agentgroup` client and the `session:groups` meta key)
**Files:** `frontend/app/view/agents/agentgroupstore.ts`, `frontend/app/view/agents/agentgroupstore.test.ts`

The I/O half of the block places, in the shape of `pinstore.ts`: a jotai read of the workspace meta and one write
back whole.

- `blockPlacesAtom`: `get(atoms.workspace)?.meta?.["session:groups"] ?? {}` (decision 2).
- `moveToBlock(sessionId, blockKey)`, `renameBlockLabels(from, to)`, `mergeBlockLabels(from, into)` — each takes
  the pure half from `agentblocks.ts`, stamps `by: "hand"`, prunes to 200 entries (decision 9) and writes the whole
  map to `session:groups` through `SetMetaCommand`.
- `runGroupingTurn(sessions, known)` — the debounced call. The debounce is pure and testable: a
  `groupingDue(pending, now)` helper plus a 3-second timer (decision 3). It asks only about `ungrouped(...)`
  sessions and sends as `Known` **only the labels the drawn blocks carry** (`knownLabels`), never the stored map,
  so the prompt cannot grow with history (decision 9). The reply is written with `by: "model"`; anything the reply
  does not name stays unplaced.
- `groupingUnavailableAtom`: the `Unavailable` string of the last reply, `""` when the last turn ran. The rail
  reads it to draw the line in the `Other` block.
- One call at a time: a second turn raised while one is in flight folds into the next.

Acceptance — `npx vitest run frontend/app/view/agents/agentgroupstore.test.ts` with a fake RPC, covering:
- two agents opening within the window make one call, not two, and the call carries both sessions;
- the call's `Known` holds only the labels the drawn blocks carry, not every stored place;
- a session that already has a place is never asked about again, even when its title changes
  (spec "Nhãn do model đặt là đóng băng");
- a session the person moved by hand is never asked about and is never overwritten by a reply that names it;
- a reply of `{Unavailable: "nokey"}` sets `groupingUnavailableAtom` and writes no place;
- a failed call leaves every session unplaced and sets no place, and the next turn asks about them again;
- a write with 250 places stores the 200 newest by `at`.

## Task 9: The rail draws the blocks and the pinned block

**Depends on:** Task 4 (the cap and the refusal its header and menu show), Task 7 (the rows and `pinnedRowCount` it renders), Task 8 (the places, the hand moves and the unavailable line it reads)
**Files:** `frontend/app/view/agents/agenttree.tsx`, `frontend/app/view/agents/activenav.ts`, `frontend/app/view/agents/griddrop.ts`, `frontend/app/view/agents/agentdragstore.ts`

All the rendering and all the wiring, in the files that own the tree and its drags.

**Feed the list.** Both `sidebarRows` calls in `agenttree.tsx` (lines 4677 and 4682) pass the new `blocks` view:
`places` from `blockPlacesAtom`, `order` from `blockOrderAtom`, `now` from the tree's minute clock, and
`effortTitles` built the way `frontend/app/view/jarvis/briefingmodel.ts:249` builds it — the Brief's efforts, each
`oref` with its `effort:` prefix stripped, mapped to its title; an effort the Brief is not holding resolves to no
title and the block falls back to the oid. Wire `keptAgents` too: the ids with an unread turn (`unreadAgentsAtom`,
a count above 0) or a mark for later (`laterAgents`), so Task 3's rule reaches the tree. Hand the drawn items with
no place to `runGroupingTurn`. `activenav.ts` passes exactly the same `blocks` view and `keptAgents`, so the digits
and `j`/`k` follow the list that is drawn — it is the only other caller of `sidebarRows`.

**Fix what the third mode breaks.** `agenttree.tsx:4537` reads `const flatHeads = mode === "flat" && !filtered`,
which decides whether a board, run, split or service head names its project; under By work it would go false and
those heads would lose their project. It becomes `mode !== "project" && !filtered`. Sweep the file for any other
branch that tests `mode === "flat"` and settle each the same way.

**The divider** (spec §3, and the board): a thin row, not an agent row — a 10 px icon for where the block came from
(the initiative mark for `effort`, the spark for `model`, the arrows marker for `hand`, none for `other`; there is
no folder icon, decision 8), the label at 11 px, medium weight, `secondary`; the count in `ink-faint`; then a 1 px
`border` rule filling the rest of the width. No caps, no background, no box — one step of tone and a rule, like
the divider the rail already draws. Colours come from `@theme` tokens, never raw hex.

**The pinned block** (spec §5, §6), in By work and Flat only — By project keeps exactly one scroll area and no
pinned block (spec "Khối ghim và vùng cuộn thứ hai"): the rail becomes a flex column of two parts. The first is
`flex-none max-h-[33%] overflow-y-auto` with its own background and a bottom rule, holding a header row (the pin
glyph, "Pinned", and `n / 5` from `pinCount(marks, agents)`) and `rows.slice(0, pinnedRowCount(...))`. The second
is `min-h-0 flex-1 overflow-y-auto` holding the rest. Row indices stay the list's own, so the drop gaps, the fold
variants and the digits are unchanged; only the parent element differs.

**The Other block's line when grouping is off** (spec §1): when `groupingUnavailableAtom` says `nokey`, the `Other`
divider is followed by one quiet row saying grouping needs a Background AI key, which opens
`openSettingsSection(model, "headless")`. It is drawn whenever the block exists, so the feature never fails
silently.

**Dragging** (spec §2): `TreeDragItem` in `griddrop.ts` gains a divider variant (`{ divider: <block key> }`), and
`beginTreeDrag` in `agentdragstore.ts` takes it. Dropping an agent inside another block's run of rows — the block
`blockDropTarget` names — calls `moveToBlock` with that block's key, which stamps `by: "hand"`; the item also takes
its place inside that block through the existing `applyDrop`. Dragging a divider reorders the blocks through
`moveBlock` into `blockOrderAtom`; dragging an agent never moves its block. A hand-placed row carries the small
arrows marker the board draws. The divider's context menu offers Rename and Merge into…, calling
`renameBlockLabels` and `mergeBlockLabels`.

Acceptance — scenario steps, since this task renders:
- `rail-pinned`: "The pinned block stands at the top of the rail with its own background and bottom rule, and does
  not move when the list below it is scrolled"; "The pinned block's header reads `3 / 5`"; "A pinned block of 8
  rows stops at a third of the rail's height and scrolls inside itself, and the list below it still scrolls";
  "By project draws no pinned block and keeps one scroll area".
- `rail-blocks`: "Each block's divider shows its icon, its label, its count and a rule to the right edge"; "A board,
  a run head and a service still name their project under By work"; "Dragging an agent into another block moves it
  there, marks it moved by hand, and the next grouping turn leaves it where it was put"; "Dragging a divider
  reorders the blocks while the agents inside them keep their order"; "Renaming a block from its divider's menu
  renames it everywhere, and Merge into… folds one block into another"; "With no Background AI key the Other block
  carries a line saying grouping is off, which opens Settings → Background AI".
- `task check:ts` passes (the Check command) before the task completes.

## Task 10: The scenarios, and the line a person reads

**Depends on:** Task 9 (the rail it drives and photographs), Task 6 (the real server body its no-key step exercises)
**Files:** `scripts/cdp/scenarios-rail-blocks.mjs`, `scripts/cdp/scenarios-rail-pinned.mjs`, `scripts/cdp/scenarios.mjs`, `CHANGELOG.md`

Two CDP scenarios in the shape of `scripts/cdp/scenarios-asleep-group.mjs`: fixture tabs made with `tabFixtures`, a
project of their own, every store change made through the app's own atoms and put back in teardown, a shot per
step, and nothing written to disk. Register both in `scripts/cdp/scenarios.mjs` (an import line and a spread into
the list, beside `asleepGroupScenarios`).

**Both set the mode themselves.** `scripts/cdp/verify.mjs:92-101` pins every scenario to By project and reloads, so
each of these sets `agent.tree.mode` to By work in `arrange` and reloads, as `agent-list-flat` does, and restores
what it found in `teardown` (decision 10).

**The existing `agent-list-flat` scenario must be brought up to date** (in `scripts/cdp/scenarios.mjs`, search
`ALF_LS` and `ALF_PIN_TRANSCRIPT`, around line 55429): it asserts that Flat is the default and that Settings →
Appearance offers two options. Both are now false. It keeps its subject — Flat's behaviour — by setting Flat
itself, and its Settings step names the three options. Its `setPinned` call takes whatever argument Task 4 gave the
function. Run it in the Final line so the change is proved.

`rail-blocks` carries the steps Tasks 1, 3, 7, 8 and 9 named:
1. Settings → Appearance offers By work, Flat and By project, and a profile with no stored `agent.tree.mode` opens
   on By work.
2. By work cuts the rail into blocks, each under a divider showing its icon, its label, its count and a rule.
3. A board, a run head and a service still name their project under By work.
4. A block with one item falls into Other, which sits last, right above the `N asleep` row.
5. The block holding the asking agent rises to the top of the list and drops back when it is answered.
6. Dragging an agent into another block moves it there and marks it moved by hand; the next grouping turn leaves it
   there.
7. Dragging a divider reorders the blocks; the agents inside keep their order.
8. Renaming a block from its divider's menu renames it everywhere, and Merge into… folds one block into another.
9. With no Background AI key the Other block carries the line that says grouping is off and opens Settings →
   Background AI.
10. An agent asleep past 5 minutes with an unread turn keeps its row in its block, and joins the `N asleep` row
    once it is opened.

`rail-pinned` carries Tasks 4 and 9's:
1. The pinned block stands at the top with its own background and bottom rule and does not scroll with the list.
2. Its header reads `3 / 5`.
3. Pinning a sixth agent is refused with the line naming the oldest pin.
4. A pinned block of 8 rows stops at a third of the rail's height and scrolls inside itself.
5. By project draws no pinned block and keeps one scroll area.

`rail-blocks` also calls `h.whatsnewShot("rail-blocks", { selector: "[data-agent-tree]" })` on the step that shows
the cut rail, so the Final run leaves the picture in its output for the person.

`CHANGELOG.md` gains one line under `Added` in the Unreleased section, written for the person — the rail now groups
agents into blocks with a divider each, pinned agents stay at the top in their own block of at most five, and a
sleeping agent with an unread turn keeps its row. End it `<!-- big --> <!-- shot: none -->` (decision 11).

Acceptance:
- `npx vitest run frontend/app/cockpit/whatsnew.test.ts` passes with the new line.
- The Final command runs `rail-blocks`, `rail-pinned` and `agent-list-flat`, and every step above passes.
