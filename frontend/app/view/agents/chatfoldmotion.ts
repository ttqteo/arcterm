// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Where one member of a folded turn starts and ends when its fold closes or opens (chatconversation.tsx moveFold; the spec's
// decision 10: the answer under the fold never jumps). The member's height, its gap (a negative margin that takes the
// column's gap back while it is closed) and its opacity each run from a start to an end. Pure: moveFold measures the member
// and writes the styles, this decides the numbers.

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
