// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { NAV_NARROW_WINDOW_PX, navRailCollapsed, navRailNarrow } from "./navrailwidth";

describe("navRailNarrow", () => {
    it("draws labels on a wide window while they are on", () => {
        expect(navRailNarrow(true, 1920)).toBe(false);
    });

    it("drops them by itself on a narrow window while they are on", () => {
        expect(navRailNarrow(true, NAV_NARROW_WINDOW_PX - 1)).toBe(true);
    });

    it("draws icons only on a wide window once they are off", () => {
        expect(navRailNarrow(false, 1920)).toBe(true);
    });

    it("draws icons only on a narrow window once they are off", () => {
        expect(navRailNarrow(false, 720)).toBe(true);
    });

    it("draws icons only from the first, unmeasured frame once they are off", () => {
        expect(navRailNarrow(false, 0)).toBe(true);
    });
});

describe("navRailCollapsed", () => {
    it("stays wide on a roomy window", () => {
        expect(navRailCollapsed(1920)).toBe(false);
        expect(navRailCollapsed(NAV_NARROW_WINDOW_PX)).toBe(false);
    });

    it("collapses below the threshold", () => {
        expect(navRailCollapsed(NAV_NARROW_WINDOW_PX - 1)).toBe(true);
        expect(navRailCollapsed(720)).toBe(true);
    });

    it("treats an unmeasured width as roomy rather than slamming shut on the first frame", () => {
        expect(navRailCollapsed(0)).toBe(false);
    });
});
