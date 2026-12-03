// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { MIN_SEEN_W, seenWidth } from "./boardcover";

const canvas = { left: 100, top: 50, right: 1300, bottom: 900 };

describe("seenWidth", () => {
    it("is the whole canvas with no window", () => {
        expect(seenWidth(canvas, null)).toBe(1200);
    });

    it("ends where a window over the right side begins", () => {
        expect(seenWidth(canvas, { left: 828, top: 400, right: 1228, bottom: 880 })).toBe(728);
    });

    it("ignores a window that leaves the canvas too narrow to read in", () => {
        const narrow = { left: 100, top: 50, right: 900, bottom: 900 };
        const cover = { left: 100 + MIN_SEEN_W - 1, top: 400, right: 880, bottom: 880 };
        expect(seenWidth(narrow, cover)).toBe(800);
        expect(seenWidth(narrow, { ...cover, left: 100 + MIN_SEEN_W })).toBe(MIN_SEEN_W);
    });

    it("ignores a window beside or below the canvas", () => {
        expect(seenWidth(canvas, { left: 1300, top: 400, right: 1700, bottom: 880 })).toBe(1200);
        expect(seenWidth(canvas, { left: 828, top: 900, right: 1228, bottom: 1200 })).toBe(1200);
    });

    it("ignores a window over the left edge", () => {
        expect(seenWidth(canvas, { left: 60, top: 400, right: 460, bottom: 880 })).toBe(1200);
    });
});
