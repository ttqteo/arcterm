// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// How the Agent sidebar is laid out, kept on this machine like the other Appearance prefs (rowfieldsstore.ts):
// By work (the default), No grouping or By project, the hand-set order of its items (treeorder.ts) and of its blocks, and the
// boards whose bubbles are folded away.

import { getApi } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { atom, type PrimitiveAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { bumpKey, type TreeMode } from "./treeorder";

// An absent key reads back this fallback, so a profile that never picked a mode opens on By work; one that ever picked
// has the word in localStorage (a chosen "flat" included) and keeps it. Nothing is written on read, so the two stay apart.
const storedTreeModeAtom = atomWithStorage<string>("agent.tree.mode", "work", undefined, {
    getOnInit: true,
}) as PrimitiveAtom<string>;

/** The list's layout: "work" by default; a stored "flat" or "project" is kept; any other stored value reads as "work". */
export const treeModeAtom = atom(
    (get): TreeMode => {
        const stored = get(storedTreeModeAtom);
        return stored === "flat" || stored === "project" ? stored : "work";
    },
    (_get, set, mode: TreeMode) => {
        set(storedTreeModeAtom, mode);
    }
);

/** The item keys (treeItemKey) in the order the person set, newest-seen first. */
export const treeOrderAtom = atomWithStorage<string[]>("agent.tree.order", [], undefined, {
    getOnInit: true,
}) as PrimitiveAtom<string[]>;

/** The block keys (`effort:<oid>`, `label:<text>`, `*other`) of By work in the order the person set. */
export const blockOrderAtom = atomWithStorage<string[]>("agent.tree.blockorder", [], undefined, {
    getOnInit: true,
}) as PrimitiveAtom<string[]>;

// agent id -> the key of the item that moves with it (treeorder.ts agentItemKeys), as the list last drew it: the tree sets
// it on each layout, so a send needs no rows of its own to move the right item
let agentItems: ReadonlyMap<string, string> = new Map();
// the item keys (treeItemKey) the list last drew, so a send that fills the order cuts dead keys first (capOrder)
let liveItems: ReadonlySet<string> = new Set();
// the item keys of the pinned agents the list last drew: a send never moves them (bumpKey's `held`)
let pinnedItems: ReadonlySet<string> = new Set();

/** The tree's layout tells which item each agent it draws belongs to, which items it draws, and which of them are pinned
 *  agents (AgentTree, on each layout). */
export function setAgentItems(
    items: ReadonlyMap<string, string>,
    itemKeys: readonly string[],
    pinned: ReadonlySet<string> = new Set()
): void {
    agentItems = items;
    liveItems = new Set(itemKeys);
    pinnedItems = pinned;
}

/** A message you sent to the agent (useAgentSend, Chat's answer to its question): its item goes to the front of the
 *  hand-set order, so its row heads its block, folder or list. A pinned agent stays where it is among the pinned ones:
 *  only a drag moves it. Nothing else moves a row: a state change, a turn ending or another agent's message leave the
 *  order as it is. */
export function bumpAgentInTree(agentId: string): void {
    const key = agentItems.get(agentId) ?? `agent:${agentId}`;
    const stored = globalStore.get(treeOrderAtom);
    const next = bumpKey(stored, key, liveItems, pinnedItems);
    if (next === stored) {
        return;
    }
    globalStore.set(treeOrderAtom, next);
    try {
        getApi().sendLog(`[tree-bump] agent=${agentId.slice(0, 8)} item=${key} (you sent it a message)`);
    } catch {
        // a log line never stops the move
    }
}
