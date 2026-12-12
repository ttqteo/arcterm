// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Whose the Agent surface's right panel is (docs/superpowers/specs/2026-12-12-board-panel-design.md). An agent's panel is
// kept under its id; a board's, while the board owns the panel (boardbubbles.ts panelBoard), under "board:<boardKey>". A
// board's panel is the Files tab of its project's root and the files opened from it: nothing in it is any agent's, so
// its key is never a focus. Pure: no React, no Wave runtime.

import { parseBoardKey } from "@/app/view/boards/boardentries";
import { RAIL_HAS_NONE, type RailHas } from "./agentrailtabs";

const BOARD_OWNER = "board:";

/** The panel key of the board a boardKey names. */
export function boardOwnerKey(board: string): string {
    return `${BOARD_OWNER}${board}`;
}

/** Whether a panel key is a board's rather than an agent id. */
export function isBoardOwner(owner: string): boolean {
    return owner.startsWith(BOARD_OWNER);
}

/** What a board's panel has: the Files tab while its project has a root folder, and nothing an agent has. */
export function boardRailHas(rooted: boolean): RailHas {
    return { ...RAIL_HAS_NONE, tree: rooted };
}

/** The root folder of a board's project, from the registered projects (name -> root path); null for a key that names no
 *  board, or a project no longer registered. */
export function boardRoot(board: string, roots: ReadonlyMap<string, string>): string | null {
    const ref = parseBoardKey(board);
    return ref != null ? (roots.get(ref.project) ?? null) : null;
}
