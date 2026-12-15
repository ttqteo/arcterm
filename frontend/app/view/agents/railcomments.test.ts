// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { DiffLine } from "./agentsviewmodel";
import { MAX_QUOTE_LINES, type CommentBatch, type CommentDraft, type PendingComment } from "./diffcomments";
import type { DiffPairRefs } from "./diffcontent";
import type { ChangesHunk } from "./railchangesmodel";
import {
    coveredRows,
    draftSpot,
    placeNotes,
    railDraftId,
    railNoteCount,
    railNotes,
    rangeBetween,
    rowAnchor,
} from "./railcomments";

const REFS: DiffPairRefs = { original: { kind: "ref", ref: "abc123" }, modified: { kind: "worktree" } };
const COMMIT_REFS: DiffPairRefs = { original: { kind: "ref", ref: "d4e^" }, modified: { kind: "ref", ref: "d4e" } };
const PATH = "src/app.ts";

const ctx = (text: string, oldNo: number, newNo: number): DiffLine => ({ sign: "", text, oldNo, newNo });
const del = (text: string, oldNo: number): DiffLine => ({ sign: "-", text, oldNo });
const add = (text: string, newNo: number): DiffLine => ({ sign: "+", text, newNo });

// @@ -10,3 +10,4 @@ then, far below, @@ -39,1 +40,2 @@
const HUNKS: ChangesHunk[] = [
    {
        label: "func a",
        newStart: 10,
        rows: [
            ctx("ctx one", 10, 10),
            del("old two", 11),
            add("new two", 11),
            add("new three", 12),
            ctx("ctx four", 12, 13),
        ],
    },
    { label: "func b", newStart: 40, rows: [ctx("far one", 39, 40), add("far two", 41)] },
];

const note = (over: Partial<PendingComment> = {}): PendingComment => ({
    id: "n1",
    path: PATH,
    side: "modified",
    start: 11,
    end: 12,
    quote: ["new two", "new three"],
    refs: REFS,
    note: "why",
    at: 1,
    ...over,
});

const draft = (over: Partial<CommentDraft> = {}): CommentDraft => ({
    path: PATH,
    side: "modified",
    start: 11,
    end: 12,
    quote: ["new two", "new three"],
    refs: REFS,
    note: "",
    ...over,
});

describe("rowAnchor", () => {
    it("puts a removed row on the original side by its old number", () => {
        expect(rowAnchor(del("old two", 11))).toEqual({ side: "original", line: 11 });
    });

    it("puts an added row on the modified side by its new number", () => {
        expect(rowAnchor(add("new two", 11))).toEqual({ side: "modified", line: 11 });
    });

    it("puts a context row on the modified side by its new number, not its old one", () => {
        expect(rowAnchor(ctx("ctx four", 12, 13))).toEqual({ side: "modified", line: 13 });
    });

    it("puts a new file's unsigned row on the modified side", () => {
        expect(rowAnchor({ sign: "", text: "line", newNo: 3 })).toEqual({ side: "modified", line: 3 });
    });

    it("has no anchor for a row the diff gave no number", () => {
        expect(rowAnchor({ sign: "-", text: "x" })).toBeNull();
        expect(rowAnchor({ sign: "+", text: "x" })).toBeNull();
        expect(rowAnchor({ sign: "", text: "x" })).toBeNull();
    });
});

