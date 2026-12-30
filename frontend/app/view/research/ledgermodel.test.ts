// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    absPath,
    entryErrors,
    entryLines,
    foldText,
    gapText,
    moveSelection,
    passageBlocks,
    resolveSelection,
    rowsOf,
    rowStatus,
    ruleHeading,
    ruleVersions,
    showsQuotes,
    sortExperiments,
    textBlocks,
    viewState,
} from "./ledgermodel";

const NOW = new Date(2026, 11, 30).getTime();

const question = (result: string, extra: Partial<ResearchQuestion> = {}): ResearchQuestion => ({
    ask: "q",
    result,
    errors: [],
    ...extra,
});

const experiment = (id: string, extra: Partial<ResearchExperiment> = {}): ResearchExperiment => ({
    id,
    title: id,
    questions: [question("met")],
    limits: [],
    conclusion: [],
    rule: [],
    forbidden: [],
    errors: [],
    ...extra,
});

const pending = (id: string, extra: Partial<ResearchExperiment> = {}) =>
    experiment(id, { pending: true, questions: [question("pending")], ...extra });

const ledger = (extra: Partial<ResearchLedger> = {}): ResearchLedger => ({
    root: "/repo",
    file: "/repo/.arc/research.yaml",
    stamp: "s",
    experiments: [experiment("1")],
    gaps: [],
    problems: [],
    papers: [],
    ...extra,
});

describe("viewState", () => {
    it.each([
        ["loading", null, null],
        ["failed", null, "timeout"],
        ["shown", ledger(), null],
        ["shown", ledger(), "timeout"],
        ["gone", ledger({ missing: true, experiments: [] }), null],
        ["broken", ledger({ error: "bad yaml", experiments: [] }), null],
        ["empty", ledger({ experiments: [] }), null],
    ] as const)("is %s", (want, held, error) => {
        expect(viewState(held, error)).toBe(want);
    });
});

describe("sortExperiments", () => {
    it("puts the newest day first and those with no day after them in file order", () => {
        const sorted = sortExperiments([
            experiment("none-a"),
            experiment("old", { dayts: 100 }),
            experiment("none-b"),
            experiment("new", { dayts: 200 }),
        ]);
        expect(sorted.map((e) => e.id)).toEqual(["new", "old", "none-a", "none-b"]);
    });
});

describe("rowsOf", () => {
    it("keys a repeated id apart, the first in the file keeping the id", () => {
        const rows = rowsOf([experiment("a", { title: "first" }), experiment("a", { title: "second", dayts: 5 })]);
        expect(rows.map((r) => [r.key, r.experiment.title])).toEqual([
            ["a#2", "second"],
            ["a", "first"],
        ]);
    });
});

describe("rowStatus", () => {
    it.each([
        ["Met", "done", experiment("a")],
        ["Not met", "done", experiment("a", { questions: [question("not_met"), question("not_met")] })],
        ["Described only", "done", experiment("a", { questions: [question("described")] })],
        [
            "1 met, 2 described",
            "done",
            experiment("a", { questions: [question("described"), question("met"), question("described")] }),
        ],
        ["1 not met, 1 pending", "done", experiment("a", { questions: [question("not_met"), question("pending")] })],
        ["Signed, no result yet", "pending", pending("a", { signed: { hash: "abc", ts: 1 } })],
        ["Draft, no result yet", "pending", pending("a")],
        ["Has an error", "error", experiment("a", { errors: ["no title"] })],
        ["Has an error", "error", experiment("a", { questions: [question("met", { errors: ["not there"] })] })],
        ["Has an error", "error", experiment("a", { conclusion: [{ where: "x", text: "", error: "nothing" }] })],
    ] as const)("says %s", (text, state, e) => {
        expect(rowStatus(e)).toMatchObject({ text, state });
    });

    it("colors only a plain met or not met", () => {
        expect(rowStatus(experiment("a")).tone).toBe("success");
        expect(rowStatus(experiment("a", { questions: [question("not_met")] })).tone).toBe("error");
        expect(rowStatus(experiment("a", { questions: [question("met"), question("not_met")] })).tone).toBe("muted");
    });
});

