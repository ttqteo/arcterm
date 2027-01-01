// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Keeps a Doc review's Changes where the reader left it (docreviewplace.ts): back there after the terminal, the PDF tab,
// another agent or another surface, and on the same row when Whole file unfolds what is above it. WKWebView has no
// scroll anchoring, so a picture that lands above the reader is put right here too.

import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { keepReviewPlace, placeAt, reviewPlace, topForPlace, type RowMark } from "./docreviewplace";

function marksOf(scroller: HTMLElement): RowMark[] {
    const base = scroller.getBoundingClientRect().top - scroller.scrollTop;
    return [...scroller.querySelectorAll<HTMLElement>("[data-doc-row]")].map((el) => {
        const r = el.getBoundingClientRect();
        return { key: el.dataset.docRow!, top: r.top - base, bottom: r.bottom - base };
    });
}

/** `drawn` changes when other rows are drawn for the same review (loaded, folded, unfolded). Returns the scroller's
 *  onScroll. */
export function useReviewPlace(
    scrollRef: RefObject<HTMLElement | null>,
    bodyRef: RefObject<HTMLElement | null>,
    id: { agentId: string; askId: string },
    drawn: string,
    barHeight: (scroller: HTMLElement) => number
): () => void {
    const { agentId, askId } = id;
    // the box the place was last read or put back in. A scroll event in another box is the browser's own (content that
    // got shorter clamps it, and a pane coming back from display:none lays out narrow first), not the reader's
    const box = useRef("");
    const boxOf = useCallback(
        (el: HTMLElement) => `${el.clientWidth}x${el.clientHeight}x${bodyRef.current?.offsetHeight ?? 0}`,
        [bodyRef]
    );
    const restore = useCallback(() => {
        const el = scrollRef.current;
        // a hidden scroller has no height: nothing to put back yet
        if (el == null || el.clientHeight === 0) {
            return;
        }
        const place = reviewPlace(agentId, askId);
        const top = place == null ? 0 : topForPlace(marksOf(el), place, barHeight(el));
        if (Math.abs(el.scrollTop - top) > 1) {
            el.scrollTop = top;
        }
        box.current = boxOf(el);
    }, [scrollRef, agentId, askId, barHeight, boxOf]);
    useLayoutEffect(restore, [restore, drawn]);
    // shown again (display:none drops its offset), or what is above the reader changed height
    useEffect(() => {
        const el = scrollRef.current;
        const body = bodyRef.current;
        if (el == null || body == null) {
            return;
        }
        const ro = new ResizeObserver(restore);
        ro.observe(el);
        ro.observe(body);
        return () => ro.disconnect();
    }, [scrollRef, bodyRef, restore]);
    return useCallback(() => {
        const el = scrollRef.current;
        if (el != null && el.clientHeight > 0 && box.current === boxOf(el)) {
            keepReviewPlace(agentId, askId, placeAt(marksOf(el), el.scrollTop, barHeight(el)));
        }
    }, [scrollRef, agentId, askId, barHeight, boxOf]);
}
