// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Chat reads its agent's unread turns (unreadturns.ts) as the reader scrolls: at most once a frame, on a scroll or a
// change of the conversation's size, it finds the unread turns whose reply's last line has entered the view and drops
// the agent's count by them (unreadagentsstore.ts readTurns). Only while the agent is on screen with the window
// focused, and not before the conversation went where it opens (`armed`): a view still at the end it first drew would
// read every turn at once.

import { useAtomValue } from "jotai";
import { useEffect, useMemo, type RefObject } from "react";
import { isNearBottom } from "./agentsviewmodel";
import type { ChatItem } from "./chatmodel";
import { scrollParent } from "./pinnedpromptbar";
import { readTurns, releaseUnreadHold, unreadHoldAtom, unreadMarkedAtom } from "./unreadagentsstore";
import {
    chatTurns,
    countAfterRead,
    isScrollKey,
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
    // marked unread from a turn: nothing is read until the person scrolls this Chat or the agent has left the screen
    // (unreadagentsstore.ts). Only a wheel, a touch, a drag on the scrollbar or a scrolling key ends it: Chat's own
    // scrolls (following a reply as it streams, a resize) are no reading
    const held = useAtomValue(unreadHoldAtom).has(agentId ?? "");
    const canRead = unread?.canRead === true && !held;
    useEffect(() => {
        const scroller = scrollParent(rootRef.current);
        if (!held || agentId == null || scroller == null) {
            return;
        }
        const release = () => releaseUnreadHold(agentId);
        const onPointer = (e: PointerEvent) => {
            // the scrollbar is the scroller's own box; a press on the conversation inside it is no scroll
            if (e.target === scroller) {
                release();
            }
        };
        const onKey = (e: KeyboardEvent) => {
            if (isScrollKey(e.key)) {
                release();
            }
        };
        scroller.addEventListener("wheel", release, { passive: true });
        scroller.addEventListener("touchmove", release, { passive: true });
        scroller.addEventListener("pointerdown", onPointer);
        scroller.addEventListener("keydown", onKey);
        return () => {
            scroller.removeEventListener("wheel", release);
            scroller.removeEventListener("touchmove", release);
            scroller.removeEventListener("pointerdown", onPointer);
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
            const endBottom = (key: string): number | null =>
                root
                    .querySelector<HTMLElement>(`:scope > [data-chat-item="${CSS.escape(key)}"]`)
                    ?.getBoundingClientRect().bottom ?? null;
            const read = turnsRead(found, endBottom, viewBottom, isNearBottom(scroller));
            readTurns(agentId, countAfterRead(count, found.length, read));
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
