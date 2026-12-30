// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    accentPaper,
    againstLabel,
    checkState,
    notes,
    outOfDate,
    reportedTotal,
    sentencesFor,
    staleSince,
} from "./papercheckmodel";

const at = (d: number, h = 0, min = 0) => new Date(2026, 11, d, h, min).getTime();
const now = at(30, 12);

const sentence = (over: Partial<ResearchSentence> = {}): ResearchSentence => ({
    key: "k",
    quote: "The set solves 52 cases.",
    line: 10,
    restson: "12.40",
    ...over,
});

const result = (over: Partial<ResearchCheckResult> = {}): ResearchCheckResult => ({
    startts: at(26, 9, 40),
    endts: at(26, 9, 42),
    model: "sonnet",
    changed: [],
    sentences: [],
    leftout: 0,
    notread: [],
    skipped: [],
    ...over,
});

const paper = (over: Partial<ResearchPaper> = {}): ResearchPaper => ({ path: "a.html", abs: "/r/a.html", ...over });

describe("a paper's check state", () => {
    it("is never before a first result", () => {
        expect(checkState(paper())).toBe("never");
    });

    it("is clean with no sentence reported, fine and ignored ones aside", () => {
        const fine = sentence({ fine: true });
        const ignored = sentence({ breaks: "12.41", ignored: true });
        expect(checkState(paper({ result: result({ sentences: [fine, ignored] }) }))).toBe("clean");
    });

    it("is reported with one", () => {
        expect(checkState(paper({ result: result({ sentences: [sentence({ breaks: "12.41" })] }) }))).toBe("reported");
    });

    it("is checking while running, whatever the last try said", () => {
        expect(checkState(paper({ running: true, lastend: "failed", result: result() }))).toBe("checking");
    });

    it("says how the last try ended, over the previous result", () => {
        expect(checkState(paper({ lastend: "failed", result: result() }))).toBe("failed");
        expect(checkState(paper({ lastend: "stopped" }))).toBe("stopped");
    });

    it("is still checking for a paper that goes missing while its check runs, so it can be stopped", () => {
        expect(checkState(paper({ running: true, error: "not found" }))).toBe("checking");
    });

    it("is unavailable for a paper that is missing or of another kind", () => {
        expect(checkState(paper({ error: "not found", result: result() }))).toBe("unavailable");
    });
});

describe("the overclaims", () => {
    it("counts a sentence listed against two limits once, and not the ignored or fine ones", () => {
        const sentences = [
            sentence({ key: "1", breaks: "12.41" }),
            sentence({ key: "2", breaks: "12.40" }),
            sentence({ key: "3", line: 20, breaks: "12.41", ignored: true }),
            sentence({ key: "4", line: 30, fine: true }),
        ];
        expect(reportedTotal([paper({ result: result({ sentences }) })])).toBe(1);
    });

    it("adds up across papers, the same words in two counting twice", () => {
        const r = result({ sentences: [sentence({ breaks: "12.41" })] });
        expect(reportedTotal([paper({ result: r }), paper({ path: "b.tex", result: r }), paper()])).toBe(2);
    });
});

describe("the sentences an entry lists", () => {
    const sentences = [
        sentence({ key: "fine", line: 1, fine: true }),
        sentence({ key: "breaks", line: 2, restson: "12.40", breaks: "12.41" }),
        sentence({ key: "rests", line: 3, restson: "12.41", breaks: "12.35" }),
        sentence({ key: "other", line: 4, restson: "12.35", breaks: "12.35" }),
        sentence({ key: "ignored", line: 5, restson: "12.41", breaks: "12.41", ignored: true }),
        sentence({ key: "fine41", line: 6, restson: "12.41", fine: true }),
    ];
    const papers = [paper({ result: result({ sentences }) }), paper({ path: "b.tex" })];
    const keys = (list: { sentence: ResearchSentence }[]) => list.map((l) => l.sentence.key);

    it("are those resting on it or breaking it, reported first, ignored apart", () => {
        const got = sentencesFor(papers, "12.41");
        expect(keys(got.shown)).toEqual(["breaks", "rests", "fine41"]);
        expect(keys(got.ignored)).toEqual(["ignored"]);
        expect(got.shown[0].paper.path).toBe("a.html");
    });

    it("lists nothing for an entry no sentence names", () => {
        expect(sentencesFor(papers, "12.99")).toEqual({ shown: [], ignored: [] });
    });
});

