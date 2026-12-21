// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A diagnostic (2026-12-18, the rules in chatdrift.ts): follows the row at the top of Chat's view, and when it moves by
// most of a screen with no input just before, logs a `[chat-drift]` line to waveapp.log. The line says how scrollTop, the
// page's height and the count of rows changed across the move, so it tells a scroll some code wrote (scrollTop moved) from
// rows drawn in front without the place kept (rows and height grew, scrollTop stayed), and names the rows that headed the
// view before and after, and which rows changed height or fold across the move (a `^` marks those in front of the row
// that headed the view: they are what moved it). Since 2026-12-21 it also gives the column's width, and inside each row
// that changed its count of elements and the child that moved most: on that day Chat opened on an agent and some 31 rows
// above the view grew by ~3,100px a frame later, and the line could not tell text wrapping again from parts drawn late.
// It changes nothing on screen.

import { getApi } from "@/app/store/global";
import { useEffect, type RefObject } from "react";
import { isNearBottom } from "./agentsviewmodel";
import {
    DRIFT_LOG_GAP_MS,
    isUnaskedJump,
    keyMayScroll,
    rowChanges,
    widthNote,
    type RowKid,
    type RowSize,
} from "./chatdrift";
import { rowDrawn, shownRowBottom } from "./chatrows";
import { PROMPT_JUMP_EVENT } from "./pinnedprompt";
import { scrollParent } from "./pinnedpromptbar";
import { firstItemBelow, layoutPerScreenPx } from "./transcriptplace";

const ROWS = ":scope > [data-chat-item]";

interface Noted {
    row: HTMLElement;
    top: number; // the row's top below the view's top, in layout px
    scrollTop: number;
    height: number;
    rows: number;
    width: number; // the column's width (the rows' parent), in layout px
    sizes: RowSize[];
}

// a direct child of a row, named by its tag and its first data-* attribute, for the line to say which part grew
function kidName(el: Element): string {
    const tag = el.tagName.toLowerCase();
    for (const a of Array.from(el.attributes)) {
        if (a.name.startsWith("data-")) {
            return `${tag}[${a.name}]`;
        }
    }
    return tag;
}

function kidsOf(row: HTMLElement): RowKid[] {
    return Array.from(row.children, (el) => ({ name: kidName(el), height: (el as HTMLElement).offsetHeight ?? 0 }));
}

function inField(t: EventTarget | null): boolean {
    return t instanceof HTMLElement && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA");
}

export function useChatDriftWatch(rootRef: RefObject<HTMLElement | null>, placeId: string | undefined) {
    useEffect(() => {
        const root = rootRef.current;
        const scroller = scrollParent(root);
        if (root == null || scroller == null) {
            return;
        }
        let lastInput = -Infinity;
        const onInput = () => {
            lastInput = performance.now();
        };
        const onKey = (e: KeyboardEvent) => {
            if (keyMayScroll(inField(e.target), e.ctrlKey || e.metaKey || e.altKey)) {
                onInput();
            }
        };
        const kinds = ["wheel", "pointerdown", "touchmove"] as const;
        for (const kind of kinds) {
            window.addEventListener(kind, onInput, { capture: true, passive: true });
        }
        window.addEventListener("keydown", onKey, true);
        scroller.addEventListener(PROMPT_JUMP_EVENT, onInput);

        const scale = (box: DOMRect) => layoutPerScreenPx(scroller.offsetHeight, box.height);
        const noteTop = (): Noted | null => {
            if (scroller.clientHeight === 0) {
                return null;
            }
            const all = root.querySelectorAll<HTMLElement>(ROWS);
            const box = scroller.getBoundingClientRect();
            let at = firstItemBelow(all.length, (n) => shownRowBottom(all[n]), box.top);
            while (at < all.length && !rowDrawn(all[at])) {
                at++;
            }
            const row = all[at];
            if (row == null) {
                return null;
            }
            return {
                row,
                top: (row.getBoundingClientRect().top - box.top) * scale(box),
                scrollTop: scroller.scrollTop,
                height: scroller.scrollHeight,
                rows: all.length,
                width: root.clientWidth,
                // offsetHeight is 0 for a row that draws nothing (a folded one); read after layout, in the frame
                sizes: Array.from(all, (el) => ({
                    key: el.dataset.chatItem ?? "?",
                    height: el.offsetHeight,
                    // Arriving writes a shut fold's display: none on the row itself
                    folded: el.dataset.chatFolded == null ? undefined : el.style.display === "none" ? "shut" : "open",
                    // what the line names inside a row that moved: more elements is a part drawn late, the same ones
                    // with another column width is text wrapping again
                    nodes: el.getElementsByTagName("*").length,
                    kids: kidsOf(el),
                })),
            };
        };

        let noted = noteTop();
        let lastLog = -Infinity;
        let frame = 0;
        const check = () => {
            frame = 0;
            const before = noted;
            const after = noteTop();
            noted = after;
            if (before == null || after == null || !before.row.isConnected || !rowDrawn(before.row)) {
                return;
            }
            const box = scroller.getBoundingClientRect();
            const shift = (before.row.getBoundingClientRect().top - box.top) * scale(box) - before.top;
            const now = performance.now();
            const jump = isUnaskedJump({
                shift,
                viewHeight: scroller.clientHeight,
                sinceInput: now - lastInput,
                nearEnd: isNearBottom(scroller),
            });
            if (!jump || now - lastLog < DRIFT_LOG_GAP_MS) {
                return;
            }
            lastLog = now;
            const input = Number.isFinite(lastInput) ? `${((now - lastInput) / 1000).toFixed(1)}s` : "none";
            getApi().sendLog(
                `[chat-drift] ${placeId ?? "?"}: view moved ${shift > 0 ? "up" : "down"} ${Math.round(Math.abs(shift))}px with no input (last ${input} ago); scrollTop ${Math.round(before.scrollTop)} -> ${Math.round(after.scrollTop)}, height ${before.height} -> ${after.height}, rows ${before.rows} -> ${after.rows}, view ${scroller.clientHeight}px, ${widthNote(before.width, after.width)}; top row ${before.row.dataset.chatItem ?? "?"} -> ${after.row.dataset.chatItem ?? "?"}; changed ${rowChanges(before.sizes, after.sizes, before.row.dataset.chatItem)}; window ${document.hidden ? "hidden" : "shown"}${document.hasFocus() ? " focused" : ""}`
            );
        };
        const schedule = () => {
            if (frame === 0) {
                frame = requestAnimationFrame(check);
            }
        };
        scroller.addEventListener("scroll", schedule, { passive: true });
        // rows drawn in front, a fold, an image laid out: the view can move with no scroll event
        const ro = new ResizeObserver(schedule);
        ro.observe(root, { box: "border-box" });
        ro.observe(scroller);
        return () => {
            cancelAnimationFrame(frame);
            ro.disconnect();
            scroller.removeEventListener("scroll", schedule);
            scroller.removeEventListener(PROMPT_JUMP_EVENT, onInput);
            for (const kind of kinds) {
                window.removeEventListener(kind, onInput, { capture: true });
            }
            window.removeEventListener("keydown", onKey, true);
        };
    }, [placeId]);
}
