// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    dailyTip,
    MISTAKE_KINDS,
    mistakeLabel,
    mistakeTable,
    TIP_SECTIONS,
    tipById,
    tipForKind,
    TIPS,
    tipsOfSection,
} from "./studytips";

const count = (patch: Partial<StudyMistakeCount> & { kind: string }): StudyMistakeCount => ({
    week: 0,
    total: 0,
    ...patch,
});

// the kind ids pkg/study/kinds.go knows; `other` has a label and no tip
const GO_KIND_IDS = ["article", "plural", "third-s", "tense", "literal", "preposition", "word-order", "other"];
const GO_KIND_LABELS: Record<string, string> = {
    article: "Articles (a/the)",
    plural: "Plurals",
    "third-s": "Third-person -s",
    tense: "Tense",
    literal: "Word-for-word translation",
    preposition: "Prepositions",
    "word-order": "Word order",
    other: "Other",
};

describe("the catalogue", () => {
    it("has the five sections of the spec, in order", () => {
        expect(TIP_SECTIONS.map((s) => s.id)).toEqual(["reading", "words", "mistakes", "writing", "routine"]);
        for (const s of TIP_SECTIONS) {
            expect(s.heading).not.toBe("");
        }
    });

    it("gives every tip a unique id, a known section and text", () => {
        const ids = TIPS.map((t) => t.id);
        expect(new Set(ids).size).toBe(ids.length);
        const sections = new Set(TIP_SECTIONS.map((s) => s.id));
        for (const t of TIPS) {
            expect(sections.has(t.section), t.id).toBe(true);
            expect(t.title.trim(), t.id).not.toBe("");
            expect(t.body.trim(), t.id).not.toBe("");
            expect(t.summary.trim(), t.id).not.toBe("");
        }
    });

    it("keeps every section non-empty, and lists a section's tips in catalogue order", () => {
        for (const s of TIP_SECTIONS) {
            expect(tipsOfSection(s.id).length, s.id).toBeGreaterThan(0);
        }
        expect(tipsOfSection("routine").map((t) => t.id)).toEqual(["routine-20min"]);
        expect(tipsOfSection("reading").map((t) => t.id)).toEqual([
            "read-skim",
            "read-guess",
            "read-second-time",
            "read-long-sentence",
            "read-reread",
        ]);
        expect(tipsOfSection("words").map((t) => t.id)).toEqual([
            "words-chunks",
            "words-sentence",
            "words-spaced",
            "words-own-sentence",
        ]);
    });

    it("has the ids decision 5 names, which later tasks and Go point at", () => {
        for (const id of [
            "read-skim",
            "read-guess",
            "read-second-time",
            "read-long-sentence",
            "read-reread",
            "words-chunks",
            "words-sentence",
            "words-spaced",
            "words-own-sentence",
            "write-direct",
            "write-compare",
            "write-shadowing",
            "write-debug-aloud",
            "routine-20min",
        ]) {
            expect(tipById(id)?.id, id).toBe(id);
        }
    });

    it("finds a tip by id, and nothing for an unknown one", () => {
        expect(tipById("read-skim")?.section).toBe("reading");
        expect(tipById("nope")).toBeNull();
        expect(tipById("")).toBeNull();
        expect(tipById(undefined)).toBeNull();
    });
});

describe("MISTAKE_KINDS", () => {
    it("covers the seven kinds with tips, in the order of the Go ids", () => {
        expect(MISTAKE_KINDS.map((k) => k.kind)).toEqual(GO_KIND_IDS.filter((id) => id !== "other"));
    });

    it("resolves every tipId to a tip of the Mistakes section", () => {
        for (const k of MISTAKE_KINDS) {
            const tip = tipById(k.tipId);
            expect(tip, k.tipId).not.toBeNull();
            expect(tip?.section).toBe("mistakes");
            expect(k.tipId).toBe(`mistake-${k.kind}`);
        }
        expect(tipsOfSection("mistakes").map((t) => t.id)).toEqual(MISTAKE_KINDS.map((k) => k.tipId));
    });

    it("writes the labels of pkg/study/kinds.go", () => {
        for (const k of MISTAKE_KINDS) {
            expect(k.label).toBe(GO_KIND_LABELS[k.kind]);
        }
    });

    it("has a sample that is a real slip and its fix", () => {
        for (const k of MISTAKE_KINDS) {
            expect(k.sampleWrong.trim(), k.kind).not.toBe("");
            expect(k.sampleRight.trim(), k.kind).not.toBe("");
            expect(k.sampleWrong, k.kind).not.toBe(k.sampleRight);
        }
        const article = MISTAKE_KINDS.find((k) => k.kind === "article");
        expect(article?.sampleWrong).toBe("I fixed bug in parser");
        expect(article?.sampleRight).toBe("I fixed a bug in the parser");
    });
});

