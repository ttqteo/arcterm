// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure: where the reader is in a Doc review's Changes, as the row under the section bar and how far into it. A row and
// not a pixel, since what is above it changes height: Whole file unfolds the unchanged sections, an image lands, a
// comment's card opens. usereviewplace.ts reads the rows off the page and puts the reader back.

import type { ReviewRow } from "./docreviewview";

// a drawn row in the scroller's content (where scrollTop counts from); `key` is its ReviewRow key
export interface RowMark {
    key: string;
    top: number;
    bottom: number;
}

export interface ReviewPlace {
    key: string | null; // null: above the first row, on the agent's ask
    offset: number; // how far the line under the bar is into that row
    top: number; // the scroller's own offset, for a place with no row
}

/** The place at `scrollTop`, read at the line under the `bar` px the pinned section bar covers. */
export function placeAt(marks: RowMark[], scrollTop: number, bar: number): ReviewPlace {
    const line = scrollTop + bar;
    const row = marks.find((m) => m.bottom > line) ?? marks[marks.length - 1];
    if (row == null || row.top > line) {
        return { key: null, offset: 0, top: scrollTop };
    }
    return { key: row.key, offset: line - row.top, top: scrollTop };
}

/** The scrollTop that puts the reader back: the same depth into the same row, or the top of the nearest row before one
 *  that is folded away now. */
export function topForPlace(marks: RowMark[], place: ReviewPlace, bar: number): number {
    if (place.key == null || marks.length === 0) {
        return place.top;
    }
    const exact = marks.find((m) => m.key === place.key);
    if (exact != null) {
        return Math.max(0, exact.top + Math.min(place.offset, exact.bottom - exact.top) - bar);
    }
    const want = rowOrder(place.key);
    let near = marks[0];
    for (const m of marks) {
        if (before(want, rowOrder(m.key))) {
            break;
        }
        near = m;
    }
    return Math.max(0, near.top - bar);
}

// a ReviewRow key's place in the document: its section, then its paragraph (the heading and a fold come first)
function rowOrder(key: ReviewRow["key"]): [number, number] {
    const m = /^(?:s|run)(\d+)(?:p(\d+))?$/.exec(key);
    return m == null ? [0, -1] : [Number(m[1]), m[2] == null ? -1 : Number(m[2])];
}

const before = (x: [number, number], y: [number, number]) => x[0] < y[0] || (x[0] === y[0] && x[1] < y[1]);

// one place per agent, for the ask it is reviewing: the next ask shows other changes, so it starts at the top
const places = new Map<string, { askId: string; place: ReviewPlace }>();

export function reviewPlace(agentId: string, askId: string): ReviewPlace | undefined {
    const kept = places.get(agentId);
    return kept?.askId === askId ? kept.place : undefined;
}

export function keepReviewPlace(agentId: string, askId: string, place: ReviewPlace): void {
    places.set(agentId, { askId, place });
}

export function clearReviewPlaces(): void {
    places.clear();
}