describe("entryLines", () => {
    const at = new Date(2026, 11, 25, 14, 57).getTime();

    it("signed: when, read, and the rule check", () => {
        const e = experiment("a", {
            signed: { hash: "7be03d1c2", ts: at },
            rulecheck: "unchanged",
            readon: "2026-12-26 09:33",
        });
        expect(entryLines(e, NOW)).toEqual({
            signed: "Signed 25/12, 14:57",
            read: "Read 26/12, 09:33",
            check: "unchanged",
            checkText: "Rule unchanged since signing",
        });
    });

    it("signed and changed", () => {
        const e = experiment("a", { signed: { hash: "abc", ts: at }, rulecheck: "changed" });
        expect(entryLines(e, NOW)).toMatchObject({ check: "changed", checkText: "Rule changed since signing" });
    });

    it("signed with an unknown commit: the hash as written, never a pass or an after-the-fact line", () => {
        const e = experiment("a", { signed: { hash: "deadbee", ts: 0 }, rulecheck: "unknown" });
        expect(entryLines(e, NOW)).toMatchObject({
            signed: "Signed deadbee",
            check: "unknown",
            checkText: "The signed rule could not be compared",
        });
    });

    it("unsigned with a result", () => {
        expect(entryLines(experiment("a"), NOW)).toEqual({
            check: "unsigned",
            checkText: "Limits written after the result was seen",
        });
    });

    it("signed and pending says so beside the rule check", () => {
        const e = pending("a", { signed: { hash: "abc", ts: at }, rulecheck: "unchanged" });
        expect(entryLines(e, NOW)).toMatchObject({ check: "unchanged", pending: "Signed, no result yet" });
    });

    it("a draft", () => {
        expect(entryLines(pending("a"), NOW)).toEqual({ check: "draft", checkText: "Draft, no result yet" });
    });
});

describe("selection", () => {
    const ids = ["a", "b", "c"];

    it("is the first row at open", () => {
        expect(resolveSelection(ids, null)).toEqual({ id: "a", index: 0 });
    });

    it("holds by id when the list is read again", () => {
        expect(resolveSelection(["z", "a", "b"], { id: "b", index: 1 })).toEqual({ id: "b", index: 2 });
    });

    it("takes the row at the old place when the entry is removed", () => {
        expect(resolveSelection(["a", "c"], { id: "b", index: 1 })).toEqual({ id: "c", index: 1 });
        expect(resolveSelection(["a", "b"], { id: "c", index: 2 })).toEqual({ id: "b", index: 1 });
    });

    it("is nothing with no rows", () => {
        expect(resolveSelection([], { id: "b", index: 1 })).toBeNull();
    });

    it("moves with the keys and stops at the ends", () => {
        expect(moveSelection(ids, "a", "ArrowDown")).toEqual({ id: "b", index: 1 });
        expect(moveSelection(ids, "a", "ArrowUp")).toEqual({ id: "a", index: 0 });
        expect(moveSelection(ids, "c", "ArrowDown")).toEqual({ id: "c", index: 2 });
        expect(moveSelection(ids, "b", "Home")).toEqual({ id: "a", index: 0 });
        expect(moveSelection(ids, "b", "End")).toEqual({ id: "c", index: 2 });
        expect(moveSelection(ids, "a", "x")).toBeNull();
    });
});

