// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { diffParts, diffRows, foldLabel, type DiffRow } from "./mddiff";
import { mdParts } from "./mdparts";

const ops = (before: string, after: string) =>
    diffParts(mdParts(before), mdParts(after)).map((c) => `${c.op}:${(c.after ?? c.before)!.source.split("\n")[0]}`);

const rowShape = (rows: DiffRow[]) =>
    rows.map((r) =>
        r.kind === "fold" ? `fold:${r.lines}:${r.headings.join("|")}` : `${r.change.op}:${r.change.after?.start ?? "-"}`
    );

describe("two markdown texts, part by part", () => {
    it("marks a paragraph that kept most of its words as modified", () => {
        expect(ops("# T\n\nThe cat sat on the mat.\n\nEnd.\n", "# T\n\nThe dog sat on the mat.\n\nEnd.\n")).toEqual([
            "same:# T",
            "modified:The dog sat on the mat.",
            "same:End.",
        ]);
    });

    it("marks an added list item as added", () => {
        expect(ops("- a\n- b\n", "- a\n- b\n- c\n")).toEqual(["same:- a", "same:- b", "added:- c"]);
    });

    it("draws a replaced paragraph removed, then added", () => {
        expect(ops("Alpha beta gamma.\n", "Something else entirely.\n")).toEqual([
            "removed:Alpha beta gamma.",
            "added:Something else entirely.",
        ]);
    });

    it("never pairs parts of different kinds", () => {
        expect(ops("Plan for today\n", "# Plan for today\n")).toEqual([
            "removed:Plan for today",
            "added:# Plan for today",
        ]);
    });

    it("finds a change at either end of a long document", () => {
        const body = Array.from({ length: 300 }, (_, i) => `Para ${i}.`).join("\n\n");
        expect(ops(`Head one two.\n\n${body}\n`, `Head one three.\n\n${body}\n`)[0]).toBe("modified:Head one three.");
        expect(ops(`${body}\n\nTail.\n`, `${body}\n`).at(-1)).toBe("removed:Tail.");
    });
});

describe("the rows drawn", () => {
    const doc = (changeAt: number) =>
        Array.from({ length: 10 }, (_, i) =>
            i === 3 ? `## Section ${i}` : i === changeAt ? `Changed ${i}.` : `Para ${i}.`
        ).join("\n\n");

    it("keeps one unchanged part on each side of a change and folds the longer runs", () => {
        const rows = diffRows(diffParts(mdParts(doc(-1)), mdParts(doc(6))));
        // part 6 is replaced (removed + added): parts 5 and 7 stay as context, 0..4 and 8..9 fold
        expect(rowShape(rows)).toEqual(["fold:9:Section 3", "same:11", "removed:-", "added:13", "same:15", "fold:3:"]);
    });

    it("draws a run of one unchanged part instead of folding it", () => {
        const rows = diffRows(diffParts(mdParts("A.\n\nB.\n\nC.\n"), mdParts("A.\n\nB.\n\nC two.\n")));
        expect(rows.every((r) => r.kind === "part")).toBe(true);
    });

    it("labels a fold by its lines and the headings in it", () => {
        expect(foldLabel({ kind: "fold", id: 0, lines: 16, headings: [], changes: [] })).toBe("16 unchanged lines");
        expect(foldLabel({ kind: "fold", id: 0, lines: 1, headings: ["2. Data"], changes: [] })).toBe(
            "1 unchanged line: 2. Data"
        );
        expect(
            foldLabel({ kind: "fold", id: 0, lines: 30, headings: ["2. Data", "3. Runs", "4. Plan"], changes: [] })
        ).toBe("30 unchanged lines: 2. Data to 4. Plan");
    });
});
