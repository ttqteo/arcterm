// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The rail's "asking" jump: when an agent that waits on you sits out of view in the tree's scrolling list, a pill at the
// list's bottom edge ("↓ 1 asking"), or its top one for a row above, takes you to it. What waits on you: an agent asking
// (a question tool, a permission prompt, a brainstorm's question), one put to sleep on its question, and one whose last
// message ends on a question written in prose (AgentVM.question, from the Stop hook). Pure: agenttree.tsx measures the
// rows and draws the pills.

/** Pure: the agent waits on a reply from you. A prose question counts while the agent is awake and idle: a reply, a new
 *  turn or its sleep ends it. */
export function waitsOnYou(a: { state?: string; question?: boolean; sleeping?: { asking?: boolean } }): boolean {
    if (a.state === "asking" || a.sleeping?.asking === true) {
        return true;
    }
    return a.question === true && a.state === "idle" && a.sleeping == null;
}

/** A waiting row's place against the scroller's viewport, in the same coordinates as the viewport's edges. */
export type WaitRect = { id: string; top: number; bottom: number };

// a row this much of which shows reads as seen: its name line is on screen
const SEEN_PX = 12;

/** Pure: the waiting rows out of view, those above the viewport and those below it, each nearest first. A row of which
 *  at least `seenPx` shows is in view and in neither. */
export function offscreenWaits(
    rows: readonly WaitRect[],
    viewTop: number,
    viewBottom: number,
    seenPx = SEEN_PX
): { above: string[]; below: string[] } {
    const above = rows.filter((r) => r.bottom < viewTop + seenPx).sort((a, b) => b.bottom - a.bottom);
    const below = rows.filter((r) => r.top > viewBottom - seenPx).sort((a, b) => a.top - b.top);
    return { above: above.map((r) => r.id), below: below.map((r) => r.id) };
}

/** Pure: the pill's words for `n` agents out of view that wait on you. */
export function jumpLabel(n: number): string {
    return `${n} asking`;
}
