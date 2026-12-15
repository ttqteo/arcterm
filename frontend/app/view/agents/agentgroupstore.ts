// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Where By work's blocks are filed (agentblocks.ts): read reactively from `session:groups` on the workspace, written back
// whole the way pinstore.ts writes `session:pins`. Three things write it: a hand move or rename (stamped "hand"), and the
// grouping turn, which asks a small model to name the block of the sessions that have none yet (stamped "model").
// `session:handblocks` beside it lists the blocks the person made by hand ("New block…"), which the rail keeps with one
// agent; it is written in the same call as the places and filtered by them (`keepMade`), so a key never outlives its
// last place. `session:blockparents` is the third of the set: where a block sits inside another (BlockParents, child key
// -> parent key, "" for a block put at the top by hand). Every write of the three goes through `writeBlocks`, one
// SetMetaCommand, so they never disagree; the links are pruned on a close and by `syncBlockLinks`, which the rail calls.
//
// The turn runs only while Auto sort is on (`autoSortAtom`, the By work menu, railmodebutton.tsx): off, an agent with no
// block stays in Other and nothing moves under the pointer. It is off until the person turns it on.
//
// The turn is debounced and one at a time. The rail hands `runGroupingTurn` the drawn items with no place on every
// render; they gather for GROUPING_WINDOW_MS, counted from the first one, so agents that open together land in one call,
// and a lone agent waits no longer than that. A session the turn asked about is not asked again for GROUPING_RETRY_MS if
// it is still unplaced (the call failed, the key is missing, the reply left it out), and twice as long after each further
// miss, up to GROUPING_RETRY_MAX_MS, so a rail that re-renders all day cannot make the turn hammer the model. After
// GROUPING_MAX_ASKS asks that reached the model and left it unplaced, the turn gives the session up until the app starts
// again: it stays in Other for the person to file. A session that has a place, by the model or by hand, is never asked
// about.

import { atoms } from "@/app/store/global-atoms";
import { globalStore } from "@/app/store/jotaiStore";
import * as WOS from "@/app/store/wos";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, type Atom, type PrimitiveAtom } from "jotai";
import { atomWithStorage, selectAtom } from "jotai/utils";
import {
    dropEmptyBlocks,
    EFFORT_PREFIX,
    isInsideBlock,
    keepMade,
    LABEL_PREFIX,
    liveBlockKeys,
    mergeBlocks,
    moveBlock,
    placeInBlock,
    pruneParents,
    prunePlaces,
    refileParents,
    renameBlock,
    renameInMade,
    renameInOrder,
    ungrouped,
    type BlockItem,
    type BlockParents,
    type BlockPlaces,
    type LiveAgent,
} from "./agentblocks";
import { blockOrderAtom } from "./treeviewstore";

/** Auto sort: whether By work files the agents with no block on its own (the grouping turn). Kept on this machine, off
 *  until the person turns it on in the By work menu. */
export const autoSortAtom = atomWithStorage<boolean>("agent.tree.autosort", false, undefined, {
    getOnInit: true,
}) as PrimitiveAtom<boolean>;

/** The agents gather this long, from the first one, before the turn asks. */
export const GROUPING_WINDOW_MS = 3000;
/** A session the turn asked about and that is still unplaced waits this long before it is asked about again; each
 *  further miss doubles it (`groupingRetryWait`). */
export const GROUPING_RETRY_MS = 30000;
/** The longest a still-unplaced session waits between asks. Only a reply that asks no model (no key) waits this long:
 *  a session runs out of GROUPING_MAX_ASKS before its wait doubles that far. */
export const GROUPING_RETRY_MAX_MS = 30 * 60 * 1000;
/** How many asks that reached the model (a call that failed, or a reply that left the session out) a session gets
 *  before the turn gives it up until the app starts again. With the back-off the last one comes about a quarter hour
 *  after the first, so a short outage is ridden out, and a session the model keeps leaving out costs six calls, not one
 *  every half hour for as long as it is on screen. A reply that says the turn cannot run (no key) asks no model, so it
 *  does not count: once the person adds a key, the session is asked again. */
export const GROUPING_MAX_ASKS = 6;
/** The RPC timeout of the call. It must outlast the model call's own limit (agentgroup.CallTimeout, 30 s): with no
 *  timeout wavesrv gives the call 5 s, which a cold headless claude never meets, so every turn failed. */
