// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The boards' unread drawings (boardunread.ts) in one atom, so the drawings strip's dots, the board's tree row and the
// collapsed sidebar's peek row read one map. Kept in localStorage, so a restart or a reload keeps the marks. Written by
// the open canvas (boardcanvas.tsx: a landing out of sight marks, the drawing in view of a shown canvas is read), the
// applier for a closed board (boardapplier.ts) and a board's delete (boarddelete.ts).

import { globalStore } from "@/app/store/jotaiStore";
import { atom, type PrimitiveAtom } from "jotai";
import { atomFamily } from "jotai/utils";
import { loadBoardUnread, saveBoardUnread, unreadCount, type BoardUnread } from "./boardunread";

const UNREAD_KEY = "board.unread";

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
