// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Focus board's press (boardfocus.ts): it writes the three parts it changes (the tree's fold, the rail, the board's
// Expand) and keeps the layout it found, in memory, for the second press to put back. Kept per project, as the shares
// are: focusing one project's board split leaves another project's layout to put back alone.

import { globalStore } from "@/app/store/jotaiStore";
import { atom, type PrimitiveAtom } from "jotai";
import { boardCellRef } from "../boards/boardcell";
import { boardKey } from "../boards/boardentries";
import { boardMaxAtom, treeFoldedAtom } from "../boards/boardsplitstore";
import { focusedLayout, isBoardFocused, unfocusedLayout, type BoardFocusTarget, type FocusLayout } from "./boardfocus";
import { railVisibleAtom } from "./railstore";

interface Kept {
    before: FocusLayout;
}

const keptAtom = atom<Record<string, Kept>>({}) as PrimitiveAtom<Record<string, Kept>>;

// The board's Expand atom for a target; undefined for a cell id no open board matches (a board cell saved before boards
// were cells of their own).
function maxAtomOf(target: BoardFocusTarget): PrimitiveAtom<boolean> | undefined {
    const ref = boardCellRef(target.cell);
    return ref != null ? boardMaxAtom(boardKey(ref)) : undefined;
}

// The layout as it is now, for a target's board.
function layoutOf(target: BoardFocusTarget): FocusLayout {
    const max = maxAtomOf(target);
    return {
        treeFolded: globalStore.get(treeFoldedAtom),
        railVisible: globalStore.get(railVisibleAtom),
        boardMax: max != null ? globalStore.get(max) : false,
    };
}

function write(target: BoardFocusTarget, next: FocusLayout): void {
    globalStore.set(treeFoldedAtom, next.treeFolded);
    globalStore.set(railVisibleAtom, next.railVisible);
    const max = maxAtomOf(target);
    if (max != null) {
        globalStore.set(max, next.boardMax);
    }
}

// Whether a project's board split is focused now: the target's board is expanded. `project` keys the kept layout (see
// toggleBoardFocus), not this.
export const boardFocusedAtom = atom((get) => (_project: string, target: BoardFocusTarget) => {
    const max = maxAtomOf(target);
    return max != null && get(max);
});

// One press: fold the chat into a bubble, or put the layout back when it is folded.
export function toggleBoardFocus(project: string, target: BoardFocusTarget): void {
    if (maxAtomOf(target) == null) {
        return;
    }
    const now = layoutOf(target);
    const kept = globalStore.get(keptAtom);
    const rest = { ...kept };
    delete rest[project];
    if (isBoardFocused(now)) {
        write(target, unfocusedLayout(now, kept[project]?.before ?? null));
        globalStore.set(keptAtom, rest);
        return;
    }
    // the layout as it is now is what the next press puts back, even when an earlier focus was undone by hand since
    write(target, focusedLayout(now));
    globalStore.set(keptAtom, { ...rest, [project]: { before: now } });
}