describe("tipForKind", () => {
    it("gives the tip of a kind that has one", () => {
        expect(tipForKind("article")?.id).toBe("mistake-article");
        expect(tipForKind("third-s")?.id).toBe("mistake-third-s");
        expect(tipForKind("word-order")?.id).toBe("mistake-word-order");
    });

    it("gives null for other, an unknown kind, free text and nothing", () => {
        expect(tipForKind("other")).toBeNull();
        expect(tipForKind("missing the")).toBeNull();
        expect(tipForKind("")).toBeNull();
        expect(tipForKind(undefined)).toBeNull();
    });
});

describe("mistakeLabel", () => {
    it("gives the label of each kind id, other included", () => {
        for (const id of GO_KIND_IDS) {
            expect(mistakeLabel(id)).toBe(GO_KIND_LABELS[id]);
        }
    });

    it("gives any other text back unchanged, so an old note still reads", () => {
        expect(mistakeLabel("is + verb")).toBe("is + verb");
        expect(mistakeLabel("Past tense in stories")).toBe("Past tense in stories");
        // a label Go already wrote (the Today summary line) is not a kind id either
        expect(mistakeLabel("Plurals")).toBe("Plurals");
        expect(mistakeLabel("")).toBe("");
    });
});

describe("mistakeTable", () => {
    it("lists the seven kinds with tips, and never other", () => {
        const rows = mistakeTable([count({ kind: "other", total: 9, week: 4 })]);
        expect(rows.map((r) => r.kind).sort()).toEqual(MISTAKE_KINDS.map((k) => k.kind).sort());
    });

    it("sorts by total, most repeated first, and keeps the catalogue order on a tie", () => {
        const rows = mistakeTable([
            count({ kind: "tense", total: 2, wrong: "Yesterday it crash", right: "Yesterday it crashed" }),
            count({ kind: "plural", total: 7, wrong: "two test", right: "two tests" }),
            count({ kind: "literal", total: 2, wrong: "It has bug", right: "There is a bug" }),
        ]);
        expect(rows.map((r) => r.kind)).toEqual([
            "plural",
            // tense and literal tie on 2: the catalogue puts tense before literal
            "tense",
            "literal",
            // the kinds the person never made follow, in catalogue order
            "article",
            "third-s",
            "preposition",
            "word-order",
        ]);
        expect(rows.map((r) => r.total)).toEqual([7, 2, 2, 0, 0, 0, 0]);
    });

    it("shows the person's own wrong and right when the kind has a real example", () => {
        const [row] = mistakeTable([
            count({ kind: "article", total: 3, week: 1, wrong: "I merged PR", right: "I merged the PR" }),
        ]);
        expect(row).toMatchObject({
            kind: "article",
            label: "Articles (a/the)",
            tipId: "mistake-article",
            total: 3,
            week: 1,
            wrong: "I merged PR",
            right: "I merged the PR",
            sample: false,
        });
    });

    it("falls back to the sample for a kind with no example, and says so", () => {
        const rows = mistakeTable([count({ kind: "plural", total: 4, wrong: "two test", right: "two tests" })]);
        const article = rows.find((r) => r.kind === "article");
        expect(article).toMatchObject({
            wrong: "I fixed bug in parser",
            right: "I fixed a bug in the parser",
            sample: true,
            total: 0,
        });
        expect(rows.find((r) => r.kind === "plural")?.sample).toBe(false);
    });

    it("falls back to the sample when a counted kind has no usable example", () => {
        const rows = mistakeTable([
            // counted, but the example is missing or half of it is blank
            count({ kind: "tense", total: 5 }),
            count({ kind: "literal", total: 3, wrong: "   ", right: "There is a bug" }),
            count({ kind: "article", total: 2, wrong: "I merged PR", right: "" }),
        ]);
        for (const kind of ["tense", "literal", "article"]) {
            const row = rows.find((r) => r.kind === kind);
            const k = MISTAKE_KINDS.find((m) => m.kind === kind);
            expect(row?.sample, kind).toBe(true);
            expect(row?.wrong, kind).toBe(k?.sampleWrong);
            expect(row?.right, kind).toBe(k?.sampleRight);
        }
        // the count still shows, the example is the only thing replaced
        expect(rows.map((r) => r.total).slice(0, 3)).toEqual([5, 3, 2]);
    });

    it("draws the sample table when nothing has been counted, and when nothing was read", () => {
        for (const mistakes of [[], undefined, null]) {
            const rows = mistakeTable(mistakes);
            expect(rows.map((r) => r.kind)).toEqual(MISTAKE_KINDS.map((k) => k.kind));
            expect(rows.every((r) => r.sample && r.total === 0 && r.week === 0)).toBe(true);
        }
    });

    it("ignores a kind it has no row for", () => {
        const rows = mistakeTable([
            count({ kind: "is + verb", total: 8, wrong: "a", right: "b" }),
            count({ kind: "tense", total: 1, wrong: "x", right: "y" }),
        ]);
        expect(rows).toHaveLength(MISTAKE_KINDS.length);
        expect(rows[0]).toMatchObject({ kind: "tense", total: 1 });
    });
});

