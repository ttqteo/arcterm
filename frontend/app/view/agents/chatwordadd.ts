// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Add to words from Chat's selection (chatquotemenu.tsx; spec 2026-12-10-study-five-features-design.md, decision 2): the
// pure part. A word is saved with the sentence it came from, so its meaning is filled for that use of the word. The
// sentence is the one around the selection in the text of the block it sits in, not the whole message.

/** The longest sentence sent along with a word. A longer one (a pasted log line, a sentence that never ends) is cut to a
 *  window around the selection. */
export const MAX_SENTENCE = 300;

// how much of the sentence is kept on each side of the selection when it is cut
const CONTEXT = 120;

const STOPS = new Set([".", "!", "?", "…"]);
// what may close a sentence after its stop: a quote or a bracket
const CLOSERS = new Set(['"', "'", "”", "’", ")", "]", "»"]);
// a word whose full stop does not end the sentence ("etc." and "ms." often do, so they are not here)
const ABBREVIATIONS = new Set(["e.g", "i.e", "vs", "mr", "mrs", "dr", "cf", "fig", "approx"]);

const isSpace = (ch: string | undefined) => ch != null && /\s/.test(ch);

// The index just past the sentence stop at `i` and the quotes and brackets that close it, or -1 when `text[i]` is not a
// stop that ends a sentence: a decimal point or a file name (no space after it), the first of a run of stops, or the
// full stop of an abbreviation.
function stopEnd(text: string, i: number): number {
    const ch = text[i];
    if (!STOPS.has(ch) || STOPS.has(text[i + 1] ?? "")) {
        return -1;
    }
    let j = i + 1;
    while (j < text.length && CLOSERS.has(text[j])) {
        j++;
    }
    if (j < text.length && !isSpace(text[j])) {
        return -1;
    }
    if (ch === ".") {
        let k = i;
        while (k > 0 && /[\p{L}.]/u.test(text[k - 1])) {
            k--;
        }
        if (ABBREVIATIONS.has(text.slice(k, i).toLowerCase())) {
            return -1;
        }
    }
    return j;
}

/** The sentence of `text` around the selection `[from, to)`: from the stop before it (or the start of the line) to the
 *  stop after it (or the end of the line), with every run of white space one space. A selection that runs across stops
 *  gives every sentence it touches. A sentence longer than MAX_SENTENCE is cut to a window around the selection, at word
 *  edges, with … on each cut side. "" for an empty text or a selection outside it. */
export function sentenceAround(text: string, from: number, to: number): string {
    const start = Math.max(0, Math.min(from, to));
    const end = Math.min(text.length, Math.max(from, to));
    if (start >= text.length) {
        return "";
    }
    // the sentence starts after the last stop (or line break) before the selection
    let s = 0;
    for (let i = start - 1; i >= 0; i--) {
        if (text[i] === "\n") {
            s = i + 1;
            break;
        }
        let j = stopEnd(text, i);
        if (j >= 0) {
            while (isSpace(text[j]) && text[j] !== "\n") {
                j++;
            }
            s = Math.min(j, start);
            break;
        }
    }
    // and ends at the first stop (or line break) from the selection's last character on
    let e = text.length;
    for (let i = Math.max(end - 1, start); i < text.length; i++) {
        if (text[i] === "\n") {
            e = i;
            break;
        }
        const j = stopEnd(text, i);
        if (j >= 0) {
            e = j;
            break;
        }
    }
    const whole = text.slice(s, e).replace(/\s+/g, " ").trim();
    if (whole.length <= MAX_SENTENCE) {
        return whole;
    }
    // too long: a window around the selection, its cut edges moved to the nearest word edge inside it
    let ws = Math.max(s, start - CONTEXT);
    let we = Math.min(e, end + CONTEXT);
    if (ws > s && !isSpace(text[ws - 1])) {
        while (ws < start && !isSpace(text[ws])) {
            ws++;
        }
    }
    while (ws < start && isSpace(text[ws])) {
        ws++;
    }
    if (we < e && !isSpace(text[we])) {
        while (we > end && !isSpace(text[we - 1])) {
            we--;
        }
    }
    while (we > end && isSpace(text[we - 1])) {
        we--;
    }
    let out = text.slice(ws, we).replace(/\s+/g, " ").trim();
    // a selection longer than the window itself: its start, cut
    if (out.length > MAX_SENTENCE) {
        out = out.slice(0, MAX_SENTENCE).trimEnd();
        return `${ws > s ? "…" : ""}${out}…`;
    }
    return `${ws > s ? "…" : ""}${out}${we < e ? "…" : ""}`;
}
