// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Chat keeps the reader's place when its column changes width. A narrower column wraps every turn again, so the turns above
// the view grow and push what the reader looks at down the page, with the scroll left where it was: the view lands on an
// older turn. On 2026-12-21 (15:15, the [chat-drift] line) an agent's Chat drew at 880px, the Agent panel's Files tab drew
// beside it a moment later, the column went to 642px, the turns above grew by ~1,500px and the view moved up 1,348px. Here
// the place is noted after every scroll, every resize and every commit of the conversation, and when the width has changed
// since the note, the row that headed the view goes back to the top it had (chathold.ts), or the view goes back to the end
// if it was there. The hold stands for SETTLE_MS after the change, while parts that measure the column draw again, and
// lets go at once when the reader moves the view or a commit writes the scroll.

import { getApi } from "@/app/store/global";
import { useLayoutEffect, useRef, type RefObject } from "react";
import { isNearBottom } from "./agentsviewmodel";
import { holdScroll, noteHold, type Hold } from "./chathold";
import { scrollParent } from "./pinnedpromptbar";

/** The place as it was last seen: the column's width, the scroll, whether the view was at the end, and the rows in view. */
export interface WidthNote {
    width: number;
    scrollTop: number;
    nearEnd: boolean;
}

/** What to do now: only note the place, put the view back at the end, or put the rows in view back where they were. */
export type WidthMove = "note" | "end" | "hold";

/**
 * `afterCommit`: the check runs after a commit of the conversation, where the code that restores a kept place or jumps to
 * an unread turn has just written the scroll. A scroll that moved there was written on purpose, at the new width, and it
 * stands. On a resize or a scroll nothing of Chat's wrote it in between (the browser's own scroll anchoring may have moved
 * it a little), so the note holds.
 */
export function widthMove(
    noted: WidthNote | null,
    now: { width: number; scrollTop: number },
    afterCommit: boolean
): WidthMove {
    if (noted == null || Math.abs(now.width - noted.width) < 1) {
        return "note";
    }
    if (afterCommit && Math.abs(now.scrollTop - noted.scrollTop) >= 1) {
        return "note";
    }
    return noted.nearEnd ? "end" : "hold";
}

/** How long after a change of width the place stays held: parts that measure the column draw again a frame or more
 *  later (step 6 of the chat-scroll-keep scenario: the row heading the view moved 82px more after the first hold). */
export const SETTLE_MS = 600;

/** Whether a hold taken at `start` still stands at `now`: within SETTLE_MS, the reader has not touched the view since
 *  (`lastInput`), and no commit wrote the scroll in between (`codeWrote`). */
export function holdStands(start: number, now: number, lastInput: number, codeWrote: boolean): boolean {
    return !codeWrote && now - start <= SETTLE_MS && lastInput < start;
}

// a hold that moved the view this far logs a line, to see the fix at work in waveapp.log
const LOG_SHARE = 0.5;
const LOG_GAP_MS = 2000;

interface Held {
    width: number;
    nearEnd: boolean;
    hold: Hold;
    start: number;
}

export function useChatWidthHold(rootRef: RefObject<HTMLElement | null>, placeId: string | undefined) {
    const check = useRef<(afterCommit: boolean) => void>(() => {});
    useLayoutEffect(() => {
        const root = rootRef.current;
        const scroller = scrollParent(root);
        if (root == null || scroller == null) {
            return;
        }
        let noted: (WidthNote & { hold: Hold }) | null = null;
        // the place as it was before the width changed, held while the parts that measure the column settle
        let held: Held | null = null;
        let lastInput = -Infinity;
        let lastLog = -Infinity;
        const run = (afterCommit: boolean) => {
            // a Chat with no size (the Agent surface off screen, a bubble not yet open) has no place to keep
            if (scroller.clientHeight === 0 || root.clientWidth === 0) {
                noted = null;
                held = null;
                return;
            }
            const now = performance.now();
            const before = scroller.scrollTop;
            const was = noted;
            const move = widthMove(was, { width: root.clientWidth, scrollTop: before }, afterCommit);
            const codeWrote = afterCommit && was != null && Math.abs(before - was.scrollTop) >= 1;
            if (was != null && move !== "note") {
                held = { width: was.width, nearEnd: was.nearEnd, hold: was.hold, start: now };
            } else if (held != null && !holdStands(held.start, now, lastInput, codeWrote)) {
                held = null;
            }
            if (held != null) {
                if (held.nearEnd) {
                    scroller.scrollTop = scroller.scrollHeight;
                } else {
                    holdScroll(scroller, held.hold);
                }
                if (
                    Math.abs(scroller.scrollTop - before) > scroller.clientHeight * LOG_SHARE &&
                    now - lastLog > LOG_GAP_MS
                ) {
                    lastLog = now;
                    getApi().sendLog(
                        `[chat-width] ${placeId ?? "?"}: width ${held.width} -> ${root.clientWidth}, ${held.nearEnd ? "back to the end" : "held the rows in view"}, scrollTop ${Math.round(before)} -> ${Math.round(scroller.scrollTop)}`
                    );
                }
            }
            noted = {
                width: root.clientWidth,
                scrollTop: scroller.scrollTop,
                nearEnd: isNearBottom(scroller),
                hold: noteHold(scroller, root, undefined),
            };
        };
        check.current = run;
        run(false);
        const onChange = () => run(false);
        // the reader moving the view lets go of a hold at once
        const onInput = () => {
            lastInput = performance.now();
            held = null;
        };
        const inputs = ["wheel", "pointerdown", "touchmove", "keydown"] as const;
        for (const kind of inputs) {
            scroller.addEventListener(kind, onInput, { capture: true, passive: true });
        }
        // a resize: the column narrowed or widened (a panel beside Chat, the window), or the rows grew
        const ro = new ResizeObserver(onChange);
        ro.observe(root, { box: "border-box" });
        ro.observe(scroller);
        scroller.addEventListener("scroll", onChange, { passive: true });
        return () => {
            check.current = () => {};
            ro.disconnect();
            scroller.removeEventListener("scroll", onChange);
            for (const kind of inputs) {
                scroller.removeEventListener(kind, onInput, { capture: true });
            }
        };
    }, [placeId]);
    // after every commit: a place restored, a jump or rows drawn are the place from now on
    useLayoutEffect(() => check.current(true));
}