describe("rule", () => {
    const passage: ResearchPassage = { where: "P 1", text: "now text", signedtext: "signed text" };

    it("has a column heading only when a question quotes it", () => {
        const quoted = [question("met", { rule: "p under 0.05" })];
        expect(ruleHeading(experiment("a"))).toBeNull();
        expect(ruleHeading(experiment("a", { questions: quoted }))).toBe("Rule");
        expect(ruleHeading(experiment("a", { questions: quoted, signed: { hash: "a", ts: 0 } }))).toBe(
            "Rule, signed before the run"
        );
    });

    it("hides the quotes of a question in error", () => {
        expect(showsQuotes(question("met"))).toBe(true);
        expect(showsQuotes(question("met", { errors: ["not found"] }))).toBe(false);
    });

    it("shows both texts when it changed", () => {
        const e = experiment("a", { rule: [passage], signed: { hash: "a", ts: 1 }, rulecheck: "changed" });
        expect(ruleVersions(e).map((v) => [v.kind, v.passages[0].text])).toEqual([
            ["signed", "signed text"],
            ["now", "now text"],
        ]);
    });

    it("shows one text otherwise, named by whether it is the signed one", () => {
        const same = { where: "P 1", text: "now text" };
        const signed = experiment("a", { rule: [same], signed: { hash: "a", ts: 1 }, rulecheck: "unchanged" });
        expect(ruleVersions(signed).map((v) => v.kind)).toEqual(["signed"]);
        const unknown = experiment("a", { rule: [same], signed: { hash: "a", ts: 0 }, rulecheck: "unknown" });
        expect(ruleVersions(unknown).map((v) => v.kind)).toEqual(["now"]);
        expect(ruleVersions(experiment("a", { rule: [same] })).map((v) => v.kind)).toEqual(["now"]);
        expect(ruleVersions(experiment("a"))).toEqual([]);
    });

    it("gives the passages a quote is looked up in, as signed", () => {
        expect(passageBlocks([passage], "signed")[0].text).toBe("signed text");
        expect(passageBlocks([passage], "now")[0].text).toBe("now text");
    });
});

describe("entryErrors", () => {
    it("adds a rule passage's error the entry does not already say", () => {
        const e = experiment("a", {
            errors: ["rule: commit not found"],
            rule: [
                { where: "a", text: "", error: "commit not found" },
                { where: "b", text: "", error: "no section 3" },
            ],
        });
        expect(entryErrors(e)).toEqual(["rule: commit not found", "no section 3"]);
    });
});

describe("text", () => {
    it("folds a long text at a line end and leaves a short one whole", () => {
        expect(foldText("short")).toEqual({ head: "short", tail: null });
        const lines = Array.from({ length: 20 }, (_, i) => `line ${i}`);
        const folded = foldText(lines.join("\n"));
        expect(folded.head).toBe(lines.slice(0, 8).join("\n"));
        expect(folded.tail).toBe(lines.slice(8).join("\n"));
    });

    it("cuts before the line that would pass 600 characters, so a table row stays whole", () => {
        const row = `| 12.38 | ${"n".repeat(80)} |`;
        const text = [`${"word ".repeat(108).trimEnd()}`, "| id | numbers |", row, row, "after"].join("\n");
        expect(text.indexOf(row)).toBeLessThan(600);
        expect(text.indexOf(row) + row.length).toBeGreaterThan(600);
        const { head, tail } = foldText(text);
        expect(`${head}\n${tail}`).toBe(text);
        expect(head.endsWith("| id | numbers |")).toBe(true);
        expect(tail).toBe([row, row, "after"].join("\n"));
    });

    it("always shows at least one line, however long", () => {
        const long = "word ".repeat(300);
        expect(foldText(long)).toEqual({ head: long, tail: null });
        expect(foldText(`${long}\nrest`)).toEqual({ head: long, tail: "rest" });
    });

    it("keeps the blank line at the end of a prose block, which a pre-wrap box would not draw", () => {
        expect(textBlocks("before\n\n| a |\n\n| b |")).toEqual([
            { table: false, text: "before\n\n" },
            { table: true, text: "| a |" },
            { table: false, text: "\n" },
            { table: true, text: "| b |" },
        ]);
    });

    it("sets a table's lines apart from the prose", () => {
        expect(textBlocks("before\n| a | b |\n|---|---|\nafter")).toEqual([
            { table: false, text: "before" },
            { table: true, text: "| a | b |\n|---|---|" },
            { table: false, text: "after" },
        ]);
    });

    it("joins a passage's file to the root, and keeps an absolute one", () => {
        expect(absPath("/repo/", "a/b.md")).toBe("/repo/a/b.md");
        expect(absPath("D:\\repo", "a/b.md")).toBe("D:\\repo/a/b.md");
        expect(absPath("/repo", "/x/b.md")).toBe("/x/b.md");
        expect(absPath("/repo", "C:/x/b.md")).toBe("C:/x/b.md");
    });

    it("words a gap by the file's name", () => {
        expect(gapText({ id: "12.39", title: "t", file: "results/PREREG.md", line: 3 })).toBe(
            "12.39 is in PREREG.md but not in the ledger"
        );
    });
});
