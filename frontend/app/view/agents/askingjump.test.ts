// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { jumpLabel, offscreenWaits, waitsOnYou, type WaitRect } from "./askingjump";

describe("waitsOnYou", () => {
    it("counts an agent asking, and one asleep on its question", () => {
        expect(waitsOnYou({ state: "asking" })).toBe(true);
        expect(waitsOnYou({ state: "idle", sleeping: { asking: true } })).toBe(true);
    });
    it("counts an idle agent whose last message ends on a question", () => {
        expect(waitsOnYou({ state: "idle", question: true })).toBe(true);
    });
    it("leaves out a question once the agent sleeps or works again", () => {
        expect(waitsOnYou({ state: "idle", question: true, sleeping: {} })).toBe(false);
        expect(waitsOnYou({ state: "working", question: true })).toBe(false);
    });
    it("leaves out an idle or working agent with no question", () => {
        expect(waitsOnYou({ state: "idle" })).toBe(false);
        expect(waitsOnYou({ state: "working" })).toBe(false);
    });
});

describe("offscreenWaits", () => {
    const row = (id: string, top: number, h = 40): WaitRect => ({ id, top, bottom: top + h });

    it("splits the rows out of view into above and below, nearest first", () => {
        const rows = [
            row("far-below", 900),
            row("seen", 200),
            row("below", 640),
            row("above", -100),
            row("far-above", -400),
        ];
        expect(offscreenWaits(rows, 0, 600)).toEqual({ above: ["above", "far-above"], below: ["below", "far-below"] });
    });
    it("counts a row as seen when a few pixels of it show", () => {
        expect(offscreenWaits([row("edge", 580)], 0, 600)).toEqual({ above: [], below: [] });
        expect(offscreenWaits([row("sliver", 595)], 0, 600)).toEqual({ above: [], below: ["sliver"] });
        expect(offscreenWaits([row("top-sliver", -36)], 0, 600)).toEqual({ above: ["top-sliver"], below: [] });
    });
    it("is empty with nothing waiting", () => {
        expect(offscreenWaits([], 0, 600)).toEqual({ above: [], below: [] });
    });
});

describe("jumpLabel", () => {
    it("names how many ask", () => {
        expect(jumpLabel(1)).toBe("1 asking");
        expect(jumpLabel(3)).toBe("3 asking");
    });
});
