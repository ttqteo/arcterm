// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { holdStands, SETTLE_MS, widthMove } from "./chatwidthhold";

describe("widthMove", () => {
    const noted = { width: 880, scrollTop: 11581, nearEnd: false };

    it("only notes with nothing noted yet or the same width", () => {
        expect(widthMove(null, { width: 642, scrollTop: 0 }, false)).toBe("note");
        expect(widthMove(noted, { width: 880.4, scrollTop: 11000 }, false)).toBe("note");
    });

    it("holds the rows in view when the column narrows (2026-12-21, 880 -> 642)", () => {
        // the browser's own anchoring moved the scroll 22px: still a hold
        expect(widthMove(noted, { width: 642, scrollTop: 11559 }, false)).toBe("hold");
        expect(widthMove(noted, { width: 642, scrollTop: 11581 }, true)).toBe("hold");
    });

    it("goes back to the end when the view was there", () => {
        expect(widthMove({ ...noted, nearEnd: true }, { width: 642, scrollTop: 11581 }, false)).toBe("end");
    });

    it("leaves a scroll a commit wrote at the new width (a kept place restored, a jump)", () => {
        expect(widthMove(noted, { width: 642, scrollTop: 0 }, true)).toBe("note");
        expect(widthMove({ ...noted, nearEnd: true }, { width: 642, scrollTop: 4000 }, true)).toBe("note");
    });

    // 2026-12-24: read at 880px, hidden while a board opened, shown again beside it at a narrow width. The browser drops
    // a hidden region's scrollTop, so 0 is not a scroll a commit wrote
    it("holds the place a hidden Chat had when it is shown again, at the same width too", () => {
        expect(widthMove(noted, { width: 380, scrollTop: 0 }, false, true)).toBe("hold");
        expect(widthMove(noted, { width: 380, scrollTop: 0 }, true, true)).toBe("hold");
        expect(widthMove(noted, { width: 380, scrollTop: 11581 }, true, true)).toBe("hold");
        expect(widthMove(noted, { width: 880, scrollTop: 0 }, false, true)).toBe("hold");
        expect(widthMove({ ...noted, nearEnd: true }, { width: 380, scrollTop: 0 }, false, true)).toBe("end");
    });

    it("leaves a jump a commit wrote as the Chat was shown again", () => {
        expect(widthMove(noted, { width: 380, scrollTop: 4000 }, true, true)).toBe("note");
        expect(widthMove(null, { width: 380, scrollTop: 0 }, false, true)).toBe("note");
    });
});

describe("holdStands", () => {
    it("stands while the column settles", () => {
        expect(holdStands(1000, 1000 + SETTLE_MS, -Infinity, false)).toBe(true);
        expect(holdStands(1000, 1010, 900, false)).toBe(true);
    });

    it("lets go after the settle, on the reader's input, and on a scroll a commit wrote", () => {
        expect(holdStands(1000, 1001 + SETTLE_MS, -Infinity, false)).toBe(false);
        expect(holdStands(1000, 1100, 1050, false)).toBe(false);
        expect(holdStands(1000, 1100, -Infinity, true)).toBe(false);
    });
});
