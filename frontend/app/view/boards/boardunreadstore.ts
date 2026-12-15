// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The boards' unread drawings (boardunread.ts) in one atom, so the drawings strip's dots, the board's tree row and the
// collapsed sidebar's peek row read one map, and beside it the shapes each unread drawing's marks will show
// (boardnewshapes.ts), a state of its own: the dot clears at the read, the shapes when the marks have shown. Both are kept
// in localStorage, so a restart or a reload keeps them. Written by the open canvas (boardcanvas.tsx: a landing out of
// sight marks, the drawing in view of a shown canvas is read), the applier for a closed board (boardapplier.ts) and a
// board's delete (boarddelete.ts).

import { globalStore } from "@/app/store/jotaiStore";
import { atom, type PrimitiveAtom } from "jotai";
import { atomFamily } from "jotai/utils";
import { loadBoardNewShapes, saveBoardNewShapes, type BoardNewShapes } from "./boardnewshapes";
import { loadBoardUnread, saveBoardUnread, unreadCount, type BoardUnread } from "./boardunread";

const UNREAD_KEY = "board.unread";
const NEW_SHAPES_KEY = "board.newshapes";

// the browser's store, or none where the page has no localStorage (a test's node; a hardened profile throws on the read)
function storage(): Storage | undefined {
    try {
        return window.localStorage;
    } catch {
        return undefined;
    }
}

const baseAtom = atom<BoardUnread>(loadBoardUnread(storage(), UNREAD_KEY)) as PrimitiveAtom<BoardUnread>;

/** Each board's unread drawing ids by `<project>/<boardId>`; written, it is kept in localStorage. */
export const boardUnreadAtom = atom(
    (get) => get(baseAtom),
    (_get, set, next: BoardUnread) => {
        set(baseAtom, next);
        saveBoardUnread(storage(), UNREAD_KEY, next);
    }
);

/** How many of one board's drawings are unread, by `<project>/<boardId>`: a row redraws only when its own count does. */
export const boardUnreadCountAtom = atomFamily((key: string) => atom((get) => unreadCount(get(boardUnreadAtom), key)));

/** Applies a step of boardunread.ts; writes (and saves) only when it changed something. */
export function updateBoardUnread(step: (state: BoardUnread) => BoardUnread): void {
    const prev = globalStore.get(boardUnreadAtom);
    const next = step(prev);
    if (next !== prev) {
        globalStore.set(boardUnreadAtom, next);
    }
}

const newShapesBaseAtom = atom<BoardNewShapes>(
    loadBoardNewShapes(storage(), NEW_SHAPES_KEY)
) as PrimitiveAtom<BoardNewShapes>;

/** Each board's waiting new and changed shapes by `<project>/<boardId>`, then drawing id; written, it is kept in
 *  localStorage. */
export const boardNewShapesAtom = atom(
    (get) => get(newShapesBaseAtom),
    (_get, set, next: BoardNewShapes) => {
        set(newShapesBaseAtom, next);
        saveBoardNewShapes(storage(), NEW_SHAPES_KEY, next);
    }
);

/** Applies a step of boardnewshapes.ts; writes (and saves) only when it changed something. */
export function updateBoardNewShapes(step: (state: BoardNewShapes) => BoardNewShapes): void {
    const prev = globalStore.get(boardNewShapesAtom);
    const next = step(prev);
    if (next !== prev) {
        globalStore.set(boardNewShapesAtom, next);
    }
}
