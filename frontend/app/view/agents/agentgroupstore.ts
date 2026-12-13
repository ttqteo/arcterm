// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Where By work's blocks are filed (agentblocks.ts): read reactively from `session:groups` on the workspace, written back
// whole the way pinstore.ts writes `session:pins`. Three things write it: a hand move or rename (stamped "hand"), and the
// grouping turn, which asks a small model to name the block of the sessions that have none yet (stamped "model").
// `session:handblocks` beside it lists the blocks the person made by hand ("New block…"), which the rail keeps with one
// agent; it is written in the same call as the places and filtered by them (`keepMade`), so a key never outlives its
// last place.
//
// The grouping turn runs only when the person presses Sort on the Other divider (`sortIntoBlocks`): blocks never move
// under the pointer on their own. One call at a time; a session the turn leaves unplaced stays in Other until the next
// press. A session that has a place, by the model or by hand, is never asked about.

import { atoms } from "@/app/store/global-atoms";
import { globalStore } from "@/app/store/jotaiStore";
import * as WOS from "@/app/store/wos";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, type Atom } from "jotai";
import { selectAtom } from "jotai/utils";
import {
    keepMade,
    LABEL_PREFIX,
    mergeBlocks,
    moveBlock,
    OTHER_BLOCK,
    placeInBlock,
    prunePlaces,
    renameBlock,
    renameInMade,
    renameInOrder,
    ungrouped,
    type BlockItem,
    type BlockPlaces,
} from "./agentblocks";
import { blockOrderAtom } from "./treeviewstore";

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

// ---- writing the places ----

// Writes the places, and with them the made list (`made`, the stored one when not given) filtered to the keys some kept
// place points at, in one call: so every write (a move, a rename, a merge, a model turn, the prune) drops a key whose last
// place went, and the two never disagree. Both are null when empty.
async function writePlaces(places: BlockPlaces, made?: readonly string[]): Promise<void> {
    const ws = globalStore.get(atoms.workspace);
    if (ws?.oid == null) {
        return;
    }
    const kept = prunePlaces(places, PLACES_CAP);
    const keptMade = keepMade(made ?? globalStore.get(madeListAtom()), kept);
    await RpcApi.SetMetaCommand(TabRpcClient, {
        oref: WOS.makeORef("workspace", ws.oid),
        meta: {
            "session:groups": Object.keys(kept).length > 0 ? kept : null,
            "session:handblocks": keptMade.length > 0 ? keptMade : null,
        },
    });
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
        await writePlaces(placeInBlock(places, sessionId, blockKey, "hand", Date.now()));
    } catch (e) {
        console.log("agent group move error", e);
    }
}

// the same file-and-reorder for a rename and a merge: every place behind `from` moves to `to` by hand, then the block
// order follows, so the block keeps its row. Nothing to do when nobody is behind `from` (the same map comes back). A
// rename passes `carryMade`, which moves the made mark from `from` to `to`; a merge passes none, so the key of the block
// folded away leaves with its last place and the target keeps the standing it had.
async function refileBlock(
    from: string,
    to: string,
    refile: (places: BlockPlaces, from: string, to: string, now: number) => BlockPlaces,
    carryMade?: (made: readonly string[], from: string, to: string) => readonly string[]
): Promise<void> {
    try {
        const places = globalStore.get(blockPlacesAtom);
        const next = refile(places, from, to, Date.now());
        if (next === places) {
            return;
        }
        const made = globalStore.get(madeListAtom());
        await writePlaces(next, carryMade != null ? carryMade(made, from, to) : made);
        globalStore.set(blockOrderAtom, renameInOrder(globalStore.get(blockOrderAtom), from, to));
    } catch (e) {
        console.log("agent group refile error", e);
    }
}

