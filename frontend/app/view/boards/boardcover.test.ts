// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { MIN_SEEN_W, PAGER_MARGIN, pagerPlace, seenWidth } from "./boardcover";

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

describe("pagerPlace", () => {
    it("centres the pager between the zoom controls and a window while it fits there", () => {
        expect(pagerPlace(926, 150, 455, 228)).toEqual({ centre: 302.5, lift: false });
    });

    it("centres it on the whole canvas when nothing covers it", () => {
        expect(pagerPlace(1200, 0, 1200, 228)).toEqual({ centre: 600, lift: false });
    });

    it("lifts it over the zoom controls when the stretch between them and the window is too narrow", () => {
        expect(pagerPlace(926, 150, 300, 228)).toEqual({ centre: 150, lift: true });
    });

    it("keeps it at the margin, never right of the canvas's centre", () => {
        expect(pagerPlace(926, 0, 200, 228)).toEqual({ centre: 114 + PAGER_MARGIN, lift: false });
        expect(pagerPlace(240, 0, 100, 228)).toEqual({ centre: 120, lift: false });
    });
});
