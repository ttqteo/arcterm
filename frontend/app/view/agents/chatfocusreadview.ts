// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Focus read in Chat, the DOM half (chatfocusread.ts is the pure geometry, chatfocusreadstore.ts the toggle and the
// registry). useFocusRead finds the conversation's blocks, marks each `data-fr-block`, the one on the reading line and
// the ones after it that reach into the reading band `data-fr-lit`, the one before that group and the one after it
// `data-fr-near`, and the scroller `data-focus-read` while it dims; the
// opacity is tailwindsetup.css's. Marks, not React state: the line moves on every scroll frame, and a render of the
// conversation per frame would redraw it.
//
// A block is a paragraph, a heading, a leaf list item (or a list item's own line above its nested list, the
// `data-md-li-head` markdownmessage.tsx wraps it in), a code block, a table and your bubble. Every other row or reply
// part (a step list, a card, a marker) is not text: it is marked `data-fr-skip`, dimmed, and never lit, so the line and
// J/K pass over it. Never marked, so never dimmed and never picked: a reply still being written
// (`data-chat-live`), an item that waits on you (the brainstorm row, a commit card, a handoff card), and the pending
// bubbles, the ask and the local cards, which are in `data-chat-tail`, outside the conversation. A folded reply's Show
// more goes with its last block.
//
// The same machinery reads the File tab's markdown Preview (kind "doc", mddoc.tsx): its blocks are the document's
// markdown blocks, minus the comment cards' slots and the overlay.

import { globalStore } from "@/app/store/jotaiStore";
import { useEffect, useRef, type RefObject } from "react";
import {
    anchorOf,
    bandPx,
    bandTop,
    dragBand,
    glideStep,
    latestReplyStart,
    lineOffset,
    litAt,
    litGroup,
    litIn,
    maxScroll,
    nearOf,
    scrollTopFor,
    stepFrom,
    type Band,
    type BandPart,
    type Span,
} from "./chatfocusread";
import { chatFocusReadBandAtom, registerFocusReader, saveFocusReadBand } from "./chatfocusreadstore";

type BlockKind = "text" | "you" | "code" | "table" | "card";

// the reading band's bar, Chat's and a document Preview's alike (FocusReadBand, focusreadpill.tsx, draws it): a thin
// accent bar in the gutter from the band's top to its bottom, its ends turned toward the text; useFocusRead places and
// sizes it, and a drag on an end resizes the band, on the middle moves it
export const FOCUS_BAND_TITLE = "Drag an end to resize the reading band, the middle to move it";

export interface FocusBlock {
    el: HTMLElement;
    kind: BlockKind;
    /** drawn with the block, lit and dimmed with it (a folded reply's Show more) */
    extra: HTMLElement[];
}

// never a block, never walked into: the pinned prompt, Show earlier, the selection's ↩, the selection paint, a copy
// button, and in a markdown Preview a comment card's slot and the overlay of marks and buttons
const SKIP =
    "[data-pinned-prompt],[data-chat-earlier],[data-chat-quote-bar],[data-chat-quote-button]," +
    "[data-md-selection-layer],[data-chat-copy],[data-md-slot],[data-md-overlay]";
// what waits on you, never dimmed
const WAITS = "[data-chat-brainstorm-row],[data-chat-ccard],[data-chat-hcard-title]";
const LIVE = "[data-chat-live]";
// where a change moves no block, so it collects nothing: the tail, a reply still being written, a document's overlay
const STILL = `[data-chat-tail],${LIVE},[data-md-overlay]`;
// markdown's own blocks, which a wrapper holding one of them is walked into for
const MD_BLOCKS = "p,h1,h2,h3,h4,h5,h6,li,ul,ol,blockquote,[data-md-block],[data-md-li-head]";
const TEXT_TAGS = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6"]);

const BLOCK_ATTR = "data-fr-block";
const LIT_ATTR = "data-fr-lit";
const NEAR_ATTR = "data-fr-near";
const SKIP_ATTR = "data-fr-skip";
const ON_ATTR = "data-focus-read";
// the reader's id on its scroller, for the keys to find the one that holds the focus (focusedDocReader)
const READER_ATTR = "data-fr-reader";

