// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// A board's cell id, `board:<project>/<boardId>`. A board is no cell of the Agent surface's grid any more: it shows alone on
// the stage (boardbubbles.ts, drawn inside the one terminal grid) with its bubbles in its corner. The id remains the board's
// handle where one is needed: the stage's `currentGrid` (gridstore.ts), and a split saved before the stage existed, which
// still names the board (boardbubbles.ts migrateBoardSplits). Pure: the id encoding only. Which boards are open is
// boardentries.ts's list.

import { boardKey, parseBoardKey, type BoardSplit } from "./boardentries";

export const BOARD_CELL_PREFIX = "board:";

export function boardCellId(ref: BoardSplit): string {
    return `${BOARD_CELL_PREFIX}${boardKey(ref)}`;
}

// The board a cell shows; undefined for an agent or terminal id, and for a board cell saved before boards were cells
// of their own (`board:<agentId>`), which no open board matches.
export function boardCellRef(id: string): BoardSplit | undefined {
    return id.startsWith(BOARD_CELL_PREFIX) ? parseBoardKey(id.slice(BOARD_CELL_PREFIX.length)) : undefined;
}

// Whether `id` is a board cell's, an old one included: never a tab.
export function isBoardCell(id: string): boolean {
    return id.startsWith(BOARD_CELL_PREFIX);
}
