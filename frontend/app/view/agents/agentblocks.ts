// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Agent list's blocks, as pure functions. In By work the rail is cut into blocks under labelled dividers: the agents
// of one initiative, and the agents a small model gathered under a label it coined. An "item" is what flatlist/treeorder
// already move as one (an agent, a run with its workers, a board), and a block holds items, never
// loose agents. Where a session was put is filed by session id on the workspace (`session:groups`, the way
// `session:pins` is), so closing an agent and resuming its session keeps its block while another open agent is still in it
// (a block with none left is dropped on close: dropEmptyBlocks); the order of the blocks is a list
// of block keys the person set (`agent.tree.blockorder`). No React, no jotai, and no import from flatlist.ts or
// agentsidebarmodel.ts: the list and the store both reach this through the minimal shapes below.

/** One item of the rail as the block model reads it: the key flatlist/treeorder gave it, the agents it holds (a
 *  run's lead and its workers), what decides its block, and the longest-blocked agent
 *  among them that is asking — any of them, at any depth, so a worker asking inside a run lifts its block. */
export interface BlockItem {
    key: string;
    sessionId?: string; // laterKey of the head agent's transcript: how its place is filed
    effortId?: string; // the head agent's initiative
    agentIds: readonly string[];
    pinned: boolean; // the head agent is pinned: it sits in the pinned block, in no block of By work
    askingMs?: number; // the largest blockedMs among its asking agents, absent when none asks
}

/** Where a session was put: a block key, by the model or by hand, and when. */
export interface BlockPlace {
    block: string;
    by: "model" | "hand";
    at: number;
}

export type BlockPlaces = Readonly<Record<string, BlockPlace>>;

export const OTHER_BLOCK = "*other";
export const LABEL_PREFIX = "label:";
export const EFFORT_PREFIX = "effort:";
// the Boards block (By work and Flat): every board the rail lists, under a divider drawn like theirs. A key no work block
// can take; its fold is kept in the same list as theirs (collapsedBlocksAtom). By work draws it before Other until the
// person drags it, which files it in the block order like any block
export const BOARDS_BLOCK = "*boards";

/** The key of a Boards divider: By work's and Flat's block (one key, so a fold holds in both), or with `project` the
 *  divider that closes that folder's items in By project. */
export function boardsBlockKey(project?: string): string {
    return project == null ? BOARDS_BLOCK : `${BOARDS_BLOCK}:${project}`;
}

/** Pure: whether `key` is a Boards divider's (boardsBlockKey), in any mode. */
export function isBoardsBlock(key: string | null | undefined): boolean {
    return key != null && (key === BOARDS_BLOCK || key.startsWith(`${BOARDS_BLOCK}:`));
}

export interface AgentBlock {
    key: string; // `effort:<oid>`, `label:<text>`, OTHER_BLOCK, or BOARDS_BLOCK's place (CutOptions.boards)
    label: string;
    count: number; // the items drawn under its divider (`items.length`)
    source: "effort" | "model" | "hand" | "other" | "boards";
    items: BlockItem[]; // the unpinned items drawn under its divider, in input order
}

function hasEffort(item: BlockItem): item is BlockItem & { effortId: string } {
    return item.effortId != null && item.effortId !== "";
}

function placeOf(item: BlockItem, places: BlockPlaces): BlockPlace | undefined {
    return item.sessionId != null ? places[item.sessionId] : undefined;
}

/** Pure: the block an item belongs to by its own marks, or undefined when it has none. A hand place wins over
 *  everything, so an agent dragged out of its initiative's block stays out, and one dragged into it stays in; then the
 *  initiative (it beats a run that came out of it, and a place the model gave); then a model place. */
export function blockKeyOf(item: BlockItem, places: BlockPlaces): string | undefined {
    const place = placeOf(item, places);
    if (place?.by === "hand") {
        return place.block;
    }
    if (hasEffort(item)) {
        return `${EFFORT_PREFIX}${item.effortId}`;
    }
    return place?.by === "model" ? place.block : undefined;
}

/** Pure: the text a block's divider shows. An initiative shows its title (its oid when the title is not loaded), a
 *  label its own text, and the catch-all "Other". */
