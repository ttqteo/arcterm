// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Chat reads its agent's unread turns (unreadturns.ts) as the reader scrolls: at most once a frame, on a scroll or a
// change of the conversation's size, it finds the unread turns whose reply's last line has entered the view and drops
// the agent's count by them (unreadagentsstore.ts readTurns). Only while the agent is on screen with the window
// focused, and not before the conversation went where it opens (`armed`): a view still at the end it first drew would
// read every turn at once.

import { getApi } from "@/app/store/global";
import { useAtomValue } from "jotai";
import { useEffect, useMemo, type RefObject } from "react";
import { isNearBottom } from "./agentsviewmodel";
import type { ChatItem } from "./chatmodel";
import { scrollParent } from "./pinnedpromptbar";
import { readTurns, releaseUnreadHold, unreadHoldAtom, unreadMarkedAtom } from "./unreadagentsstore";
import {
    chatTurns,
    countAfterRead,
    scrollsDown,
    sinceYourLast,
    turnsRead,
    unreadTurns,
    type ChatTurn,
} from "./unreadturns";

/** What a conversation knows of its agent's unread turns (ChatConversation's `unread`). */
export interface ChatUnread {
    agentId: string;
    // the count when the agent came on screen, and which time that was: the conversation opens at the first of those
    // turns under the rule. Null when nothing was unread then. `taken`: a Chat of the agent already went there since it
    // came on screen (unreadagentsstore.ts unreadOpenTakenAtom), so this one, mounted again, opens where the reader was
    open: { count: number; seq: number; taken: boolean } | null;
    count: number; // the count now
    canRead: boolean; // on screen with the window focused
    vi: boolean; // the conversation is in Vietnamese: the rule's label is too
}

// the dock's room under the conversation, the bottom padding of Chat's scroll content (chatpane.tsx useDockPadding), or of
// the scroller itself where it has no such box
function dockPadding(scroller: HTMLElement): number {
    const content = scroller.querySelector<HTMLElement>(":scope > [data-chat-scroll-content]") ?? scroller;
    return parseFloat(getComputedStyle(content).paddingBottom) || 0;
}

/** Whether a row of the conversation (`:scope > [data-chat-item]`) is drawn: a row a closed fold hides (chatfold.ts) is
 *  display: none, so it has no client rects. */
export function rowDrawn(row: HTMLElement): boolean {
    return row.getClientRects().length > 0;
}

/** The bottom edge of a conversation row, in screen px. A row folded away has no box, and its bottom is the nearest row
 *  above it that is drawn (the one holding its fold's line, the spec's decision 14), so the bottoms of the rows stay in
 *  order for the binary search of the kept place (firstItemBelow) and a turn whose last row folds whole counts as read when
 *  its line, not a zero rect, scrolls past. With no row drawn above it (the whole conversation is hidden) its own, 0. */
export function shownRowBottom(row: HTMLElement): number {
    for (let at: Element | null = row; at != null; at = at.previousElementSibling) {
        if (at instanceof HTMLElement && at.hasAttribute("data-chat-item") && rowDrawn(at)) {
            return at.getBoundingClientRect().bottom;
        }
    }
    return row.getBoundingClientRect().bottom;
}

/** The turns of the conversation that can be unread: from the one your last message started (sinceYourLast), so Chat
 *  never opens above what you sent, unless you marked turns unread yourself (markTurnsUnread), which may sit anywhere. */
export function useUnreadChatTurns(items: readonly ChatItem[], agentId: string | undefined): readonly ChatTurn[] {
    const marked = useAtomValue(unreadMarkedAtom).has(agentId ?? "");
    return useMemo(() => {
        const turns = chatTurns(items);
        return marked ? turns : sinceYourLast(items, turns);
    }, [items, marked]);
}

