// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { atom, createStore } from "jotai";
import { describe, expect, it } from "vitest";
import type { AgentVM } from "./agentsviewmodel";
import { keepSameData, sameAgent, sameData, sameRosterShape, sharedAtom, shareRoster } from "./rostershare";

const vm = (id: string, over: Partial<AgentVM> = {}): AgentVM => ({
    id,
    name: id,
    task: "",
    state: "working",
    agent: "claude",
    ...over,
});

describe("sameData", () => {
    it("compares plain data by content", () => {
        expect(sameData({ a: [1, { b: "x" }] }, { a: [1, { b: "x" }] })).toBe(true);
        expect(sameData({ a: [1, { b: "x" }] }, { a: [1, { b: "y" }] })).toBe(false);
        expect(sameData([1, 2], [1, 2, 3])).toBe(false);
        expect(sameData({ a: 1 }, null)).toBe(false);
    });

    it("counts an undefined field as absent, on either side", () => {
        expect(sameData({ a: 1, b: undefined }, { a: 1 })).toBe(true);
        expect(sameData({ a: 1 }, { a: 1, b: undefined })).toBe(true);
        expect(sameData({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    });

    it("compares Maps and Sets by what they hold", () => {
        expect(sameData(new Map([["a", { n: 1 }]]), new Map([["a", { n: 1 }]]))).toBe(true);
        expect(sameData(new Map([["a", { n: 1 }]]), new Map([["a", { n: 2 }]]))).toBe(false);
        expect(sameData(new Set([1, 2]), new Set([2, 1]))).toBe(true);
        expect(sameData(new Set([1, 2]), new Set([1, 3]))).toBe(false);
        expect(sameData(new Map(), {})).toBe(false);
    });
});

describe("sameAgent", () => {
    it("holds through an age that stays within its minute", () => {
        expect(sameAgent(vm("a", { activeMs: 61_000 }), vm("a", { activeMs: 119_000 }))).toBe(true);
        expect(
            sameAgent(vm("a", { state: "asking", blockedMs: 5 }), vm("a", { state: "asking", blockedMs: 900 }))
        ).toBe(true);
    });

    it("ends when an age reaches the next minute, or appears", () => {
        expect(sameAgent(vm("a", { activeMs: 119_000 }), vm("a", { activeMs: 120_000 }))).toBe(false);
        expect(sameAgent(vm("a"), vm("a", { activeMs: 0 }))).toBe(false);
    });

    it("ends on any other field, nested ones too", () => {
        expect(sameAgent(vm("a", { activity: "Reading a.ts" }), vm("a", { activity: "Reading b.ts" }))).toBe(false);
        const ask = (q: string) => ({ questions: [{ question: q, options: [] }] }) as AgentVM["ask"];
        expect(sameAgent(vm("a", { ask: ask("one?") }), vm("a", { ask: ask("one?") }))).toBe(true);
        expect(sameAgent(vm("a", { ask: ask("one?") }), vm("a", { ask: ask("two?") }))).toBe(false);
    });
});

describe("shareRoster", () => {
    it("keeps the array when no agent changed", () => {
        const prev = [vm("a", { activeMs: 1000 }), vm("b")];
        expect(shareRoster(prev, [vm("a", { activeMs: 2000 }), vm("b")])).toBe(prev);
    });

    it("keeps the objects of the agents that did not change", () => {
        const prev = [vm("a"), vm("b", { activity: "one" })];
        const next = [vm("a"), vm("b", { activity: "two" })];
        const out = shareRoster(prev, next);
        expect(out).not.toBe(prev);
        expect(out[0]).toBe(prev[0]);
        expect(out[1]).toBe(next[1]);
    });

    it("follows the new order and membership", () => {
        const prev = [vm("a"), vm("b")];
        const moved = shareRoster(prev, [vm("b"), vm("a")]);
        expect(moved).not.toBe(prev);
        expect(moved).toEqual([prev[1], prev[0]]);
        expect(moved[0]).toBe(prev[1]);
        const fewer = shareRoster(prev, [vm("a")]);
        expect(fewer).not.toBe(prev);
        expect(fewer[0]).toBe(prev[0]);
        expect(shareRoster(prev, [vm("a"), vm("b"), vm("c")])).toHaveLength(3);
    });

    it("passes the first roster through", () => {
        const first = [vm("a")];
        expect(shareRoster(undefined, first)).toBe(first);
    });
});

describe("sameRosterShape", () => {
    it("holds through what only a row draws", () => {
        const a = [
            vm("a", { activity: "one", activeMs: 5, stateSince: 10, usage: { contextPct: 10 } as AgentVM["usage"] }),
        ];
        const b = [
            vm("a", {
                activity: "two",
                activeMs: 99_000,
                stateSince: 20,
                usage: { contextPct: 30 } as AgentVM["usage"],
            }),
        ];
        expect(sameRosterShape(a, b)).toBe(true);
    });

    it("ends on anything that lays the tree out", () => {
        expect(sameRosterShape([vm("a")], [vm("a", { state: "idle" })])).toBe(false);
        expect(sameRosterShape([vm("a")], [vm("a", { name: "renamed" })])).toBe(false);
        expect(sameRosterShape([vm("a")], [vm("a", { sleeping: { since: 1, freedBytes: 0 } })])).toBe(false);
        expect(sameRosterShape([vm("a"), vm("b")], [vm("b"), vm("a")])).toBe(false);
        expect(sameRosterShape([vm("a")], [vm("a"), vm("b")])).toBe(false);
    });
});

describe("sharedAtom", () => {
    it("gives its readers the same value while the source's data is the same", () => {
        const source = atom<{ runs: Record<string, { title: string }> }>({ runs: { r1: { title: "one" } } });
        const shared = sharedAtom(source, keepSameData);
        const store = createStore();
        const first = store.get(shared);
        store.set(source, { runs: { r1: { title: "one" } } });
        expect(store.get(shared)).toBe(first);
        store.set(source, { runs: { r1: { title: "two" } } });
        expect(store.get(shared)).not.toBe(first);
        expect(store.get(shared).runs.r1.title).toBe("two");
    });

    it("tells a subscriber only of a roster that changed", () => {
        const source = atom<AgentVM[]>([vm("a", { activeMs: 1 })]);
        const shared = sharedAtom(source, shareRoster);
        const store = createStore();
        let calls = 0;
        const stop = store.sub(shared, () => calls++);
        store.set(source, [vm("a", { activeMs: 2 })]);
        expect(calls).toBe(0);
        store.set(source, [vm("a", { activeMs: 2, activity: "Bash" })]);
        expect(calls).toBe(1);
        stop();
    });
});