export function blockLabel(key: string, effortTitles: ReadonlyMap<string, string>): string {
    if (key === OTHER_BLOCK) {
        return "Other";
    }
    if (key.startsWith(EFFORT_PREFIX)) {
        const oid = key.slice(EFFORT_PREFIX.length);
        const title = effortTitles.get(oid);
        return title != null && title !== "" ? title : oid;
    }
    if (key.startsWith(LABEL_PREFIX)) {
        return key.slice(LABEL_PREFIX.length);
    }
    return key;
}

/** Pure: `keys` sorted by their place in `stored`; a key `stored` does not hold goes first, in its input order. Mirrors
 *  treeorder's applyOrder on purpose, so the block order and the item order never share a store. */
export function applyBlockOrder(keys: readonly string[], stored: readonly string[]): string[] {
    const place = new Map<string, number>();
    stored.forEach((k, i) => {
        if (!place.has(k)) {
            place.set(k, i);
        }
    });
    const unknown = keys.filter((k) => !place.has(k));
    const known = keys.filter((k) => place.has(k)).sort((a, b) => (place.get(a) as number) - (place.get(b) as number));
    return [...unknown, ...known];
}

export interface CutOptions {
    places: BlockPlaces;
    effortTitles: ReadonlyMap<string, string>; // effort oid -> title
    order: readonly string[]; // the block order the person set (blockOrderAtom)
    /** Not read: `askingMs` already is an age, so the cut needs no clock. Accepted so a caller that holds one may pass
     *  it along. */
    now?: number;
    /** The keys of the blocks the person made by hand ("New block…", `session:handblocks`). Such a block keeps its one
     *  item instead of falling into Other; it is the only exemption from the two-item rule, so a block the person only
     *  renamed or merged into is not one. */
    made?: ReadonlySet<string>;
    /** Whether the list has boards: the result then holds a place for the Boards block (key BOARDS_BLOCK, no items),
     *  which the caller fills with the boards' rows. */
    boards?: boolean;
}

/** Pure: `list` with `keys` put in, each by its place in `guide`: right before the first key after it there that `list`
 *  holds by then, or at the end, as is a key `guide` does not hold. cutBlocks puts Boards and Other into the work blocks
 *  with the stored order as guide, so until the person drags them they close the list, Boards first; moveBlock puts the
 *  drawn keys the stored order lacks into it with the drawn order as guide. */
export function insertInOrder(list: readonly string[], keys: readonly string[], guide: readonly string[]): string[] {
    const out = list.slice();
    for (const key of keys) {
        const at = guide.indexOf(key);
        const next = at < 0 ? undefined : guide.slice(at + 1).find((k) => out.includes(k));
        if (next != null) {
            out.splice(out.indexOf(next), 0, key);
        } else {
            out.push(key);
        }
    }
    return out;
}

/** Pure: the blocks the rail draws, in the order it draws them. Items go by key (blockKeyOf); a key holding fewer than
 *  two items (items, not agents: a run with five workers is one) falls into OTHER_BLOCK with the items that have no
 *  key at all, unless the person made that block by hand (`opts.made`), which keeps even one item. A block holding an
 *  unpinned asking item comes first, the longest wait first; then the stored order, a block it does not hold in front.
 *  OTHER_BLOCK, and the Boards block with `opts.boards`, go where the person dragged them (insertInOrder), at the end
 *  until then; Other never rises for the asking agent it holds. A pinned item belongs to no block: it is left out
 *  before the cut, so it neither counts toward a block nor keeps one of two alive, and a block whose items are all
 *  pinned gets no divider. Its place stays filed, so it goes back to its block when it is unpinned. */
