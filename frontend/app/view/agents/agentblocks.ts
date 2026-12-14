// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Agent list's blocks, as pure functions. In By work the rail is cut into blocks under labelled dividers: the agents
// of one initiative, and the agents a small model gathered under a label it coined. An "item" is what flatlist/treeorder
// already move as one (an agent, a run with its workers, a board), and a block holds items, never
// loose agents. Where a session was put is filed by session id on the workspace (`session:groups`, the way
// `session:pins` is), so closing an agent and resuming its session keeps its block while another open agent is still in it
// (a block with none left is dropped on close: dropEmptyBlocks); the order of the blocks is a list
// of block keys the person set (`agent.tree.blockorder`). A work block can sit inside another: `session:blockparents`
// (BlockParents) files each child block's key under its parent's, and the cut is then a tree (AgentBlock.children). No
// React, no jotai, and no import from flatlist.ts or agentsidebarmodel.ts: the list and the store both reach this through
// the minimal shapes below.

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

/** Where a work block sits (`session:blockparents`): child block key -> the key of the block it is inside, or "" for a
 *  block put at the top level by hand. An entry is also the mark that a person placed the block, so a block with one
 *  stands with a single item, at any level, an initiative's too. A block with no entry sits at the top and follows the
 *  two-item rule. */
export type BlockParents = Readonly<Record<string, string>>;

/** One agent on the roster as the block model reads it: what decides its block (`blockKeyOf`). Asleep agents count. */
export interface LiveAgent {
    sessionId?: string; // laterKey of its transcript
    effortId?: string;
}

export const OTHER_BLOCK = "*other";
export const LABEL_PREFIX = "label:";
export const EFFORT_PREFIX = "effort:";
// the Boards block (By work and No grouping): every board the rail lists, under a divider drawn like theirs. A key no work block
// can take; its fold is kept in the same list as theirs (collapsedBlocksAtom). By work draws it before Other until the
// person drags it, which files it in the block order like any block
export const BOARDS_BLOCK = "*boards";

/** The key of a Boards divider: By work's and No grouping's block (one key, so a fold holds in both), or with `project` the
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
    count: number; // the items under its divider: its own (`items.length`) and every child block's `count`
    source: "effort" | "model" | "hand" | "other" | "boards";
    items: BlockItem[]; // its own unpinned items, in input order (a child block's are in the child's)
    depth: number; // 0 at the top level, 1 for a child block, and so on
    children: AgentBlock[]; // the blocks inside it, in drawn order: drawn right under its divider, before its own items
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
    /** Where the child blocks sit (`session:blockparents`). With none, every block is at the top level. */
    parents?: BlockParents;
}

const NO_PARENTS: BlockParents = {};

// a work block's key: an initiative's or a label's. Other and Boards are none, and neither can sit inside a block
function isWorkKey(key: string): boolean {
    return key.startsWith(LABEL_PREFIX) || key.startsWith(EFFORT_PREFIX);
}

// the entry of `key`, "" included; undefined when it has none
function linkOf(parents: BlockParents, key: string): string | undefined {
    if (!Object.prototype.hasOwnProperty.call(parents, key)) {
        return undefined;
    }
    const link = parents[key];
    return typeof link === "string" ? link : undefined;
}

// the block `key`'s entry puts it inside: a work block other than itself; undefined for no entry, "", and an entry that
// names Other, Boards, itself or no block at all
function parentLink(parents: BlockParents, key: string): string | undefined {
    const link = linkOf(parents, key);
    return link != null && link !== key && isWorkKey(link) ? link : undefined;
}

// whether following the entries from `key` comes back to it: every block of a cycle sits at the top level instead
function inCycle(parents: BlockParents, key: string): boolean {
    const seen = new Set<string>([key]);
    let cur = parentLink(parents, key);
    while (cur != null) {
        if (cur === key) {
            return true;
        }
        if (seen.has(cur)) {
            return false; // it leads into a cycle that does not hold `key`
        }
        seen.add(cur);
        cur = parentLink(parents, cur);
    }
    return false;
}

