// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The quotes in Chat's message box, as the box folds them: a Reply puts a passage in as `> ` lines (chatquote.ts), and the
// box draws each block of them as one pill in the line of text where it stands (chateditorquotepill.tsx), so three long
// quotes no longer push the questions typed between them out of the box. The text stays the source of truth: the pill is
// written back as the block it stands for, and the agent receives the `> ` lines as before. Pure.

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

/** What a quote pill shows: the first line of the quote with words in it (its `>` marks dropped, whitespace squashed) and
 *  how many lines the quote has. */
export function quoteFace(quote: string): { first: string; lines: number } {
    const lines = quote.split("\n");
    const first =
        lines
            .map((l) =>
                l
                    .replace(/^[>\s]+/, "")
                    .replace(/\s+/g, " ")
                    .trim()
            )
            .find((l) => l !== "") ?? "";
    return { first, lines: lines.length };
}
