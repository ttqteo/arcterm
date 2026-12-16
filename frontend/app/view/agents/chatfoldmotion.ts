// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Where one member of a folded turn starts and ends when its fold closes or opens (chatfoldrun.ts moveFold; the spec's
// decision 10: the answer under the fold never jumps). The member's height, its gap (a negative margin that takes the
// column's gap back while it is closed) and its opacity each run from a start to an end. And which members of a commit
// move at all, and where the reader's view is (2026-12-16-chat-fold-follow-ups-design.md decisions 3-6). Pure: chatfoldrun.ts
// measures the members and writes the styles, this decides the numbers and the choices.

import { ARRIVAL_CAP_PX, arrivalFrom } from "./chatarrival";

/** How far a member that was moving had got when another press cut it short: it goes on from there, not from its end. */
export interface FoldFrom {
    height: number;
    opacity: number;
    margin: number;
}

/** The start and end of each of a member's three motions. */
export interface FoldSpan {
    height: readonly [number, number];
    margin: readonly [number, number];
    opacity: readonly [number, number];
}

/**
 * Pure: the span of a member closing (`shut`) or opening. `full` is its height when open, `gap` the gap its column puts
 * before it, `from` where an earlier motion was cut short (null: it was at rest).
 *
 * A member taller than ARRIVAL_CAP_PX moves only over its last ARRIVAL_CAP_PX, as a row arriving does: it closes from at
 * most ARRIVAL_CAP_PX down to nothing (the height above that is gone at once, as it is there at once when it opens), so the
 * motion ends at the height it set out to close and no gap is left for the length of the spring before the answer jumps up.
 * The rest height (`arrivalFrom`) is where an opening starts, never where a closing ends.
 */
export function foldSpan({
    shut,
    full,
    gap,
    from,
}: {
    shut: boolean;
    full: number;
    gap: number;
    from: FoldFrom | null;
}): FoldSpan {
    if (shut) {
        return {
            height: [Math.min(from?.height ?? full, ARRIVAL_CAP_PX), 0],
            margin: [from?.margin ?? 0, -gap],
            opacity: [from?.opacity ?? 1, 0],
        };
    }
    return {
        height: [from?.height ?? arrivalFrom(full) ?? 0, full],
        margin: [from?.margin ?? -gap, 0],
        opacity: [from?.opacity ?? 0, 1],
    };
}

/**
 * Pure: where the run in motion on a member had got, to be read only while that run is still going. A run that ended by
 * itself left the member at rest, so the next press starts from rest, not from the end of the finished one: `read` is not
 * called for it (it measures the element).
 */
export function foldFrom(run: { over: boolean } | null, read: () => FoldFrom): FoldFrom | null {
    return run != null && !run.over ? read() : null;
}

/** A member's box in the open layout, in the viewport's coordinates, with what its commit does to it. */
export interface FoldBox {
    top: number;
    bottom: number;
    /** its fold closes (else it opens) */
    shut: boolean;
    /** it is drawn now, before the commit draws every member to measure it */
    drawn: boolean;
}

/** What one member does: `move` runs on the spring, `now` is drawn or hidden at once, `wait` stays hidden until the movers are over. */
export type FoldChoice = "move" | "now" | "wait";

/** The part of the layout the reader ends up looking at. */
export interface FoldView {
    top: number;
    bottom: number;
}

/**
 * Pure: the choice for every member of one commit, from their boxes in the open layout and the view (the spec's decisions
 * 4 and 6). Opening: the members within ARRIVAL_CAP_PX of the view move, the others wait, hidden, and are drawn once the
 * last spring is over; with none near the view every member is drawn at once, so none waits for nothing. Closing: the
 * members in the view move and the others are gone at once, and one that is not drawn (it was still waiting when the fold
 * closed) stays hidden. A member with no height has nothing to move.
 */
export function foldChoices(boxes: readonly FoldBox[], view: FoldView): FoldChoice[] {
    const moves = boxes.map((box) => {
        if (box.bottom - box.top <= 0 || (box.shut && !box.drawn)) {
            return false;
        }
        const reach = box.shut ? 0 : ARRIVAL_CAP_PX;
        return box.bottom > view.top - reach && box.top < view.bottom + reach;
    });
    // an opening with no member to move draws them all at once, not one after another for nothing
    const nothingMoves = !boxes.some((box, i) => !box.shut && moves[i]);
    return boxes.map((box, i): FoldChoice => {
        if (moves[i]) {
            return "move";
        }
        return box.shut || box.bottom - box.top <= 0 || nothingMoves ? "now" : "wait";
    });
}

/**
 * Pure: where the reader ends up. Usually the scroll does not move and that is the scroller's `box`. While the scroller
 * follows its tail (`tail`: its scroll, content and box heights, read with every member drawn) the pin takes the scroll to
 * the end of the open layout, so the view is its last screenful: in the coordinates the boxes were read in, the scroller's
 * box moved down by the distance the pin will scroll. `tail` is null while it does not follow.
 */
export function foldView(
    box: FoldView,
    tail: { scrollTop: number; scrollHeight: number; clientHeight: number } | null
): FoldView {
    if (tail == null) {
        return box;
    }
    const shift = Math.max(0, tail.scrollHeight - tail.clientHeight - tail.scrollTop);
    return { top: box.top + shift, bottom: box.bottom + shift };
}
