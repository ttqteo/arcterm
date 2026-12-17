// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure: where line comments sit in the rail's Changes tab. The rail draws the patch's hunks as plain rows, so a row is
// its own anchor (which side's line it is, and its number), a drag or a text selection makes a range between two rows,
// and a note is drawn under its end row only while the rows still say what it quoted; the rest list outside the shown
// lines. The store, the cards and the draft are diffcomments.ts and diffcommentcard.tsx's.

import type { DiffLine } from "./agentsviewmodel";
import {
    MAX_QUOTE_LINES,
    samePair,
    type CommentBatch,
    type CommentDraft,
    type CommentSide,
    type PendingComment,
} from "./diffcomments";
import type { DiffPairRefs } from "./diffcontent";
import type { ChangesHunk } from "./railchangesmodel";

export interface RailAnchor {
    side: CommentSide;
    line: number;
}

// a row by its hunk and its place in it
export interface RowPos {
    hunk: number;
    row: number;
}

export interface RailRange {
    side: CommentSide;
    // 1-based, inclusive, in that side's text
    start: number;
    end: number;
    // those rows' texts, at most MAX_QUOTE_LINES
    quote: string[];
    hunk: number;
    // the first and last row of the hunk the range covers
    first: number;
    last: number;
}

// `-` rows are the original side by their old number; `+`, context and a new file's rows the modified side by their
// new one. A row the diff gave no number has nothing to comment on.
export function rowAnchor(row: DiffLine): RailAnchor | null {
    if (row.sign === "-") {
        return row.oldNo != null ? { side: "original", line: row.oldNo } : null;
    }
    return row.newNo != null ? { side: "modified", line: row.newNo } : null;
}

// the row's number on a side, if the row is on it: a context row is on both, a new file's row on the modified only
function lineOn(row: DiffLine, side: CommentSide): number | undefined {
    if (side === "original") {
        return row.sign === "+" ? undefined : row.oldNo;
    }
    return row.sign === "-" ? undefined : row.newNo;
}

// a range stays inside the hunk it starts in: a pointer past the hunk lands on its first or last row
export function clampRow(hunks: ChangesHunk[], from: RowPos, to: RowPos): number {
    const last = (hunks[from.hunk]?.rows.length ?? 1) - 1;
    if (to.hunk < from.hunk) {
        return 0;
    }
    if (to.hunk > from.hunk) {
        return last;
    }
    return Math.min(Math.max(to.row, 0), last);
}

// The range a drag or a text selection makes from one row to another, on the side of the row it started on. Rows of
// the other side in between are skipped: the side's rows of one hunk are consecutive lines of its text.
export function rangeBetween(hunks: ChangesHunk[], from: RowPos, to: RowPos): RailRange | null {
    const rows = hunks[from.hunk]?.rows;
    const anchor = rows?.[from.row] == null ? null : rowAnchor(rows[from.row]);
    if (rows == null || anchor == null) {
        return null;
    }
    const toRow = clampRow(hunks, from, to);
    const lo = Math.min(from.row, toRow);
    const hi = Math.max(from.row, toRow);
    const lines: number[] = [];
    const quote: string[] = [];
    let first = -1;
    let last = -1;
    for (let i = lo; i <= hi; i++) {
        const n = lineOn(rows[i], anchor.side);
        if (n == null) {
            continue;
        }
        first = first < 0 ? i : first;
        last = i;
        lines.push(n);
        quote.push(rows[i].text);
    }
    return {
        side: anchor.side,
        start: Math.min(...lines),
        end: Math.max(...lines),
        quote: quote.slice(0, MAX_QUOTE_LINES),
        hunk: from.hunk,
        first,
        last,
    };
}

// the rows of a hunk that hold the side's lines start..end
export function coveredRows(hunk: ChangesHunk, side: CommentSide, start: number, end: number): number[] {
    const out: number[] = [];
    hunk.rows.forEach((row, i) => {
        const n = lineOn(row, side);
        if (n != null && n >= start && n <= end) {
            out.push(i);
        }
    });
    return out;
}

