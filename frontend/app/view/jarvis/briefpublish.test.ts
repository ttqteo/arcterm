// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { effortIndexKey, sameStrings } from "./briefpublish";

describe("effortIndexKey", () => {
    const a = { oref: "effort:a", title: "Alpha", chunkStages: { one: "done", two: "" } };
    const b = { oref: "effort:b", title: "Beta", chunkStages: {} };

    it("is the same for cards rebuilt with the same content", () => {
        const rebuilt = [{ ...a, chunkStages: { ...a.chunkStages } }, { ...b }];
        expect(effortIndexKey(rebuilt)).toBe(effortIndexKey([a, b]));
    });

    it("changes with a title, a chunk's stage, a new card or the order", () => {
        const key = effortIndexKey([a, b]);
        expect(effortIndexKey([{ ...a, title: "Alpha 2" }, b])).not.toBe(key);
        expect(effortIndexKey([{ ...a, chunkStages: { one: "done", two: "review" } }, b])).not.toBe(key);
        expect(effortIndexKey([a])).not.toBe(key);
        expect(effortIndexKey([b, a])).not.toBe(key);
    });
});

describe("sameStrings", () => {
    it("holds for equal lists and for the same list", () => {
        const list = ["r1", "r2"];
        expect(sameStrings(list, list)).toBe(true);
        expect(sameStrings(["r1", "r2"], ["r1", "r2"])).toBe(true);
        expect(sameStrings([], [])).toBe(true);
    });

    it("fails on a different length, member or order", () => {
        expect(sameStrings(["r1"], ["r1", "r2"])).toBe(false);
        expect(sameStrings(["r1", "r2"], ["r1", "r3"])).toBe(false);
        expect(sameStrings(["r1", "r2"], ["r2", "r1"])).toBe(false);
    });
});
