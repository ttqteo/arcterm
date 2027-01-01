// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A click on a quote in your bubble goes to the passage it came from (chatquotesource.ts finds the turn): Chat scrolls
// it to the middle of the view and paints it through the CSS Custom Highlight API, as the find bars do
// (sessionfindbar.tsx), so the reply's markup is never rewrapped; the paint fades in two steps and goes. A quote whose
// source is gone says so under itself for a moment. A quote from the File tab (its `path:N-M` line above it) is no
// link. These are the DOM halves; ChatConversation wires them.

import { isQuoteLocation, loose, looseSpan, quoteProbes } from "./chatquotesource";
import { PROMPT_JUMP_EVENT } from "./pinnedprompt";

const HIGHLIGHT = "chat-quote-source";
const HIGHLIGHT_FADING = "chat-quote-source-fading";
// how long the passage stays painted, then how long its lighter paint stays before it goes (ms)
export const QUOTE_PAINT_MS = 1600;
export const QUOTE_FADE_MS = 700;
// the scroller is at rest once no scroll came for this long (ms); the paint's time starts then, or after SCROLL_WAIT_MS
// whatever the scroll does (WebKit has no scrollend)
const SCROLL_REST_MS = 150;
const SCROLL_WAIT_MS = 2000;
// farther than this many screens, the scroll jumps most of the way before it glides
const FAR_SCREENS = 2;
// how long "not found" stays under a quote whose source is gone (ms)
export const QUOTE_MISSING_MS = 2000;
export const QUOTE_MISSING_TEXT = "Not found above";

// the timer that takes a quote's "not found" off: a second click starts it again
const missingTimers = new WeakMap<HTMLElement, number>();

// what a reader never reads in a turn: buttons, a code block's line numbers and head, KaTeX's hidden MathML copy
const SKIP = "button,.select-none,.katex-mathml";

const highlights = () => (typeof CSS !== "undefined" ? CSS.highlights : undefined);

/** The quote a click or hover in Chat landed on: a blockquote in your bubble, not one from the File tab, nor a press on a
 *  link or button inside it. Marks it `data-quote-source` ("jump" or "still") as it reads it, so the hand shows only on a
 *  quote that goes somewhere (tailwindsetup.css); "still" is one from the File tab or too short to find. */
export function quoteAt(target: EventTarget | null): HTMLElement | null {
    if (!(target instanceof Element) || target.closest("a,button") != null) {
        return null;
    }
    // the outermost quote: one quoted inside another came with it
    let quote = target.closest<HTMLElement>("[data-chat-you] blockquote");
    for (let up = quote?.parentElement?.closest<HTMLElement>("blockquote"); up != null; ) {
        quote = up;
        up = up.parentElement?.closest<HTMLElement>("blockquote");
    }
    if (quote == null) {
        return null;
    }
    if (quote.dataset.quoteSource == null) {
        const before = quote.previousElementSibling;
        const file = before?.tagName === "P" && isQuoteLocation(before.textContent ?? "");
        // a quote too short to tell one turn from another goes nowhere either
        quote.dataset.quoteSource = file || quoteProbes(quote.innerText).length === 0 ? "still" : "jump";
    }
    return quote.dataset.quoteSource === "jump" ? quote : null;
}

/** The passage `probe` (a loose key) in the text drawn under `el`, as a DOM range; null when it is not drawn (a fold
 *  hides it). */
export function rangeOfProbe(el: HTMLElement, probe: string): Range | null {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, (n) => {
        const skipped = n.parentElement?.closest(SKIP);
        return skipped != null && el.contains(skipped) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
    });
    const nodes: Text[] = [];
    const starts: number[] = [];
    let text = "";
    for (let n = walker.nextNode(); n != null; n = walker.nextNode()) {
        nodes.push(n as Text);
        starts.push(text.length);
        text += (n as Text).data;
    }
    const span = looseSpan(loose(text), probe);
    if (span == null) {
        return null;
    }
    const nodeAt = (offset: number) => {
        let i = 0;
        while (i + 1 < starts.length && starts[i + 1] <= offset) {
            i++;
        }
        return i;
    };
    const a = nodeAt(span.start);
    const b = nodeAt(span.end - 1);
    const range = document.createRange();
    range.setStart(nodes[a], span.start - starts[a]);
    range.setEnd(nodes[b], span.end - starts[b]);
    return range;
}

/** The first block of text drawn under `el` (a message's first paragraph, heading or list item), as a DOM range; null
 *  when it draws none. */
export function firstBlockRange(el: HTMLElement): Range | null {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, (n) =>
        (n as Text).data.trim() === "" || n.parentElement?.closest(SKIP) != null
            ? NodeFilter.FILTER_REJECT
            : NodeFilter.FILTER_ACCEPT
    );
    const first = walker.nextNode();
    if (first == null) {
        return null;
    }
    const block = first.parentElement?.closest("p,li,h1,h2,h3,h4,h5,h6,blockquote,td,th,pre");
    const range = document.createRange();
    range.selectNodeContents(block != null && el.contains(block) ? block : first);
    return range;
}