/** Where focus read runs: an agent's Chat conversation, or the File tab's markdown Preview (mddoc.tsx), whose blocks are
 *  the document's own (the same markdown blocks a reply's are). */
export type FocusReadKind = "chat" | "doc";

// the element whose blocks focus read walks, inside the scroller
const ROOT_OF: Record<FocusReadKind, string> = {
    chat: "[data-chat-conversation]",
    doc: "[data-md-doc-body]",
};

function shown(el: Element): el is HTMLElement {
    return el instanceof HTMLElement && el.getClientRects().length > 0;
}

function holdsAny(el: Element, sel: string): boolean {
    return el.matches(sel) || el.querySelector(sel) != null;
}

// the markdown blocks inside a reply part, in order
function proseBlocks(el: Element, out: FocusBlock[]): void {
    for (const child of Array.from(el.children)) {
        if (!shown(child) || child.matches(SKIP)) {
            continue;
        }
        if (child.matches("[data-chat-fold]")) {
            out[out.length - 1]?.extra.push(child);
            continue;
        }
        if (child.matches("[data-md-block]")) {
            const kind =
                child.querySelector("[data-code-line]") != null
                    ? "code"
                    : child.querySelector("table")
                      ? "table"
                      : "card";
            out.push({ el: child, kind, extra: [] });
        } else if (TEXT_TAGS.has(child.tagName) || child.matches("[data-md-li-head]")) {
            out.push({ el: child, kind: "text", extra: [] });
        } else if (child.tagName === "LI" && child.querySelector("li") == null) {
            out.push({ el: child, kind: "text", extra: [] });
        } else if (child.querySelector(MD_BLOCKS) != null) {
            // a list, a quote, a list item holding a list, a wrapper (the markdown root, a council's panel)
            proseBlocks(child, out);
        } else if ((child.textContent ?? "").trim() !== "") {
            out.push({ el: child, kind: "text", extra: [] });
        }
    }
}

/** One chat item's blocks, in document order: a reply's prose blocks and its other parts (cards), or, for your message
 *  and any other row, the row as one block. Nothing for an item that is not drawn, one still being written or one that
 *  waits on you. Focus read walks the conversation with it (collectBlocks); study's Listen reads one reply with it. */
export function replyBlocks(item: Element): FocusBlock[] {
    const out: FocusBlock[] = [];
    if (!shown(item) || item.matches(SKIP)) {
        return out;
    }
    const reply = item.querySelector(":scope > [data-chat-agent]");
    if (reply != null) {
        for (const part of Array.from(reply.children)) {
            if (!shown(part) || holdsAny(part, LIVE) || holdsAny(part, WAITS)) {
                continue;
            }
            const prose = part.querySelector("[data-chat-prose]");
            if (prose != null) {
                proseBlocks(prose, out);
            } else {
                out.push({ el: part, kind: "card", extra: [] });
            }
        }
        return out;
    }
    if (holdsAny(item, LIVE) || holdsAny(item, WAITS)) {
        return out;
    }
    const you = item.querySelector("[data-chat-you][data-user-prompt]");
    out.push({ el: item, kind: you != null ? "you" : "card", extra: [] });
    return out;
}

/** The conversation's blocks, in document order. */
export function collectBlocks(root: Element): FocusBlock[] {
    const out: FocusBlock[] = [];
    for (const row of Array.from(root.children)) {
        out.push(...replyBlocks(row));
    }
    return out;
}

/** A markdown Preview's blocks, in document order: its paragraphs, headings, leaf list items, code blocks and tables,
 *  as in a reply (proseBlocks); a markdown block that is neither code nor a table (a diagram) is a card, dimmed and
 *  passed over. */
export function collectDocBlocks(root: Element): FocusBlock[] {
    const out: FocusBlock[] = [];
    proseBlocks(root, out);
    return out;
}

