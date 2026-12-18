// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { HistoryRow } from "./brainstormmodel";
import { decidedRowOpen, justNowKey, pickedLines, recordJustNowOpen, toggleDecidedRow } from "./decidedrows";

const row = (key: string, over: Partial<HistoryRow> = {}): HistoryRow => ({
    key,
    kind: "question",
    dropped: false,
    label: "Q1",
    q: "Q",
    options: [],
    judged: false,
    why: null,
    reasons: false,
    answer: null,
    ownWords: false,
    into: [],
    unseen: false,
    ...over,
});
const opt = (label: string, picked = false) => ({ label, detail: "", picked, agentPick: false });

describe("justNowKey", () => {
    it("marks the newest answered question, the agent working or not", () => {
        expect(justNowKey([row("question:2"), row("question:1"), row("recon:0", { kind: "recon" })])).toBe(
            "question:2"
        );
    });

    it("skips a question dropped after pushback, and recon", () => {
        expect(justNowKey([row("question:3", { dropped: true }), row("question:1")])).toBe("question:1");
        expect(justNowKey([row("recon:0", { kind: "recon" })])).toBeNull();
        expect(justNowKey([])).toBeNull();
    });
});

describe("which decided rows are open", () => {
    it("starts every row closed but the just-now one", () => {
        expect(decidedRowOpen({}, "question:2", "question:2")).toBe(true);
        expect(decidedRowOpen({}, "question:1", "question:2")).toBe(false);
    });

    it("records the just-now row once, so it stays open after the mark moves on", () => {
        const first = recordJustNowOpen({}, "question:1");
        expect(first).toEqual({ "question:1": true });
        // the next answer lands: question 2 is just now, and question 1 stays open
        const next = recordJustNowOpen(first, "question:2");
        expect(decidedRowOpen(next, "question:1", "question:2")).toBe(true);
        expect(decidedRowOpen(next, "question:2", "question:2")).toBe(true);
    });

    it("never reopens a just-now row the person closed", () => {
        const closed = toggleDecidedRow(recordJustNowOpen({}, "question:2"), "question:2", "question:2");
        expect(closed).toEqual({ "question:2": false });
        expect(recordJustNowOpen(closed, "question:2")).toBe(closed);
        expect(decidedRowOpen(closed, "question:2", "question:2")).toBe(false);
    });

    it("keeps a row the person opened open", () => {
        const opened = toggleDecidedRow({}, "question:1", "question:2");
        expect(decidedRowOpen(opened, "question:1", "question:2")).toBe(true);
        expect(decidedRowOpen(opened, "question:1", "question:3")).toBe(true);
    });

    it("records nothing with nothing answered", () => {
        const open = {};
        expect(recordJustNowOpen(open, null)).toBe(open);
    });
});

describe("pickedLines", () => {
    it("is the picked option", () => {
        expect(pickedLines(row("q", { options: [opt("A"), opt("B", true)] }))).toEqual(["B"]);
    });

    it("gives each picked answer of a multi question its line, in the order offered", () => {
        expect(pickedLines(row("q", { options: [opt("A", true), opt("B"), opt("C", true)] }))).toEqual(["A", "C"]);
    });

    it("is the answer in the person's own words when it was none of the options", () => {
        expect(pickedLines(row("q", { options: [opt("A")], answer: "Neither", ownWords: true }))).toEqual(["Neither"]);
    });

    it("is nothing for a question dropped after pushback", () => {
        expect(pickedLines(row("q", { dropped: true, options: [opt("A")] }))).toEqual([]);
    });
});