function findRow(hunks: ChangesHunk[], side: CommentSide, line: number): RowPos | null {
    for (let h = 0; h < hunks.length; h++) {
        const row = hunks[h].rows.findIndex((r) => lineOn(r, side) === line);
        if (row >= 0) {
            return { hunk: h, row };
        }
    }
    return null;
}

// The end row of lines the rows still show: both ends shown on the side, in one hunk, and the start row's text is
// the first line the comment quoted. The rail does not re-find a moved line (it reads a file only to open its folds), and a number alone
// can point at text the agent has since changed.
function locate(
    hunks: ChangesHunk[],
    c: { side: CommentSide; start: number; end: number; quote: string[] }
): RowPos | null {
    const start = findRow(hunks, c.side, c.start);
    const end = findRow(hunks, c.side, c.end);
    if (start == null || end == null || start.hunk !== end.hunk || c.quote.length === 0) {
        return null;
    }
    const text = hunks[start.hunk].rows[start.row].text.replace(/\r$/, "");
    return text === c.quote[0] ? end : null;
}

export interface PlacedNote {
    comment: PendingComment;
    hunk: number;
    row: number;
}

export interface PlacedNotes {
    // under their end row, in the batch's order
    under: PlacedNote[];
    // not drawn under a row: lost, or lines the rows no longer show as quoted
    outside: PendingComment[];
}

export function placeNotes(hunks: ChangesHunk[], comments: PendingComment[]): PlacedNotes {
    const placed: PlacedNotes = { under: [], outside: [] };
    for (const comment of comments) {
        const at = comment.lost ? null : locate(hunks, comment);
        if (at == null) {
            placed.outside.push(comment);
        } else {
            placed.under.push({ comment, ...at });
        }
    }
    return placed;
}

// This view's notes for a file, lost ones included: every one is under its header or listed outside.
export function railNotes(batch: CommentBatch | undefined, path: string, refs: DiffPairRefs): PendingComment[] {
    return (batch?.comments ?? []).filter((c) => c.path === path && samePair(c.refs, refs));
}

export function railNoteCount(batch: CommentBatch | undefined, path: string, refs: DiffPairRefs): number {
    return railNotes(batch, path, refs).length;
}

// The draft's own key, the one the editor remounts by (diffcommentcard.tsx), so the rail can say which draft it
// opened without holding the draft: the note typed into it changes on every key.
export function railDraftId(d: CommentDraft): string {
    return `${d.path}:${d.side}:${d.start}:${d.end}:${d.editingId ?? ""}`;
}

export type DraftSpot =
    // replaces: the note whose card the editor takes the place of
    | { kind: "under"; hunk: number; row: number; replaces?: string }
    // in place of an outside entry
    | { kind: "outside"; id: string };

// Where the rail draws the open draft, if anywhere. commentDraftAtom is one draft for the whole app and the rail stays
// mounted under the Diff surface, so it draws only a draft it opened itself (opened: the key it kept) and only while
// the Agent surface is on screen: two editors are never drawn at once, and a draft begun elsewhere never takes the
// focus when the terminal comes back.
export function draftSpot(o: {
    draft: CommentDraft | null;
    opened: string | null;
    reading: boolean;
    path: string;
    refs: DiffPairRefs;
    hunks: ChangesHunk[];
    placed: PlacedNotes;
}): DraftSpot | null {
    const { draft } = o;
    if (!o.reading || draft == null || o.opened !== railDraftId(draft)) {
        return null;
    }
    if (draft.path !== o.path || !samePair(draft.refs, o.refs)) {
        return null;
    }
    if (draft.editingId != null) {
        const under = o.placed.under.find((p) => p.comment.id === draft.editingId);
        if (under != null) {
            return { kind: "under", hunk: under.hunk, row: under.row, replaces: under.comment.id };
        }
        return o.placed.outside.some((c) => c.id === draft.editingId) ? { kind: "outside", id: draft.editingId } : null;
    }
    const at = locate(o.hunks, draft);
    return at == null ? null : { kind: "under", ...at };
}
