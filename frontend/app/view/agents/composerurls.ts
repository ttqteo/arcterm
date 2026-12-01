// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The web links in a message being written (chateditorurls.tsx paints them in the box). Pure: no DOM, no Lexical.

export interface UrlSpan {
    start: number;
    end: number; // exclusive
    url: string;
}

// an http(s) address runs to the first space or character a URL never holds bare
const URL_RE = /\bhttps?:\/\/[^\s<>"'`]+/gi;
// what ends a sentence or a clause after a link is not part of it ("see https://a.b/c." or "(https://a.b/c)")
const TRAILING_RE = /[.,;:!?…]$/;
const CLOSERS: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

function count(s: string, ch: string): number {
    let n = 0;
    for (const c of s) {
        if (c === ch) {
            n++;
        }
    }
    return n;
}

// the link without what follows it in the prose: trailing punctuation, and a closing bracket the link did not open
// (https://en.wikipedia.org/wiki/Go_(game) keeps its own)
function trimUrl(raw: string): string {
    let url = raw;
    for (;;) {
        if (TRAILING_RE.test(url)) {
            url = url.slice(0, -1);
            continue;
        }
        const last = url[url.length - 1];
        const open = CLOSERS[last];
        if (open != null && count(url, last) > count(url, open)) {
            url = url.slice(0, -1);
            continue;
        }
        return url;
    }
}

/** Pure: the http(s) links in `text`, in order, each without the punctuation or closing bracket that follows it in the
 *  prose. A scheme with nothing after it is no link. */
export function findUrls(text: string): UrlSpan[] {
    const out: UrlSpan[] = [];
    for (const m of text.matchAll(URL_RE)) {
        const url = trimUrl(m[0]);
        if (/^https?:\/\/$/i.test(url)) {
            continue;
        }
        out.push({ start: m.index, end: m.index + url.length, url });
    }
    return out;
}
