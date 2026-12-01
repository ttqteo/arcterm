// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Focus board: one press of the agent header's button folds the chat into a bubble over its board. The board expands
// over the whole grid (the board's Expand, boardsplitstore.boardMaxAtom), the agent shows as a bubble in its corner,
// the agent tree folds and the rail hides. A second press puts back the layout the first one found. The button shows
// only while the grid on screen is a board split (boardFocusTarget).

import type { GridState } from "./agentgrid";

// the board cells' id prefix (boardcell.BOARD_CELL_PREFIX), kept here so this module stays free of the board stores
const BOARD_CELL_PREFIX = "board:";

// The board the focus acts on: the id of its cell.
export interface BoardFocusTarget {
    cell: string;
}

// What the button changes, as it was before the press or as the press leaves it.
export interface FocusLayout {
    treeFolded: boolean;
    railVisible: boolean;
    boardMax: boolean;
}

// Where the focus would act on a grid: its first board cell, when it shares the grid with another cell; null when no
// board does.
export function boardFocusTarget(grid: GridState): BoardFocusTarget | null {
    if (grid.ids.length < 2) {
        return null;
    }
    const cell = grid.ids.find((id) => id.startsWith(BOARD_CELL_PREFIX));
    return cell != null ? { cell } : null;
}

// The layout a press leaves: the tree folded, the rail hidden, the board expanded.
export function focusedLayout(_before: FocusLayout): FocusLayout {
    return { treeFolded: true, railVisible: false, boardMax: true };
}

// Whether the layout is the focused one: the board is expanded. The tree and the rail do not count: a file link opens
// the rail, and the tree can be opened by hand, without the chat leaving its bubble.
export function isBoardFocused(now: FocusLayout): boolean {
    return now.boardMax;
}

// What a second press puts back: the layout the first press found, or, with none kept (the board was expanded from its
// own header, or the app restarted while focused), the layout as it is, the Expand off: the tree and the rail stay. The
// Expand is never kept on: it is not persisted, and this press ends it.
export function unfocusedLayout(now: FocusLayout, before: FocusLayout | null): FocusLayout {
    return { ...(before ?? now), boardMax: false };
}