export const GROUPING_CALL_TIMEOUT_MS = 40000;
/** `session:groups` holds at most this many places, the most recent by `at`: a block survives a closed session without
 *  the map growing for ever. */
const PLACES_CAP = 200;

const NO_PLACES: BlockPlaces = {};

export const blockPlacesAtom = atom<BlockPlaces>(
    (get) => (get(atoms.workspace)?.meta?.["session:groups"] as BlockPlaces | undefined) ?? NO_PLACES
);

const NO_MADE: readonly string[] = [];

// the stored list, kept as the same array while its keys do not change: the object store hands the whole workspace back on
// every meta write, so the rail's blocks are not cut again for a write that did not touch this list. Made on first use:
// `atoms` is filled by initGlobalAtoms, after this module loads.
let madeList: Atom<readonly string[]> | undefined;

function madeListAtom(): Atom<readonly string[]> {
    madeList ??= selectAtom(
        atoms.workspace,
        (ws): readonly string[] => (ws?.meta?.["session:handblocks"] as string[] | undefined) ?? NO_MADE,
        (a, b) => a.length === b.length && a.every((key, i) => key === b[i])
    );
    return madeList;
}

/** The keys of the blocks the person made by hand ("New block…", `session:handblocks`), which By work keeps with one
 *  agent (`CutOptions.made`). */
export const madeBlocksAtom = atom<ReadonlySet<string>>((get) => new Set(get(madeListAtom())));

const NO_PARENTS: BlockParents = {};

