// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    ageText,
    answerAct,
    canAnswer,
    formatTileAge,
    moveSelection,
    sidecarKey,
    tileAgeMs,
} from "./sidecarkeys";
import type { SidecarTile } from "./sidecartypes";

describe("moveSelection", () => {
    it("up and down step one row", () => {
        expect(moveSelection(5, "ArrowUp", 10)).toBe(4);
        expect(moveSelection(5, "ArrowDown", 10)).toBe(6);
        expect(moveSelection(1, "ArrowDown", 3)).toBe(2);
        expect(moveSelection(1, "ArrowUp", 3)).toBe(0);
    });

    it("stops at the first and the last row", () => {
        expect(moveSelection(0, "ArrowUp", 10)).toBe(0);
        expect(moveSelection(9, "ArrowDown", 10)).toBe(9);
        expect(moveSelection(2, "ArrowDown", 3)).toBe(2);
    });

    it("no rows, or an index past the end, comes back inside the list", () => {
        expect(moveSelection(0, "ArrowDown", 0)).toBe(0);
        expect(moveSelection(12, "ArrowUp", 5)).toBe(3);
        expect(moveSelection(12, "ArrowDown", 5)).toBe(4);
        expect(moveSelection(-3, "ArrowDown", 5)).toBe(1);
    });
});

describe("the age text", () => {
    const MIN = 60_000;
    const HOUR = 60 * MIN;

    it("formats under a minute, minutes, hours with minutes, and days", () => {
        expect(formatTileAge(0)).toBe("<1m");
        expect(formatTileAge(59_999)).toBe("<1m");
        expect(formatTileAge(MIN)).toBe("1m");
        expect(formatTileAge(33 * MIN + 20_000)).toBe("33m");
        expect(formatTileAge(HOUR)).toBe("1h");
        expect(formatTileAge(HOUR + 5 * MIN)).toBe("1h 05m");
        expect(formatTileAge(HOUR + 12 * MIN)).toBe("1h 12m");
        expect(formatTileAge(23 * HOUR + 59 * MIN)).toBe("23h 59m");
        expect(formatTileAge(24 * HOUR)).toBe("1d");
        expect(formatTileAge(24 * HOUR + 3 * HOUR + 40 * MIN)).toBe("1d 3h");
    });

    it("adds the time since the snapshot arrived to the snapshot's own now", () => {
        const now = 1_800_000_000_000;
        expect(tileAgeMs(now - 2 * MIN, now, 0)).toBe(2 * MIN);
        expect(tileAgeMs(now - 2 * MIN, now, 3 * MIN)).toBe(5 * MIN);
        expect(ageText(now - 2 * MIN, now, 0)).toBe("2m");
        expect(ageText(now - 2 * MIN, now, 30 * MIN)).toBe("32m");
    });

    it("has no age without a since, and never goes negative", () => {
        const now = 1_800_000_000_000;
        expect(ageText(undefined, now, 0)).toBe("");
        expect(tileAgeMs(now + 5000, now, 0)).toBe(0);
        expect(ageText(now + 5000, now, 0)).toBe("<1m");
        // a clock that ran backwards between the two readings adds nothing
        expect(tileAgeMs(now - MIN, now, -10_000)).toBe(MIN);
    });
});

describe("keys", () => {
    it("maps up, down, Enter and 1-9; anything else is not the dashboard's, left and right included", () => {
        expect(sidecarKey("ArrowUp")).toEqual({ kind: "move", key: "ArrowUp" });
        expect(sidecarKey("ArrowDown")).toEqual({ kind: "move", key: "ArrowDown" });
        expect(sidecarKey("ArrowLeft")).toBeNull();
        expect(sidecarKey("ArrowRight")).toBeNull();
        expect(sidecarKey("Enter")).toEqual({ kind: "open" });
        expect(sidecarKey("1")).toEqual({ kind: "answer", option: 0 });
        expect(sidecarKey("9")).toEqual({ kind: "answer", option: 8 });
        expect(sidecarKey("0")).toBeNull();
        expect(sidecarKey("a")).toBeNull();
        expect(sidecarKey("F11")).toBeNull();
        expect(sidecarKey("10")).toBeNull();
    });

    const tile = (over: Partial<SidecarTile> = {}): Pick<SidecarTile, "id" | "ask" | "sent"> => ({
        id: "t",
        ask: { question: "Q?", options: ["A", "B", "C"], answerable: true, key: "ask-t" },
        ...over,
    });

    it("answers only an answerable ask, not yet sent, with that option on it", () => {
        expect(canAnswer(tile(), 0)).toBe(true);
        expect(canAnswer(tile(), 2)).toBe(true);
        expect(canAnswer(tile(), 3)).toBe(false);
        expect(canAnswer(tile({ sent: true }), 0)).toBe(false);
        expect(canAnswer(tile({ ask: { question: "Q?", options: ["A"], answerable: false } }), 0)).toBe(false);
        expect(canAnswer({}, 0)).toBe(false);
        expect(canAnswer(undefined, 0)).toBe(false);
        // an ask with no key cannot be named by an answer
        expect(canAnswer(tile({ ask: { question: "Q?", options: ["A"], answerable: true } }), 0)).toBe(false);
    });

    it("builds the answer act naming the ask it answers", () => {
        expect(answerAct(tile(), 1)).toEqual({ kind: "answer", id: "t", option: 1, key: "ask-t" });
        expect(answerAct(tile(), 3)).toBeNull();
        expect(answerAct(tile({ sent: true }), 0)).toBeNull();
        expect(answerAct(undefined, 0)).toBeNull();
    });
});
