// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// How Chat keeps the reader's place while earlier turns are drawn in front of the first one (chatconversation.tsx
// showEarlier, and the window drawing back to a kept place). Items put in front push what the reader looks at down, and the
// scroll is written back so it stays put. It is held by the rows in view, not by the page's height: anything else that
// changes height between the note and the commit (a turn that ends, a stretch still opening, below the view as well as in
// it) is not height put in front, and a page's height says nothing of where the reader stood. The note is taken at the press
// and again in the render that draws the items, while the page still holds the old rows, so it starts from where the reader
// is at that moment. No `instanceof`: the test runs in node, on fake rows.

import { rowDrawn, shownRowBottom } from "./chatrows";
import { firstItemBelow, layoutPerScreenPx } from "./transcriptplace";

// a conversation's rows, as chatrows.ts and the kept place read them
const ROWS = ":scope > [data-chat-item]";

/** A row that was in view, and how far its top stood below the view's top, in layout px. */
export interface HeldRow {
    row: HTMLElement;
    top: number;
}

/** What `noteHold` read: the drawn rows in view from the head of the view to its foot, and the scroll, the page's height and
 *  the entry the first drawn item started at (`first`, named by entryKey) when it was taken. The load has landed once
 *  `first` changes; the rows are what holds the place then, the scroll and the height only when none of them is left. */
export interface Hold {
    top: number;
    height: number;
    first: number | undefined;
    rows: HeldRow[];
}

/** The place now: the drawn rows in view with their tops, which a closed fold's hidden rows are not (no box to put back). */
export function noteHold(scroller: HTMLElement, root: HTMLElement, first: number | undefined): Hold {
    const all = root.querySelectorAll<HTMLElement>(ROWS);
    const box = scroller.getBoundingClientRect();
    const scale = layoutPerScreenPx(scroller.offsetHeight, box.height);
    const rows: HeldRow[] = [];
    // from the row that heads the view (a hidden row's bottom is the one of the drawn row above it, so the bottoms stay in
    // order for the search); the rows below it down to the foot of the view
    for (let i = firstItemBelow(all.length, (n) => shownRowBottom(all[n]), box.top); i < all.length; i++) {
        const row = all[i];
        if (!rowDrawn(row)) {
            continue;
        }
        const top = row.getBoundingClientRect().top;
        if (top >= box.bottom) {
            break;
        }
        rows.push({ row, top: (top - box.top) * scale });
    }
    return { top: scroller.scrollTop, height: scroller.scrollHeight, first, rows };
}

/** Writes the scroll that puts the first noted row still drawn back at the top it had. A row that left the page (the turn it
 *  was in is another element now) or is hidden has no rects, and is passed over. With none left, the scroll it was plus the
 *  page's growth, which is right only when everything the page grew by is in front of the view. */
export function holdScroll(scroller: HTMLElement, hold: Hold): void {
    const box = scroller.getBoundingClientRect();
    const scale = layoutPerScreenPx(scroller.offsetHeight, box.height);
    for (const { row, top } of hold.rows) {
        if (rowDrawn(row)) {
            scroller.scrollTop += (row.getBoundingClientRect().top - box.top) * scale - top;
            return;
        }
    }
    scroller.scrollTop = hold.top + (scroller.scrollHeight - hold.height);
}
