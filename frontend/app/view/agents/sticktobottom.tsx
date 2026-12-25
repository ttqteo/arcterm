// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Shared stick-to-bottom behavior for streaming NarrationTimeline feeds. Extracted from agentrow.tsx
// so the subagent interior and runs worker cards get the same auto-follow + jump-to-latest pill.

import { PopoverReveal } from "@/app/element/popoverreveal";
import { getApi } from "@/app/store/global";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { isNearBottom } from "./agentsviewmodel";
import { type ClickedRow, opensInPlace } from "./openinplace";
import { PROMPT_JUMP_EVENT } from "./pinnedprompt";
import { scrollTopOnShow } from "./scrollshow";
import { transcriptPlace } from "./transcriptplace";

// Dispatched (bubbling) from inside a stuck region by something the reader opened in place, such as a compaction's
// summary: the region lets go of the tail as a scroll up does, so what opened grows down from where it was clicked
// instead of the view following the tail to its end
export const RELEASE_TAIL_EVENT = "sticktobottom:release";
// The other way: what opened the region elsewhere (`released`) landed at its end after all, so it follows the tail
export const FOLLOW_TAIL_EVENT = "sticktobottom:follow";

/** Pure: what an open that jumped to a turn tells the region: one whose turn fits above the end has landed at the end and
 *  follows the tail as any open there does. Let go there, it never stuck again (a release waits for the reader to leave the
 *  end first), so a reply or a taller box left the end behind and the next open stood that much above it (2026-12-25). */
export function tailEventAfterJump(m: { scrollTop: number; scrollHeight: number; clientHeight: number }): string {
    return isNearBottom(m) ? FOLLOW_TAIL_EVENT : RELEASE_TAIL_EVENT;
}

// a transcript its reader left above the end opens there (CompactTranscript's placeId restores it), not stuck; nor does
// one the caller opens elsewhere (`released`: Chat at an agent's first unread turn)
const opensAtEnd = (placeId: string | undefined, released: boolean) =>
    !released && (placeId == null || transcriptPlace(placeId) == null);