export function cutBlocks(all: readonly BlockItem[], opts: CutOptions): AgentBlock[] {
    const { places, effortTitles, order, made } = opts;
    const items = all.filter((it) => !it.pinned);
    const own = items.map((it) => blockKeyOf(it, places));
    const sizes = new Map<string, number>();
    for (const key of own) {
        if (key != null) {
            sizes.set(key, (sizes.get(key) ?? 0) + 1);
        }
    }
    const members = new Map<string, BlockItem[]>();
    items.forEach((it, i) => {
        const key = own[i];
        const stands = key != null && ((sizes.get(key) ?? 0) >= 2 || made?.has(key) === true);
        const home = key != null && key !== OTHER_BLOCK && stands ? key : OTHER_BLOCK;
        const list = members.get(home);
        if (list != null) {
            list.push(it);
        } else {
            members.set(home, [it]);
        }
    });

    const blocks = new Map<string, AgentBlock>();
    const waiting = new Map<string, number>(); // block key -> its longest wait among the items that ask
    for (const [key, drawn] of members) {
        blocks.set(key, {
            key,
            label: blockLabel(key, effortTitles),
            count: drawn.length,
            source: sourceOf(key, drawn, places),
            items: drawn,
        });
        const asks = drawn.map((it) => it.askingMs).filter((ms): ms is number => ms != null);
        if (asks.length > 0) {
            waiting.set(key, Math.max(...asks));
        }
    }

    const ordered = applyBlockOrder(
        [...blocks.keys()].filter((k) => k !== OTHER_BLOCK),
        order
    );
    const lifted = ordered
        .filter((k) => waiting.has(k))
        .sort((a, b) => (waiting.get(b) as number) - (waiting.get(a) as number));
    const rest = ordered.filter((k) => !waiting.has(k));
    if (opts.boards === true) {
        blocks.set(BOARDS_BLOCK, { key: BOARDS_BLOCK, label: "Boards", count: 0, source: "boards", items: [] });
    }
    const fixed = [BOARDS_BLOCK, OTHER_BLOCK].filter((k) => blocks.has(k));
    return [...lifted, ...insertInOrder(rest, fixed, order)].map((k) => blocks.get(k) as AgentBlock);
}

function sourceOf(key: string, members: readonly BlockItem[], places: BlockPlaces): AgentBlock["source"] {
    if (key === OTHER_BLOCK) {
        return "other";
    }
    if (key.startsWith(EFFORT_PREFIX)) {
        return "effort";
    }
    const behind = members.map((it) => placeOf(it, places)).filter((p): p is BlockPlace => p?.block === key);
    return behind.length > 0 && behind.every((p) => p.by === "hand") ? "hand" : "model";
}

/** Pure: `stored` with `key` taken out and put back right before `before`; with no `before` (or one the list does not
 *  hold), at the end. Keys the list does not show keep their places. `shown`, the block keys as drawn top to bottom,
 *  seeds the list first: each drawn block the stored order does not hold goes in where it is drawn (insertInOrder), a
 *  new work block in front and Boards and Other at the end, so without it a drag on a profile that never stored an order
 *  would put the block at the end and leave it where it was. Mirrors treeorder's moveKey on purpose. A block dropped
 *  before itself leaves the order as it was. */
export function moveBlock(
    stored: readonly string[],
    key: string,
    before: string | null,
    shown?: readonly string[]
): string[] {
    if (before === key) {
        return stored.slice();
    }
    const known = new Set(stored);
    const seeded =
        shown == null
            ? stored
            : insertInOrder(
                  stored,
                  shown.filter((k) => !known.has(k)),
                  shown
              );
    const rest = seeded.filter((k) => k !== key);
    if (before != null) {
        const at = rest.indexOf(before);
        if (at >= 0) {
            rest.splice(at, 0, key);
            return rest;
        }
    }
    rest.push(key);
    return rest;
}

/** The rows the rail hands the drop test: all it reads is a row's kind and, on a block's divider, the block's key. The
 *  list's own `ProjectTreeRow` satisfies it. */
export interface BlockRow {
    kind: string;
    block?: { key: string };
}

/** Where a gap falls among the blocks. `inside` is the key of the block whose rows the gap lies in (the gap right above
 *  a divider is the end of the block above it), null when it lies in no block. `before` is where a dragged divider
 *  would land: the key of the block whose divider it would go right before, null for the end, undefined when the gap
 *  is no place for a divider (inside a block's rows, or beside the rows that are no block's). */
export interface BlockDrop {
    inside: string | null;
    before: string | null | undefined;
}