// `keys` and every block above them, through the entries (a "" entry ends a chain); a cycle is walked once
function withAncestors(keys: Iterable<string>, parents: BlockParents): Set<string> {
    const out = new Set<string>();
    for (const key of keys) {
        let cur: string | undefined = key;
        while (cur != null && cur !== "" && !out.has(cur)) {
            out.add(cur);
            cur = linkOf(parents, cur);
        }
    }
    return out;
}

/** Pure: whether `key` is `ancestor` or sits inside it, through the entries of `parents`. A cycle in them ends the walk
 *  instead of looping. */
export function isInsideBlock(parents: BlockParents, key: string, ancestor: string): boolean {
    const seen = new Set<string>();
    let cur: string | undefined = key;
    while (cur != null && cur !== "" && !seen.has(cur)) {
        if (cur === ancestor) {
            return true;
        }
        seen.add(cur);
        cur = linkOf(parents, cur);
    }
    return false;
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

/** Pure: the blocks the rail draws at the top level, in the order it draws them, each holding its child blocks
 *  (`children`; `walkBlocks` flattens the tree). Items go by key (blockKeyOf). A block stands when it holds two or more
 *  items of its own (items, not agents: a run with five workers is one), or the person made it by hand (`opts.made`),
 *  or it has an entry in `opts.parents` and one item, or it holds a standing child block; one that does not stand sends
 *  its items to OTHER_BLOCK, with the items that have no key at all. A block with no items of its own stands through a
 *  standing child, drawn with the hand mark (a label) or the diamond (an initiative). A block sits inside the block its
 *  entry names, when that is a work block other than itself; an entry that names Other, Boards, no block, or closes a
 *  cycle puts it at the top. `count` is its own items and every child's count. Siblings go by the stored order, a block
 *  it does not hold in front, and a block holding an unpinned asking item, anywhere in its subtree, comes first among its
 *  siblings, the longest wait first. OTHER_BLOCK, and the Boards block with `opts.boards`, go where the person dragged
 *  them (insertInOrder), at the end until then; Other never rises for the asking agent it holds. A pinned item belongs
 *  to no block: it is left out before the cut, so it neither counts toward a block nor keeps one of two alive, and a
 *  block whose items are all pinned gets no divider. Its place stays filed, so it goes back to its block when it is
 *  unpinned. */
export function cutBlocks(all: readonly BlockItem[], opts: CutOptions): AgentBlock[] {
    const { places, effortTitles, order, made } = opts;
    const parents = opts.parents ?? NO_PARENTS;
    const items = all.filter((it) => !it.pinned);
    const own = items.map((it) => blockKeyOf(it, places));
    const owned = new Map<string, number>(); // block key -> how many items hold it as their block
    for (const key of own) {
        if (key != null && key !== OTHER_BLOCK) {
            owned.set(key, (owned.get(key) ?? 0) + 1);
        }
    }

    // the blocks that may stand: those with an item, and every block above them. Each sits inside its parent, or at the
    // top when it has none
    const nodes = [...owned.keys()];
    const seen = new Set(nodes);
    const kids = new Map<string, string[]>();
    const topKeys: string[] = [];
    for (let i = 0; i < nodes.length; i++) {
        const key = nodes[i];
        const parent = inCycle(parents, key) ? undefined : parentLink(parents, key);
        if (parent == null) {
            topKeys.push(key);
            continue;
        }
        if (!seen.has(parent)) {
            seen.add(parent);
            nodes.push(parent);
        }
        const siblings = kids.get(parent);
        if (siblings != null) {
            siblings.push(key);
        } else {
            kids.set(parent, [key]);
        }
    }

    const standing = new Map<string, boolean>();
    const stands = (key: string): boolean => {
        const known = standing.get(key);
        if (known != null) {
            return known;
        }
        const n = owned.get(key) ?? 0;
        let yes = n >= 2 || (n >= 1 && (made?.has(key) === true || linkOf(parents, key) != null));
        for (const kid of kids.get(key) ?? []) {
            yes = stands(kid) || yes; // every child is visited, so each one's answer is kept
        }
        standing.set(key, yes);
        return yes;
    };

    const members = new Map<string, BlockItem[]>();
    const loose: BlockItem[] = []; // the items of Other: no block, a block that does not stand, or Other itself
    items.forEach((it, i) => {
        const key = own[i];
        if (key == null || key === OTHER_BLOCK || !stands(key)) {
            loose.push(it);
            return;
        }
        const list = members.get(key);
        if (list != null) {
            list.push(it);
        } else {
            members.set(key, [it]);
        }
    });

    // a built block and its longest wait among the items that ask, in its own items or below
    interface Built {
        block: AgentBlock;
        wait?: number;
    }
    // siblings in drawn order: the asking ones first, the longest wait first, then the stored order
    const arrange = (built: Built[]): { lifted: Built[]; rest: Built[] } => {
        const byKey = new Map(built.map((b) => [b.block.key, b]));
        const sorted = applyBlockOrder(
            built.map((b) => b.block.key),
            order
        ).map((k) => byKey.get(k) as Built);
        return {
            lifted: sorted.filter((b) => b.wait != null).sort((a, b) => (b.wait as number) - (a.wait as number)),
            rest: sorted.filter((b) => b.wait == null),
        };
    };
    const build = (key: string, depth: number): Built => {
        const drawn = members.get(key) ?? [];
        const below = arrange((kids.get(key) ?? []).filter(stands).map((kid) => build(kid, depth + 1)));
        const children = [...below.lifted, ...below.rest];
        const waits = [...drawn.map((it) => it.askingMs), ...children.map((c) => c.wait)].filter(
            (ms): ms is number => ms != null
        );
        return {
            block: {
                key,
                label: blockLabel(key, effortTitles),
                count: drawn.length + children.reduce((sum, c) => sum + c.block.count, 0),
                source: sourceOf(key, drawn, places),
                items: drawn,
                depth,
                children: children.map((c) => c.block),
            },
            wait: waits.length > 0 ? Math.max(...waits) : undefined,
        };
    };

    const top = arrange(topKeys.filter(stands).map((key) => build(key, 0)));
    const blocks = new Map<string, AgentBlock>([...top.lifted, ...top.rest].map((b) => [b.block.key, b.block]));
    if (loose.length > 0) {
        blocks.set(OTHER_BLOCK, {
            key: OTHER_BLOCK,
            label: blockLabel(OTHER_BLOCK, effortTitles),
            count: loose.length,
            source: "other",
            items: loose,
            depth: 0,
            children: [],
        });
    }
    if (opts.boards === true) {
        blocks.set(BOARDS_BLOCK, {
            key: BOARDS_BLOCK,
            label: "Boards",
            count: 0,
            source: "boards",
            items: [],
            depth: 0,
            children: [],
        });
    }
    const fixed = [BOARDS_BLOCK, OTHER_BLOCK].filter((k) => blocks.has(k));
    return [
        ...top.lifted.map((b) => b.block.key),
        ...insertInOrder(
            top.rest.map((b) => b.block.key),
            fixed,
            order
        ),
    ].map((k) => blocks.get(k) as AgentBlock);
}

/** Pure: every block of the tree `blocks` heads, flattened in drawn order, a parent right before its children (each
 *  child's whole subtree before the next sibling). */
export function walkBlocks(blocks: readonly AgentBlock[]): AgentBlock[] {
    const out: AgentBlock[] = [];
    const visit = (block: AgentBlock) => {
        out.push(block);
        block.children.forEach(visit);
    };
    blocks.forEach(visit);
    return out;
}

function sourceOf(key: string, members: readonly BlockItem[], places: BlockPlaces): AgentBlock["source"] {
    if (key === OTHER_BLOCK) {
        return "other";
    }
    if (key.startsWith(EFFORT_PREFIX)) {
        return "effort";
    }
    // a label with no items of its own is kept alive only by a person's nesting: the hand mark
    if (members.length === 0) {
        return "hand";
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

/** The rows the rail hands the drop test: all it reads is a row's kind, on a block's divider the block's key, and the
 *  depth a nested block's rows sit at (absent at 0). The list's own `ProjectTreeRow` satisfies it. */
export interface BlockRow {
    kind: string;
    block?: { key: string };
    blockDepth?: number;
}

/** Where a gap falls among the blocks. `inside` is the key of the block whose rows the gap lies in: the block of the
 *  row above it (`rowBlock`), so the gap right above a divider is the end of the block above it, and the gap above a
 *  block's own item that follows its child blocks is the end of the last child; null when it lies in no block.
 *  `before` is where a dragged divider would land: the key of the block whose divider it would go right before, null for
 *  the end of its level, undefined when the gap is no place for a divider (among a block's own items, or beside the rows
 *  that are no block's). With `before` set, `parent` is the level the gap belongs to: the key of the block whose children
 *  it is a place among, null at the top level. Where several levels end at one gap, the outermost takes it. */
export interface BlockDrop {
    inside: string | null;
    before: string | null | undefined;
    parent?: string | null;
}

// rows that end a run of blocks: nothing after one belongs to a block (the same set treeorder's ENDS_ITEM holds)
const ENDS_BLOCKS = new Set(["group", "divider", "service", "terminal"]);

const depthOfRow = (row: BlockRow): number => row.blockDepth ?? 0;

/** Pure: the block row `index` belongs to. A block divider is its block's own; any other row belongs to the nearest
 *  divider above it at the same `blockDepth` (so a parent's own item after its child blocks is the parent's, not the
 *  last child's), the scan stopping at a row that ends the blocks (a folder, a divider with no block, a service, a
 *  terminal). null when there is none: a loose or pinned item, a terminal, or an index past the rows. */
export function rowBlock(rows: readonly BlockRow[], index: number): string | null {
    const row = rows[index];
    if (row == null) {
        return null;
    }
    if (row.block != null) {
        return row.block.key;
    }
    if (ENDS_BLOCKS.has(row.kind)) {
        return null;
    }
    const depth = depthOfRow(row);
    for (let j = index - 1; j >= 0; j--) {
        const above = rows[j];
        if (above.block != null) {
            const at = depthOfRow(above);
            if (at === depth) {
                return above.block.key;
            }
            if (at < depth) {
                return null; // a shallower block began first: this row has no divider of its own
            }
        } else if (ENDS_BLOCKS.has(above.kind)) {
            return null;
        }
    }
    return null;
}

// the divider rows above `index` that this block divider sits inside, the nearest first: the parent, its parent, and so on
function blockAncestors(rows: readonly BlockRow[], index: number): string[] {
    const out: string[] = [];
    for (let want = depthOfRow(rows[index]) - 1, j = index - 1; want >= 0 && j >= 0; j--) {
        const above = rows[j];
        if (above.block != null) {
            if (depthOfRow(above) === want) {
                out.push(above.block.key);
                want--;
            }
        } else if (ENDS_BLOCKS.has(above.kind)) {
            break;
        }
    }
    return out;
}

/** Pure: the gap above row `index` (`rows.length` is the gap after the last row) against the blocks. It says nothing
 *  of whether the gap is a legal drop for an item: a gap inside an item still reports its block, and treeorder's
 *  dropTarget is what refuses it. */
export function blockDropTarget(rows: readonly BlockRow[], index: number): BlockDrop {
    const at = Math.min(index, rows.length);
    const inside = at > 0 ? rowBlock(rows, at - 1) : null;
    const below = at < rows.length ? rows[at] : undefined;
    if (inside != null && inside !== BOARDS_BLOCK && isBoardsBlock(inside)) {
        // a folder's Boards divider in By project closes its folder: no divider lands among its rows
        return { inside, before: undefined };
    }
    if (below?.block != null) {
        // above a divider: that divider's level, inside the block it sits in
        return { inside, before: below.block.key, parent: blockAncestors(rows, at)[0] ?? null };
    }
    if (inside != null && (below == null || ENDS_BLOCKS.has(below.kind))) {
        return { inside, before: null, parent: null }; // the end of the top level
    }
    if (below != null && at > 0 && depthOfRow(rows[at - 1]) > depthOfRow(below)) {
        // above a block's own item that comes after its child blocks: the end of that block's children
        const owner = rowBlock(rows, at);
        if (owner != null) {
            return { inside, before: null, parent: owner };
        }
    }
    return { inside, before: undefined };
}

/** Pure: whether a divider dragged from block `dragged` may land in the gap `drop`: at the top level, or among its
 *  siblings, or among those of any block above it (read from the rows). A gap among another block's children, or inside
 *  the dragged block itself, is drawn but refuses, so a block never lands in itself, in a block inside it, or in another
 *  block; a gap that is no place for a divider refuses too. */
export function canPlaceBlock(rows: readonly BlockRow[], dragged: string, drop: BlockDrop): boolean {
    if (drop.before === undefined || drop.parent === undefined) {
        return false;
    }
    if (drop.parent === null) {
        return true;
    }
    const index = rows.findIndex((row) => row.block?.key === dragged);
    return index >= 0 && blockAncestors(rows, index).includes(drop.parent);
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
 *  those sessions alone. It moves the places of any key: an initiative's block has places too, the hand moves of agents
 *  dragged into it (its other agents are its by their own `effortId`, and stay). Which blocks may be renamed is the
 *  caller's rule: agentgroupstore.ts renameBlockLabels takes only a label block, since an initiative's title is the
 *  initiative's, and holds that rule for the links, the block order and the made list as well. */
export function renameBlock(places: BlockPlaces, from: string, to: string, now: number): BlockPlaces {
    return refile(places, from, to, now);
}

/** Pure: `places` with block `from` folded into `into`, which may be any block's key, an initiative's too. Its own
 *  places stay as they were; those of `from` become hand places in it, whatever kind of block `from` is. Which blocks
 *  may be folded away is the caller's rule: agentgroupstore.ts mergeBlockLabels takes only a label block, since an
 *  initiative's agents would stay behind by their `effortId`. */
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

/** Pure: the hand-made block keys (`made`, `session:handblocks`) some place still points at, or some entry of `parents`
 *  names as the block it sits in, in their order, each once. A made block lives while a place is behind it: the key
 *  leaves when its last agent is filed elsewhere, or when prunePlaces cut its places; a made parent with no agents of
 *  its own lives on through its child's link. Run over the places and links about to be written, so the list can never
 *  outlive them. */
export function keepMade(made: readonly string[], places: BlockPlaces, parents?: BlockParents): string[] {
    const placed = new Set(Object.values(places).map((p) => p.block));
    for (const parent of Object.values(parents ?? NO_PARENTS)) {
        if (parent !== "") {
            placed.add(parent);
        }
    }
    return [...new Set(made)].filter((key) => placed.has(key));
}

/** Pure: the block of each agent on the roster, asleep ones too (`blockKeyOf` of the agent): the blocks that are alive.
 *  Counted per agent, not per drawn item: a few keys more only keep a link a little longer, and a key missing would
 *  kill one. */
export function liveBlockKeys(agents: readonly LiveAgent[], places: BlockPlaces): Set<string> {
    const out = new Set<string>();
    for (const agent of agents) {
        const key = blockKeyOf(
            { key: "", sessionId: agent.sessionId, effortId: agent.effortId, agentIds: [], pinned: false },
            places
        );
        if (key != null) {
            out.add(key);
        }
    }
    return out;
}

/** Pure: `places` without the blocks nothing live is in or below any more. `liveBlocks` holds the keys of the blocks the
 *  agents still on the roster are in (liveBlockKeys). A block keeps every place behind it, a closed session's too, while
 *  it or a block inside it (through `parents`) is live; once neither is, all its places go, so its name leaves the rail
 *  and the Move to block menu, and a closed session resumed later starts in no block. An initiative's block has no
 *  places, but its life keeps its parent's. The same map when no block is empty. */
export function dropEmptyBlocks(
    places: BlockPlaces,
    liveBlocks: ReadonlySet<string>,
    parents: BlockParents = NO_PARENTS
): BlockPlaces {
    const used = withAncestors(liveBlocks, parents);
    const entries = Object.entries(places);
    const kept = entries.filter(([, place]) => used.has(place.block));
    return kept.length === entries.length ? places : Object.fromEntries(kept);
}

// whether `key` is an initiative's block the Brief does not hold (`efforts`, the oids it lists)
function lostEffort(key: string, efforts: ReadonlySet<string>): boolean {
    return key.startsWith(EFFORT_PREFIX) && !efforts.has(key.slice(EFFORT_PREFIX.length));
}

function pruneParentsOnce(
    parents: BlockParents,
    liveBlocks: ReadonlySet<string>,
    efforts?: ReadonlySet<string>
): BlockParents {
    const used = withAncestors(liveBlocks, parents);
    const entries = Object.entries(parents);
    const kept = entries.filter(([child, parent]) => {
        if (!isWorkKey(child) || child === parent || (parent !== "" && !isWorkKey(parent))) {
            return false; // it names itself, Other, Boards or no block, or hangs off one that is none
        }
        if (efforts != null && (lostEffort(child, efforts) || lostEffort(parent, efforts))) {
            return false;
        }
        // a label dies with its agents; an initiative's block comes back with them, so its link stays
        return !child.startsWith(LABEL_PREFIX) || used.has(child);
    });
    return kept.length === entries.length ? parents : Object.fromEntries(kept);
}

/** Pure: `parents` without the entries that have lost their meaning: a label's whose block no live agent is in or below
 *  (the label died: closed, moved away, under two items, its places cut); one whose child or parent is an initiative
 *  `efforts` does not hold (`efforts` is the oids of the Brief's initiatives, given only when it loaded in full, so
 *  without it no initiative's entry goes); and one that names itself, Other, Boards or no work block. An initiative's
 *  entry outlives its block, so its agents come back inside the old parent. The same object when nothing changes. */
export function pruneParents(
    parents: BlockParents,
    liveBlocks: ReadonlySet<string>,
    efforts?: ReadonlySet<string>
): BlockParents {
    let cur = parents;
    for (;;) {
        // a dropped entry can cut the chain that kept another alive, so go on until none goes
        const next = pruneParentsOnce(cur, liveBlocks, efforts);
        if (next === cur) {
            return cur;
        }
        cur = next;
    }
}

/** Pure: `parents` after block `from` was renamed to `to` (`carry`) or merged into it. Either way every child of `from`
 *  is now a child of `to`, which keeps its own entry. A rename also moves the entry of `from` to `to` (unless `to` has
 *  one); a merge drops it. When `to` sits inside `from` it takes the entry of `from`, so no cycle forms: a block put
 *  inside the merged one ends up where the merged one was. The same object when nothing changes. */
export function refileParents(parents: BlockParents, from: string, to: string, carry: boolean): BlockParents {
    if (from === to) {
        return parents;
    }
    const entryFrom = linkOf(parents, from);
    const out: Record<string, string> = {};
    for (const [child, parent] of Object.entries(parents)) {
        if (child !== from) {
            out[child] = parent === from ? to : parent;
        }
    }
    if (isInsideBlock(parents, to, from)) {
        if (entryFrom != null) {
            out[to] = entryFrom;
        } else {
            delete out[to];
        }
    } else if (
        carry &&
        entryFrom != null &&
        linkOf(parents, to) == null &&
        (entryFrom === "" || !isInsideBlock(parents, entryFrom, to))
    ) {
        out[to] = entryFrom;
    }
    const before = Object.entries(parents);
    const same = before.length === Object.keys(out).length && before.every(([k, v]) => out[k] === v);
    return same ? parents : out;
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

/** Pure: the blocks the "Move to block" menu lists, in the order the rail draws them, a parent right before its child
 *  blocks (Other where the rail draws it, when something falls into it; never Boards, which holds no agent). It is the
 *  cut with no item hidden as pinned, so a block whose items are all pinned (a hand-made one the
 *  rail draws no divider for) is still a place to move to; a pinned item that asks lifts no block here either, as in
 *  the rail. `itemKey` is the `BlockItem.key` of the item being moved: its block is the one marked `current`, and no
 *  block is when no item has that key. */
export function moveChoices(items: readonly BlockItem[], opts: CutOptions, itemKey: string): MoveChoice[] {
    const shown = items.map((it) => (it.pinned ? { ...it, pinned: false, askingMs: undefined } : it));
    return walkBlocks(cutBlocks(shown, { ...opts, boards: false })).map((b) => ({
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
