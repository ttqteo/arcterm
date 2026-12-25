// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Chat bubble: a board on the stage (boardbubbles.ts stageOnScreen) shows alone, and each agent attached to it shows as a
// bubble in the board's corner. Clicking a bubble opens its chat window, floating over the board; the agent's cell stays in
// the one grid, only restyled (hidden as a bubble, absolutely placed as a window), so its terminal is never remounted. This
// module decides which agents are bubbles, how a cell looks, which windows are open and which badge a bubble wears.
// A floating window stays open while the person works on the board: the view centres beside it when it moves on its own
// (boards/boardcover.ts). In split mode the window is instead a fixed column beside the board, which it never covers.
// No React, no store.

import { unreadLabel } from "./unreadagents";

export type CellLook = "cell" | "bubble" | "window" | "column";

export type BubbleBadge = { kind: "asking"; label: "?" } | { kind: "unread"; label: string };

/** Pure: the bubbles on screen: the live agents attached to the board on the stage (boardbubbles.ts liveBubbles: attached,
 *  in the roster, an agent with a terminal), in attach order, so the last one added is the last in the column. With no
 *  board on the stage there are none. */
export function bubbleIds(board: string | null, live: readonly string[]): string[] {
    return board == null ? [] : [...live];
}

/** Pure: how a cell shows: "cell" when no board covers it, "bubble" when it is a bubble whose window is shut; with its
 *  window open, "column" in split mode, else "window". */
export function cellLook(
    id: string,
    bubbles: readonly string[],
    open: ReadonlySet<string>,
    opts: { split?: boolean } = {}
): CellLook {
    if (!bubbles.includes(id)) {
        return "cell";
    }
    if (!open.has(id)) {
        return "bubble";
    }
    return opts.split ? "column" : "window";
}

/** Pure: the open windows after a click on a bubble. Its window toggles, and opening one folds any other: one window at
 *  a time. */
export function toggleOpen(open: ReadonlySet<string>, id: string): ReadonlySet<string> {
    return open.has(id) ? new Set() : new Set([id]);
}

/** Pure: the window that opens when the focus moves to `focusId`: its own, when it is a bubble on the stage and not open
 *  already; undefined when nothing opens (not a bubble, already open, or a window the person folded, `folded`, which stays
 *  folded until they open it again). Opening it folds any other, as a click does. */
export function windowToOpen(
    focusId: string | undefined,
    bubbles: readonly string[],
    open: ReadonlySet<string>,
    folded: ReadonlySet<string>
): string | undefined {
    return focusId != null && bubbles.includes(focusId) && !open.has(focusId) && !folded.has(focusId)
        ? focusId
        : undefined;
}

/** Pure: the window a board is left with as it leaves the stage: the open one the next stage (`next`, the windows that can
 *  stand on it) has no place for. undefined with none open, and for one the person was folding just then (`folded`). */
export function windowLeft(
    open: ReadonlySet<string>,
    next: readonly string[],
    folded: ReadonlySet<string>
): string | undefined {
    return [...open].find((id) => !next.includes(id) && !folded.has(id));
}

/** Pure: the window that opens as a board comes back to the stage: the one it was left with (`left`), while it can stand
 *  there (`windows`: the board's bubbles and its draft) and no window is open yet. */
export function windowBack(
    left: string | undefined,
    windows: readonly string[],
    open: ReadonlySet<string>
): string | undefined {
    return left != null && open.size === 0 && windows.includes(left) ? left : undefined;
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
