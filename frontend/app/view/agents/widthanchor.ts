// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure: keeping a reader's place in a scroll region whose width changes (Chat when the side panel opens a file). A
// narrower column wraps every line above the view again, so the same scrollTop shows text further up. The browser's
// own scroll anchoring does not cover it: Chat's content box takes a padding that follows the pane's width (chatpane.tsx,
// 100cqw), and a padding that changes on the way to the anchor turns that anchoring off; WebKit has none at all.
// chatpane.tsx useKeepPlaceOnWidth notes the block at the top of the view on each scroll and puts it back after a
// change of width.

/** A block the anchor is picked from, its edges measured from the top of the view in layout px. `skip`: a box that
 *  does not scroll with the text (sticky, fixed or absolute). */
export interface AnchorBox<T> {
    node: T;
    top: number;
    bottom: number;
    skip: boolean;
    children: () => AnchorBox<T>[];
}

/** Where the anchor stood: a block that starts in view keeps its distance from the view's top (`offset`); a block cut
 *  by the view's top keeps the share of its height above that line (`fraction`), so a paragraph wrapped taller still
 *  shows the same words at the top. */
export type AnchorPlace = { offset: number } | { fraction: number };

const MAX_DEPTH = 24;

/** Pure: the block to hold in place among the content's blocks (`top`), Chromium's way: the first block (in order) that
 *  reaches into the view; one that starts at or below the view's top is taken, one cut by it is gone into for a smaller
 *  one, down to a block with no child blocks. Boxes with no height and skipped boxes are passed over. Null when nothing
 *  is in view. */
export function pickAnchor<T>(top: AnchorBox<T>[]): { node: T; place: AnchorPlace } | null {
    let at: AnchorBox<T> | null = null;
    let kids = top;
    for (let depth = 0; depth < MAX_DEPTH; depth++) {
        const next = kids.find((c) => !c.skip && c.bottom > c.top && c.bottom > 0);
        if (next == null) {
            break;
        }
        if (next.top >= 0) {
            return { node: next.node, place: { offset: next.top } };
        }
        at = next;
        kids = next.children();
    }
    if (at == null) {
        return null;
    }
    return { node: at.node, place: { fraction: -at.top / (at.bottom - at.top) } };
}

/** Pure: how far to scroll down (layout px; negative is up) so the anchor, now at `top`..`bottom` from the view's top,
 *  stands where `place` kept it. */
export function anchorShift(place: AnchorPlace, top: number, bottom: number): number {
    if ("offset" in place) {
        return top - place.offset;
    }
    return top + place.fraction * (bottom - top);
}
