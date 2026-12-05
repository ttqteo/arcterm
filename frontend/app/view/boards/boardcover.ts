// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// A chat window floating over the board (chatbubble.ts, look "window") covers its right side. When the view moves on its
// own (a part stepped to, a drawing picked, a link or a pointer followed, Esc back to the whole drawing) it centres in the
// part of the canvas left in sight, not under the window. Opening, folding or tucking the window moves nothing: the view
// only takes the window into account at the moment it eases. A canvas that would be left too narrow to read in ignores
// the window. Split mode needs none of this: its column narrows the canvas itself. No React, no store.

/** The narrowest canvas, in CSS px, that a view is centred in beside a window; narrower, the window is ignored. */
export const MIN_SEEN_W = 480;

export interface CoverRect {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

/** Pure: how wide the canvas is in sight from its left edge, with `cover` (the floating window, or null) over it. Only a
 *  window that overlaps the canvas and stands on its right side narrows it: to where the window begins. A stretch
 *  narrower than `minSeen` counts as none: the whole canvas is in sight. */
export function seenWidth(canvas: CoverRect, cover: CoverRect | null, minSeen = MIN_SEEN_W): number {
    const full = canvas.right - canvas.left;
    if (cover == null) {
        return full;
    }
    const overlaps =
        cover.left < canvas.right &&
        cover.right > canvas.left &&
        cover.top < canvas.bottom &&
        cover.bottom > canvas.top;
    if (!overlaps || cover.left <= canvas.left) {
        return full;
    }
    const seen = cover.left - canvas.left;
    return seen < minSeen ? full : seen;
}

/** The narrowest gap, in CSS px, kept between the parts pager and the canvas's left edge. */
export const PAGER_MARGIN = 12;

/** Where the parts pager stands: its centre in px from the canvas's left edge, and whether it lifts above the canvas's
 *  own controls at its foot. */
export interface PagerPlace {
    centre: number;
    lift: boolean;
}

/** Pure: where the parts pager stands on a canvas `canvasW` wide whose foot is clear from `from` (right of the zoom
 *  controls in its lower left) to `to` (left of a chat window or the bubble stack). It is far smaller than a drawing, so
 *  unlike the view it keeps clear of a window over a narrow stretch too: centred in that stretch while it fits there with
 *  its margins; else centred left of the window as far as the margin lets it, never right of the canvas's own centre,
 *  and lifted over the zoom controls when it would cover them. */
export function pagerPlace(canvasW: number, from: number, to: number, pagerW: number): PagerPlace {
    if (to - from >= pagerW + 2 * PAGER_MARGIN) {
        return { centre: (from + to) / 2, lift: false };
    }
    const centre = Math.min(Math.max(to / 2, pagerW / 2 + PAGER_MARGIN), canvasW / 2);
    return { centre, lift: centre - pagerW / 2 < from };
}
