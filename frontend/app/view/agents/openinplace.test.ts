// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { OPEN_IN_PLACE_MS, opensInPlace } from "./openinplace";

describe("opensInPlace", () => {
    const click = { at: 1000, height: 40 };

    it("counts the clicked row growing soon after the click", () => {
        expect(opensInPlace(click, 1100, 300)).toBe(true);
    });

    it("ignores a row that did not grow, or shrank (a fold closed)", () => {
        expect(opensInPlace(click, 1100, 40)).toBe(false);
        expect(opensInPlace(click, 1100, 41)).toBe(false);
        expect(opensInPlace(click, 1100, 20)).toBe(false);
    });

    it("ignores growth after the window, or with no click or no row", () => {
        expect(opensInPlace(click, 1000 + OPEN_IN_PLACE_MS + 1, 300)).toBe(false);
        expect(opensInPlace(null, 1100, 300)).toBe(false);
        expect(opensInPlace(click, 1100, null)).toBe(false);
    });
});
