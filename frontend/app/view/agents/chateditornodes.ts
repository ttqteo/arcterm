// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The part of the chat message box (chateditor.tsx) that is arithmetic on its content, with no Lexical in it, so it can
// be tested. The editor's content is lines (Lexical paragraphs); a line is one `Segment` per Lexical child, in order: a
// text node is a text segment, a file pill a pill segment, a reference (agent, run or council) a ref segment, and a line
// break a text segment holding just "\n". The text of the whole box is the lines joined with "\n", each pill written as
// `mentionText(path)` and each reference as it was written (`raw`). These functions turn the
// text (chateditormodel.ts) into the line the editor builds, and map a place in the lines (line, child, offset) to an
// offset in the text and back, so a caret can be reported as a string offset and set from one. Pure.

import { isAtom, locate, plainOffset, segmentLength, segmentText, type Segment } from "./chateditormodel";

/** One Lexical paragraph's children, a segment each. A line break is `{ kind: "text", text: "\n" }`. */
export type EditorLine = Segment[];

/** A place in the lines: the line, the child in it, and the offset in that child (characters into a text node; for a pill
 *  or a line break 0 = before it, 1 = after it). */
export interface EditorPlace {
    line: number;
    index: number;
    offset: number;
}

/** Pure: a segment that is a line break: a text segment of exactly one newline. */
export function isBreak(s: Segment): boolean {
    return s.kind === "text" && s.text === "\n";
}

/** Pure: the whole box's text for its lines: each line's segments written out, the lines joined with "\n". */
export function linesText(lines: EditorLine[]): string {
    return lines.map((line) => line.map(segmentText).join("")).join("\n");
}

/** Pure: the line the editor builds for a message's segments (`segmentsOf`): a newline inside a text run becomes a line
 *  break of its own with the text around it as text nodes, so the whole message sits in one paragraph the way Lexical's
 *  plain text keeps it. An empty message is an empty line. Writing it back with `linesText([line])` gives the message. */
export function buildLine(segments: Segment[]): EditorLine {
    const out: EditorLine = [];
    for (const s of segments) {
        if (isAtom(s)) {
            out.push(s);
            continue;
        }
        const pieces = s.text.split("\n");
        pieces.forEach((piece, i) => {
            if (i > 0) {
                out.push({ kind: "text", text: "\n" });
            }
            if (piece !== "") {
                out.push({ kind: "text", text: piece });
            }
        });
    }
    return out;
}

function lineLength(line: EditorLine): number {
    return line.reduce((n, s) => n + segmentLength(s), 0);
}

/** Pure: the offset in the box's text of a place in its lines. A line or child out of range is clamped to the end. */
export function placeOffset(lines: EditorLine[], place: EditorPlace): number {
    let before = 0;
    for (let i = 0; i < lines.length; i++) {
        if (i === place.line) {
            return before + plainOffset(lines[i], place.index, place.offset);
        }
        before += lineLength(lines[i]) + 1;
    }
    return Math.max(before - 1, 0);
}

/** Pure: the place in the lines of an offset in the box's text, the inverse of `placeOffset`. A boundary between two
 *  children belongs to the earlier one (so the end of the text before a pill, the far side of a pill before the text
 *  after it, and the far side of a line break for the start of the next line); an offset inside a pill's text snaps to its
 *  far side; one out of range is clamped. A line with no children answers index 0, offset 0. */
export function placeOf(lines: EditorLine[], plain: number): EditorPlace {
    let start = 0;
    for (let i = 0; i < lines.length; i++) {
        const length = lineLength(lines[i]);
        if (plain <= start + length) {
            return { line: i, ...locate(lines[i], plain - start) };
        }
        start += length + 1;
    }
    const last = lines.length - 1;
    return last < 0
        ? { line: 0, index: 0, offset: 0 }
        : { line: last, ...locate(lines[last], Number.MAX_SAFE_INTEGER) };
}

/** Pure: the index of the pill (or reference) a Backspace (`backward`) or a Delete would take for a collapsed caret at
 *  `index`/`offset` of the line: the one right behind the caret, or right ahead of it, with nothing but the caret
 *  between. Null when the caret is inside a text, or a line break (or the line's edge) is the neighbour. */
export function adjacentPill(line: EditorLine, index: number, offset: number, backward: boolean): number | null {
    const seg = line[index];
    if (seg == null) {
        return null;
    }
    const isPill = (i: number) => line[i] != null && isAtom(line[i]);
    if (backward) {
        if (offset > 0) {
            return isAtom(seg) ? index : null;
        }
        return isPill(index - 1) ? index - 1 : null;
    }
    if (isAtom(seg) && offset <= 0) {
        return index;
    }
    // a pill's (or a reference's) offset is 0 | 1 (before | after it), not a character count
    const atEnd = isAtom(seg) ? offset > 0 : offset >= segmentLength(seg);
    return atEnd && isPill(index + 1) ? index + 1 : null;
}

/** How many of the line breaks after a quote block it owns: the one that ends its line, and the blank line Reply leaves
 *  under it. The box draws no line for the second (chateditor.tsx `QUOTE_BREAKS`), so a key that took one of them would
 *  change the text and nothing on screen; a third breaks a visible line, which a key may take as it takes any. */
export const QUOTE_BREAKS_OWNED = 2;

/** Pure: how many line breaks, `QUOTE_BREAKS_OWNED` at most, follow the quote at `index` directly. */
export function breaksAfterQuote(line: EditorLine, index: number): number {
    let n = 0;
    while (n < QUOTE_BREAKS_OWNED && line[index + 1 + n] != null && isBreak(line[index + 1 + n])) {
        n++;
    }
    return n;
}

/** Pure: how many children of the line lie wholly before a place (`index`/`offset` as `adjacentPill` reads them), or null
 *  when the place is inside a text, with characters on both sides of it. */
function childrenBefore(line: EditorLine, index: number, offset: number): number | null {
    const seg = line[index];
    if (seg == null) {
        return null;
    }
    if (isAtom(seg) || isBreak(seg) || offset <= 0 || offset >= segmentLength(seg)) {
        return offset > 0 ? index + 1 : index;
    }
    return null;
}

/** Pure: the index of the quote block a Backspace or ← at a collapsed caret is meant for when line breaks lie between them:
 *  the caret is at the start of the text under the block (or on the blank line Reply leaves, or the line Reply's quote
 *  leaves empty), and only one or two breaks (`QUOTE_BREAKS_OWNED`), which the box draws no line for, stand between. Those
 *  keys then reach the block as they do right beside it (`adjacentPill`), where otherwise the first would take a break
 *  nobody sees. Null when the caret is right after the block (`adjacentPill`'s case), inside a text, or has a visible blank
 *  line or other text between it and the block. */
export function quoteAboveCaret(line: EditorLine, index: number, offset: number): number | null {
    const at = childrenBefore(line, index, offset);
    if (at == null) {
        return null;
    }
    let i = at - 1;
    let breaks = 0;
    while (i >= 0 && breaks < QUOTE_BREAKS_OWNED && isBreak(line[i])) {
        i--;
        breaks++;
    }
    return breaks > 0 && line[i]?.kind === "quote" ? i : null;
}
