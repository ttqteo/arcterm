// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The quotes in Chat's message box, as the box folds them: a Reply puts a passage in as `> ` lines (chatquote.ts), and the
// box draws each block of them as one block of two lines where it stands (chateditorquotepill.tsx), so three long quotes
// no longer push the questions typed between them out of the box. The text stays the source of truth: the block is written
// back as the `> ` lines it stands for, and the agent receives them as before. Pure.

import { fenceRanges } from "./chatfences";

/** A quote block in a text: `start` is its first `>`, `end` the end of its last line (the line break after it is not in it). */
export interface QuoteSpan {
    start: number;
    end: number;
}

const QUOTE_LINE = /^>/;

/** Pure: the quote blocks in `text`, in order: runs of lines that start with `>`, a bare `>` (a blank line inside the
 *  passage) kept in its run. A run with no words in it, and `>` lines inside a fenced block (a shell's `> out.txt`), are
 *  no quote. A block the caret is in or at the end of stays out: it is still being typed, as a mention the caret is in
 *  stays text (chateditormodel.ts `segmentsOf`). */
export function quoteSpans(text: string, caret?: number): QuoteSpan[] {
    if (!text.includes(">")) {
        return [];
    }
    const lines = text.split("\n");
    const fenced = new Set<number>();
    for (const f of fenceRanges(lines)) {
        for (let i = f.open; i <= (f.close ?? lines.length - 1); i++) {
            fenced.add(i);
        }
    }
    const out: QuoteSpan[] = [];
    let block: { start: number; end: number; words: boolean } | null = null;
    const close = () => {
        if (block != null && block.words && !(caret != null && caret > block.start && caret <= block.end)) {
            out.push({ start: block.start, end: block.end });
        }
        block = null;
    };
    let at = 0;
    lines.forEach((raw, i) => {
        const line = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
        if (!fenced.has(i) && QUOTE_LINE.test(line)) {
            const words = line.replace(/^[>\s]+/, "") !== "";
            if (block == null) {
                block = { start: at, end: at + line.length, words };
            } else {
                block.end = at + line.length;
                block.words ||= words;
            }
        } else {
            close();
        }
        at += raw.length + 1;
    });
    close();
    return out;
}

/** How many of a quote's lines its block shows (chateditorquotepill.tsx clamps its passage to as many rows) */
export const QUOTE_FACE_LINES = 2;

/** What a quote block shows: the text of the first `QUOTE_FACE_LINES` lines of the quote that have words in them (their `>`
 *  marks dropped, whitespace squashed), how many lines the whole quote has, blank `>` lines counted, and how many lines
 *  with words it leaves out (`more`). The block ends its text with "…" and says "+N more" when `more` is above 0: a
 *  count of all lines beside two whole short ones read as if those were all of it. */
export function quoteFace(quote: string): { shown: string[]; lines: number; more: number } {
    const lines = quote.split("\n");
    const worded = lines
        .map((l) =>
            l
                .replace(/^[>\s]+/, "")
                .replace(/\s+/g, " ")
                .trim()
        )
        .filter((l) => l !== "");
    const shown = worded.slice(0, QUOTE_FACE_LINES);
    return { shown, lines: lines.length, more: worded.length - shown.length };
}