function spanOf(el: HTMLElement, scroller: HTMLElement, top: number): Span {
    const r = el.getBoundingClientRect();
    return { top: r.top - top + scroller.scrollTop, bottom: r.bottom - top + scroller.scrollTop };
}

function reducedMotion(): boolean {
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// at most one collect per this many ms: a reply streaming in mutates the conversation every frame
const COLLECT_MS = 120;
// when there is no scrollend, a scroll counts as stopped after this much quiet
const IDLE_MS = 140;
// a programmatic scroll that never reports its end lets go after this
const PROGRAMMATIC_MS = 1200;
// after a glide lands, its last scroll event and scrollend still count as ours for this long
const GLIDE_SETTLE_MS = 150;

/** Focus read over one Chat scroller: `on` is the toggle, and it dims for as long as it is on, at the bottom of a
 *  working agent's Chat too (a reply still being written is never dimmed). The reading band (chatFocusReadBandAtom)
 *  lights the block on its top edge, the line, and every block after it that reaches into it; J/K slide the group one
 *  block. `tickRef` is the band's bar in the gutter. `following`: you sit at the bottom of a working agent's Chat; `working`: the agent's turn is under
 *  way. A turn that ends while you follow it lights the reply it wrote, from its start, so focus read picks the new
 *  reply up. */
export function useFocusRead(
    agentId: string,
    scrollRef: RefObject<HTMLDivElement | null>,
    tickRef: RefObject<HTMLDivElement | null>,
    on: boolean,
    following: boolean,
    working: boolean = false,
    kind: FocusReadKind = "chat"
): void {
    const rootSelector = ROOT_OF[kind];
    // the last following / working pair, to tell a turn that ended while you followed it from a scroll away from the bottom
    const prevRef = useRef({ following, working });
    // the running machinery's way to light the reply a turn just ended with
    const applyLatest = useRef<() => void>(() => {});

    useEffect(() => {
        const scroller = scrollRef.current;
        if (!on || scroller == null) {
            return;
        }
        // the text blocks the line lights and J/K step through, and the rows that are not text, dimmed and passed over
        let blocks: FocusBlock[] = [];
        let skipped: FocusBlock[] = [];
        let spans: Span[] = [];
        // the lit group: its first block and how many; `anchor` is where the band's top sits in content px, the line
        // while the reader scrolls, the lit block's place on the line after a step (below the line at the end)
        let lit = -1;
        let litCount = 0;
        let anchor = 0;
        let programmatic = false;
        let programmaticTimer: ReturnType<typeof setTimeout> | undefined;
        let idleTimer: ReturnType<typeof setTimeout> | undefined;
        let frame = 0;
        let collectTimer: ReturnType<typeof setTimeout> | undefined;
        let lastCollect = 0;
        // the conversation root the size observer watches: it is a new element when the transcript reloads
        let watched: Element | null = null;
        let watchConv: (conv: Element | null) => void = () => {};

        const marked = (b: FocusBlock) => [b.el, ...b.extra];
        // the lit group's marks (`lit` is its first block) and its neighbours', put on or taken off
        const paint = (put: boolean) => {
            const marks: [number, string][] = [
                ...litGroup(lit, blocks.length, litCount).map((i): [number, string] => [i, LIT_ATTR]),
                ...nearOf(lit, blocks.length, litCount).map((i): [number, string] => [i, NEAR_ATTR]),
            ];
            for (const [i, attr] of marks) {
                const b = blocks[i];
                if (b == null) {
                    continue;
                }
                for (const el of marked(b)) {
                    if (put) {
                        el.setAttribute(attr, "");
                    } else {
                        el.removeAttribute(attr);
                    }
                }
            }
        };
        const band = () => globalStore.get(chatFocusReadBandAtom);
        const line = () => lineOffset(scroller.clientHeight, band().top);
        const bandHeight = () => bandPx(scroller.clientHeight, band().height);
        // lights the group the band holds from `anchor`
        const relight = () => {
            const g = litIn(spans, anchor, anchor + bandHeight());
            paint(false);
            lit = g.first;
            litCount = g.count;
            paint(true);
            placeTick();
        };
        let dragging = false;
        const pickFromLine = () => {
            anchor = scroller.scrollTop + line();
            relight();
        };

        const placeTick = () => {
            const tick = tickRef.current;
            if (tick == null) {
                return;
            }
            const conv = scroller.querySelector(rootSelector);
            if (conv == null || blocks.length === 0) {
                tick.style.display = "none";
                return;
            }
            const base = scroller.getBoundingClientRect();
            tick.style.display = "block";
            const top = bandTop(anchor, scroller.scrollTop, scroller.clientHeight);
            tick.style.top = `${top}px`;
            tick.style.height = `${Math.max(0, Math.min(bandHeight(), scroller.clientHeight - top))}px`;
            tick.style.left = `${Math.max(2, conv.getBoundingClientRect().left - base.left - 14)}px`;
        };
        // the blocks and where they are; the lit one stays lit while it is still drawn, else the line picks again
        const collect = () => {
            lastCollect = Date.now();
            const conv = scroller.querySelector(rootSelector);
            watchConv(conv);
            const all = conv != null ? (kind === "chat" ? collectBlocks(conv) : collectDocBlocks(conv)) : [];
            const next = all.filter((b) => b.kind !== "card");
            const nextSkipped = all.filter((b) => b.kind === "card");
            const keep = new Set(next.flatMap(marked));
            const keepSkipped = new Set(nextSkipped.flatMap(marked));
            const litEl = lit >= 0 ? blocks[lit]?.el : undefined;
            // the band keeps its place on the lit block, which content above it may have moved
            const anchorOff = lit >= 0 && spans[lit] != null ? anchor - spans[lit].top : 0;
            paint(false);
            for (const el of blocks.flatMap(marked)) {
                if (!keep.has(el)) {
                    el.removeAttribute(BLOCK_ATTR);
                }
            }
            for (const el of skipped.flatMap(marked)) {
                if (!keepSkipped.has(el)) {
                    el.removeAttribute(SKIP_ATTR);
                }
            }
            blocks = next;
            skipped = nextSkipped;
            for (const el of keep) {
                el.setAttribute(BLOCK_ATTR, "");
            }
            for (const el of keepSkipped) {
                el.setAttribute(SKIP_ATTR, "");
            }
            const top = scroller.getBoundingClientRect().top;
            spans = blocks.map((b) => spanOf(b.el, scroller, top));
            const again = litEl != null ? blocks.findIndex((b) => b.el === litEl) : -1;
            lit = -1;
            litCount = 0;
            if (again >= 0) {
                anchor = spans[again].top + anchorOff;
                relight();
            } else {
                pickFromLine();
            }
        };
        const scheduleCollect = () => {
            if (collectTimer != null) {
                return;
            }
            const wait = Math.max(0, COLLECT_MS - (Date.now() - lastCollect));
            collectTimer = setTimeout(() => {
                collectTimer = undefined;
                collect();
            }, wait);
        };

        // our own scrolls glide (glideStep) instead of the browser's smooth scroll, which restarts from rest at every
        // call: a J pressed while one glides moves its target and the scroll carries on at speed
        let glideFrame = 0;
        let glidePos = 0;
        let glideTarget = 0;
        let glideLast = -1;
        const stopGlide = () => {
            cancelAnimationFrame(glideFrame);
            glideFrame = 0;
        };
        const glide = (now: number) => {
            // the first frame moves at once, as if a frame had passed since the key
            const dt = glideLast < 0 ? 16 : Math.min(now - glideLast, 64);
            glideLast = now;
            // something else moved the scroller meanwhile (content above grew, the tail pinned): go on from there
            if (Math.abs(scroller.scrollTop - glidePos) > 2) {
                glidePos = scroller.scrollTop;
            }
            glidePos = glideStep(glidePos, glideTarget, dt);
            scroller.scrollTop = glidePos;
            glideFrame = glidePos === glideTarget ? 0 : requestAnimationFrame(glide);
            if (glideFrame === 0) {
                // the last frame's own scroll event still reads as ours; the reader's next scroll does not
                clearTimeout(programmaticTimer);
                programmaticTimer = setTimeout(() => (programmatic = false), GLIDE_SETTLE_MS);
            }
        };
        const scrollTo = (top: number) => {
            if (glideFrame === 0 && Math.abs(top - scroller.scrollTop) <= 1) {
                return;
            }
            programmatic = true;
            clearTimeout(programmaticTimer);
            programmaticTimer = setTimeout(() => (programmatic = false), PROGRAMMATIC_MS);
            if (reducedMotion()) {
                stopGlide();
                scroller.scrollTop = top;
                return;
            }
            glideTarget = top;
            if (glideFrame === 0) {
                glidePos = scroller.scrollTop;
                glideLast = -1;
                glideFrame = requestAnimationFrame(glide);
            }
        };
        // a scroll stopped: one of ours ends there; one of the reader's stays where they left it, lighting the block on
        // the line (no settle since 2026-12-16: the reader's call, a snap after a free scroll fought the wheel)
        const stopped = () => {
            // each frame of a glide sets scrollTop, and the browser may call that a scroll that ended
            if (glideFrame !== 0) {
                return;
            }
            if (programmatic) {
                programmatic = false;
                clearTimeout(programmaticTimer);
                return;
            }
            pickFromLine();
        };
        const hasScrollEnd = "onscrollend" in scroller;
        const onScroll = () => {
            if (!hasScrollEnd) {
                clearTimeout(idleTimer);
                idleTimer = setTimeout(stopped, IDLE_MS);
            }
            cancelAnimationFrame(frame);
            // one of ours keeps the lit block: only the tick follows it
            frame = requestAnimationFrame(programmatic ? placeTick : pickFromLine);
        };
        // the reader taking the wheel or the bar mid-way through one of ours: theirs from here
        const onIntent = () => {
            stopGlide();
            programmatic = false;
        };
        // the wheel scrolls freely (2026-12-16, the reader's call: a notch that stepped one block locked the reading
        // zone); the lit group is whatever crosses the line as it goes, and J / K still step a block at a time
        scroller.addEventListener("scroll", onScroll, { passive: true });
        if (hasScrollEnd) {
            scroller.addEventListener("scrollend", stopped);
        }
        scroller.addEventListener("wheel", onIntent, { passive: true });
        scroller.addEventListener("touchstart", onIntent, { passive: true });
        scroller.addEventListener("pointerdown", onIntent);

        // drag the band's bar: an end resizes the band, the middle moves it (dragBand); the blocks it holds light as it
        // goes (the band atom's subscription below), the conversation stays put; where it lets go is remembered for every
        // agent and document
        const tickEl = tickRef.current;
        let dragPart: BandPart = "move";
        let dragFromY = 0;
        let dragFrom: Band = band();
        const dragTo = (e: PointerEvent) => {
            const h = scroller.clientHeight;
            globalStore.set(
                chatFocusReadBandAtom,
                dragBand(dragPart, dragFrom, h > 0 ? (e.clientY - dragFromY) / h : 0)
            );
        };
        const onTickDown = (e: PointerEvent) => {
            if (e.button !== 0 || tickEl == null) {
                return;
            }
            e.preventDefault();
            stopGlide();
            programmatic = false;
            dragging = true;
            const edge =
                e.target instanceof Element ? e.target.closest("[data-fr-edge]")?.getAttribute("data-fr-edge") : null;
            dragPart = edge === "top" || edge === "bottom" ? edge : "move";
            dragFromY = e.clientY;
            dragFrom = band();
            tickEl.setPointerCapture(e.pointerId);
            tickEl.setAttribute("data-dragging", dragPart);
        };
        const onTickMove = (e: PointerEvent) => {
            if (dragging) {
                dragTo(e);
            }
        };
        const onTickUp = (e: PointerEvent) => {
            if (!dragging || tickEl == null) {
                return;
            }
            dragging = false;
            if (tickEl.hasPointerCapture(e.pointerId)) {
                tickEl.releasePointerCapture(e.pointerId);
            }
            tickEl.removeAttribute("data-dragging");
            saveFocusReadBand();
            placeTick();
        };
        // the band changed (a drag here, or in another pane): the band lights again from the line
        const unsubBand = globalStore.sub(chatFocusReadBandAtom, pickFromLine);
        tickEl?.addEventListener("pointerdown", onTickDown);
        tickEl?.addEventListener("pointermove", onTickMove);
        tickEl?.addEventListener("pointerup", onTickUp);
        tickEl?.addEventListener("pointercancel", onTickUp);
        // a change inside the tail or a reply still being written moves no block: only what changes elsewhere collects
        const mo = new MutationObserver((records) => {
            // nor the document's overlay (the hover's +, the comment marks), redrawn as the pointer moves
            if (records.some((r) => (r.target as Element).closest?.(STILL) == null)) {
                scheduleCollect();
            }
        });
        mo.observe(scroller, { childList: true, subtree: true });
        // the scroller's size moves the line; the conversation's size (a picture loading, a fold) moves the blocks
        const ro = new ResizeObserver(scheduleCollect);
        watchConv = (conv) => {
            if (conv === watched) {
                return;
            }
            watched = conv;
            ro.disconnect();
            ro.observe(scroller);
            if (conv != null) {
                ro.observe(conv);
            }
        };
        collect();
        scroller.setAttribute(ON_ATTR, "");

        // puts block n on the line and lights the band from it; at the end of the conversation the scroll stops short and
        // the band rides the block below the line
        const lightAt = (n: number) => {
            anchor = anchorOf(spans[n]);
            relight();
            scrollTo(scrollTopFor(spans[n], line(), maxScroll(scroller.scrollHeight, scroller.clientHeight)));
        };

        applyLatest.current = () => {
            collect();
            const n = latestReplyStart(blocks.map((b) => b.kind));
            if (n < 0) {
                return;
            }
            lightAt(n);
        };

        // false when there is no block that way
        const step = (dir: 1 | -1): boolean => {
            const from = lit >= 0 ? lit : litAt(spans, scroller.scrollTop + line());
            const n = stepFrom(from, dir, blocks.length);
            if (n == null) {
                return false;
            }
            lightAt(n);
            return true;
        };
        const unregister = registerFocusReader(agentId, { step });
        scroller.setAttribute(READER_ATTR, agentId);

        return () => {
            unregister();
            unsubBand();
            applyLatest.current = () => {};
            scroller.removeEventListener("scroll", onScroll);
            scroller.removeEventListener("scrollend", stopped);
            scroller.removeEventListener("wheel", onIntent);
            scroller.removeEventListener("touchstart", onIntent);
            scroller.removeEventListener("pointerdown", onIntent);
            tickEl?.removeEventListener("pointerdown", onTickDown);
            tickEl?.removeEventListener("pointermove", onTickMove);
            tickEl?.removeEventListener("pointerup", onTickUp);
            tickEl?.removeEventListener("pointercancel", onTickUp);
            mo.disconnect();
            ro.disconnect();
            cancelAnimationFrame(frame);
            stopGlide();
            clearTimeout(collectTimer);
            clearTimeout(idleTimer);
            clearTimeout(programmaticTimer);
            for (const el of blocks.flatMap(marked)) {
                el.removeAttribute(BLOCK_ATTR);
                el.removeAttribute(LIT_ATTR);
                el.removeAttribute(NEAR_ATTR);
            }
            for (const el of skipped.flatMap(marked)) {
                el.removeAttribute(SKIP_ATTR);
            }
            scroller.removeAttribute(ON_ATTR);
            scroller.removeAttribute(READER_ATTR);
            if (tickRef.current != null) {
                tickRef.current.style.display = "none";
            }
        };
    }, [on, agentId, kind]);

    useEffect(() => {
        const prev = prevRef.current;
        prevRef.current = { following, working };
        if (prev.working && !working && prev.following) {
            applyLatest.current();
        }
    }, [following, working]);
}
