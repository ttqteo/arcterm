// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure: the unmodified lines a file's diff leaves out in the rail's Changes tab, and opening them. The patch holds each
// change with three lines around it; what lies between two hunks, above the first and below the last is a fold. Opening
// one needs the file's text (railchangesstore.ts reads it on the first click) and puts its lines into the hunk beside
// them, so an opened line is a row like any other: it takes a comment, and a note on it is drawn under it.

import type { DiffLine } from "./agentsviewmodel";
import type { ChangesHunk } from "./railchangesmodel";

/** The lines one click opens at each end of a fold between two hunks; a fold with one end at a change opens twice as
 *  many there. */
export const FOLD_STEP = 20;

/** The new side's lines a fold hides, 1-based and inclusive. */
export interface Fold {
    // the first line it hid before anything was opened: what names it in `Revealed`
    id: number;
    // the hunk it sits above; the number of hunks for the one below the last
    at: number;
    start: number;
    // null below the last hunk until the file's text is read: the patch does not say how long the file is
    end: number | null;
    // the new side's line number minus the old side's, for the lines it hides
    shift: number;
}

/** How many of a fold's lines are open, from its start and from its end. */
export interface Reveal {
    top: number;
    bottom: number;
}
export type Revealed = Readonly<Record<number, Reveal>>;

const NOTHING: Reveal = { top: 0, bottom: 0 };

// a line both sides have, which is what stands next to a fold
function bothSides(row: DiffLine | undefined): { oldNo: number; newNo: number } | null {
    return row?.oldNo != null && row.newNo != null ? { oldNo: row.oldNo, newNo: row.newNo } : null;
}

/** Pure: the folds of a patch's hunks, top down. A new or a deleted file has none: its one hunk is the whole file. */
export function foldsOf(hunks: readonly ChangesHunk[]): Fold[] {
    const folds: Fold[] = [];
    let above = 0; // the last new-side line shown so far; -1 when the hunk above does not end on a shared line
    hunks.forEach((h, at) => {
        const first = bothSides(h.rows[0]);
        if (first != null && above >= 0 && first.newNo > above + 1) {
            const start = above + 1;
            folds.push({ id: start, at, start, end: first.newNo - 1, shift: first.newNo - first.oldNo });
        }
        above = bothSides(h.rows.at(-1))?.newNo ?? -1;
    });
    // git ends a hunk with fewer than three shared lines only where the file ends
    const tail = hunks.at(-1)?.rows.slice(-3) ?? [];
    const last = bothSides(tail.at(-1));
    if (last != null && tail.length === 3 && tail.every((r) => r.sign === "" && bothSides(r) != null)) {
        const start = last.newNo + 1;
        folds.push({ id: start, at: hunks.length, start, end: null, shift: last.newNo - last.oldNo });
    }
    return folds;
}

/** Pure: whether the text is the new side of these hunks: every row it has there reads the same in the text. A file the
 *  agent has edited since the patch was read is not. */
export function textMatches(hunks: readonly ChangesHunk[], lines: readonly string[]): boolean {
    return hunks.every((h) => h.rows.every((r) => r.newNo == null || lines[r.newNo - 1] === r.text));
}

/** Pure: what is open in a fold after one more click on it. `count`: the file's lines. */
export function openFold(fold: Fold, hunks: number, count: number, was: Reveal = NOTHING): Reveal {
    // the fold as it is drawn now: what is open already lies outside its start and end
    const left = (fold.end ?? count) - fold.start + 1;
    const total = left + was.top + was.bottom;
    // few enough left to open whole: another bar over a handful of lines is not worth its click
    const all = left <= FOLD_STEP * 3;
    if (fold.at === 0) {
        return { top: 0, bottom: all ? total : was.bottom + FOLD_STEP * 2 };
    }
    if (fold.at === hunks) {
        return { top: all ? total : was.top + FOLD_STEP * 2, bottom: 0 };
    }
    return all
        ? { top: total - was.bottom, bottom: was.bottom }
        : { top: was.top + FOLD_STEP, bottom: was.bottom + FOLD_STEP };
}

/** Pure: the hunks with what is open put into them, and the folds that are left. Lines from a fold's start join the hunk
 *  above it, lines from its end the hunk below (its `lead`), so the hunks keep their number and order and the change
 *  counter still walks them. */
export function unfold(
    hunks: readonly ChangesHunk[],
    lines: readonly string[] | null,
    revealed: Revealed
): { hunks: ChangesHunk[]; folds: Fold[] } {
    const out = hunks.map((h) => ({ ...h }));
    const folds: Fold[] = [];
    for (const f of foldsOf(hunks)) {
        if (lines == null) {
            folds.push(f);
            continue;
        }
        const end = f.end ?? lines.length;
        const { top, bottom } = revealed[f.id] ?? NOTHING;
        const rows = (from: number, to: number): DiffLine[] =>
            Array.from({ length: Math.max(to - from + 1, 0) }, (_, i) => ({
                sign: "" as const,
                text: lines[from + i - 1] ?? "",
                oldNo: from + i - f.shift,
                newNo: from + i,
            }));
        const from = f.start + top;
        const to = end - bottom;
        if (top > 0 && f.at > 0) {
            out[f.at - 1].rows = [...out[f.at - 1].rows, ...rows(f.start, Math.min(from - 1, end))];
        }
        if (bottom > 0 && f.at < out.length) {
            const lead = rows(Math.max(to + 1, from), end);
            out[f.at] = { ...out[f.at], rows: [...lead, ...out[f.at].rows], lead: lead.length };
        }
        if (from <= to) {
            folds.push({ ...f, start: from, end: to });
        }
    }
    return { hunks: out, folds };
}
