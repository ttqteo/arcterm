// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { TurnFile } from "./chatsteps";
import { turnFileLine } from "./turnfileline";

const file = (path: string, adds = 1, dels = 0): TurnFile => ({ path, adds, dels });

describe("turnFileLine", () => {
    it("names up to three basenames, the rest counted as more, the totals over every file", () => {
        const files = [
            file("/r/a.ts", 3, 1),
            file("C:\\r\\b.ts", 2, 0),
            file("/r/src/c.ts", 5, 4),
            file("/r/d.ts", 10, 2),
            file("/r/e.ts", 1, 1),
        ];
        const line = turnFileLine(files);
        expect(line.named.map((f) => f.path)).toEqual(["/r/a.ts", "C:\\r\\b.ts", "/r/src/c.ts"]);
        expect(line.more).toBe(2);
        expect(line.adds).toBe(21);
        expect(line.dels).toBe(8);
    });

    it("names every file of one, two or three, and none of none", () => {
        expect(turnFileLine([file("/r/a.ts")])).toEqual({ named: [file("/r/a.ts")], more: 0, adds: 1, dels: 0 });
        expect(turnFileLine([file("/r/a.ts"), file("/r/b.ts", 2, 3)])).toEqual({
            named: [file("/r/a.ts"), file("/r/b.ts", 2, 3)],
            more: 0,
            adds: 3,
            dels: 3,
        });
        expect(turnFileLine([])).toEqual({ named: [], more: 0, adds: 0, dels: 0 });
    });

    it("stops at the names that fit in 48 characters, counting the ', ' between them", () => {
        const long = (c: string) => file(`/r/${c.repeat(20)}.ts`);
        // 23 + 2 + 23 = 48 fits; a third would make 73
        const line = turnFileLine([long("a"), long("b"), long("c")]);
        expect(line.named).toHaveLength(2);
        expect(line.more).toBe(1);
        // one character past the limit leaves the second out
        expect(turnFileLine([long("a"), file(`/r/${"b".repeat(21)}.ts`)]).named).toHaveLength(1);
        // a smaller limit, asked for
        expect(turnFileLine([file("/r/ab.ts"), file("/r/cd.ts"), file("/r/ef.ts")], 14).named).toHaveLength(2);
    });

    it("names at least one file, even when its name alone is longer than the limit", () => {
        const line = turnFileLine([file(`/r/${"x".repeat(80)}.ts`), file("/r/b.ts")]);
        expect(line.named).toHaveLength(1);
        expect(line.more).toBe(1);
    });
});
