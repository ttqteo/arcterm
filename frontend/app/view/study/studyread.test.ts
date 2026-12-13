// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    aheadLine,
    blockKind,
    canCheckRead,
    fromLabel,
    gotLine,
    readHeader,
    readMinutes,
    readStage,
} from "./studyread";

function read(over: Partial<StudyRead>): StudyRead {
    return { date: "2026-12-13", ...over };
}

describe("readMinutes", () => {
    it("is the words over 80 a minute, rounded, at least 1", () => {
        expect(readMinutes(0)).toBe(1);
        expect(readMinutes(79)).toBe(1);
        expect(readMinutes(340)).toBe(4);
        expect(readMinutes(600)).toBe(8);
    });
});

describe("fromLabel", () => {
    it("names today and yesterday, and any other day by its weekday and date", () => {
        expect(fromLabel("2026-12-13", "2026-12-13")).toBe("today");
        expect(fromLabel("2026-12-12", "2026-12-13")).toBe("yesterday");
        // 8 Dec 2026 is a Tuesday
        expect(fromLabel("2026-12-08", "2026-12-13")).toBe("Tue 8 Dec");
        expect(fromLabel("2026-12-07", "2026-12-13")).toBe("Mon 7 Dec");
    });

    it("counts yesterday over a month and a year boundary", () => {
        expect(fromLabel("2026-11-30", "2026-12-01")).toBe("yesterday");
        expect(fromLabel("2025-12-31", "2026-01-01")).toBe("yesterday");
    });
});

describe("readHeader", () => {
    it("names the project, the day, the words and the minutes", () => {
        const r = read({ from: "2026-12-12", project: "arcterm", words: 340 });
        expect(readHeader(r, "2026-12-13")).toEqual({
            title: "A reply in arcterm, from yesterday",
            meta: "340 words · about 4 min",
        });
    });

    it("leaves the project out when the reply has none", () => {
        const r = read({ from: "2026-12-12", words: 340 });
        expect(readHeader(r, "2026-12-13").title).toBe("A reply from yesterday");
    });

    it("reads a reply kept today as from today", () => {
        const r = read({ from: "2026-12-13", project: "arcterm", words: 200 });
        expect(readHeader(r, "2026-12-13")).toEqual({
            title: "A reply in arcterm, from today",
            meta: "200 words · about 3 min",
        });
    });
});

describe("gotLine", () => {
    it("says how much of the main point the summary named", () => {
        expect(gotLine("yes")).toBe("You got the main point.");
        expect(gotLine("partly")).toBe("You got part of it.");
        expect(gotLine("no")).toBe("Not quite.");
    });

    it("says nothing for anything else", () => {
        expect(gotLine("maybe")).toBe("");
        expect(gotLine("")).toBe("");
    });
});

const blocks4 = ["One.", "Two.", "Three.", "Four."];

describe("readStage", () => {
    it("is loading until a read has arrived, and none for a day with no blocks", () => {
        expect(readStage(null, 0, false)).toEqual({ kind: "loading" });
        expect(readStage(read({}), 0, false)).toEqual({ kind: "none" });
        expect(readStage(read({ blocks: [] }), 0, false)).toEqual({ kind: "none" });
    });

    it("reads one part at a time, saying how many parts are still ahead", () => {
        expect(readStage(read({ blocks: blocks4 }), 0, false)).toEqual({ kind: "reading", at: 0, ahead: 3 });
        expect(readStage(read({ blocks: blocks4 }), 3, false)).toEqual({ kind: "reading", at: 3, ahead: 0 });
    });

    it("asks for the summary past the last block", () => {
        expect(readStage(read({ blocks: blocks4 }), 4, false)).toEqual({ kind: "summary" });
        expect(readStage(read({ blocks: blocks4 }), 9, false)).toEqual({ kind: "summary" });
    });

    it("keeps a place that is before the first block at the first", () => {
        expect(readStage(read({ blocks: blocks4 }), -2, false)).toEqual({ kind: "reading", at: 0, ahead: 3 });
    });

    it("shows the result of a checked read, and Read it again shows every block with the result kept", () => {
        const done = read({ blocks: blocks4, done: true, got: "yes", main: "It was about X." });
        expect(readStage(done, 0, false)).toEqual({ kind: "result" });
        expect(readStage(done, 4, false)).toEqual({ kind: "result" });
        expect(readStage(done, 4, true)).toEqual({ kind: "reading", at: 4, ahead: 0 });
        // an app restart starts the place again from the top, and Read it again still shows the whole text
        expect(readStage(done, 0, true)).toEqual({ kind: "reading", at: 4, ahead: 0 });
    });
});

describe("canCheckRead", () => {
    it("keeps Check off, with no line, under 3 words", () => {
        expect(canCheckRead("")).toEqual({ ok: false, why: null });
        expect(canCheckRead("two words")).toEqual({ ok: false, why: null });
        expect(canCheckRead("  two   words \n")).toEqual({ ok: false, why: null });
    });

    it("takes 3 to 60 words", () => {
        expect(canCheckRead("It is about caching.")).toEqual({ ok: true, why: null });
        expect(canCheckRead("one two three")).toEqual({ ok: true, why: null });
        expect(canCheckRead(Array(60).fill("word").join(" "))).toEqual({ ok: true, why: null });
    });

    it("refuses 61 words with the line that says why", () => {
        expect(canCheckRead(Array(61).fill("word").join(" "))).toEqual({
            ok: false,
            why: "One or two sentences are enough (60 words at most)",
        });
    });
});

describe("blockKind", () => {
    it("tells a fenced code block and a table from text, which Listen skips", () => {
        expect(blockKind("```ts\nconst a = 1;\n```")).toBe("code");
        expect(blockKind("  ~~~\nls\n~~~")).toBe("code");
        expect(blockKind("| a | b |\n| - | - |\n| 1 | 2 |")).toBe("table");
        expect(blockKind("It reads | like this.")).toBe("text");
        expect(blockKind("A plain paragraph of prose.")).toBe("text");
        expect(blockKind("- one\n- two")).toBe("text");
    });
});

describe("aheadLine", () => {
    it("counts the parts the eye cannot see yet", () => {
        expect(aheadLine(1)).toBe("1 more part");
        expect(aheadLine(3)).toBe("3 more parts");
    });
});
