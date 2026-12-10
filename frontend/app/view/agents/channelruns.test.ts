// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { goalHeadWhole, knownRunVersions, mergeRunChanges, RUN_GOAL_MAX } from "./channelruns";

function run(id: string, createdts: number, version = 1, status = "executing"): Run {
    return { otype: "run", oid: id, id, version, createdts, status, goal: id, meta: {} } as Run;
}

describe("knownRunVersions", () => {
    it("maps each held run to its row version", () => {
        expect(knownRunVersions([run("a", 1, 3), run("b", 2, 7)])).toEqual({ a: 3, b: 7 });
        expect(knownRunVersions([])).toEqual({});
    });
});

describe("goalHeadWhole", () => {
    const filler = (n: number) => "g".repeat(n);

    it("is true for a goal shorter than the cut, which the server left whole", () => {
        expect(goalHeadWhole("")).toBe(true);
        expect(goalHeadWhole("ship the thing")).toBe(true);
        expect(goalHeadWhole(filler(RUN_GOAL_MAX - 1))).toBe(true);
    });

    it("is false at the cut with no line break, where the first line may run on past it", () => {
        expect(goalHeadWhole(filler(RUN_GOAL_MAX))).toBe(false);
        expect(goalHeadWhole(filler(RUN_GOAL_MAX + 40))).toBe(false);
    });

    it("is true at the cut when a line break inside the trimmed goal ends the first line within it", () => {
        expect(goalHeadWhole(`${filler(RUN_GOAL_MAX - 10)}\n${filler(9)}`)).toBe(true);
        expect(goalHeadWhole(`  ${filler(RUN_GOAL_MAX - 12)}\n${filler(10)}`)).toBe(true);
    });

    it("does not count a line break trimmed off an end, which names no first line's end", () => {
        expect(goalHeadWhole(`${filler(RUN_GOAL_MAX - 1)}\n`)).toBe(false);
        expect(goalHeadWhole(`\n${filler(RUN_GOAL_MAX - 1)}`)).toBe(false);
    });

    it("counts a character outside the BMP as one, as the server counts runes", () => {
        // 150 emoji are 300 UTF-16 units but 150 code points: under the cut, so whole
        expect(goalHeadWhole("😀".repeat(RUN_GOAL_MAX / 2))).toBe(true);
        // 299 code points of them plus one letter are 300: at the cut
        expect(goalHeadWhole(`${"😀".repeat(RUN_GOAL_MAX - 1)}g`)).toBe(false);
        expect(goalHeadWhole("😀".repeat(RUN_GOAL_MAX - 1))).toBe(true);
    });
});

describe("mergeRunChanges", () => {
    const a = run("a", 10);
    const b = run("b", 20);
    const c = run("c", 30);

    it("returns the same list when no run changed and membership is the same", () => {
        const current = [a, b, c];
        expect(mergeRunChanges(current, ["c", "a", "b"], [])).toBe(current);
    });

    it("replaces a changed run and keeps the untouched rows as they were", () => {
        const b2 = run("b", 20, 2, "done");
        const next = mergeRunChanges([a, b, c], ["a", "b", "c"], [b2]);
        expect(next.map((r) => r.status)).toEqual(["executing", "done", "executing"]);
        expect(next[0]).toBe(a);
        expect(next[2]).toBe(c);
    });

    it("adds an appended run in createdts order, wherever it falls", () => {
        const late = run("d", 40);
        const backdated = run("e", 15);
        expect(mergeRunChanges([a, b, c], ["a", "b", "c", "d", "e"], [late, backdated]).map((r) => r.id)).toEqual([
            "a",
            "e",
            "b",
            "c",
            "d",
        ]);
    });

    it("drops a run that left the channel", () => {
        expect(mergeRunChanges([a, b, c], ["a", "c"], []).map((r) => r.id)).toEqual(["a", "c"]);
    });

    it("fills an empty list from a first read", () => {
        expect(mergeRunChanges([], ["a", "b"], [a, b])).toEqual([a, b]);
    });

    it("does not invent a run whose row did not come back", () => {
        expect(mergeRunChanges([a], ["a", "gone"], []).map((r) => r.id)).toEqual(["a"]);
    });
});
