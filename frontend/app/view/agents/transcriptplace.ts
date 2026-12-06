// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Where the reader left each transcript, for as long as the app runs, so a transcript that unmounts (a sleeping agent's
// when another agent takes the view, an ended session's when another one opens) comes back to it instead of the end.
// A place is the item at the top of the view and how far into it, not a scrollTop: a transcript draws only its last
// items when it mounts (compactwindow.ts), so a pixel offset would land on another message. A transcript read to its
// end has no place and opens at the end, as before, and is remembered as left at its end (leftAtEnd): Chat leaving the
// screen there reads the turns its reader saw arrive. The caller picks the id; CompactTranscript keeps and restores.

export interface TranscriptPlace {
    key: number; // the key of the item at the top of the view (compactwindow.ts keyFor)
    offset: number; // how far the top of the view is below that item's top, in px
}

export const PLACE_CAP = 100;

// null: the transcript was last seen at its end
const places = new Map<string, TranscriptPlace | null>();

export function transcriptPlace(id: string): TranscriptPlace | undefined {
    return places.get(id) ?? undefined;
}

/** Whether the transcript was last seen at its end (kept with a null place), not merely never kept. */
export function leftAtEnd(id: string): boolean {
    return places.has(id) && places.get(id) === null;
}

// null forgets the place and notes the transcript left at its end. The map keeps the order places were kept in, so past
// the cap the one kept longest ago goes.
export function keepTranscriptPlace(id: string, place: TranscriptPlace | null): void {
    places.delete(id);
    places.set(id, place);
    if (places.size > PLACE_CAP) {
        places.delete(places.keys().next().value);
    }
}

/** Pure: the first of `count` items, drawn top to bottom, whose bottom edge is below `viewTop`; `count` when none is.
 *  A binary search, so a scroll reads a handful of rects rather than every drawn item's. */
export function firstItemBelow(count: number, bottomOf: (i: number) => number, viewTop: number): number {
    let lo = 0;
    let hi = count;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (bottomOf(mid) > viewTop) {
            hi = mid;
        } else {
            lo = mid + 1;
        }
    }
    return lo;
}

/** Pure: how many layout px one screen px stands for in a box laid out `layoutHeight` tall (offsetHeight) and drawn
 *  `drawnHeight` tall (its rect): 1 with no transform, above 1 while a scale shrinks it, as a bubble's chat window does as
 *  it opens (bubble-window-in). A distance read from rects is multiplied by it before it goes into scrollTop or a kept
 *  offset, both layout px. 1 for a box with no size. */
export function layoutPerScreenPx(layoutHeight: number, drawnHeight: number): number {
    return layoutHeight > 0 && drawnHeight > 0 ? layoutHeight / drawnHeight : 1;
}
