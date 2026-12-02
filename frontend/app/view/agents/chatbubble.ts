// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Chat bubble: a board on the stage (boardbubbles.ts stageOnScreen) shows alone, and each agent attached to it shows as a
// bubble in the board's corner. Clicking a bubble opens its chat window, floating over the board; the agent's cell stays in
// the one grid, only restyled (hidden as a bubble, absolutely placed as a window), so its terminal is never remounted. This
// module decides which agents are bubbles, how a cell looks, which windows are open and which badge a bubble wears.
// While the person works on the board (a drag, a wheel, a key on the canvas) a floating window tucks away: the cell stays
// where it is at its size, only invisible, and a 48 px strip at the + button's height names the agent and its state. In
// split mode the window is instead a fixed column beside the board, which it never covers, so it never tucks.
// No React, no store.

import type { ShownState } from "./bgactivity";
import { unreadLabel } from "./unreadagents";

export type CellLook = "cell" | "bubble" | "window" | "tucked" | "column";

/** The open window and how it shows. `open` holds the one bubble whose window is open (one at a time); `tucked` is that
 *  window's id while it is tucked into the strip, else null. Split mode is a stored choice beside it. */
export interface BubbleWindows {
    open: ReadonlySet<string>;
    tucked: string | null;
}

export type BubbleBadge = { kind: "asking"; label: "?" } | { kind: "unread"; label: string };

/** Pure: the bubbles on screen: the live agents attached to the board on the stage (boardbubbles.ts liveBubbles: attached,
 *  in the roster, an agent with a terminal), in attach order, so the last one added is the last in the column. With no
 *  board on the stage there are none. */
export function bubbleIds(board: string | null, live: readonly string[]): string[] {
    return board == null ? [] : [...live];
}

/** Pure: how a cell shows: "cell" when no board covers it, "bubble" when it is a bubble whose window is shut; with its
 *  window open, "column" in split mode, "tucked" while it is tucked into the strip, else "window". */
export function cellLook(
    id: string,
    bubbles: readonly string[],
    open: ReadonlySet<string>,
    opts: { tucked?: string | null; split?: boolean } = {}
): CellLook {
    if (!bubbles.includes(id)) {
        return "cell";
    }
    if (!open.has(id)) {
        return "bubble";
    }
    if (opts.split) {
        return "column";
    }
    return opts.tucked === id ? "tucked" : "window";
}

/** Pure: the open windows after a click on a bubble. Its window toggles, and opening one folds any other: one window at
 *  a time. */
export function toggleOpen(open: ReadonlySet<string>, id: string): ReadonlySet<string> {
    return open.has(id) ? new Set() : new Set([id]);
}

/** Pure: a click on a bubble, or on the strip. A tucked window comes back; otherwise its window toggles (toggleOpen), and
 *  nothing is left tucked. */
export function clickBubble(w: BubbleWindows, id: string): BubbleWindows {
    if (w.tucked === id && w.open.has(id)) {
        return { open: w.open, tucked: null };
    }
    return { open: toggleOpen(w.open, id), tucked: null };
}

/** Pure: the person works on the board: the floating window open over it tucks into the strip. Nothing changes in split
 *  mode (the column covers none of the board), with no window open, or with it tucked already (the same object back). */
export function tuckOnCanvas(w: BubbleWindows, split: boolean): BubbleWindows {
    if (split || w.tucked != null) {
        return w;
    }
    const [id] = w.open;
    return id == null ? w : { open: w.open, tucked: id };
}

/** How far a press on the canvas moves before it is a drag (canvas work) rather than a click, in CSS px. */
export const CANVAS_DRAG_PX = 6;

/** Pure: whether a press that went down at `from` and is now at `to` has become a drag. */
export function draggedPast(from: { x: number; y: number }, to: { x: number; y: number }): boolean {
    return Math.hypot(to.x - from.x, to.y - from.y) >= CANVAS_DRAG_PX;
}

const NOT_WORK_KEYS = new Set(["Escape", "Tab", "Shift", "Control", "Alt", "Meta", "CapsLock"]);

/** Pure: whether a key pressed on the canvas is work on it (a tool key, typing into a shape, an undo), rather than a
 *  modifier alone, Escape or Tab moving on. */
export function isCanvasKey(key: string): boolean {
    return !NOT_WORK_KEYS.has(key);
}

/** Pure: the strip's one line about the agent: its state, and for a working agent what it runs now, for an idle one
 *  since when (`clock` formats the time). Never the conversation's words. */
export function stripStatus(
    shown: ShownState,
    activity: string | undefined,
    idleSince: number | undefined,
    clock: (ms: number) => string
): string {
    if (shown === "asking") {
        return "asking you";
    }
    if (shown === "working") {
        const what = activity?.split("\n")[0].trim();
        return what ? `working · ${what}` : "working";
    }
    if (shown === "waiting") {
        return "waiting on background work";
    }
    return idleSince != null && idleSince > 0 ? `idle · since ${clock(idleSince)}` : "idle";
}

/** Pure: the window that opens when the focus moves to `focusId`: its own, when it is a bubble on the stage and not open
 *  already; undefined when nothing opens (not a bubble, or already open). Opening it folds any other, as a click does. */
export function windowToOpen(
    focusId: string | undefined,
    bubbles: readonly string[],
    open: ReadonlySet<string>
): string | undefined {
    return focusId != null && bubbles.includes(focusId) && !open.has(focusId) ? focusId : undefined;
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
