// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Chat draws earlier items by itself as the reader scrolls up to the top (chatconversation.tsx), as the rail's Transcript
// tab does (compactwindow.ts topAction): the items hidden above first, then the transcript's earlier lines. Only once the
// reader has scrolled by hand: the first load, a restored place and the jump to the first unread turn all move the scroll
// themselves, and a load set off by them would read and draw what nobody asked for while the agent opens.

import { topAction, type TopAction } from "./compactwindow";

/** How far above the top of the scroller the top of the conversation may still be for an earlier step to start: a little
 *  before the reader reaches it, so the step is drawn by the time they get there. */
export const EARLIER_REACH_PX = 600;

/** Pure: whether an input on the scroller is the reader moving it (and so arms the draw of earlier items). A wheel or a
 *  key only when it goes up; a touch or a press on the scroller (its scrollbar) either way. */
export function readerScrolls(e: { type: string; deltaY?: number; key?: string }): boolean {
    switch (e.type) {
        case "wheel":
            return (e.deltaY ?? 0) < 0;
        case "keydown":
            return e.key === "ArrowUp" || e.key === "PageUp" || e.key === "Home";
        case "touchmove":
        case "pointerdown":
            return true;
        default:
            return false;
    }
}

/** Pure: what the top of the conversation being near means. Nothing until the reader has scrolled (`armed`); then draw
 *  the items hidden above, and once all are drawn ask for the transcript's earlier lines, once per item count and only
 *  while there are any (`canLoad`). */
export function earlierAction(o: {
    armed: boolean;
    topGap: number; // the scroller's top less the conversation's top, in px: how far above the view the conversation starts
    hidden: number;
    itemCount: number;
    canLoad: boolean;
    reachedAt: number | null;
}): TopAction {
    if (!o.armed) {
        return "none";
    }
    const action = topAction({
        topInView: o.topGap <= EARLIER_REACH_PX,
        first: o.hidden,
        itemCount: o.itemCount,
        reachedAt: o.reachedAt,
    });
    return action === "reach" && !o.canLoad ? "none" : action;
}
