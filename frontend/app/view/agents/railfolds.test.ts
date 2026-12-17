// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { splitHunks } from "./railchangesmodel";
import { FOLD_STEP, foldsOf, openFold, textMatches, unfold, type Revealed } from "./railfolds";
import { parseUnifiedDiff } from "./unifieddiff";

const line = (n: number) => `line ${n}`;

// a file of `count` lines with line 100 changed, and a line added after 300
function fixture(count: number) {
    const ctx = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => ` ${line(a + i)}`);
    const patch = [
        "diff --git a/a.ts b/a.ts",
        "--- a/a.ts",
        "+++ b/a.ts",
        "@@ -97,7 +97,7 @@ function one() {",
        ...ctx(97, 99),
        "-old 100",
        "+line 100",
        ...ctx(101, 103),
        "@@ -298,6 +298,7 @@",
        ...ctx(298, 300),
        "+added",
        ...ctx(301, 303),
    ].join("\n");
    const lines = Array.from({ length: count }, (_, i) => line(i + 1));
    lines.splice(300, 0, "added");
    return { hunks: splitHunks(parseUnifiedDiff(patch)![0].lines, false), lines };
}

describe("foldsOf", () => {
    it("finds the lines above the first hunk, between two, and below the last", () => {
        expect(foldsOf(fixture(400).hunks)).toEqual([
            { id: 1, at: 0, start: 1, end: 96, shift: 0 },
            { id: 104, at: 1, start: 104, end: 297, shift: 0 },
            { id: 305, at: 2, start: 305, end: null, shift: 1 },
        ]);
    });

    it("has none above a hunk at the file's first line, nor below one that ends the file", () => {
        const patch = "diff --git a/a b/a\n@@ -1,3 +1,3 @@\n-x\n+y\n b\n c";
        expect(foldsOf(splitHunks(parseUnifiedDiff(patch)![0].lines, false))).toEqual([]);
    });

    it("has none in a new or a deleted file", () => {
        const added = "diff --git a/a b/a\nnew file mode 100644\n@@ -0,0 +1,4 @@\n+a\n+b\n+c\n+d";
        const gone = "diff --git a/a b/a\ndeleted file mode 100644\n@@ -1,4 +0,0 @@\n-a\n-b\n-c\n-d";
        expect(foldsOf(splitHunks(parseUnifiedDiff(added)![0].lines, true))).toEqual([]);
        expect(foldsOf(splitHunks(parseUnifiedDiff(gone)![0].lines, false))).toEqual([]);
        expect(foldsOf([])).toEqual([]);
    });
});

describe("textMatches", () => {
    it("takes the text the patch was made of, and refuses one edited since", () => {
        const { hunks, lines } = fixture(400);
        expect(textMatches(hunks, lines)).toBe(true);
        expect(textMatches(hunks, ["a new first line", ...lines])).toBe(false);
        expect(textMatches(hunks, lines.slice(0, 200))).toBe(false);
    });
});

describe("openFold", () => {
    const [above, between, below] = foldsOf(fixture(400).hunks);

    it("opens both ends of a fold between two changes", () => {
        expect(openFold(between, 2, 401)).toEqual({ top: FOLD_STEP, bottom: FOLD_STEP });
    });

    it("clicked again as it is drawn after each click, opens every line once and then is gone", () => {
        const { hunks, lines } = fixture(400);
        const left: number[] = [];
        let revealed: Revealed = {};
        for (let clicks = 0; clicks < 30; clicks++) {
            const [fold] = unfold(hunks, lines, revealed).folds;
            if (fold == null) break;
            left.push((fold.end ?? lines.length) - fold.start + 1);
            revealed = { ...revealed, [fold.id]: openFold(fold, hunks.length, lines.length, revealed[fold.id]) };
        }
        // above the first change, between the two, below the last: 40 a click, then the last 60 or fewer at once
        expect(left).toEqual([96, 56, 194, 154, 114, 74, 34, 97, 57]);
        const shown = unfold(hunks, lines, revealed).hunks.flatMap((h) => h.rows.filter((r) => r.newNo != null));
        expect(shown.map((r) => r.newNo)).toEqual(lines.map((_, i) => i + 1));
    });

    it("opens the end that touches a change, above the first one and below the last", () => {
        expect(openFold(above, 2, 401)).toEqual({ top: 0, bottom: FOLD_STEP * 2 });
        expect(openFold(below, 2, 401)).toEqual({ top: FOLD_STEP * 2, bottom: 0 });
        expect(openFold(below, 2, 310)).toEqual({ top: 6, bottom: 0 });
    });
});

describe("unfold", () => {
    it("leaves the hunks as they are with no text read", () => {
        const { hunks } = fixture(400);
        const u = unfold(hunks, null, {});
        expect(u.hunks).toEqual(hunks);
        expect(u.folds).toEqual(foldsOf(hunks));
    });

    it("puts opened lines into the hunks beside them, with both numbers, and shrinks the fold", () => {
        const { hunks, lines } = fixture(400);
        const u = unfold(hunks, lines, { 104: { top: 20, bottom: 20 } });
        expect(u.hunks).toHaveLength(2);
        expect(u.hunks[0].rows.at(-1)).toEqual({ sign: "", text: line(123), oldNo: 123, newNo: 123 });
        expect(u.hunks[1].lead).toBe(20);
        expect(u.hunks[1].rows[0]).toEqual({ sign: "", text: line(278), oldNo: 278, newNo: 278 });
        expect(u.folds.map((f) => [f.id, f.start, f.end])).toEqual([
            [1, 1, 96],
            [104, 124, 277],
            [305, 305, 401],
        ]);
    });

    it("numbers the old side past an added line, and drops a fold opened whole", () => {
        const { hunks, lines } = fixture(310);
        const u = unfold(hunks, lines, {
            1: { top: 0, bottom: 96 },
            104: { top: 194, bottom: 0 },
            305: { top: 7, bottom: 0 },
        });
        expect(u.folds).toEqual([]);
        // every line of the file once, in order
        expect(u.hunks.flatMap((h) => h.rows.filter((r) => r.newNo != null).map((r) => r.text))).toEqual(lines);
        expect(u.hunks[1].rows.at(-1)).toEqual({ sign: "", text: line(310), oldNo: 310, newNo: 311 });
    });

    it("drops the fold below the last hunk when the text ends there", () => {
        const { hunks, lines } = fixture(303);
        expect(unfold(hunks, lines, {}).folds.map((f) => f.id)).toEqual([1, 104]);
    });
});
