// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// How the Agent sidebar is laid out, kept on this machine like the other Appearance prefs (rowfieldsstore.ts):
// By work (the default), Flat or By project, the hand-set order of its items (treeorder.ts) and of its blocks, and the
// boards whose bubbles are folded away.

import { atom, type PrimitiveAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import type { TreeMode } from "./treeorder";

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

/** The boards whose bubbles are folded, as `<project>/<boardId>`. */
export const foldedBoardsAtom = atomWithStorage<string[]>("agent.tree.boardsFolded", [], undefined, {
    getOnInit: true,
}) as PrimitiveAtom<string[]>;
