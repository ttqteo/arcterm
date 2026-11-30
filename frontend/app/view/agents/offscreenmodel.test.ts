// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { atom, createStore } from "jotai";
import { describe, expect, it } from "vitest";
import type { AgentVM } from "./agentsviewmodel";
import { heldAtom, rosterShape } from "./offscreenmodel";

const mk = (over: Partial<AgentVM> = {}): AgentVM => ({ id: "t1", name: "loom", task: "", state: "working", ...over });

describe("rosterShape", () => {
    it("is the same for a roster rebuilt with new ages, activity and usage", () => {
        const a = mk({ activity: "Read", activeMs: 1000 });
        const b = { ...a, activity: "Bash", activeMs: 9000, usage: { contextPct: 40 } as AgentVM["usage"] };
        expect(rosterShape([b])).toBe(rosterShape([a]));
    });

    it("changes when an agent comes, leaves, changes state, project, run, session, terminal or falls asleep", () => {
        const a = mk();
        const shape = rosterShape([a]);
        expect(rosterShape([a, mk({ id: "t2" })])).not.toBe(shape);
        expect(rosterShape([])).not.toBe(shape);
        expect(rosterShape([{ ...a, state: "asking" }])).not.toBe(shape);
        expect(rosterShape([{ ...a, project: "arcterm" }])).not.toBe(shape);
        expect(rosterShape([{ ...a, runId: "r1" }])).not.toBe(shape);
        expect(rosterShape([{ ...a, transcriptPath: "/s.jsonl" }])).not.toBe(shape);
        expect(rosterShape([{ ...a, blockId: "b1" }])).not.toBe(shape);
        expect(rosterShape([{ ...a, sleeping: { since: 1, freedBytes: 0 } }])).not.toBe(shape);
    });
});

describe("heldAtom", () => {
    it("follows the source while live and stands still while not", () => {
        const store = createStore();
        const source = atom(1);
        const live = atom(true);
        const held = heldAtom(source, live);
        const seen: number[] = [];
        store.sub(held, () => seen.push(store.get(held)));
        expect(store.get(held)).toBe(1);
        store.set(source, 2);
        expect(store.get(held)).toBe(2);
        store.set(live, false);
        store.set(source, 3);
        store.set(source, 4);
        expect(store.get(held)).toBe(2);
        // live again: the source's value at once, and its subscribers are told
        store.set(live, true);
        expect(store.get(held)).toBe(4);
        expect(seen).toEqual([2, 4]);
    });

    it("hands out the source's value on a first read that is not live", () => {
        const store = createStore();
        const held = heldAtom(atom("boot"), atom(false));
        expect(store.get(held)).toBe("boot");
    });

    it("moves on while not live only when the change counts", () => {
        const store = createStore();
        const source = atom({ shape: "a", age: 1 });
        const held = heldAtom(source, atom(false), (was, next) => was.shape !== next.shape);
        let told = 0;
        store.sub(held, () => told++);
        const first = store.get(held);
        store.set(source, { shape: "a", age: 2 });
        expect(store.get(held)).toBe(first);
        expect(told).toBe(0);
        store.set(source, { shape: "b", age: 3 });
        expect(store.get(held)).toEqual({ shape: "b", age: 3 });
        expect(told).toBe(1);
    });
});
