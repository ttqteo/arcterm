// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A rendered document's outline (docoutlineview.tsx draws it): its headings, indented from the shallowest one,
// and which of them you are reading. Used by the review dialog's document and the Code surface's .md and .tex
// previews.

export interface OutlineHeading {
    level: number;
    text: string;
}

export interface OutlineItem {
    // the heading's index among every heading read, so a click finds its element
    index: number;
    depth: number;
    text: string;
}

// three levels deep below the shallowest heading: a plan's Task steps and a paper's subsubsections are noise here
const MAX_DEPTH = 2;
const MIN_ITEMS = 2;

export function outlineItems(headings: OutlineHeading[]): OutlineItem[] {
    const top = Math.min(...headings.map((h) => h.level));
    const items = headings
        .map((h, index) => ({ index, depth: h.level - top, text: h.text.replace(/\s+/g, " ").trim() }))
        .filter((it) => it.depth <= MAX_DEPTH && it.text !== "");
    return items.length >= MIN_ITEMS ? items : [];
}

// The item you are reading: the last whose heading is at or above the reading line (margin below the scroller's
// top), or the first when none has scrolled up yet. tops are each item's heading offset in the scroller's content.
// At the document's end (atEnd) it is the last item whatever the tops: a last section shorter than the view sits
// near the bottom and can never scroll up to the reading line.
export function activeItem(tops: number[], scrollTop: number, margin: number, atEnd = false): number {
    if (atEnd) {
        return tops.length - 1;
    }
    let at = tops.length > 0 ? 0 : -1;
    tops.forEach((t, i) => {
        if (t <= scrollTop + margin) {
            at = i;
        }
    });
    return at;
}

// a scroll position is fractional on a scaled display, so the end is within a couple of pixels of the bottom
const END_SLACK = 2;

// Whether the scroller's view reaches the bottom of its content. A scroller at its top is never at its end, even
// when it overflows by a pixel.
export function atScrollEnd(scrollTop: number, clientHeight: number, scrollHeight: number): boolean {
    return scrollTop > 0 && scrollTop + clientHeight >= scrollHeight - END_SLACK;
}

// Where picking an item scrolls the scroller to. The first item goes to the very top, so whatever sits above its
// heading (a frontmatter card) shows; another goes to its heading, margin clear of the top. headingTop is the
// heading's offset in the scroller's content.
export function scrollTarget(position: number, headingTop: number, margin: number): number {
    return position === 0 ? 0 : Math.max(0, headingTop - margin);
}