function sameLinks(a: BlockParents, b: BlockParents): boolean {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

// the stored links, kept as the same object while its entries do not change, for the reason madeList is: the rail's blocks
// are not cut again for a meta write that did not touch them. Made on first use, like madeList.
let parentLinks: Atom<BlockParents> | undefined;

function parentLinksAtom(): Atom<BlockParents> {
    parentLinks ??= selectAtom(
        atoms.workspace,
        (ws): BlockParents => (ws?.meta?.["session:blockparents"] as BlockParents | undefined) ?? NO_PARENTS,
        sameLinks
    );
    return parentLinks;
}

/** Where each work block sits (`session:blockparents`, `BlockParents`): child block key -> the key of the block it is in,
 *  "" for a block put at the top level by hand. An entry is also the mark of a block placed by hand, so the rail keeps such
 *  a block with one item (`CutOptions.parents`). The same object while the entries do not change. */
export const blockParentsAtom = atom<BlockParents>((get) => get(parentLinksAtom()));

/** The `unavailable` string of the last reply ("nokey": no Background AI key), "" when the last turn ran. The rail
 *  reads it to draw the line in the Other block, so the feature never fails silently. */
export const groupingUnavailableAtom = atom("");

/** What the rail hands the turn for one item: the item itself (what `ungrouped` reads) and the two lines the model reads
 *  of its session. */
export interface GroupingSession {
    item: BlockItem;
    title: string;
    activity: string;
}

/** Pure: how long, from `now`, until the batch whose oldest session started waiting is due: 0 once the oldest has waited
 *  the whole window, Infinity with nothing waiting. */
export function groupingWait(pending: ReadonlyMap<string, { since: number }>, now: number): number {
    let oldest = Infinity;
    for (const { since } of pending.values()) {
        oldest = Math.min(oldest, since);
    }
    return oldest === Infinity ? Infinity : Math.max(0, oldest + GROUPING_WINDOW_MS - now);
}

/** Pure: how long a session that `misses` asks in a row left unplaced waits before the next ask: the base wait after
 *  one, doubled for each one after, never past GROUPING_RETRY_MAX_MS. */
export function groupingRetryWait(misses: number): number {
    const doublings = Math.max(0, misses - 1);
    return Math.min(GROUPING_RETRY_MAX_MS, GROUPING_RETRY_MS * 2 ** Math.min(doublings, 20));
}

/** Pure: whether the batch is due at `now`. */
export function groupingDue(pending: ReadonlyMap<string, { since: number }>, now: number): boolean {
    return pending.size > 0 && groupingWait(pending, now) === 0;
}

// ---- writing the places, the made list and the links ----

/** What a write changes: each part the stored one when not given. */
interface BlockWrite {
    places?: BlockPlaces;
    made?: readonly string[];
    parents?: BlockParents;
}

// Writes the places, the made list and the links in one call: so every write (a move, a rename, a merge, a nesting, a model
// turn, the prune) leaves the three agreeing. The made list (`made`, the stored one when not given) is filtered to the keys
// some kept place points at or some link names as its parent, so a key whose last place went leaves with it, and a parent
// that only its children keep stays. All three are null when empty.
async function writeBlocks(next: BlockWrite = {}): Promise<void> {
    const ws = globalStore.get(atoms.workspace);
    if (ws?.oid == null) {
        return;
    }
    const kept = prunePlaces(next.places ?? globalStore.get(blockPlacesAtom), PLACES_CAP);
    const links = next.parents ?? globalStore.get(blockParentsAtom);
    const keptMade = keepMade(next.made ?? globalStore.get(madeListAtom()), kept, links);
    await RpcApi.SetMetaCommand(TabRpcClient, {
        oref: WOS.makeORef("workspace", ws.oid),
        meta: {
            "session:groups": Object.keys(kept).length > 0 ? kept : null,
            "session:handblocks": keptMade.length > 0 ? keptMade : null,
            "session:blockparents": Object.keys(links).length > 0 ? links : null,
        },
    });
}

// whether `key` is a block of work: a label's or an initiative's. Other and Boards never move into a block or take one.
function isWorkBlock(key: string): boolean {
    return key.startsWith(LABEL_PREFIX) || key.startsWith(EFFORT_PREFIX);
}

/** Put the session (its `laterKey`) in the block (`effort:<oid>`, `label:<text>` or `*other`) by hand. A hand place beats
 *  every machine rule, so this works to drag an agent out of its initiative's block as well as into one, and the grouping
 *  turn leaves the session where it was put. Never rejects. */
export async function moveToBlock(sessionId: string, blockKey: string): Promise<void> {
    try {
        const places = globalStore.get(blockPlacesAtom);
        const current = places[sessionId];
        if (current?.by === "hand" && current.block === blockKey) {
            return;
        }
        await writeBlocks({ places: placeInBlock(places, sessionId, blockKey, "hand", Date.now()) });
    } catch (e) {
        console.log("agent group move error", e);
    }
}

/** After an agent closes: drop every block no live agent is in or below any more (`dropEmptyBlocks`), with its made mark,
 *  and the links that died with a label block (`pruneParents`, with no initiatives given: only the rail knows those).
 *  `live` is the agents still on the roster, asleep ones too, the closed one left out: each is read by its block
 *  (`liveBlockKeys`), a session's place or its initiative. A parent's places stay while a child block lives. Never
 *  rejects. */
export async function dropEmptyBlocksAfterClose(live: readonly LiveAgent[]): Promise<void> {
    try {
        const places = globalStore.get(blockPlacesAtom);
        const parents = globalStore.get(blockParentsAtom);
        const liveBlocks = liveBlockKeys(live, places);
        const nextPlaces = dropEmptyBlocks(places, liveBlocks, parents);
        const nextParents = pruneParents(parents, liveBlocks);
        if (nextPlaces !== places || nextParents !== parents) {
            await writeBlocks({ places: nextPlaces, parents: nextParents });
        }
    } catch (e) {
        console.log("agent group drop error", e);
    }
}

/** Prune the links that lost their meaning (`pruneParents`): a label's whose block no live agent is in or below, one whose
 *  child or parent is an initiative `efforts` does not hold, and one that names itself, Other, Boards or no work block.
 *  The rail calls it on every change of the places, the links, the live roster or the initiatives, once the roster it
 *  reads is ready (devmock.ts `devRosterReadyAtom`: seeded, and in a dev build the fixture fetch settled). `live` is the
 *  whole roster as `closetab.ts` reads it (`devRosterAtom`), never the drawn rows (a project filter cuts those).
 *  `efforts` is the oids of the Brief's initiatives, given only when the Brief loaded in full: without it no initiative's
 *  link is pruned, since an initiative the Brief has not loaded is not one that is gone. Writes only when the map changes.
 *  Never rejects. */
export async function syncBlockLinks(live: readonly LiveAgent[], efforts?: ReadonlySet<string>): Promise<void> {
    try {
        const parents = globalStore.get(blockParentsAtom);
        const next = pruneParents(parents, liveBlockKeys(live, globalStore.get(blockPlacesAtom)), efforts);
        if (next !== parents) {
            await writeBlocks({ parents: next });
        }
    } catch (e) {
        console.log("agent group link sync error", e);
    }
}

/** Put the block `key` inside the block `parent` by hand (Move into…): its entry in `session:blockparents`, which is also
 *  the mark of a block placed by hand, so it stands with one item at any level. Both are work blocks (a label's or an
 *  initiative's). Refused, with no write, when `parent` is the block itself or a block inside it (no block ends up in
 *  itself), or either is not a work block, or the entry is there already. Opens nothing: the rail opens the target.
 *  Never rejects. */
export async function moveBlockInto(key: string, parent: string): Promise<void> {
    try {
        const parents = globalStore.get(blockParentsAtom);
        if (!isWorkBlock(key) || !isWorkBlock(parent) || isInsideBlock(parents, parent, key)) {
            return;
        }
        if (parents[key] === parent) {
            return;
        }
        await writeBlocks({ parents: { ...parents, [key]: parent } });
    } catch (e) {
        console.log("agent group nest error", e);
    }
}

/** Drop a dragged divider: put the block `key` in the level of `parent` (the parent block's key, null for the top level)
 *  right before the block `before` (null: last among its new siblings). The entry (`parent ?? ""`) is written only when it
 *  differs from the stored one, so a reorder among siblings marks nothing, and the block order moves with
 *  `moveBlock(order, key, before, shown)`, `shown` being the block keys as the rail draws them, top to bottom. Other and
 *  Boards only move in the order, at the top level. Refused, with nothing changed, when `parent` is the block itself or a
 *  block inside it, or is no work block. Never rejects. */
export async function placeBlockAt(
    key: string,
    parent: string | null,
    before: string | null,
    shown: readonly string[]
): Promise<void> {
    try {
        const parents = globalStore.get(blockParentsAtom);
        const level = parent === "" ? null : parent;
        const work = isWorkBlock(key);
        if (level != null && (!work || !isWorkBlock(level) || isInsideBlock(parents, level, key))) {
            return;
        }
        if (work && (parents[key] ?? "") !== (level ?? "")) {
            await writeBlocks({ parents: { ...parents, [key]: level ?? "" } });
        }
        const order = globalStore.get(blockOrderAtom);
        const next = moveBlock(order, key, before, shown);
        if (next.length !== order.length || next.some((k, i) => k !== order[i])) {
            globalStore.set(blockOrderAtom, next);
        }
    } catch (e) {
        console.log("agent group place error", e);
    }
}

// the same file-and-reorder for a rename and a merge: every place behind `from` moves to `to` by hand, every child block
// of `from` becomes a child of `to` (refileParents), then the block order follows, so the block keeps its row. Nothing to
// do when neither the places nor the links change (the same objects come back); a parent with no places of its own, only
// child blocks, is written for its links. A rename also moves the made mark and the entry of `from` to `to`; a merge does
// not, so the key of the block folded away leaves with its last place and link, and the target keeps the standing it had.
// The pure functions refile any key, an initiative's hand places too: `from` is a label block here because its two callers
// below refuse any other, the one place that rule is held.
async function refileBlock(from: string, to: string, kind: "rename" | "merge"): Promise<void> {
    try {
        const rename = kind === "rename";
        const places = globalStore.get(blockPlacesAtom);
        const parents = globalStore.get(blockParentsAtom);
        const nextPlaces = (rename ? renameBlock : mergeBlocks)(places, from, to, Date.now());
        const nextParents = refileParents(parents, from, to, rename);
        if (nextPlaces === places && nextParents === parents) {
            return;
        }
        const made = globalStore.get(madeListAtom());
        await writeBlocks({
            places: nextPlaces,
            parents: nextParents,
            made: rename ? renameInMade(made, from, to) : made,
        });
        globalStore.set(blockOrderAtom, renameInOrder(globalStore.get(blockOrderAtom), from, to));
    } catch (e) {
        console.log("agent group refile error", e);
    }
}

/** Rename the label block `from` to `to` (both block keys, `label:<text>`) everywhere: its places, by hand from now on,
 *  its place in the block order, its mark as a block made by hand, and its place among the blocks: its entry moves with it
 *  and its child blocks stay its children. Only a label block can be renamed: an initiative's title is the initiative's,
 *  and Other has no name. An empty new name is refused. Never rejects. */
export async function renameBlockLabels(from: string, to: string): Promise<void> {
    if (!from.startsWith(LABEL_PREFIX) || !to.startsWith(LABEL_PREFIX)) {
        return;
    }
    const text = to.slice(LABEL_PREFIX.length).trim();
    if (text === "") {
        return;
    }
    await refileBlock(from, `${LABEL_PREFIX}${text}`, "rename");
}

/** Fold the label block `from` into `into`, any block's key (an initiative's too): the places behind `from` become hand
 *  places in it, its child blocks become children of `into`, and `into` keeps its own row in the block order. Only a label
 *  block can be folded away. Never rejects. */
export async function mergeBlockLabels(from: string, into: string): Promise<void> {
    if (!from.startsWith(LABEL_PREFIX)) {
        return;
    }
    await refileBlock(from, into, "merge");
}

/** Make a block of the person's own named `name` and put the session (its `laterKey`) in it, by hand: the key
 *  `label:<name>` joins the list of made blocks (`session:handblocks`), which By work keeps with one agent, in the same
 *  write as the place. A name that spells a block already there only files the session in it (the key is listed all the
 *  same: the person named it, so it stays at one agent). The new block is set in the block order right before the block
 *  the session left, `at.from` (Other too, wherever the person put it), so it shows near where the person acted; a block that
 *  already shows keeps its row. `at.shown` is the block keys as the rail draws them, top to bottom, which the caller
 *  holds: this module cannot read the rail (activenav.ts imports it). An empty name is refused. Never rejects. */
export async function moveToNewBlock(
    sessionId: string,
    name: string,
    at: { from: string; shown: readonly string[] }
): Promise<void> {
    try {
        const text = name.trim();
        if (text === "") {
            return;
        }
        const key = `${LABEL_PREFIX}${text}`;
        const made = globalStore.get(madeListAtom());
        await writeBlocks({
            places: placeInBlock(globalStore.get(blockPlacesAtom), sessionId, key, "hand", Date.now()),
            made: made.includes(key) ? made : [...made, key],
        });
        if (!at.shown.includes(key)) {
            globalStore.set(
                blockOrderAtom,
                // right before the block it came from, Other too, which now has a place in the order
                moveBlock(globalStore.get(blockOrderAtom), key, at.from, at.shown)
            );
        }
    } catch (e) {
        console.log("agent group new block error", e);
    }
}

// ---- the grouping turn ----

interface Pending {
    session: GroupingSession;
    since: number; // when it started waiting: the window runs from the oldest
}

const pending = new Map<string, Pending>(); // session id -> the batch gathering for the next call
const askedAt = new Map<string, number>(); // session id -> when the last call that asked about it started
const misses = new Map<string, number>(); // session id -> asks in a row that left it unplaced
const spent = new Map<string, number>(); // session id -> asks that reached the model and left it unplaced
let knownNow: string[] = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let inFlight = false;

function givenUp(id: string): boolean {
    return (spent.get(id) ?? 0) >= GROUPING_MAX_ASKS;
}

function recentlyAsked(id: string, now: number): boolean {
    const at = askedAt.get(id);
    if (at == null) {
        return false;
    }
    if (now - at >= groupingRetryWait(misses.get(id) ?? 0)) {
        askedAt.delete(id);
        return false;
    }
    return true;
}

// after a call, counts a miss for each asked session still without a place (the call failed, it timed out, the key is
// missing, or the reply left it out), and forgets the counts of one that has a place now. `reachedModel` is false for a
// reply that says the turn cannot run: that miss backs off but does not count toward GROUPING_MAX_ASKS.
function countMisses(ids: readonly string[], reachedModel: boolean): void {
    const places = globalStore.get(blockPlacesAtom);
    for (const id of ids) {
        if (places[id] != null) {
            misses.delete(id);
            spent.delete(id);
            continue;
        }
        misses.set(id, (misses.get(id) ?? 0) + 1);
        if (reachedModel) {
            spent.set(id, (spent.get(id) ?? 0) + 1);
            if (givenUp(id)) {
                console.log(`agent grouping gave up on ${id} after ${GROUPING_MAX_ASKS} asks left it unplaced`);
            }
        }
    }
}

function schedule(): void {
    if (timer != null || inFlight || pending.size === 0) {
        return;
    }
    timer = setTimeout(() => void fire(), groupingWait(pending, Date.now()));
}

// writes what the model named, on top of the places as they are now: a hand move that landed while the call was out
// stays, since placeInBlock never overwrites a placed session for the model
async function applyReply(rtn: AgentGroupRtnData | undefined, asked: ReadonlySet<string>): Promise<void> {
    const unavailable = rtn?.unavailable ?? "";
    globalStore.set(groupingUnavailableAtom, unavailable);
    if (unavailable !== "") {
        return;
    }
    const before = globalStore.get(blockPlacesAtom);
    const now = Date.now();
    let next = before;
    for (const [id, text] of Object.entries(rtn?.labels ?? {})) {
        const label = typeof text === "string" ? text.trim() : "";
        if (label !== "" && asked.has(id)) {
            next = placeInBlock(next, id, `${LABEL_PREFIX}${label}`, "model", now);
        }
    }
    if (next !== before) {
        await writeBlocks({ places: next });
    }
}

async function fire(): Promise<void> {
    timer = undefined;
    if (inFlight) {
        return; // the call's end schedules what gathered meanwhile
    }
    const now = Date.now();
    if (!groupingDue(pending, now)) {
        schedule();
        return;
    }
    const batch = [...pending.values()].map((p) => p.session);
    pending.clear();
    // a place the person gave during the window drops that session out of the call
    const ids = ungrouped(
        batch.map((s) => s.item),
        globalStore.get(blockPlacesAtom)
    );
    if (ids.length === 0) {
        return;
    }
    const bySession = new Map(batch.map((s) => [s.item.sessionId, s]));
    const sessions = ids.map((id) => {
        const s = bySession.get(id) as GroupingSession;
        return { sessionid: id, title: s.title, activity: s.activity };
    });
    for (const id of ids) {
        askedAt.set(id, now);
    }
    inFlight = true;
    // a reply that says the turn cannot run (no key) asked no model; a call that failed may have
    let reachedModel = true;
    try {
        const rtn = await RpcApi.AgentGroupCommand(
            TabRpcClient,
            { sessions, known: knownNow },
            { timeout: GROUPING_CALL_TIMEOUT_MS }
        );
        reachedModel = (rtn?.unavailable ?? "") === "";
        await applyReply(rtn, new Set(ids));
    } catch (e) {
        // every session stays unplaced and is asked about again once its retry wait is over
        console.log("agent grouping error", e);
    } finally {
        countMisses(ids, reachedModel);
        inFlight = false;
        schedule();
    }
}

/** Gather the drawn items for the next grouping turn. `sessions` is what the rail hands over on each render (an item that
 *  has a place, or an initiative, is left out here), and it adds to what already waits; `known` is the labels the drawn
 *  blocks carry (`knownLabels`), never the stored map, so the prompt cannot grow with history. The call itself follows
 *  GROUPING_WINDOW_MS later and writes each named session's block with `by: "model"`; anything the reply leaves out stays
 *  unplaced. A turn raised while another call is out folds into the next. A session the turn gave up on
 *  (GROUPING_MAX_ASKS) is not gathered again. */
export function runGroupingTurn(sessions: readonly GroupingSession[], known: readonly string[]): void {
    const now = Date.now();
    const bySession = new Map<string, GroupingSession>();
    for (const s of sessions) {
        const id = s.item.sessionId;
        if (id != null && !bySession.has(id)) {
            bySession.set(id, s);
        }
    }
    const places = globalStore.get(blockPlacesAtom);
    for (const id of ungrouped(
        sessions.map((s) => s.item),
        places
    )) {
        if (!givenUp(id) && !recentlyAsked(id, now)) {
            pending.set(id, { session: bySession.get(id) as GroupingSession, since: pending.get(id)?.since ?? now });
        }
    }
    knownNow = [...known];
    schedule();
}
