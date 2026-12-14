import { describe, expect, it } from "vitest";
import { lineDiff, type DiffRow } from "./linediff";

const nl = (lines: string[]) => lines.join("\n") + "\n";
const nums = (n: number, prefix = "line") => Array.from({ length: n }, (_, i) => `${prefix} ${i + 1}`);

// the text of the rows of one kind, in order
const texts = (rows: DiffRow[], kind: "ctx" | "add" | "del") => rows.flatMap((r) => (r.kind === kind ? [r.text] : []));
const changed = (rows: DiffRow[]) => rows.filter((r) => r.kind === "add" || r.kind === "del");

// Rebuilds both sides from the rows the diff gave when nothing is folded: the old side is the context and removed
// lines, the new side the context and added lines.
function sides(rows: DiffRow[]): { before: string[]; after: string[] } {
    const before: string[] = [];
    const after: string[] = [];
    for (const r of rows) {
        if (r.kind === "gap") {
            throw new Error("folded");
        }
        if (r.kind !== "add") {
            before.push(r.text);
        }
        if (r.kind !== "del") {
            after.push(r.text);
        }
    }
    return { before, after };
}

// the length of the longest common subsequence, by the textbook table: what a minimal diff is measured against
function lcs(a: string[], b: string[]): number {
    const t: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
    for (let i = 1; i <= a.length; i++) {
        for (let j = 1; j <= b.length; j++) {
            t[i][j] = a[i - 1] === b[j - 1] ? t[i - 1][j - 1] + 1 : Math.max(t[i - 1][j], t[i][j - 1]);
        }
    }
    return t[a.length][b.length];
}

describe("lineDiff: what changed", () => {
    it("shows an edit in the middle as one removed line and one added line, with both numbers", () => {
        const rows = lineDiff(nl(["a", "b", "c"]), nl(["a", "B", "c"]));
        expect(rows).toEqual([
            { kind: "ctx", text: "a", oldNo: 1, newNo: 1 },
            { kind: "del", text: "b", oldNo: 2 },
            { kind: "add", text: "B", newNo: 2 },
            { kind: "ctx", text: "c", oldNo: 3, newNo: 3 },
        ]);
    });

    it("shows a line added at the end", () => {
        const rows = lineDiff(nl(["a", "b"]), nl(["a", "b", "c"]));
        expect(rows).toEqual([
            { kind: "ctx", text: "a", oldNo: 1, newNo: 1 },
            { kind: "ctx", text: "b", oldNo: 2, newNo: 2 },
            { kind: "add", text: "c", newNo: 3 },
        ]);
    });

    it("shows a line deleted at the start, the new side numbered from its own first line", () => {
        const rows = lineDiff(nl(["a", "b", "c"]), nl(["b", "c"]));
        expect(rows).toEqual([
            { kind: "del", text: "a", oldNo: 1 },
            { kind: "ctx", text: "b", oldNo: 2, newNo: 1 },
            { kind: "ctx", text: "c", oldNo: 3, newNo: 2 },
        ]);
    });

    it("shows a file emptied as every line removed", () => {
        expect(lineDiff(nl(["a", "b"]), "")).toEqual([
            { kind: "del", text: "a", oldNo: 1 },
            { kind: "del", text: "b", oldNo: 2 },
        ]);
    });

    it("shows a file created from nothing as every line added", () => {
        expect(lineDiff("", nl(["a", "b"]))).toEqual([
            { kind: "add", text: "a", newNo: 1 },
            { kind: "add", text: "b", newNo: 2 },
        ]);
    });

    it("has no rows for two empty files", () => {
        expect(lineDiff("", "")).toEqual([]);
    });

    it("keeps a blank line as a line, and a last newline is no line", () => {
        expect(lineDiff("a\n\nb", "a\n\nb\n")).toEqual([
            { kind: "ctx", text: "a", oldNo: 1, newNo: 1 },
            { kind: "ctx", text: "", oldNo: 2, newNo: 2 },
            { kind: "ctx", text: "b", oldNo: 3, newNo: 3 },
        ]);
        expect(lineDiff("\n", "")).toEqual([{ kind: "del", text: "", oldNo: 1 }]);
    });

    it("lists a change's removed lines before its added lines", () => {
        const rows = lineDiff(nl(["a", "b", "c", "d"]), nl(["a", "X", "Y", "d"]));
        expect(rows.map((r) => r.kind)).toEqual(["ctx", "del", "del", "add", "add", "ctx"]);
        expect(texts(rows, "del")).toEqual(["b", "c"]);
        expect(texts(rows, "add")).toEqual(["X", "Y"]);
    });

    it("numbers the two sides apart after lines were added and removed", () => {
        const rows = lineDiff(nl(["a", "b", "c", "d", "e"]), nl(["a", "NEW", "NEW2", "c", "e"]));
        // b is replaced by two lines, d removed: c is old 3 and new 4, e is old 5 and new 5
        const c = rows.find((r) => r.kind === "ctx" && r.text === "c");
        const e = rows.find((r) => r.kind === "ctx" && r.text === "e");
        expect(c).toMatchObject({ oldNo: 3, newNo: 4 });
        expect(e).toMatchObject({ oldNo: 5, newNo: 5 });
    });
});

