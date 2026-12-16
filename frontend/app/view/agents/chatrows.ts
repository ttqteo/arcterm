// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// How Chat measures one row of its conversation (`:scope > [data-chat-item]`). A closed fold (chatfold.ts) hides a whole row
// with display: none, so the row has no box, and what is read of it is read off the row that holds its fold's line (decision
// 14 of 2026-12-16-chat-calm-work-design.md: the nearest row above that is drawn). One home for it: the kept place and the
// unread count (chatconversation.tsx, chatunread.ts) and the press on a judge round's root (pinnedpromptbar.tsx) all measure
// a hidden row this way. No `instanceof` here: the test runs in node, on fake elements.

/** Whether a row of the conversation is drawn: a row a closed fold hides is display: none, so it has no client rects. */
export function rowDrawn(row: HTMLElement): boolean {
    return row.getClientRects().length > 0;
}

/** The row to measure `row` by: itself when it is drawn, else the nearest row above it (a previous sibling carrying
 *  data-chat-item, so not the unread rule between rows) that is drawn, the one holding its fold's line. Null with none
 *  drawn at or above it (the whole conversation is hidden). */
export function shownRow(row: HTMLElement): HTMLElement | null {
    if (rowDrawn(row)) {
        return row;
    }
    for (
        let at = row.previousElementSibling as HTMLElement | null;
        at != null;
        at = at.previousElementSibling as HTMLElement | null
    ) {
        if (at.hasAttribute("data-chat-item") && rowDrawn(at)) {
            return at;
        }
    }
    return null;
}

/** The bottom edge of a conversation row, in screen px. A row folded away has no box, and its bottom is the nearest row
 *  above it that is drawn (shownRow), so the bottoms of the rows stay in order for the binary search of the kept place
 *  (firstItemBelow) and a turn whose last row folds whole counts as read when its line, not a zero rect, scrolls past. With no
 *  row drawn at or above it (the whole conversation is hidden) its own, 0. */
export function shownRowBottom(row: HTMLElement): number {
    return (shownRow(row) ?? row).getBoundingClientRect().bottom;
}