// rows that end a run of blocks: nothing after one belongs to a block (the same set treeorder's ENDS_ITEM holds)
const ENDS_BLOCKS = new Set(["group", "divider", "service", "terminal"]);

/** Pure: the gap above row `index` (`rows.length` is the gap after the last row) against the blocks. It says nothing
 *  of whether the gap is a legal drop for an item: a gap inside an item still reports its block, and treeorder's
 *  dropTarget is what refuses it. */
export function blockDropTarget(rows: readonly BlockRow[], index: number): BlockDrop {
    let inside: string | null = null;
    for (let j = Math.min(index, rows.length) - 1; j >= 0; j--) {
        const row = rows[j];
        if (row.block != null) {
            inside = row.block.key;
            break;
        }
        if (ENDS_BLOCKS.has(row.kind)) {
            break;
        }
    }
    const below = index < rows.length ? rows[index] : undefined;
    let before: string | null | undefined;
    if (inside != null && inside !== BOARDS_BLOCK && isBoardsBlock(inside)) {
        // a folder's Boards divider in By project closes its folder: no divider lands among its rows
        before = undefined;
    } else if (below?.block != null) {
        before = below.block.key;
    } else if (inside != null && (below == null || ENDS_BLOCKS.has(below.kind))) {
        before = null;
    }
    return { inside, before };
}

/** Pure: `places` with `sessionId` filed under `blockKey`. A hand place always lands. A model place lands only on a
 *  session that has none: a placed session is frozen, by the model or by hand, so the same map comes back. */
export function placeInBlock(
    places: BlockPlaces,
    sessionId: string,
    blockKey: string,
    by: BlockPlace["by"],
    now: number
): BlockPlaces {
    if (by === "model" && places[sessionId] != null) {
        return places;
    }
    return { ...places, [sessionId]: { block: blockKey, by, at: now } };
}

// every place under `from` moves to `to`, stamped by hand; the same map when there is none or nothing changes
function refile(places: BlockPlaces, from: string, to: string, now: number): BlockPlaces {
    if (from === to) {
        return places;
    }
    const out: Record<string, BlockPlace> = {};
    let moved = false;
    for (const [id, place] of Object.entries(places)) {
        if (place.block === from) {
            out[id] = { block: to, by: "hand", at: now };
            moved = true;
        } else {
            out[id] = place;
        }
    }
    return moved ? out : places;
}

/** Pure: `places` with every place behind block `from` moved to `to` and stamped by hand, so a later model turn leaves
 *  those sessions alone. Only a label block has places behind it: an initiative's agents are its by their own
 *  `effortId`, and its title is the initiative's. */
export function renameBlock(places: BlockPlaces, from: string, to: string, now: number): BlockPlaces {
    return refile(places, from, to, now);
}

/** Pure: `places` with block `from` folded into `into`, which may be any block's key, an initiative's too. Its own
 *  places stay as they were; those of `from` become hand places in it. */
export function mergeBlocks(places: BlockPlaces, from: string, into: string, now: number): BlockPlaces {
    return refile(places, from, into, now);
}

/** Pure: the block order after block `from` was renamed to `to` or merged into it: `to` takes the place `from` had, or
 *  keeps its own when the order holds it already. The order is the list of block keys, so a rename that moved the
 *  places alone would drop the block to the front. */
export function renameInOrder(order: readonly string[], from: string, to: string): string[] {
    if (from === to || !order.includes(from)) {
        return order.slice();
    }
    if (order.includes(to)) {
        return order.filter((k) => k !== from);
    }
    return order.map((k) => (k === from ? to : k));
}

/** Pure: the hand-made block keys (`made`, `session:handblocks`) some place still points at, in their order, each once.
 *  A made block lives while a place is behind it: the key leaves when its last agent is filed elsewhere, or when
 *  prunePlaces cut its places. Run over the places about to be written, so the list can never outlive them. */
export function keepMade(made: readonly string[], places: BlockPlaces): string[] {
    const placed = new Set(Object.values(places).map((p) => p.block));
    return [...new Set(made)].filter((key) => placed.has(key));
}

