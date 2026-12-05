// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { anchorShift } from "./chatfarrows";

describe("anchorShift", () => {
    it("follows a row above the view that grew", () => {
        // laid out for the first time: 240 guessed, 600 real, its bottom now 100px above the view
        expect(anchorShift([{ delta: 360, bottom: -100 }], false)).toBe(360);
    });
    it("follows a row above the view that shrank", () => {
        expect(anchorShift([{ delta: -180, bottom: -500 }], false)).toBe(-180);
    });
    it("leaves a row that reached into the view before it changed", () => {
        // it grew by 100 and ends 300px below the view's top: before, it ended 200px below it
        expect(anchorShift([{ delta: 100, bottom: 300 }], false)).toBe(0);
    });
    it("leaves a row under the view", () => {
        expect(anchorShift([{ delta: 360, bottom: 900 }], false)).toBe(0);
    });
    it("counts a row that ended exactly at the view's top as above it", () => {
        expect(anchorShift([{ delta: 50, bottom: 50 }], false)).toBe(50);
    });
    it("sums the rows above and skips the rest", () => {
        expect(
            anchorShift(
                [
                    { delta: 100, bottom: -800 },
                    { delta: -40, bottom: -300 },
                    { delta: 500, bottom: 700 },
                ],
                false
            )
        ).toBe(60);
    });
    it("at the end, follows a row above that grew but not one that shrank", () => {
        expect(
            anchorShift(
                [
                    { delta: 100, bottom: -800 },
                    { delta: -40, bottom: -300 },
                ],
                true
            )
        ).toBe(100);
    });
    it("moves nothing for no change", () => {
        expect(anchorShift([], false)).toBe(0);
        expect(anchorShift([{ delta: 0, bottom: -10 }], false)).toBe(0);
    });
});