describe("dailyTip", () => {
    // days since the epoch: 2026-12-09 is 20796 (even), 12-10 is odd, 12-11 even, 12-12 odd
    const EVEN = "2026-12-11";
    const EVEN_NEXT = "2026-12-09";
    const ODD = "2026-12-10";
    const ODD_NEXT = "2026-12-12";
    const slip = [
        count({ kind: "plural", week: 1, total: 9, wrong: "a", right: "b" }),
        count({ kind: "tense", week: 3, total: 4, wrong: "c", right: "d" }),
        count({ kind: "article", week: 2, total: 5, wrong: "e", right: "f" }),
    ];

    it("gives the tip of the kind repeated most this week on an even day", () => {
        expect(dailyTip(EVEN, slip).id).toBe("mistake-tense");
        expect(dailyTip(EVEN_NEXT, slip).id).toBe("mistake-tense");
    });

    it("breaks a tie on the week by the total, then the catalogue order", () => {
        const tie = [
            count({ kind: "article", week: 2, total: 3 }),
            count({ kind: "plural", week: 2, total: 6 }),
            count({ kind: "tense", week: 2, total: 6 }),
        ];
        expect(dailyTip(EVEN, tie).id).toBe("mistake-plural");
    });

    it("rotates through the catalogue on an odd day, by day number, whatever the person got wrong", () => {
        const a = dailyTip(ODD, slip);
        const b = dailyTip(ODD_NEXT, slip);
        expect(a.id).not.toBe(b.id);
        expect(a.id).toBe(dailyTip(ODD, []).id);
        // odd days are two apart, and 2 is coprime to the 21 tips, so every tip comes round
        const seen = new Set<string>();
        const first = Date.UTC(2026, 11, 10);
        for (let i = 0; i < TIPS.length; i++) {
            const d = new Date(first + 2 * i * 86400000).toISOString().slice(0, 10);
            seen.add(dailyTip(d, []).id);
        }
        expect(seen.size).toBe(TIPS.length);
    });

    it("rotates on an even day too when no kind qualifies", () => {
        const none = [
            // one slip in the week is not a pattern, and other has no tip
            count({ kind: "article", week: 1, total: 8 }),
            count({ kind: "other", week: 6, total: 9 }),
        ];
        const a = dailyTip(EVEN, none);
        expect(a.id).toBe(dailyTip(EVEN, []).id);
        expect(a.id).not.toBe(dailyTip(EVEN, slip).id);
        expect(dailyTip(EVEN, none).id).not.toBe(dailyTip("2026-12-13", none).id);
    });

    it("is the same tip all day, and again for the same date and mistakes", () => {
        expect(dailyTip(EVEN, slip)).toBe(dailyTip(EVEN, [...slip].reverse()));
        expect(dailyTip(ODD, slip)).toBe(dailyTip(ODD, slip));
        expect(dailyTip(ODD, undefined)).toBe(dailyTip(ODD, []));
    });

    it("alternates between the person's slip and the rotation, day after day", () => {
        const days = ["2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14"];
        const kinds = days.map((d) => dailyTip(d, slip).id === "mistake-tense");
        expect(kinds).toEqual([true, false, true, false, true, false]);
    });

    it("keeps alternating over a new year, since the day number does not restart", () => {
        expect(dailyTip("2026-12-31", slip).id).toBe("mistake-tense");
        expect(dailyTip("2027-01-01", slip).id).not.toBe("mistake-tense");
        expect(dailyTip("2027-01-02", slip).id).toBe("mistake-tense");
    });

    it("answers a tip for a date it cannot read", () => {
        for (const d of ["", "today", "2026-13-40x", "10/12/2026"]) {
            expect(tipById(dailyTip(d, slip).id)).not.toBeNull();
        }
    });
});
