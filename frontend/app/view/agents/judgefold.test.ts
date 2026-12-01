// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { ChatItem } from "./chatmodel";
import { cardOpen, foldedPreview, newestReplyCard, roundFolds } from "./judgefold";
import type { PairMarkLine, PairMarks } from "./pairmark";
import type { RelayMessage } from "./pairrelay";

const msg = (from: RelayMessage["from"], text: string): RelayMessage => ({
    from,
    name: from === "judge" ? "Judge" : null,
    time: "14:02",
    quote: null,
    answers: null,
    text,
    raw: text,
});
const relay = (key: string, ...messages: RelayMessage[]) =>
    ({ kind: "sent", key, relay: { kind: "relay", brief: null, messages } }) as unknown as ChatItem;
const agent = (key: string) => ({ kind: "agent", key, parts: [] }) as unknown as ChatItem;

describe("newestReplyCard", () => {
    it("is the last agent reply with text of the last relay that has one", () => {
        const items = [
            relay("s1", msg("judge", "old")),
            agent("a1"),
            relay("s2", msg("judge", "first"), msg("person", "me"), msg("judge", "second")),
            agent("a2"),
            relay("s3", msg("person", "only me"), msg("judge", "")),
        ];
        expect(newestReplyCard(items)).toEqual({ key: "s2", index: 2 });
    });
    it("takes a working agent's reply too, in a judge's Chat", () => {
        expect(newestReplyCard([relay("s1", msg("judge", "j")), relay("s2", msg("worker", "w"))])).toEqual({
            key: "s2",
            index: 0,
        });
    });
    it("is null with no agent reply", () => {
        expect(newestReplyCard([agent("a1"), relay("s1", msg("person", "hi"))])).toBeNull();
    });
});

describe("cardOpen", () => {
    it("takes the person's choice over the default", () => {
        expect(cardOpen(undefined, true)).toBe(true);
        expect(cardOpen(undefined, false)).toBe(false);
        expect(cardOpen(true, false)).toBe(true);
        expect(cardOpen(false, true)).toBe(false);
    });
});

describe("foldedPreview", () => {
    it("is the first line that says something, without its marks", () => {
        expect(foldedPreview("\n## **Verdict**: ok\nmore")).toBe("Verdict: ok");
        expect(foldedPreview("> quoted `code` line")).toBe("quoted code line");
        expect(foldedPreview("- 1. nested")).toBe("nested");
        expect(foldedPreview("```arc-judge\nnew: a\n```\nAfter the fence")).toBe("After the fence");
        expect(foldedPreview("```\nonly code\n```")).toBe("");
        expect(foldedPreview("")).toBe("");
    });
});

describe("roundFolds", () => {
    const line = (pairId: string): PairMarkLine => ({
        pairId,
        state: "live",
        startTs: 0,
        endTs: 0,
        agreed: 0,
        open: 0,
    });
    // round p1 starts at a1 and covers a1..a4; round p2 starts at a3 (inside p1) and owns a3..a5, the last item
    const marks: PairMarks = {
        lines: new Map([
            ["a1", [line("p1")]],
            ["a3", [line("p2")]],
        ]),
        bars: new Map([
            ["a1", { pairId: "p1", ended: false }],
            ["a2", { pairId: "p1", ended: false }],
            ["a3", { pairId: "p2", ended: false }],
            ["a4", { pairId: "p2", ended: false }],
            ["a5", { pairId: "p2", ended: false }],
        ]),
        withheld: new Map(),
        tinted: new Set(),
        blockStarts: new Map(),
    };
    const keys = ["a0", "a1", "a2", "a3", "a4", "a5"];

    it("counts what each round could fold, sparing the lines' items and the last item", () => {
        const f = roundFolds(keys, marks, new Set());
        expect(f.hidden.size).toBe(0);
        expect([...f.foldable]).toEqual([
            ["p1", 1],
            ["p2", 1],
        ]);
    });
    it("hides the folded round's items only", () => {
        expect([...roundFolds(keys, marks, new Set(["p1"])).hidden]).toEqual(["a2"]);
        expect([...roundFolds(keys, marks, new Set(["p2"])).hidden]).toEqual(["a4"]);
        expect([...roundFolds(keys, marks, new Set(["p1", "p2"])).hidden]).toEqual(["a2", "a4"]);
    });
    it("folds nothing in an empty conversation", () => {
        expect(roundFolds([], marks, new Set(["p1"])).hidden.size).toBe(0);
    });
});
