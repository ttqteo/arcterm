// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Chat bubble: an expanded board covers the agent cells of its split, and each of those cells shows as a bubble in the
// board's corner. Clicking a bubble opens its chat window, floating over the board; the cell stays in the one grid, only
// restyled (hidden as a bubble, absolutely placed as a window), so its terminal is never remounted. This module decides
// which cells are bubbles, how a covered cell looks, which windows are open and which badge a bubble wears.
// No React, no store.

import { unreadLabel } from "./unreadagents";

// the board cells' id prefix (boards/boardcell.ts BOARD_CELL_PREFIX), kept here so this module stays free of the board stores
const BOARD_CELL_PREFIX = "board:";

export interface BubbleCell {
    id: string;
    kind?: "agent" | "terminal" | "background";
}

export type CellLook = "cell" | "bubble" | "window";

export type BubbleBadge = { kind: "asking"; label: "?" } | { kind: "unread"; label: string };

/** Pure: the agent cells an expanded board covers, in grid order: each is a bubble. Terminals and background agents are
 *  no bubble (they stay hidden under the board as today), nor are board cells; with no expanded board there are none. */
export function bubbleIds(cells: readonly BubbleCell[], boardMax: string | null): string[] {
    if (boardMax == null) {
        return [];
    }
    return cells
        .filter((c) => !c.id.startsWith(BOARD_CELL_PREFIX) && (c.kind == null || c.kind === "agent"))
        .map((c) => c.id);
}

/** Pure: how a cell shows: "window" when it is a bubble whose chat window is open, "bubble" when it is a bubble, and
 *  "cell" when no board covers it. */
export function cellLook(id: string, bubbles: readonly string[], open: ReadonlySet<string>): CellLook {
    if (!bubbles.includes(id)) {
        return "cell";
    }
    return open.has(id) ? "window" : "bubble";
}

/** Pure: the open windows after a click on a bubble. Its window toggles, and opening one folds any other: one window at
 *  a time. */
export function toggleOpen(open: ReadonlySet<string>, id: string): ReadonlySet<string> {
    return open.has(id) ? new Set() : new Set([id]);
}

/** Pure: the badge a bubble wears. An asking agent shows "?" whatever its unread count (a bubble is one agent, so
 *  there is no count of askers to show); else its unread count as the sidebar draws it; else none. */
export function bubbleBadge(state: string, unread: number): BubbleBadge | null {
    if (state === "asking") {
        return { kind: "asking", label: "?" };
    }
    if (unread > 0) {
        return { kind: "unread", label: unreadLabel(unread) };
    }
    return null;
}
