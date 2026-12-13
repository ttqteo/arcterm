// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { fromLabel, gotLine, readHeader, readMinutes } from "./studyread";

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