describe("rangeBetween", () => {
    it("is the one row when both ends are the same row", () => {
        expect(rangeBetween(HUNKS, { hunk: 0, row: 2 }, { hunk: 0, row: 2 })).toMatchObject({
            side: "modified",
            start: 11,
            end: 11,
            quote: ["new two"],
            first: 2,
            last: 2,
        });
    });

    it("runs from the first row down to the last, quoting their texts", () => {
        expect(rangeBetween(HUNKS, { hunk: 0, row: 2 }, { hunk: 0, row: 4 })).toMatchObject({
            side: "modified",
            start: 11,
            end: 13,
            quote: ["new two", "new three", "ctx four"],
        });
    });

    it("puts start before end when the drag goes up", () => {
        expect(rangeBetween(HUNKS, { hunk: 0, row: 4 }, { hunk: 0, row: 2 })).toMatchObject({
            side: "modified",
            start: 11,
            end: 13,
            first: 2,
            last: 4,
        });
    });

    it("keeps the first row's side when the drag crosses to the other side", () => {
        // from a removed row down over an added one and a context row: only the original side's rows count
        const r = rangeBetween(HUNKS, { hunk: 0, row: 1 }, { hunk: 0, row: 4 });
        expect(r).toMatchObject({ side: "original", start: 11, end: 12, quote: ["old two", "ctx four"] });
        // from an added row up over the removed one: only the modified side's rows count
        const up = rangeBetween(HUNKS, { hunk: 0, row: 3 }, { hunk: 0, row: 0 });
        expect(up).toMatchObject({ side: "modified", start: 10, end: 12, quote: ["ctx one", "new two", "new three"] });
    });

    it("clamps a drag that runs past the hunk to the hunk's last row", () => {
        expect(rangeBetween(HUNKS, { hunk: 0, row: 3 }, { hunk: 1, row: 1 })).toMatchObject({
            side: "modified",
            start: 12,
            end: 13,
            last: 4,
        });
    });

    it("clamps a drag that runs up into the previous hunk to the hunk's first row", () => {
        expect(rangeBetween(HUNKS, { hunk: 1, row: 1 }, { hunk: 0, row: 2 })).toMatchObject({
            side: "modified",
            start: 40,
            end: 41,
            first: 0,
        });
    });

    it("quotes at most MAX_QUOTE_LINES rows but keeps the whole range", () => {
        const rows = Array.from({ length: MAX_QUOTE_LINES + 10 }, (_, i) => add(`line ${i + 1}`, i + 1));
        const r = rangeBetween(
            [{ label: null, newStart: 1, rows }],
            { hunk: 0, row: 0 },
            { hunk: 0, row: rows.length - 1 }
        );
        expect(r?.start).toBe(1);
        expect(r?.end).toBe(MAX_QUOTE_LINES + 10);
        expect(r?.quote).toHaveLength(MAX_QUOTE_LINES);
    });

    it("is null for a row with no number or a row that is not there", () => {
        const bare: ChangesHunk[] = [{ label: null, newStart: 0, rows: [{ sign: "+", text: "x" }] }];
        expect(rangeBetween(bare, { hunk: 0, row: 0 }, { hunk: 0, row: 0 })).toBeNull();
        expect(rangeBetween(HUNKS, { hunk: 5, row: 0 }, { hunk: 5, row: 0 })).toBeNull();
        expect(rangeBetween(HUNKS, { hunk: 0, row: 9 }, { hunk: 0, row: 9 })).toBeNull();
    });
});

describe("placeNotes", () => {
    it("draws a note under its end row when its lines are shown and its first quoted line matches", () => {
        const placed = placeNotes(HUNKS, [note()]);
        expect(placed.outside).toEqual([]);
        expect(placed.under).toEqual([{ comment: note(), hunk: 0, row: 3 }]);
    });

    it("lists a note outside when the line it names now holds other text", () => {
        const changed = note({ quote: ["something the agent rewrote", "new three"] });
        expect(placeNotes(HUNKS, [changed])).toEqual({ under: [], outside: [changed] });
    });

    it("lists a lost note outside even when its lines are shown", () => {
        const lost = note({ lost: true });
        expect(placeNotes(HUNKS, [lost])).toEqual({ under: [], outside: [lost] });
    });

    it("lists a note outside when its end row is not shown", () => {
        const far = note({ start: 11, end: 90 });
        expect(placeNotes(HUNKS, [far])).toEqual({ under: [], outside: [far] });
    });

    it("lists a note outside when its start row is not shown", () => {
        const far = note({ start: 300, end: 300, quote: ["far away"] });
        expect(placeNotes(HUNKS, [far])).toEqual({ under: [], outside: [far] });
    });

    it("lists a note outside when its lines are shown in two hunks, with the lines between them not", () => {
        const across = note({ start: 13, end: 41, quote: ["ctx four"] });
        expect(placeNotes(HUNKS, [across]).outside).toEqual([across]);
    });

    it("places an original-side note by the old numbers, context rows included", () => {
        const removed = note({ id: "r1", side: "original", start: 11, end: 11, quote: ["old two"] });
        const onContext = note({ id: "r2", side: "original", start: 12, end: 12, quote: ["ctx four"] });
        const placed = placeNotes(HUNKS, [removed, onContext]);
        expect(placed.under).toEqual([
            { comment: removed, hunk: 0, row: 1 },
            { comment: onContext, hunk: 0, row: 4 },
        ]);
    });

    it("does not read an original-side number as a modified-side one", () => {
        // old line 11 is `old two`; new line 11 is `new two`
        const wrong = note({ side: "original", start: 11, end: 11, quote: ["new two"] });
        expect(placeNotes(HUNKS, [wrong]).outside).toEqual([wrong]);
    });

    it("lists a note with no quote outside: nothing says the line is still the one it was made on", () => {
        const bare = note({ quote: [] });
        expect(placeNotes(HUNKS, [bare]).outside).toEqual([bare]);
    });

    it("ignores a carriage return the patch kept at the end of a row", () => {
        const crlf: ChangesHunk[] = [{ label: null, newStart: 1, rows: [add("two\r", 2)] }];
        expect(placeNotes(crlf, [note({ start: 2, end: 2, quote: ["two"] })]).under).toHaveLength(1);
    });

    it("keeps the batch's order among the notes under one row", () => {
        const first = note({ id: "a", end: 12, quote: ["new two", "new three"] });
        const second = note({ id: "b", start: 12, end: 12, quote: ["new three"] });
        expect(placeNotes(HUNKS, [first, second]).under.map((p) => p.comment.id)).toEqual(["a", "b"]);
    });
});

