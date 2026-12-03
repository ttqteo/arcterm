// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { AgentAskQuestion } from "./agentsviewmodel";
import { fillFromPick, firstFill, pickForAsk, pickNotes } from "./pairaskpick";

const questions: AgentAskQuestion[] = [
    { question: "Lock or measure?", options: [{ label: "Lock" }, { label: "Measure" }] },
    { question: "Which stores?", multiSelect: true, options: [{ label: "old" }, { label: "new" }, { label: "both" }] },
    { question: "Name it", options: [{ label: "a" }] },
] as AgentAskQuestion[];

const pick: PairAskPick = {
    askid: "ask-1",
    judgetab: "j1",
    judgename: "Judge: thesis",
    ts: 5,
    answers: [
        { question: 0, options: [1], why: "the proxy hides the tail" },
        { question: 1, options: [0, 2], why: "both are read" },
        { question: 2, person: true, why: "a naming call" },
    ],
};

function pair(over: Partial<PairInfo>): PairInfo {
    return {
        id: "p1",
        project: "x",
        worker: { tab: "w", name: "W", harness: "claude" },
        judges: [],
        state: "relaying",
        stopreason: "",
        owed: false,
        messagecount: 1,
        lastts: 1,
        updatedts: 1,
        askpick: pick,
        ...over,
    };
}

describe("pickForAsk", () => {
    it("finds the pick of the agent's live pair for this card", () => {
        expect(pickForAsk([pair({})], "w", "ask-1")).toBe(pick);
    });
    it("ignores another agent, another card, an ended pair and a card with no id", () => {
        expect(pickForAsk([pair({})], "other", "ask-1")).toBeNull();
        expect(pickForAsk([pair({})], "w", "ask-2")).toBeNull();
        expect(pickForAsk([pair({ state: "ended" })], "w", "ask-1")).toBeNull();
        expect(pickForAsk([pair({})], "w", undefined)).toBeNull();
    });
});

describe("fillFromPick", () => {
    it("fills the options the judge picked and leaves the person's question empty", () => {
        const got = fillFromPick(pick, questions, {}, {});
        expect(got?.sel[0]).toEqual(new Set([1]));
        expect(got?.sel[1]).toEqual(new Set([0, 2]));
        expect(got?.sel[2]).toBeUndefined();
    });
    it("keeps what the person already answered", () => {
        const got = fillFromPick(pick, questions, { 0: new Set([0]) }, {});
        expect(got?.sel[0]).toEqual(new Set([0]));
        expect(got?.sel[1]).toEqual(new Set([0, 2]));
        expect(fillFromPick(pick, questions, { 0: new Set([0]) }, { 1: "only new" })).toBeNull();
    });
    it("types the judge's own words, and skips options the card lacks or several on a pick-one", () => {
        const own: PairAskPick = {
            ...pick,
            answers: [
                { question: 0, text: " measure ten cases " },
                { question: 2, options: [4] },
                { question: 1, options: [] },
            ],
        };
        const got = fillFromPick(own, questions, {}, {});
        expect(got?.texts[0]).toBe("measure ten cases");
        expect(got?.sel[2]).toBeUndefined();
        const two: PairAskPick = { ...pick, answers: [{ question: 0, options: [0, 1] }] };
        expect(fillFromPick(two, questions, {}, {})).toBeNull();
    });
});

describe("pickNotes", () => {
    it("says what the judge chose and why, in the card's language", () => {
        expect(pickNotes(pick, true)).toEqual({
            0: "⚖ Judge: thesis chọn: the proxy hides the tail",
            1: "⚖ Judge: thesis chọn: both are read",
            2: "⚖ Judge: thesis để bạn quyết: a naming call",
        });
        expect(pickNotes({ ...pick, answers: [{ question: 0, options: [0] }] }, false)).toEqual({
            0: "⚖ Judge: thesis picks",
        });
    });
});

describe("firstFill", () => {
    it("fills a judge's reply once per card", () => {
        expect(firstFill("w", pick)).toBe(true);
        expect(firstFill("w", pick)).toBe(false);
        expect(firstFill("w", { ...pick, ts: 6 })).toBe(true);
    });
});
