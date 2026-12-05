// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Chat's rows far from the view are not laid out or painted (content-visibility). Measured on the installed app (M1,
// 8 GB, 2026-12-05) a switch to another agent held the webview's main thread for about 0.6 s, most of it Chat mounting
// the new agent's conversation, whose last CHAT_RENDER_STEP items all laid out though a screen shows a few of them.
//
// - A row mounts far (FAR_ATTR), so the first layout skips every row but the ones in view. Only a row far from the view
//   carries it: content-visibility turns on paint containment, which would cut what hangs out of a row in view (the copy
//   button under a bubble, a focus ring). An IntersectionObserver on the scroller takes it off a row within a screen of
//   the view and puts it back on one that leaves.
// - Rows the first layout skipped are laid out a few a frame after it (WARM_PER_FRAME, bottom up), each for one frame,
//   so contain-intrinsic-size: auto remembers its real height: scrolling up later meets rows of their own height, not a
//   guess that changes as they come near.
// - A row above the view that changes height (a skipped row laid out for the first time) would move what the reader
//   sees; the scroller's own anchoring is off (overflow-anchor: none, WebKit has none) and a ResizeObserver moves the
//   scroll by the change instead (anchorShift). A view at the end is left to useStickToBottom, which pins it.
// A row that arrives at the tail mounts near: its spring reads its real height (Arriving).

import { layoutPerScreenPx } from "./transcriptplace";

/** Carried by a row far from the view: the row's CSS skips its rendering then (content-visibility: auto). */
export const FAR_ATTR = "data-chat-far";
// a row within this of the view is near: laid out, nothing of it cut
const NEAR_MARGIN = "100% 0px";
const WARM_PER_FRAME = 4;

/** One row's height change, as a ResizeObserver read it: the change and where the row's bottom now is, below the
 *  view's top (layout px, negative above it). */
export interface RowChange {
    delta: number;
    bottom: number;
}

/** Pure: how far to move the scroll so what the reader sees stays put after `changes`. A row wholly above the view
 *  before it changed moved everything under it by its change; one in or under the view moved nothing in sight. A view
 *  at the end (`atEnd`) is useStickToBottom's: a row above it growing is followed there, and one shrinking already
 *  clamped the scroll, so moving it up again would leave the end (and the tail, which lets go on a move up). */
export function anchorShift(changes: readonly RowChange[], atEnd: boolean): number {
    let shift = 0;
    for (const { delta, bottom } of changes) {
        if (delta === 0 || bottom - delta > 0) {
            continue;
        }
        if (atEnd && delta < 0) {
            continue;
        }
        shift += delta;
    }
    return shift;
}

interface Rows {
    io: IntersectionObserver;
    ro: ResizeObserver;
    heights: WeakMap<Element, number>;
    near: WeakSet<Element>;
    toWarm: HTMLElement[]; // skipped since they mounted, oldest first: the bottom ones are warmed first
    warmed: HTMLElement[]; // laid out this frame, far again the next
    frame: number;
    count: number;
}

const byScroller = new WeakMap<HTMLElement, Rows>();

function rowsOf(scroller: HTMLElement): Rows {
    const known = byScroller.get(scroller);
    if (known != null) {
        return known;
    }
    const heights = new WeakMap<Element, number>();
    const near = new WeakSet<Element>();
    const io = new IntersectionObserver(
        (entries) => {
            for (const e of entries) {
                if (e.isIntersecting) {
                    near.add(e.target);
                    e.target.removeAttribute(FAR_ATTR);
                } else {
                    near.delete(e.target);
                    e.target.setAttribute(FAR_ATTR, "");
                }
            }
        },
        { root: scroller, rootMargin: NEAR_MARGIN }
    );
    const ro = new ResizeObserver((entries) => {
        const view = scroller.getBoundingClientRect();
        const scale = layoutPerScreenPx(scroller.offsetHeight, view.height);
        const changes: RowChange[] = [];
        for (const e of entries) {
            const height = e.borderBoxSize?.[0]?.blockSize ?? (e.target as HTMLElement).offsetHeight;
            const was = heights.get(e.target);
            heights.set(e.target, height);
            if (was == null || was === height) {
                continue;
            }
            changes.push({ delta: height - was, bottom: (e.target.getBoundingClientRect().bottom - view.top) * scale });
        }
        if (changes.length === 0) {
            return;
        }
        const atEnd = scroller.scrollTop >= scroller.scrollHeight - scroller.clientHeight - 1;
        const shift = anchorShift(changes, atEnd);
        if (shift !== 0) {
            scroller.scrollTop += shift;
        }
    });
    const rows: Rows = { io, ro, heights, near, toWarm: [], warmed: [], frame: 0, count: 0 };
    byScroller.set(scroller, rows);
    return rows;
}

// one frame of the warm-up: the rows laid out last frame are far again (their height is remembered now, unless they came
// near meanwhile), and the next few skipped ones, nearest the end first, are laid out
function warm(rows: Rows): void {
    rows.frame = 0;
    for (const row of rows.warmed) {
        if (!rows.near.has(row)) {
            row.setAttribute(FAR_ATTR, "");
        }
    }
    rows.warmed = [];
    while (rows.warmed.length < WARM_PER_FRAME && rows.toWarm.length > 0) {
        const row = rows.toWarm.pop()!;
        if (row.isConnected && !rows.near.has(row)) {
            row.removeAttribute(FAR_ATTR);
            rows.warmed.push(row);
        }
    }
    if (rows.warmed.length > 0 || rows.toWarm.length > 0) {
        rows.frame = requestAnimationFrame(() => warm(rows));
    }
}

/** Watches a row of the conversation in its scroller: far rows skipped, the far ones it mounted with laid out a few a
 *  frame after the first paint, the scroll kept as rows above the view change height. `mountedFar`: the row mounted with
 *  FAR_ATTR. Returns the unwatch. */
export function watchChatRow(row: HTMLElement, mountedFar: boolean): () => void {
    const scroller = row.closest<HTMLElement>("[data-chat-scroller]");
    if (scroller == null) {
        row.removeAttribute(FAR_ATTR);
        return () => {};
    }
    const rows = rowsOf(scroller);
    rows.count++;
    rows.io.observe(row);
    rows.ro.observe(row, { box: "border-box" });
    if (mountedFar) {
        rows.toWarm.push(row);
        // two frames on: the first paint of the rows in view is not made to wait for any of these
        if (rows.frame === 0) {
            rows.frame = requestAnimationFrame(() => {
                rows.frame = requestAnimationFrame(() => warm(rows));
            });
        }
    }
    return () => {
        rows.io.unobserve(row);
        rows.ro.unobserve(row);
        rows.heights.delete(row);
        rows.near.delete(row);
        rows.count--;
        if (rows.count === 0) {
            cancelAnimationFrame(rows.frame);
            rows.io.disconnect();
            rows.ro.disconnect();
            byScroller.delete(scroller);
        }
    };
}
