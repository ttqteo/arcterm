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
    // the same entry named by the transcript itself: the record `uuid` of the nearest entry at or before it that has one,
    // and how many entries further on it is. A key counts from the window's first read, so it names another entry once
    // the window is read again from another line (the cache dropped it, KEPT_WINDOWS); the uuid does not. Chat keeps it;
    // absent from a place the Terminal view kept
    anchor?: PlaceAnchor;
}

export interface PlaceAnchor {
    uuid: string;
    back: number;
}

// entries as Chat holds them; only the kinds a transcript record names (a message, your text) carry a uuid
type Uuided = object;

function uuidOf(e: Uuided | undefined): string | undefined {
    return e != null && "uuid" in e && typeof e.uuid === "string" ? e.uuid : undefined;
}

/** Pure: the anchor of the entry at `index`: the nearest entry at or before it with a record uuid, counted from the first
 *  entry of that record (one record can give several entries), or undefined when none before it has one. */
export function anchorOf(entries: readonly Uuided[], index: number): PlaceAnchor | undefined {
    for (let j = Math.min(index, entries.length - 1); j >= 0; j--) {
        const uuid = uuidOf(entries[j]);
        if (uuid) {
            const first = entries.findIndex((e) => uuidOf(e) === uuid);
            return { uuid, back: index - first };
        }
    }
    return undefined;
}

/** Pure: the entry index an anchor names in these entries, or -1 when its record is not among them (above the lines
 *  read so far). */
export function anchorIndex(entries: readonly Uuided[], anchor: PlaceAnchor): number {
    const first = entries.findIndex((e) => uuidOf(e) === anchor.uuid);
    return first < 0 ? -1 : first + anchor.back;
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

// How far up the reader drew each Chat with Show earlier: the first item drawn, by its anchor. A Chat mounts again on
// each switch back to its agent, and the window the transcript keeps meanwhile holds only its last lines (railtranscript.tsx
// tailWindow), so without it the conversation came back drawing its default part, turns the reader had drawn gone
// (2026-12-09). Kept as the places are, for as long as the app runs, under the same id.
const drawnFroms = new Map<string, PlaceAnchor>();

export function drawnFrom(id: string): PlaceAnchor | undefined {
    return drawnFroms.get(id);
}

// undefined forgets it: the Chat draws its default part when it mounts again
export function keepDrawnFrom(id: string, anchor: PlaceAnchor | undefined): void {
    drawnFroms.delete(id);
    if (anchor == null) {
        return;
    }
    drawnFroms.set(id, anchor);
    if (drawnFroms.size > PLACE_CAP) {
        drawnFroms.delete(drawnFroms.keys().next().value);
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
 *  offset, both layout px. 1 for a box with no size, and for two heights under 1 px apart: offsetHeight is a whole number
 *  and the rect's height is not, so that gap is a rounding, not a scale (over the 5,400 px a hold moves by it was 2 px). */
export function layoutPerScreenPx(layoutHeight: number, drawnHeight: number): number {
    if (layoutHeight <= 0 || drawnHeight <= 0 || Math.abs(layoutHeight - drawnHeight) < 1) {
        return 1;
    }
    return layoutHeight / drawnHeight;
}
