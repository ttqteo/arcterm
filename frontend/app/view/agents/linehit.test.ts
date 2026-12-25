// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { LINE_HIT_MS, lineHitLeft } from "./linehit";

const open = () => ({ abs: "D:/p/a.md", root: null, line: 43 });

describe("lineHitLeft", () => {
    it("starts at the first call and runs down to nothing", () => {
        const ref = open();
        expect(lineHitLeft(ref, 1000)).toBe(LINE_HIT_MS);
        expect(lineHitLeft(ref, 1000 + 500)).toBe(LINE_HIT_MS - 500);
        expect(lineHitLeft(ref, 1000 + LINE_HIT_MS)).toBe(0);
    });
    it("stays over when the same open is drawn again later (another view, tab or agent and back)", () => {
        const ref = open();
        lineHitLeft(ref, 0);
        expect(lineHitLeft(ref, 60_000)).toBe(0);
    });
    it("starts again when the same link is followed again: a new ref", () => {
        lineHitLeft(open(), 0);
        expect(lineHitLeft(open(), 60_000)).toBe(LINE_HIT_MS);
    });
});
