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
 *  window that overlaps the canvas and stands on its right side narrows it: to where the window begins. */
export function seenWidth(canvas: CoverRect, cover: CoverRect | null): number {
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
    return seen < MIN_SEEN_W ? full : seen;
}