// A scroll region that sticks to the tail while the user is at the bottom, releases when they scroll
// up to read history, and re-sticks on jumpToBottom. `entries` is the dependency that triggers the
// re-pin: pass the same array the feed renders. layout-effect (not effect) so the pin lands before
// paint — otherwise a taller feed paints at the old scrollTop then snaps down a frame later. A pinned prompt's scroll
// back (PROMPT_JUMP_EVENT) releases it as scrolling up does. `placeId`: the id the feed's CompactTranscript keeps its
// reader's place under; with a place kept, the region starts released, and again whenever the id changes. `released`:
// the caller opens the region elsewhere than the end, read with placeId (a region already open lets go of the tail on
// RELEASE_TAIL_EVENT, and takes it again on FOLLOW_TAIL_EVENT).
export function useStickToBottom(entries: unknown[], placeId?: string, released = false) {
    const scrollRef = useRef<HTMLDivElement>(null);
    const stickRef = useRef(opensAtEnd(placeId, released));
    // a pinned prompt's jump released the tail and its smooth scroll has not yet left the bottom zone, where the first
    // frames still read as near the bottom and would re-stick
    const leavingRef = useRef(false);
    // jumpToBottom's smooth scroll is on its way down: its first frames still read as far from the bottom and would
    // release the tail (and bring the pill back) unless ignored; scrolling up meanwhile cancels it
    const arrivingRef = useRef(false);
    const lastTopRef = useRef(0);
    const lastHeightRef = useRef(0); // the content's height at lastTopRef, for the diagnostic below
    const [atBottom, setAtBottom] = useState(() => stickRef.current);
    const stuckFor = useRef(placeId); // the placeId stickRef was last set for
    // the Chat row the reader last clicked while the region was stuck: when it grows soon after (a fold it opened), the
    // region lets go of the tail so the fold grows down from where it was clicked (openinplace.ts)
    const clickRef = useRef<(ClickedRow & { row: HTMLElement }) | null>(null);

    useLayoutEffect(() => {
        const el = scrollRef.current;
        if (!el) {
            return;
        }
        if (stuckFor.current !== placeId) {
            stuckFor.current = placeId;
            stickRef.current = opensAtEnd(placeId, released);
            leavingRef.current = false;
            arrivingRef.current = false;
            setAtBottom(stickRef.current);
        }
        const pin = () => {
            if (!stickRef.current) {
                return;
            }
            const click = clickRef.current;
            if (
                click != null &&
                opensInPlace(click, performance.now(), click.row.isConnected ? click.row.offsetHeight : null)
            ) {
                // not leavingRef: the reader has not moved, and scrolling back to the end sticks again
                clickRef.current = null;
                stickRef.current = false;
                setAtBottom(false);
                return;
            }
            el.scrollTop = el.scrollHeight;
            lastTopRef.current = el.scrollTop;
        };
        pin();
        // a region hidden (display:none) and shown again has lost its scrollTop with its layout box (the parent's Chat
        // while the subagent interior is open): one the reader had left above its end goes back where it was
        let shownHeight = el.clientHeight;
        const restore = () => {
            const height = el.clientHeight;
            const top = scrollTopOnShow(shownHeight, height, stickRef.current, lastTopRef.current, el.scrollTop);
            shownHeight = height;
            if (top != null) {
                el.scrollTop = top;
                // a diagnostic: Chat opened above its end on a turn the reader did not leave it on, now and then
                // (2026-12-08). A content height far from the one the place was read at means the same px is other text
                getApi().sendLog(
                    `[chat-show] ${placeId ?? "?"}: shown again at ${Math.round(top)}px, kept with content ${lastHeightRef.current}px, now ${el.scrollHeight}px`
                );
            }
        };
        // content that grows without a new entry (an opened composer, a reply that wraps) must not push
        // the tail of a stuck region out of view; nor must the region itself getting shorter (Chat's floating
        // box sits outside the scroller and takes its height as it grows)
        // a child's border box: Chat's content box takes the dock's height as its bottom padding (chatpane.tsx
        // useDockPadding), which leaves its content box as it was
        const ro = new ResizeObserver(() => {
            restore();
            pin();
        });
        ro.observe(el);
        for (const child of el.children) {
            ro.observe(child, { box: "border-box" });
        }
        return () => ro.disconnect();
    }, [entries, placeId]);

    // after every render, not once: a caller may mount its scroll region after its first render
    useEffect(() => {
        const el = scrollRef.current;
        if (el == null) {
            return;
        }
        const release = () => {
            stickRef.current = false;
            leavingRef.current = true;
            arrivingRef.current = false;
            setAtBottom(false);
        };
        const follow = () => {
            stickRef.current = true;
            leavingRef.current = false;
            arrivingRef.current = false;
            setAtBottom(true);
        };
        // capture: a press that stops its click (Open on a Task card) still counts
        const noteClick = (e: MouseEvent) => {
            const row = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-chat-item]") : null;
            clickRef.current =
                stickRef.current && row != null && el.contains(row)
                    ? { row, at: performance.now(), height: row.offsetHeight }
                    : null;
        };
        el.addEventListener(PROMPT_JUMP_EVENT, release);
        el.addEventListener(RELEASE_TAIL_EVENT, release);
        el.addEventListener(FOLLOW_TAIL_EVENT, follow);
        el.addEventListener("click", noteClick, true);
        return () => {
            el.removeEventListener(PROMPT_JUMP_EVENT, release);
            el.removeEventListener(RELEASE_TAIL_EVENT, release);
            el.removeEventListener(FOLLOW_TAIL_EVENT, follow);
            el.removeEventListener("click", noteClick, true);
        };
    });

    const onScroll = () => {
        const el = scrollRef.current;
        if (!el) {
            return;
        }
        const near = isNearBottom(el);
        const top = el.scrollTop;
        const wentUp = top < lastTopRef.current;
        lastTopRef.current = top;
        lastHeightRef.current = el.scrollHeight;
        if (arrivingRef.current) {
            if (!near && !wentUp) {
                return;
            }
            arrivingRef.current = false;
        }
        if (leavingRef.current) {
            if (near) {
                return;
            }
            leavingRef.current = false;
        }
        // a stuck tail lets go only when the reader moves up. The scroll event of a pin is read a frame later, and content
        // opening on a spring (Chat's arriving rows) can grow past the threshold in between: that is the content leaving
        // the view behind, not the reader leaving the end, so it pins again
        if (stickRef.current && !near && !wentUp) {
            el.scrollTop = el.scrollHeight;
            lastTopRef.current = el.scrollTop;
            return;
        }
        stickRef.current = near;
        setAtBottom(near);
    };

    const jumpToBottom = () => {
        const el = scrollRef.current;
        if (!el) {
            return;
        }
        stickRef.current = true;
        leavingRef.current = false;
        setAtBottom(true);
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || isNearBottom(el)) {
            el.scrollTop = el.scrollHeight;
            return;
        }
        arrivingRef.current = true;
        lastTopRef.current = el.scrollTop;
        el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    };

    // whether the region follows its tail now (atBottom is the last render's): a caller that moves the scroll itself
    // leaves a stuck region to its pin
    const isStuck = () => stickRef.current;

    return { scrollRef, onScroll, atBottom, jumpToBottom, isStuck };
}

// The jump-to-latest pill. Render inside a `relative` parent of the scroll region so it anchors to the
// viewport bottom and does not scroll with the feed. Stops click propagation (callers are often inside
// a clickable card). Render it unconditionally and pass `show`, so it can leave as it came.
export function JumpToLatestPill({ show, onClick }: { show: boolean; onClick: () => void }) {
    return (
        <PopoverReveal open={show} origin="bottom" className="absolute bottom-3 left-1/2 z-20 -translate-x-1/2">
            <button
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    onClick();
                }}
                title="Jump to latest"
                aria-label="Jump to latest"
                className="flex size-[26px] items-center justify-center rounded-full border border-edge-strong bg-surface-raised text-[13px] leading-none text-secondary shadow-popover-sm hover:border-accent hover:text-primary"
            >
                <span aria-hidden>↓</span>
            </button>
        </PopoverReveal>
    );
}