/** Rename the label block `from` to `to` (both block keys, `label:<text>`) everywhere: its places, by hand from now on,
 *  its place in the block order, and its mark as a block made by hand. Only a label block can be renamed: an
 *  initiative's title is the initiative's, and Other has no name. An empty new name is refused. Never rejects. */
export async function renameBlockLabels(from: string, to: string): Promise<void> {
    if (!from.startsWith(LABEL_PREFIX) || !to.startsWith(LABEL_PREFIX)) {
        return;
    }
    const text = to.slice(LABEL_PREFIX.length).trim();
    if (text === "") {
        return;
    }
    await refileBlock(from, `${LABEL_PREFIX}${text}`, renameBlock, renameInMade);
}

/** Fold the label block `from` into `into`, any block's key (an initiative's too): the places behind `from` become hand
 *  places in it, and `into` keeps its own row in the block order. Only a label block can be folded away. Never rejects. */
export async function mergeBlockLabels(from: string, into: string): Promise<void> {
    if (!from.startsWith(LABEL_PREFIX)) {
        return;
    }
    await refileBlock(from, into, mergeBlocks);
}

/** Make a block of the person's own named `name` and put the session (its `laterKey`) in it, by hand: the key
 *  `label:<name>` joins the list of made blocks (`session:handblocks`), which By work keeps with one agent, in the same
 *  write as the place. A name that spells a block already there only files the session in it (the key is listed all the
 *  same: the person named it, so it stays at one agent). The new block is set in the block order right before the block
 *  the session left, `at.from` (at the end when it left Other), so it shows near where the person acted; a block that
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
        await writePlaces(
            placeInBlock(globalStore.get(blockPlacesAtom), sessionId, key, "hand", Date.now()),
            made.includes(key) ? made : [...made, key]
        );
        if (!at.shown.includes(key)) {
            globalStore.set(
                blockOrderAtom,
                moveBlock(
                    globalStore.get(blockOrderAtom),
                    key,
                    at.from === OTHER_BLOCK ? null : at.from,
                    at.shown.filter((k) => k !== OTHER_BLOCK)
                )
            );
        }
    } catch (e) {
        console.log("agent group new block error", e);
    }
}

// ---- the grouping turn ----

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
        await writePlaces(next);
    }
}

/** True while a sort the person asked for is out: the Sort button reads it, and a second press waits for it. */
export const groupingBusyAtom = atom(false);

/** Ask the small model, now, for the block of each of `sessions` (what the rail draws in Other: `groupingSessions`) that
 *  has no place and no initiative, and write each named one with `by: "model"`; anything the reply leaves out stays in
 *  Other. `known` is the labels the drawn blocks carry (`knownLabels`), never the stored map, so the prompt cannot grow
 *  with history. A press while a call is out does nothing. Never rejects. */
export async function sortIntoBlocks(sessions: readonly GroupingSession[], known: readonly string[]): Promise<void> {
    if (globalStore.get(groupingBusyAtom)) {
        return;
    }
    // the latest of a session handed over twice
    const bySession = new Map<string, GroupingSession>();
    for (const s of sessions) {
        if (s.item.sessionId != null) {
            bySession.set(s.item.sessionId, s);
        }
    }
    const ids = ungrouped(
        sessions.map((s) => s.item),
        globalStore.get(blockPlacesAtom)
    );
    if (ids.length === 0) {
        return;
    }
    globalStore.set(groupingBusyAtom, true);
    try {
        const rtn = await RpcApi.AgentGroupCommand(
            TabRpcClient,
            {
                sessions: ids.map((id) => {
                    const s = bySession.get(id) as GroupingSession;
                    return { sessionid: id, title: s.title, activity: s.activity };
                }),
                known: [...known],
            },
            { timeout: GROUPING_CALL_TIMEOUT_MS }
        );
        await applyReply(rtn, new Set(ids));
    } catch (e) {
        // every session stays in Other until the next press
        console.log("agent grouping error", e);
    } finally {
        globalStore.set(groupingBusyAtom, false);
    }
}
