// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What a web call brought back, as its opened row in Chat shows it (chatstepsview.tsx): a WebSearch's links and the answer
// the search wrote about them, a WebFetch's answer about the page. Read from the tool result's text, which Claude Code
// writes as `Web search results for query: "…"`, then one `Links: [{"title","url"}…]` line per search it ran, then the
// answer, then a REMINDER line to the model; a fetch's text is its answer alone. Pure.

export interface WebLink {
    title: string;
    url: string;
}

export interface WebResult {
    links: WebLink[];
    text: string;
}

const QUERY_LINE = /^Web search results for query:/;
const LINKS_LINE = /^Links:\s*(\[.*\])\s*$/;
// Claude Code's note to the model to cite the links: not part of what the search found
const REMINDER_LINE = /^REMINDER:/;

/** Pure: a link's host, without its `www.`: "arxiv.org". The url itself when it does not parse. */
export function linkHost(url: string): string {
    try {
        return new URL(url).hostname.replace(/^www\./, "");
    } catch {
        return url;
    }
}

function linksOf(json: string): WebLink[] {
    let raw: unknown;
    try {
        raw = JSON.parse(json);
    } catch {
        return [];
    }
    if (!Array.isArray(raw)) {
        return [];
    }
    return raw.flatMap((l: any) =>
        typeof l?.url === "string" && l.url.trim() !== ""
            ? [{ url: l.url, title: typeof l.title === "string" && l.title.trim() !== "" ? l.title : linkHost(l.url) }]
            : []
    );
}

/** Pure: a WebSearch result's links, once each in the order found, and its answer, from the result's text. */
export function parseWebSearch(body: string): WebResult {
    const links: WebLink[] = [];
    const rest: string[] = [];
    for (const line of body.split("\n")) {
        const m = LINKS_LINE.exec(line.trim());
        if (m != null) {
            for (const l of linksOf(m[1])) {
                if (!links.some((k) => k.url === l.url)) {
                    links.push(l);
                }
            }
            continue;
        }
        if (QUERY_LINE.test(line) || REMINDER_LINE.test(line)) {
            continue;
        }
        rest.push(line);
    }
    return { links, text: tidy(rest.join("\n")) };
}

/** Pure: a WebFetch result: the answer about the page, no links. */
export function parseWebFetch(body: string): WebResult {
    return { links: [], text: tidy(body) };
}

// the blank lines the dropped lines leave, at most one between paragraphs
function tidy(text: string): string {
    return text.replace(/\n{3,}/g, "\n\n").trim();
}