describe("lineDiff: line endings", () => {
    it("reads \\r\\n against \\n as no change", () => {
        const rows = lineDiff("a\r\nb\r\nc\r\n", "a\nb\nc\n");
        expect(changed(rows)).toEqual([]);
        expect(rows.map((r) => (r.kind === "ctx" ? r.text : "gap"))).toEqual(["a", "b", "c"]);
    });

    it("finds a real change among lines whose endings differ", () => {
        const rows = lineDiff("a\r\nb\r\nc", "a\nB\nc");
        expect(texts(rows, "del")).toEqual(["b"]);
        expect(texts(rows, "add")).toEqual(["B"]);
        // no line carries a stray \r
        expect(rows.some((r) => r.kind !== "gap" && r.text.includes("\r"))).toBe(false);
    });
});

describe("lineDiff: folding unchanged lines", () => {
    it("keeps 3 lines of context each side of a change and folds the rest of a long run", () => {
        const before = nums(40);
        const after = [...before];
        after[19] = "changed"; // line 20
        const rows = lineDiff(nl(before), nl(after));
        expect(rows.map((r) => (r.kind === "gap" ? `gap ${r.hidden}` : `${r.kind} ${r.text}`))).toEqual([
            "gap 16",
            "ctx line 17",
            "ctx line 18",
            "ctx line 19",
            "del line 20",
            "add changed",
            "ctx line 21",
            "ctx line 22",
            "ctx line 23",
            "gap 17",
        ]);
        // the gap hides lines 1 to 16 of both sides: the row after it is line 17 of each
        expect(rows[1]).toMatchObject({ oldNo: 17, newNo: 17 });
    });

    it("folds a run between two changes with 3 lines of context at each end of it", () => {
        const before = nums(30);
        const after = [...before];
        after[4] = "first"; // line 5
        after[24] = "second"; // line 25
        const rows = lineDiff(nl(before), nl(after));
        const kinds = rows.map((r) => (r.kind === "gap" ? `gap ${r.hidden}` : r.kind));
        // lines 1..4 lead (4 <= 6, all shown), 6..24 is 19 lines: 3 + gap 13 + 3, 26..30 trail (5, all shown)
        expect(kinds).toEqual([
            "ctx",
            "ctx",
            "ctx",
            "ctx",
            "del",
            "add",
            "ctx",
            "ctx",
            "ctx",
            "gap 13",
            "ctx",
            "ctx",
            "ctx",
            "del",
            "add",
            "ctx",
            "ctx",
            "ctx",
            "ctx",
            "ctx",
        ]);
    });

    it("does not fold a run that is no longer than twice the context", () => {
        const before = nums(14);
        const after = [...before];
        after[0] = "first";
        after[7] = "second"; // between them lines 2..7: six lines, twice the context; 9..14 trail: six too
        const rows = lineDiff(nl(before), nl(after));
        expect(rows.some((r) => r.kind === "gap")).toBe(false);
        expect(rows.filter((r) => r.kind === "ctx").length).toBe(12);
    });

    it("folds a run of seven between two changes, and the gap says how many lines it hides", () => {
        const before = nums(12);
        const after = [...before];
        after[0] = "first";
        after[8] = "second"; // between them lines 2..8: seven lines, one over twice the context; 10..12 trail
        const rows = lineDiff(nl(before), nl(after));
        const gaps = rows.filter((r) => r.kind === "gap");
        expect(gaps).toEqual([{ kind: "gap", hidden: 1 }]);
    });

    it("takes a context of its own", () => {
        const before = nums(30);
        const after = [...before];
        after[14] = "changed"; // line 15
        const rows = lineDiff(nl(before), nl(after), 1);
        expect(rows.map((r) => (r.kind === "gap" ? `gap ${r.hidden}` : `${r.kind} ${r.text}`))).toEqual([
            "gap 13",
            "ctx line 14",
            "del line 15",
            "add changed",
            "ctx line 16",
            "gap 14",
        ]);
    });

    it("folds a file with no change into one gap, and shows a short one whole", () => {
        expect(lineDiff(nl(nums(10)), nl(nums(10)))).toEqual([{ kind: "gap", hidden: 10 }]);
        expect(lineDiff(nl(nums(4)), nl(nums(4))).map((r) => r.kind)).toEqual(["ctx", "ctx", "ctx", "ctx"]);
    });

    it("hides no changed line: folding only ever takes unchanged ones", () => {
        const before = nums(60);
        const after = [...before];
        for (const i of [3, 30, 31, 57]) {
            after[i] = `edited ${i}`;
        }
        const rows = lineDiff(nl(before), nl(after));
        expect(texts(rows, "del")).toEqual(["line 4", "line 31", "line 32", "line 58"]);
        expect(texts(rows, "add")).toEqual(["edited 3", "edited 30", "edited 31", "edited 57"]);
    });
});

