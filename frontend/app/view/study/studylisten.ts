// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What Listen reads aloud (studylistenstore.ts plays it): a reply's blocks turned into speech parts, and which block the
// tint lands on as the reading moves. Pure, so it is tested without a voice or a page. Only text blocks are read; code,
// tables and cards are skipped without a word.

/** The rate Study reads at: a little under normal, since the person is following the text with their eyes. */
export const STUDY_RATE = 0.9;

/** The most characters one utterance holds. Chromium can stop a long utterance early, so a longer text is split. */
export const MAX_PART = 220;

/** One utterance: the text, and the index (in the reply's blocks) of the block it belongs to. */
export interface SpeechPart {
    block: number;
    text: string;
}

const URL_RE = /https?:\/\/\S*[^\s.,;:!?)\]}>"'`]/gi;
// the punctuation around a token that is not part of a path: `(src/a.ts),` is the path src/a.ts
const LEAD_RE = /^[("'`[{<]*/;
const TRAIL_RE = /[)"'`\]}>.,;:!?]*$/;
const EXT_RE = /\.[A-Za-z][A-Za-z0-9]{0,7}$/;

/** A path is a token holding a `/` and a file extension, or two `/` or more ("and/or" is not one). Read as its last
 *  segment, since a spoken "frontend slash app slash view" says nothing. */
function pathTail(token: string): string {
    const lead = LEAD_RE.exec(token)?.[0] ?? "";
    const rest = token.slice(lead.length);
    const trail = TRAIL_RE.exec(rest)?.[0] ?? "";
    const core = rest.slice(0, rest.length - trail.length);
    const slashes = core.split("/").length - 1;
    if (slashes === 0) {
        return token;
    }
    const segments = core.split("/").filter((s) => s !== "");
    const last = segments[segments.length - 1];
    if (last == null || !(slashes >= 2 || EXT_RE.test(last))) {
        return token;
    }
    return lead + last + trail;
}

/** The text of a block as it is spoken: spaces collapsed, a URL as "link", a path as its last segment. */
export function speechText(raw: string): string {
    return raw.replace(URL_RE, "link").replace(/\S+/g, pathTail).replace(/\s+/g, " ").trim();
}

/** Splits at sentence ends: a `.`, `!` or `?` (and any closing quote or bracket after it) followed by a space. "3.5"
 *  and "e.g.x" do not end a sentence. Takes a text whose spaces are already single. */
function sentences(text: string): string[] {
    const out: string[] = [];
    let start = 0;
    for (let i = 0; i < text.length; i++) {
        if (!".!?".includes(text[i])) {
            continue;
        }
        let j = i + 1;
        while (j < text.length && ".!?".includes(text[j])) {
            j++;
        }
        while (j < text.length && `"')]}`.includes(text[j])) {
            j++;
        }
        if (j >= text.length || text[j] === " ") {
            out.push(text.slice(start, j));
            start = j + 1;
        }
        i = j - 1;
    }
    if (start < text.length) {
        out.push(text.slice(start));
    }
    return out.filter((s) => s !== "");
}

/** A sentence over the limit, cut at the last space that fits (at the limit itself when it has none). */
function cutLong(sentence: string): string[] {
    const out: string[] = [];
    let rest = sentence;
    while (rest.length > MAX_PART) {
        let at = rest.lastIndexOf(" ", MAX_PART);
        if (at <= 0) {
            at = MAX_PART;
        }
        out.push(rest.slice(0, at).trim());
        rest = rest.slice(at).trim();
    }
    if (rest !== "") {
        out.push(rest);
    }
    return out;
}

/** One block's text as parts of MAX_PART characters at most, cut at sentence ends and packed as full as they go. */
function splitText(text: string): string[] {
    if (text.length <= MAX_PART) {
        return [text];
    }
    const parts: string[] = [];
    let cur = "";
    for (const sentence of sentences(text)) {
        for (const piece of cutLong(sentence)) {
            if (cur === "") {
                cur = piece;
            } else if (cur.length + 1 + piece.length <= MAX_PART) {
                cur += " " + piece;
            } else {
                parts.push(cur);
                cur = piece;
            }
        }
    }
    if (cur !== "") {
        parts.push(cur);
    }
    return parts;
}

/** A block as the tint sees it: whether it is still in the page, and its text as drawn (an HTMLElement is one). */
export interface TintBlock {
    readonly isConnected: boolean;
    readonly innerText: string;
}

/** The block Listen tints for block `block` of a reading, and the blocks to hold for the next one. `held` is the reply's
 *  blocks as last found. Once Chat has drawn the reply over (its transcript read again, the agent moved to another
 *  transcript path) the held block is out of the page: `refind` gives the reply's blocks as drawn now (null when the
 *  reply is not drawn), taken only when they read as they did at the press (`pressed`, each block's text then), since a
 *  reply drawn another way (a fold shut, a block gone) would put the tint on another block. Nothing found tints nothing,
 *  and the next block searches again. */
export function tintTarget<B extends TintBlock>(
    held: readonly B[],
    block: number,
    pressed: readonly string[],
    refind: () => readonly B[] | null
): { held: readonly B[]; tint: B | null } {
    const el = held[block];
    if (el?.isConnected === true) {
        return { held, tint: el };
    }
    const now = refind();
    if (now == null || now.length !== pressed.length || now.some((b, i) => b.innerText !== pressed[i])) {
        return { held, tint: null };
    }
    return { held: now, tint: now[block] ?? null };
}

/** The parts Listen speaks for a reply's blocks, in order, each tagged with its block's index. */
export function speechParts(blocks: readonly { kind: string; text: string }[]): SpeechPart[] {
    const out: SpeechPart[] = [];
    blocks.forEach((b, block) => {
        if (b.kind !== "text") {
            return;
        }
        const text = speechText(b.text);
        if (text === "") {
            return;
        }
        for (const part of splitText(text)) {
            out.push({ block, text: part });
        }
    });
    return out;
}