describe("railNotes and railNoteCount", () => {
    const batch = (comments: PendingComment[]): CommentBatch => ({
        source: { key: "agent:a1", kind: "agent", label: "loom", cwd: "/repo", agentId: "a1" },
        at: 1,
        comments,
    });

    it("holds this file's notes on this view's pair, lost ones included", () => {
        const b = batch([
            note({ id: "here" }),
            note({ id: "lost", lost: true }),
            note({ id: "other-file", path: "src/other.ts" }),
            note({ id: "other-pair", refs: COMMIT_REFS }),
        ]);
        expect(railNotes(b, PATH, REFS).map((c) => c.id)).toEqual(["here", "lost"]);
        expect(railNoteCount(b, PATH, REFS)).toBe(2);
    });

    it("counts the commit's pair apart from the range's", () => {
        const b = batch([note({ id: "range" }), note({ id: "commit", refs: COMMIT_REFS })]);
        expect(railNoteCount(b, PATH, COMMIT_REFS)).toBe(1);
        expect(railNoteCount(b, PATH, REFS)).toBe(1);
    });

    it("is nothing for no batch", () => {
        expect(railNotes(undefined, PATH, REFS)).toEqual([]);
        expect(railNoteCount(undefined, PATH, REFS)).toBe(0);
    });
});

describe("draftSpot", () => {
    const placed = placeNotes(HUNKS, [note({ id: "under" })]);
    const base = {
        reading: true,
        path: PATH,
        refs: REFS,
        hunks: HUNKS,
        placed,
    };

    it("draws a draft the rail opened under its end row while the tab is on screen", () => {
        const d = draft({ start: 12, end: 13, quote: ["new three", "ctx four"] });
        expect(draftSpot({ ...base, draft: d, opened: railDraftId(d) })).toEqual({ kind: "under", hunk: 0, row: 4 });
    });

    it("draws nothing for a draft the Diff surface opened, even on the same pair and lines", () => {
        const d = draft({ start: 12, end: 13, quote: ["new three", "ctx four"] });
        expect(draftSpot({ ...base, draft: d, opened: null })).toBeNull();
        expect(draftSpot({ ...base, draft: d, opened: railDraftId(draft({ start: 10, end: 10 })) })).toBeNull();
    });

    it("draws nothing while the tab is off screen", () => {
        const d = draft();
        expect(draftSpot({ ...base, reading: false, draft: d, opened: railDraftId(d) })).toBeNull();
    });

    it("draws nothing with no draft", () => {
        expect(draftSpot({ ...base, draft: null, opened: "x" })).toBeNull();
    });

    it("draws nothing for another file's or another pair's draft", () => {
        const other = draft({ path: "src/other.ts" });
        expect(draftSpot({ ...base, draft: other, opened: railDraftId(other) })).toBeNull();
        const commit = draft({ refs: COMMIT_REFS });
        expect(draftSpot({ ...base, draft: commit, opened: railDraftId(commit) })).toBeNull();
    });

    it("draws nothing for a draft whose lines this view does not show", () => {
        const d = draft({ start: 70, end: 70, quote: ["somewhere else"] });
        expect(draftSpot({ ...base, draft: d, opened: railDraftId(d) })).toBeNull();
    });

    it("draws an edit of a note drawn under a row in that note's own place", () => {
        const d = draft({ editingId: "under", note: "why" });
        expect(draftSpot({ ...base, draft: d, opened: railDraftId(d) })).toEqual({
            kind: "under",
            hunk: 0,
            row: 3,
            replaces: "under",
        });
    });

    it("draws an edit of an outside note in place of its entry in the outside list", () => {
        const lost = note({ id: "gone", lost: true });
        const withOutside = placeNotes(HUNKS, [note({ id: "under" }), lost]);
        const d = draft({ editingId: "gone", note: "why" });
        expect(draftSpot({ ...base, placed: withOutside, draft: d, opened: railDraftId(d) })).toEqual({
            kind: "outside",
            id: "gone",
        });
    });

    it("draws nothing for an edit of a note this view does not hold", () => {
        const d = draft({ editingId: "missing" });
        expect(draftSpot({ ...base, draft: d, opened: railDraftId(d) })).toBeNull();
    });
});

describe("railDraftId", () => {
    it("names the draft by file, side, lines and the note it edits", () => {
        expect(railDraftId(draft())).toBe("src/app.ts:modified:11:12:");
        expect(railDraftId(draft({ side: "original", editingId: "n1" }))).toBe("src/app.ts:original:11:12:n1");
    });

    it("does not change as the note is typed", () => {
        expect(railDraftId(draft({ note: "a" }))).toBe(railDraftId(draft({ note: "a longer note" })));
    });
});

describe("coveredRows", () => {
    it("lists the rows of a hunk on the side whose numbers are in the range", () => {
        expect(coveredRows(HUNKS[0], "modified", 11, 13)).toEqual([2, 3, 4]);
        expect(coveredRows(HUNKS[0], "original", 11, 12)).toEqual([1, 4]);
    });

    it("is nothing for a range the hunk does not hold", () => {
        expect(coveredRows(HUNKS[0], "modified", 40, 41)).toEqual([]);
    });
});