describe("the accent button", () => {
    const stale = result({ changed: ["the paper"] });

    it("is the first paper out of date or never checked", () => {
        expect(
            accentPaper([paper({ result: result() }), paper({ path: "b", result: stale }), paper({ path: "c" })])
        ).toBe("b");
        expect(accentPaper([paper({ result: result() }), paper({ path: "c" })])).toBe("c");
    });

    it("skips a paper with no button: running or unavailable", () => {
        expect(accentPaper([paper({ running: true }), paper({ path: "b", error: "gone" }), paper({ path: "c" })])).toBe(
            "c"
        );
    });

    it("is none when every result is up to date", () => {
        expect(accentPaper([paper({ result: result() })])).toBeNull();
    });
});

describe("out of date", () => {
    it("names what changed and when the check read it", () => {
        expect(outOfDate(result({ changed: ["the paper"] }), now)).toBe(
            "Out of date: the paper changed after 26/12, 09:40"
        );
        expect(outOfDate(result({ changed: ["the paper", "the ledger"] }), now)).toBe(
            "Out of date: the paper and the ledger changed after 26/12, 09:40"
        );
        expect(outOfDate(result({ changed: ["the paper", "the ledger", "PREREG.md 12.41"] }), now)).toBe(
            "Out of date: the paper, the ledger and PREREG.md 12.41 changed after 26/12, 09:40"
        );
    });

    it("says nothing for a result up to date", () => {
        expect(outOfDate(result(), now)).toBeNull();
    });

    it("dates the card from the oldest stale result", () => {
        const papers = [
            paper({ result: result({ changed: ["the paper"], startts: at(28) }) }),
            paper({ result: result({ changed: ["the ledger"], startts: at(26) }) }),
            paper({ result: result({ startts: at(20) }) }),
        ];
        expect(staleSince(papers)).toBe(at(26));
        expect(staleSince([paper({ result: result() }), paper()])).toBeNull();
    });
});

describe("the lines beside a result", () => {
    it("are none for a whole check", () => {
        expect(notes(result())).toEqual([]);
    });

    it("say what was left out, not read and not held against", () => {
        const got = notes(result({ leftout: 1, notread: ["chapters/method.tex", "numbers.tex"], skipped: ["12.35"] }));
        expect(got).toEqual([
            "1 left out: not found in the paper",
            "Not checked: chapters/method.tex, numbers.tex",
            "Not checked against 12.35: it has an error",
        ]);
        expect(notes(result({ skipped: ["12.35", "12.36"] }))).toEqual([
            "Not checked against 12.35, 12.36: they have errors",
        ]);
    });
});

describe("what a sentence was held against", () => {
    it("is named with the entry that holds it", () => {
        expect(againstLabel(sentence({ breaks: "12.41", againstkind: "limit" }))).toBe("Limit of 12.41");
        expect(againstLabel(sentence({ breaks: "12.41", againstkind: "rule" }))).toBe("Rule of 12.41");
        expect(againstLabel(sentence({ breaks: "12.41", againstkind: "allowed" }))).toBe("Allowed sentence of 12.41");
        expect(againstLabel(sentence({ breaks: "12.41", againstkind: "forbidden" }))).toBe(
            "Must not be written, 12.41"
        );
        expect(againstLabel(sentence({ breaks: "12.37", againstkind: "pending" }))).toBe("12.37 has no result yet");
    });
});
