// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The New agent card's `+` menu (docs/superpowers/specs/2026-12-22-launcher-button-row-design.md): which rows an agent's
// launch has, what the button says it holds, and where a panel beside the menu (the flag list) stands. Drawn by
// launcheragentfields.tsx in a CardPopover (launchercard.tsx).

import { RUNTIME_FLAGS, runtimeShowsTask, runtimeSupportsWorktree, type Runtime } from "./launch";

export type AddMenuRow = "attach" | "flags" | "worktree" | "command";

// The menu's rows, top to bottom. A row the launch cannot use is left out: an agent with no flags in the catalog has no flag
// row, and a resume or a launch in No folder has no worktree to make. A terminal has no task, so no menu at all.
export function addMenuRows(launch: { runtime: Runtime; resume: boolean; home: boolean }): AddMenuRow[] {
    const { runtime, resume, home } = launch;
    if (!runtimeShowsTask(runtime)) {
        return [];
    }
    const rows: AddMenuRow[] = ["attach"];
    if (RUNTIME_FLAGS[runtime].length > 0) {
        rows.push("flags");
    }
    if (runtimeSupportsWorktree(runtime) && !resume && !home) {
        rows.push("worktree");
    }
    rows.push("command");
    return rows;
}

const ROW_WORDS: Record<AddMenuRow, string> = {
    attach: "Attach files",
    flags: "flags",
    worktree: "worktree",
    command: "command",
};

// the `+` button's title: what its menu holds
export function addMenuTitle(rows: AddMenuRow[]): string {
    return rows.map((r) => ROW_WORDS[r]).join(", ");
}

// between a menu and the panel beside it, and what that panel keeps from the window's edge
const BESIDE_GAP = 5;
const BESIDE_PAD = 8;
// a panel with no room on either side narrows down to this, then overlaps its menu rather than leave the window
const BESIDE_MIN = 280;

// Where a panel `width` wide stands beside a menu: at its right when it fits there, else at its left, else narrowed on the
// side with more room. `left` is in window px.
export function besidePlace(
    menu: { left: number; width: number },
    width: number,
    windowWidth: number
): { left: number; width: number; side: "left" | "right" } {
    const menuRight = menu.left + menu.width;
    const roomRight = windowWidth - BESIDE_PAD - menuRight - BESIDE_GAP;
    const roomLeft = menu.left - BESIDE_GAP - BESIDE_PAD;
    const side = roomRight >= width || (roomLeft < width && roomRight >= roomLeft) ? "right" : "left";
    const w = Math.min(
        width,
        Math.max(side === "right" ? roomRight : roomLeft, BESIDE_MIN),
        windowWidth - 2 * BESIDE_PAD
    );
    const left = side === "right" ? menuRight + BESIDE_GAP : menu.left - BESIDE_GAP - w;
    return { left: Math.max(BESIDE_PAD, Math.min(left, windowWidth - BESIDE_PAD - w)), width: w, side };
}