export function useUnreadReading(
    rootRef: RefObject<HTMLDivElement | null>,
    items: readonly ChatItem[],
    unread: ChatUnread | undefined,
    armed: boolean
): void {
    const agentId = unread?.agentId;
    const turns = useUnreadChatTurns(items, agentId);
    const count = unread?.count ?? 0;
    // marked unread from a turn: nothing is read until the person scrolls this Chat down or the agent has left the screen
    // (unreadagentsstore.ts). Only a wheel, a touch, a drag on the scrollbar or a scrolling key that goes down ends it:
    // scrolling up moves away from the marked turns, and reading what is in view then would read the very turn just
    // marked (or every turn, the view still at the end). A view at the end has nothing below to scroll down to. Chat's
    // own scrolls (following a reply as it streams, a resize) are no reading
    const held = useAtomValue(unreadHoldAtom).has(agentId ?? "");
    const canRead = unread?.canRead === true && !held;
    useEffect(() => {
        const scroller = scrollParent(rootRef.current);
        if (!held || agentId == null || scroller == null) {
            return;
        }
        const release = () => releaseUnreadHold(agentId);
        const canGoDown = () => !isNearBottom(scroller);
        const onWheel = (e: WheelEvent) => {
            if (e.deltaY > 0 && canGoDown()) {
                release();
            }
        };
        // a finger moving up the screen scrolls the conversation down
        let touchY: number | null = null;
        const onTouchStart = (e: TouchEvent) => {
            touchY = e.touches[0]?.clientY ?? null;
        };
        const onTouchMove = (e: TouchEvent) => {
            const y = e.touches[0]?.clientY;
            if (touchY != null && y != null && y < touchY && canGoDown()) {
                release();
            }
        };
        // a press on the scrollbar (the scroller's own box; one on the conversation inside it is no scroll) ends the
        // hold once the drag or the track's page step has taken the view down
        let dragTop: number | null = null;
        const onPointerDown = (e: PointerEvent) => {
            if (e.target === scroller) {
                dragTop = scroller.scrollTop;
            }
        };
        const onPointerUp = () => {
            dragTop = null;
        };
        const onScroll = () => {
            if (dragTop != null && scroller.scrollTop > dragTop) {
                release();
            }
        };
        const onKey = (e: KeyboardEvent) => {
            if (scrollsDown(e.key, e.shiftKey) && canGoDown()) {
                release();
            }
        };
        scroller.addEventListener("wheel", onWheel, { passive: true });
        scroller.addEventListener("touchstart", onTouchStart, { passive: true });
        scroller.addEventListener("touchmove", onTouchMove, { passive: true });
        scroller.addEventListener("pointerdown", onPointerDown);
        window.addEventListener("pointerup", onPointerUp);
        window.addEventListener("pointercancel", onPointerUp);
        scroller.addEventListener("scroll", onScroll, { passive: true });
        scroller.addEventListener("keydown", onKey);
        return () => {
            scroller.removeEventListener("wheel", onWheel);
            scroller.removeEventListener("touchstart", onTouchStart);
            scroller.removeEventListener("touchmove", onTouchMove);
            scroller.removeEventListener("pointerdown", onPointerDown);
            window.removeEventListener("pointerup", onPointerUp);
            window.removeEventListener("pointercancel", onPointerUp);
            scroller.removeEventListener("scroll", onScroll);
            scroller.removeEventListener("keydown", onKey);
        };
    }, [rootRef, held, agentId]);
    useEffect(() => {
        const root = rootRef.current;
        const scroller = scrollParent(root);
        if (agentId == null || count === 0 || !canRead || !armed || root == null || scroller == null) {
            return;
        }
        let frame = 0;
        const check = () => {
            frame = 0;
            if (scroller.clientHeight === 0) {
                return;
            }
            const found = unreadTurns(turns, count);
            // the view ends where the dock's padding starts: the box floats over what is under it
            const pad = dockPadding(scroller);
            const viewBottom = scroller.getBoundingClientRect().bottom - pad;
            // a row folded away is measured as the row above it that is drawn (shownRowBottom)
            const endBottom = (key: string): number | null => {
                const row = root.querySelector<HTMLElement>(`:scope > [data-chat-item="${CSS.escape(key)}"]`);
                return row != null ? shownRowBottom(row) : null;
            };
            const atEnd = isNearBottom(scroller);
            const read = turnsRead(found, endBottom, viewBottom, atEnd);
            const next = countAfterRead(count, found.length, read);
            if (next < count) {
                // a diagnostic: a turn counted read while its reply still ran on below the view (2026-12-10)
                const ends = found.map((t) => `${t.end}@${Math.round(endBottom(t.end) ?? -1)}`).join(",");
                getApi().sendLog(
                    `[chat-read] ${agentId}: ${count} -> ${next} (found ${found.length}, read ${read}, atEnd ${atEnd}), ends ${ends || "none"}, viewBottom ${Math.round(viewBottom)} (pad ${Math.round(pad)}), scroll ${Math.round(scroller.scrollTop)}+${scroller.clientHeight} of ${scroller.scrollHeight}, turns ${turns.length}`
                );
            }
            readTurns(agentId, next);
        };
        const schedule = () => {
            if (frame === 0) {
                frame = requestAnimationFrame(check);
            }
        };
        schedule();
        scroller.addEventListener("scroll", schedule, { passive: true });
        const ro = new ResizeObserver(schedule);
        ro.observe(root);
        ro.observe(scroller);
        return () => {
            scroller.removeEventListener("scroll", schedule);
            ro.disconnect();
            cancelAnimationFrame(frame);
        };
    }, [rootRef, agentId, count, canRead, armed, turns]);
}
