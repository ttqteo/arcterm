// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeStormBatcher } from "./stormbatch";

describe("makeStormBatcher", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    function batcher(storm = 3, waitMs = 50) {
        const applied: string[][] = [];
        const b = makeStormBatcher<string>((items) => applied.push(items), { storm, waitMs });
        return { b, applied };
    }

    it("lands an answer at once while few requests are out", () => {
        const { b, applied } = batcher();
        b.begin();
        b.begin();
        b.land("a");
        expect(applied).toEqual([["a"]]);
        b.land("b");
        expect(applied).toEqual([["a"], ["b"]]);
    });

    it("holds the answers of a storm and lands them together when the wait is over", () => {
        const { b, applied } = batcher();
        for (let i = 0; i < 10; i++) {
            b.begin();
        }
        b.land("a");
        b.land("b");
        b.land("c");
        expect(applied).toEqual([]);
        vi.advanceTimersByTime(49);
        expect(applied).toEqual([]);
        vi.advanceTimersByTime(1);
        expect(applied).toEqual([["a", "b", "c"]]);
    });

    it("starts a new wait for the answers that come after a batch landed", () => {
        const { b, applied } = batcher();
        for (let i = 0; i < 10; i++) {
            b.begin();
        }
        b.land("a");
        vi.advanceTimersByTime(50);
        b.land("b");
        expect(applied).toEqual([["a"]]);
        vi.advanceTimersByTime(50);
        expect(applied).toEqual([["a"], ["b"]]);
    });

    it("holds a storm's last answers too, and lands all with the last one, in the order they came", () => {
        const { b, applied } = batcher();
        for (let i = 0; i < 4; i++) {
            b.begin();
        }
        b.land("a"); // 3 still out: held
        b.land("b"); // 2 out, but a batch is being held: one by one here would be a pass each
        b.land("c");
        expect(applied).toEqual([]);
        b.land("d");
        expect(applied).toEqual([["a", "b", "c", "d"]]);
        vi.advanceTimersByTime(1000);
        expect(applied).toEqual([["a", "b", "c", "d"]]);
    });

    it("counts a request that ended with nothing to land", () => {
        const { b, applied } = batcher();
        for (let i = 0; i < 4; i++) {
            b.begin();
        }
        b.end();
        b.end();
        b.land("a");
        expect(applied).toEqual([["a"]]);
    });

    it("lands what it holds when the last request out ends with nothing", () => {
        const { b, applied } = batcher();
        for (let i = 0; i < 4; i++) {
            b.begin();
        }
        b.land("a");
        b.end();
        b.end();
        expect(applied).toEqual([]);
        b.end();
        expect(applied).toEqual([["a"]]);
    });

    it("lands what it holds when the wait is over, though requests are still out", () => {
        const { b, applied } = batcher();
        for (let i = 0; i < 4; i++) {
            b.begin();
        }
        b.land("a");
        b.end();
        vi.advanceTimersByTime(50);
        expect(applied).toEqual([["a"]]);
    });

    it("lands a batch that an apply asks for while it runs in a batch of its own", () => {
        const applied: string[][] = [];
        const b = makeStormBatcher<string>(
            (items) => {
                applied.push(items);
                if (items[0] === "a") {
                    b.begin();
                    b.land("from-apply");
                }
            },
            { storm: 3, waitMs: 50 }
        );
        b.begin();
        b.land("a");
        expect(applied).toEqual([["a"], ["from-apply"]]);
    });
});
