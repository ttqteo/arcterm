// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { samePlain } from "./plainequal";

describe("samePlain", () => {
    it("matches equal primitives, arrays and nested objects", () => {
        expect(samePlain(1, 1)).toBe(true);
        expect(samePlain("a", "a")).toBe(true);
        expect(samePlain(undefined, undefined)).toBe(true);
        expect(samePlain([], [])).toBe(true);
        expect(
            samePlain(
                [{ id: "t1", status: "running", events: [{ ts: 5, lines: ["x"] }] }],
                [{ id: "t1", status: "running", events: [{ ts: 5, lines: ["x"] }] }]
            )
        ).toBe(true);
    });

    it("tells apart a changed field, length, key set or shape", () => {
        expect(samePlain([{ status: "running" }], [{ status: "completed" }])).toBe(false);
        expect(samePlain([1, 2], [1])).toBe(false);
        expect(samePlain({ a: 1 }, { a: 1, b: 2 })).toBe(false);
        expect(samePlain({ a: 1, b: undefined }, { a: 1, c: undefined })).toBe(false);
        expect(samePlain([], {})).toBe(false);
        expect(samePlain(null, {})).toBe(false);
        expect(samePlain({ lines: ["x"] }, { lines: ["x", "y"] })).toBe(false);
    });
});
