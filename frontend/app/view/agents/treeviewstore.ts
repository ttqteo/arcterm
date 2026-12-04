// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// How the Agent sidebar is laid out, kept on this machine like the other Appearance prefs (rowfieldsstore.ts):
// Flat (the default) or By project, the hand-set order of its items (treeorder.ts), and the boards whose bubbles are
// folded away.

import { atom, type PrimitiveAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import type { TreeMode } from "./treeorder";

const storedTreeModeAtom = atomWithStorage<string>("agent.tree.mode", "flat", undefined, {
    getOnInit: true,
}) as PrimitiveAtom<string>;

/** The list's layout: "flat" by default; any other stored value reads as "flat". */
export const treeModeAtom = atom(
    (get): TreeMode => (get(storedTreeModeAtom) === "project" ? "project" : "flat"),
    (_get, set, mode: TreeMode) => {
        set(storedTreeModeAtom, mode);
    }
);

/** The item keys (treeItemKey) in the order the person set, newest-seen first. */
export const treeOrderAtom = atomWithStorage<string[]>("agent.tree.order", [], undefined, {
    getOnInit: true,
}) as PrimitiveAtom<string[]>;

/** The boards whose bubbles are folded, as `<project>/<boardId>`. */
export const foldedBoardsAtom = atomWithStorage<string[]>("agent.tree.boardsFolded", [], undefined, {
    getOnInit: true,
}) as PrimitiveAtom<string[]>;