describe("lineDiff: it is a diff", () => {
    it("rebuilds both sides from the rows, for random small files, with the fewest edits", () => {
        // a small alphabet so lines repeat and the diff has ties to break
        let seed = 12345;
        const rand = (n: number) => {
            seed = (seed * 1103515245 + 12345) & 0x7fffffff;
            return seed % n;
        };
        const lineOf = () => String.fromCharCode(97 + rand(4));
        for (let round = 0; round < 400; round++) {
            const a = Array.from({ length: rand(14) }, lineOf);
            const b = Array.from({ length: rand(14) }, lineOf);
            // context large enough that nothing folds, so the rows are the whole diff
            const rows = lineDiff(a.join("\n"), b.join("\n"), 100);
            const rebuilt = sides(rows);
            expect(rebuilt.before).toEqual(a);
            expect(rebuilt.after).toEqual(b);
            expect(changed(rows).length).toBe(a.length + b.length - 2 * lcs(a, b));
        }
    });

    it("numbers each side's rows from 1 up with no number skipped or repeated", () => {
        const a = ["x", "a", "b", "c", "y", "d", "e", "z"];
        const b = ["a", "q", "c", "y", "y", "e", "w", "z"];
        const rows = lineDiff(a.join("\n"), b.join("\n"), 100);
        const old = rows.flatMap((r) => (r.kind !== "gap" && r.kind !== "add" ? [r.oldNo] : []));
        const neu = rows.flatMap((r) => (r.kind !== "gap" && r.kind !== "del" ? [r.newNo] : []));
        expect(old).toEqual(a.map((_, i) => i + 1));
        expect(neu).toEqual(b.map((_, i) => i + 1));
    });
});

describe("lineDiff: large files", () => {
    it("diffs a 20,000-line file with 10 changed lines in under 200 ms", () => {
        const before = nums(20000);
        const after = [...before];
        for (let i = 0; i < 10; i++) {
            after[1000 + i * 1900] = `changed ${i}`;
        }
        const t0 = performance.now();
        const rows = lineDiff(nl(before), nl(after));
        const ms = performance.now() - t0;
        expect(ms).toBeLessThan(200);
        expect(texts(rows, "del").length).toBe(10);
        expect(texts(rows, "add").length).toBe(10);
    });

    it("answers two unrelated 20,000-line files in under 1 s, as every old line removed and every new line added", () => {
        const before = nums(20000, "old");
        const after = nums(20000, "new");
        const t0 = performance.now();
        const rows = lineDiff(nl(before), nl(after));
        const ms = performance.now() - t0;
        expect(ms).toBeLessThan(1000);
        expect(rows.filter((r) => r.kind === "del").length).toBe(20000);
        expect(rows.filter((r) => r.kind === "add").length).toBe(20000);
        expect(rows.some((r) => r.kind === "ctx" || r.kind === "gap")).toBe(false);
        expect(texts(rows, "del")).toEqual(before);
        expect(texts(rows, "add")).toEqual(after);
    });

    it("still finds the unchanged lines between changes just inside the 5,000-edit limit", () => {
        // every other line of a 4,000-line stretch changed: 2,000 lines, 4,000 edits, 2,000 unchanged lines inside it
        const before = nums(20000);
        const after = [...before];
        const changedAt: number[] = [];
        for (let i = 0; i < 2000; i++) {
            after[8000 + i * 2] = `new ${i}`;
            changedAt.push(8000 + i * 2);
        }
        const rows = lineDiff(nl(before), nl(after));
        expect(texts(rows, "del")).toEqual(changedAt.map((i) => before[i]));
        expect(texts(rows, "add")).toEqual(changedAt.map((i) => after[i]));
    });

    it("gives up past 5,000 edits inside a file: the middle between the first and last change is all removed and all added", () => {
        // every other line of a 6,000-line stretch changed: 3,000 lines, 6,000 edits, so the unchanged lines inside it
        // are not found; the 8,000 lines before it and the 6,000 after it are still unchanged
        const before = nums(20000);
        const after = [...before];
        for (let i = 0; i < 3000; i++) {
            after[8000 + i * 2] = `new ${i}`;
        }
        const t0 = performance.now();
        const rows = lineDiff(nl(before), nl(after));
        expect(performance.now() - t0).toBeLessThan(1000);
        // from the first changed line to the last one
        expect(texts(rows, "del")).toEqual(before.slice(8000, 8000 + 2 * 2999 + 1));
        expect(texts(rows, "add")).toEqual(after.slice(8000, 8000 + 2 * 2999 + 1));
    });
});