/** Opens what folds a turn's text away (a long reply's Show more, a long message's): true when it pressed one, and the
 *  passage is looked for again once the turn has grown. */
export function openFold(el: HTMLElement): boolean {
    const fold =
        el.querySelector<HTMLButtonElement>('button[data-chat-fold="folded"]') ??
        [...el.querySelectorAll<HTMLButtonElement>('button[aria-expanded="false"]')].find(
            (b) => b.textContent?.trim() === "Show more"
        );
    if (fold == null) {
        return false;
    }
    fold.click();
    return true;
}

/** Scrolls `range` to the middle of Chat's scroller, letting go of the tail first so the view does not snap back to the
 *  end. Placed in the screen's px turned into the scroller's: the page may run zoomed (pinnedpromptbar.tsx scrollToItem). */
export function centreRange(root: HTMLElement, scroller: HTMLElement, range: Range, smooth: boolean) {
    const box = range.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    const zoom = scroller.offsetHeight > 0 && view.height > 0 ? view.height / scroller.offsetHeight : 1;
    root.dispatchEvent(new Event(PROMPT_JUMP_EVENT, { bubbles: true }));
    const drawn = box.top - view.top - Math.max(0, (view.height - box.height) / 2);
    glideTo(scroller, scroller.scrollTop + drawn / zoom, smooth);
}

/** Scrolls Chat's scroller to `to` (its own px). */
export function glideTo(scroller: HTMLElement, to: number, smooth: boolean) {
    const top = Math.max(0, Math.round(to));
    // a passage far away is reached by a jump to a screen short of it and a glide over that screen: a smooth scroll the
    // whole way takes over a second, and shows nothing but rows flying past
    const far = FAR_SCREENS * scroller.clientHeight;
    if (smooth && Math.abs(top - scroller.scrollTop) > far) {
        scroller.scrollTop = top + (top > scroller.scrollTop ? -1 : 1) * scroller.clientHeight;
    }
    scroller.scrollTo({ top, behavior: smooth ? "smooth" : "auto" });
}

/** Scrolls a turn's top into view, for a passage found in its text but not in what it draws (a formula). */
export function scrollToTurn(root: HTMLElement, el: HTMLElement, smooth: boolean) {
    root.dispatchEvent(new Event(PROMPT_JUMP_EVENT, { bubbles: true }));
    el.scrollIntoView({ block: "start", behavior: smooth ? "smooth" : "auto" });
}

let paintTimers: number[] = [];

let stopWatch: (() => void) | null = null;

/** Paints `range` at once, and once `scroller` has come to rest (no scroll for SCROLL_REST_MS, at most SCROLL_WAIT_MS),
 *  keeps it for QUOTE_PAINT_MS, then lighter for QUOTE_FADE_MS, then clears it: the time counts from when the reader is
 *  there, not from the click. A newer paint replaces it. */
export function paintQuoteSource(range: Range, scroller: HTMLElement) {
    const registry = highlights();
    if (registry == null) {
        return;
    }
    clearQuoteSource();
    registry.set(HIGHLIGHT, new Highlight(range));
    let rest = 0;
    const fade = () => {
        stopWatch?.();
        paintTimers = [
            window.setTimeout(() => {
                registry.delete(HIGHLIGHT);
                registry.set(HIGHLIGHT_FADING, new Highlight(range));
            }, QUOTE_PAINT_MS),
            window.setTimeout(() => registry.delete(HIGHLIGHT_FADING), QUOTE_PAINT_MS + QUOTE_FADE_MS),
        ];
    };
    const onScroll = () => {
        window.clearTimeout(rest);
        rest = window.setTimeout(fade, SCROLL_REST_MS);
    };
    const cap = window.setTimeout(fade, SCROLL_WAIT_MS);
    scroller.addEventListener("scroll", onScroll, { passive: true });
    stopWatch = () => {
        scroller.removeEventListener("scroll", onScroll);
        window.clearTimeout(rest);
        window.clearTimeout(cap);
        stopWatch = null;
    };
    onScroll();
}

/** Takes the paint off now (Chat unmounting, a newer paint). */
export function clearQuoteSource() {
    stopWatch?.();
    for (const t of paintTimers) {
        window.clearTimeout(t);
    }
    paintTimers = [];
    highlights()?.delete(HIGHLIGHT);
    highlights()?.delete(HIGHLIGHT_FADING);
}

/** Says under `quote` for QUOTE_MISSING_MS that its source is not in the conversation above it. */
export function flagMissing(quote: HTMLElement) {
    window.clearTimeout(missingTimers.get(quote));
    // off and on again, so the note's fade (tailwindsetup.css) starts over on a second click
    delete quote.dataset.quoteSourceMissing;
    void quote.offsetWidth;
    quote.dataset.quoteSourceMissing = QUOTE_MISSING_TEXT;
    missingTimers.set(
        quote,
        window.setTimeout(() => delete quote.dataset.quoteSourceMissing, QUOTE_MISSING_MS)
    );
}