/** Pure: `places` without the blocks no open agent is in any more. `live` holds the session ids (`laterKey`) of the agents
 *  still on the roster, asleep ones too. A block keeps every place behind it, a closed session's too, while one live
 *  session is still in it; once none is, all its places go, so its name leaves the rail and the Move to block menu, and a
 *  closed session resumed later starts in no block. The same map when no block is empty. */
export function dropEmptyBlocks(places: BlockPlaces, live: ReadonlySet<string>): BlockPlaces {
    const used = new Set<string>();
    for (const [id, place] of Object.entries(places)) {
        if (live.has(id)) {
            used.add(place.block);
        }
    }
    const entries = Object.entries(places);
    const kept = entries.filter(([, place]) => used.has(place.block));
    return kept.length === entries.length ? places : Object.fromEntries(kept);
}

/** Pure: the made list after block `from` was renamed to `to`: `to` takes the place `from` had, or keeps its own mark
 *  when the list holds it already, so a one-row block that was renamed does not fall into Other. A block that was not
 *  made stays unmade. A merge does not use this: the block folded away loses its key with its last place (keepMade) and
 *  the target keeps the standing it had. */
export function renameInMade(made: readonly string[], from: string, to: string): string[] {
    if (from === to || !made.includes(from)) {
        return made.slice();
    }
    if (made.includes(to)) {
        return made.filter((k) => k !== from);
    }
    return made.map((k) => (k === from ? to : k));
}

/** The blocks an agent may be moved into: the key, the divider's text, and whether the item is in it now. */
export interface MoveChoice {
    key: string;
    label: string;
    current: boolean;
}

/** Pure: the blocks the "Move to block" menu lists, in the order the rail draws them (Other where the rail draws it, when
 *  something falls into it; never Boards, which holds no agent). It is the cut with no item hidden as pinned, so a block whose items are all pinned (a hand-made one the
 *  rail draws no divider for) is still a place to move to; a pinned item that asks lifts no block here either, as in
 *  the rail. `itemKey` is the `BlockItem.key` of the item being moved: its block is the one marked `current`, and no
 *  block is when no item has that key. */
export function moveChoices(items: readonly BlockItem[], opts: CutOptions, itemKey: string): MoveChoice[] {
    const shown = items.map((it) => (it.pinned ? { ...it, pinned: false, askingMs: undefined } : it));
    return cutBlocks(shown, { ...opts, boards: false }).map((b) => ({
        key: b.key,
        label: b.label,
        current: b.items.some((it) => it.key === itemKey),
    }));
}

/** Pure: `places` holding only the `cap` most recent by `at`, so a block survives a closed session without the map
 *  growing for ever. The same map when it fits. */
export function prunePlaces(places: BlockPlaces, cap: number): BlockPlaces {
    const entries = Object.entries(places);
    if (entries.length <= cap) {
        return places;
    }
    return Object.fromEntries(entries.sort((a, b) => b[1].at - a[1].at).slice(0, Math.max(cap, 0)));
}

/** Pure: the session ids a grouping turn should ask about, in input order: those of items with no initiative and no
 *  place at all, however its title changed since. A session that has a place, by the model or by hand, is frozen. An
 *  item with no session id yet (no transcript) cannot be filed and waits. */
export function ungrouped(items: readonly BlockItem[], places: BlockPlaces): string[] {
    const ids = new Set<string>();
    for (const it of items) {
        if (hasEffort(it) || it.sessionId == null || places[it.sessionId] != null) {
            continue;
        }
        ids.add(it.sessionId);
    }
    return [...ids];
}

/** Pure: the labels a grouping turn may reuse, which is all it is ever sent as `Known`: those of the label blocks
 *  drawn, in drawn order. An initiative's block is not one (a reply names a label, and a label that spelled an
 *  initiative's title would be a second block of the same name beside it), nor is Other or Boards. Takes what the rail
 *  holds of a block (the divider row's `block` field), and so what `cutBlocks` gives. */
export function knownLabels(blocks: readonly { key: string; label: string }[]): string[] {
    return [...new Set(blocks.filter((b) => b.key.startsWith(LABEL_PREFIX)).map((b) => b.label))];
}
