// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Where a quote in your bubble came from: a click on it (chatquotejump.ts) scrolls Chat to the passage and paints it. The
// quote is the `> ` lines Reply put in the box (chatquote.ts), which keep no trace of the turn they came from, so the
// source is found by its text: the nearest turn above the bubble that holds it. The quote is the selection's text, and
// the turn is markdown, so both are read loosely (letters, marks and digits only, lowercased): asterisks, list markers,
// line breaks and spacing never stop a match. A quote from the File tab names its file on the line above it
// (`path:N-M`, quoteLocation): it has a place of its own and is never looked for here.

import type { ChatItem } from "./chatmodel";

// a quote's line shorter than this, read loosely, is too common to tell one turn from another
export const MIN_PROBE = 6;

// what is kept of a text read loosely: letters (with their combining marks) and digits
const KEPT = /[\p{L}\p{M}\p{N}]/u;

/** A text read loosely: `key` its letters, marks and digits lowercased, and for each unit of `key` where its character
 *  starts and ends in the text (UTF-16 offsets), to map a match back to the text. */
export type Loose = { key: string; starts: number[]; ends: number[] };

/** Pure: `text` read loosely. */
export function loose(text: string): Loose {
    let key = "";
    const starts: number[] = [];
    const ends: number[] = [];
    let i = 0;
    for (const ch of text) {
        const end = i + ch.length;
        if (KEPT.test(ch)) {
            const low = ch.toLowerCase();
            for (let u = 0; u < low.length; u++) {
                starts.push(i);
                ends.push(end);
            }
            key += low;
        }
        i = end;
    }
    return { key, starts, ends };
}

// what a markdown link adds that its drawn text does not show: the `(url)` after `[text]`
const LINK_TARGET = /\]\([^)\s]*\)/g;

// the lines of a message that are quotes of its own: a turn that quoted a passage is not where the passage came from
const QUOTE_LINE = /^ {0,3}>/;

/** Pure: the text a turn shows that a quote can come from: what the agent said, your own words without the quotes they
 *  carry, a message another agent sent; "" for the rest (tools, cards, markers). */
export function itemQuoteText(item: ChatItem): string {
    switch (item.kind) {
        case "agent":
            return item.parts
                .map((p) => (p.kind === "prose" ? p.text : ""))
                .join("\n")
                .replace(LINK_TARGET, "]");
        case "you":
            return "text" in item
                ? item.text
                      .split("\n")
                      .filter((l) => !QUOTE_LINE.test(l))
                      .join("\n")
                : "";
        case "sent":
            return item.markdown ?? item.lines.join("\n");
        default:
            return "";
    }
}

/** Pure: what to look for, in order: the whole quote read loosely, then each of its lines, the longest first, as long as
 *  it is at least MIN_PROBE (a selection that ran over a formula or a link may not match whole, a line of it still
 *  does). Empty when the quote holds nothing that long. */
export function quoteProbes(quote: string): string[] {
    const whole = loose(quote).key;
    const lines = quote
        .split("\n")
        .map((l) => loose(l).key)
        .sort((a, b) => b.length - a.length);
    const out: string[] = [];
    for (const key of [whole, ...lines]) {
        if (key.length >= MIN_PROBE && !out.includes(key)) {
            out.push(key);
        }
    }
    return out;
}

// `path:12` or `path:12-30` alone on its line: the place a File tab quote names (chatquote.ts quoteLocation)
const LOCATION = /^\S+:\d+(-\d+)?$/;

/** Pure: whether a line is the `path:N-M` a quote from the File tab starts with. */
export function isQuoteLocation(line: string): boolean {
    return LOCATION.test(line.trim());
}

/** Pure: the turn a quote in the bubble at `from` came from: the nearest above it whose text holds the quote, or failing
 *  that one of its lines (quoteProbes, in its order); `probe` is what matched, read loosely. Null when no turn above holds
 *  any of it. */
export function findQuoteSource(
    items: readonly ChatItem[],
    from: number,
    quote: string
): { index: number; probe: string } | null {
    const probes = quoteProbes(quote);
    const keys = new Map<number, string>();
    const keyAt = (i: number) => {
        let key = keys.get(i);
        if (key == null) {
            key = loose(itemQuoteText(items[i])).key;
            keys.set(i, key);
        }
        return key;
    };
    for (const probe of probes) {
        for (let i = Math.min(from, items.length) - 1; i >= 0; i--) {
            if (keyAt(i).includes(probe)) {
                return { index: i, probe };
            }
        }
    }
    return null;
}

/** Pure: where `probe` (a loose key) falls in a text, as offsets into the text: from the start of its first character to
 *  the end of its last. Null when the text does not hold it. */
export function looseSpan(text: Loose, probe: string): { start: number; end: number } | null {
    const at = probe === "" ? -1 : text.key.indexOf(probe);
    if (at < 0) {
        return null;
    }
    return { start: text.starts[at], end: text.ends[at + probe.length - 1] };
}
