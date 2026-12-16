// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { ARRIVAL_CAP_PX, arrivalFrom, drawnStill, tailArrivals } from "./chatarrival";

describe("tailArrivals", () => {
    it("is the keys appended after the ones already drawn", () => {
        expect([...tailArrivals(["a", "b"], ["a", "b", "c", "d"])]).toEqual(["c", "d"]);
        expect([...tailArrivals(["a", "b"], ["a", "b"])]).toEqual([]);
    });

    it("draws the first load whole: nothing arrives into an empty list", () => {
        expect([...tailArrivals([], ["a", "b", "c"])]).toEqual([]);
    });

    it("does not animate items drawn in front (Show earlier, a restored place), only the tail that follows", () => {
        expect([...tailArrivals(["c", "d"], ["a", "b", "c", "d"])]).toEqual([]);
        expect([...tailArrivals(["c", "d"], ["a", "b", "c", "d", "e"])]).toEqual(["e"]);
    });

    it("is empty when none of the drawn keys remain (another conversation)", () => {
        expect([...tailArrivals(["a", "b"], ["x", "y"])]).toEqual([]);
    });

    it("does not count a key new between kept ones", () => {
        expect([...tailArrivals(["a", "c"], ["a", "b", "c"])]).toEqual([]);
    });
});

describe("a load in front of the window (keyOffset moved)", () => {
    // 30 entries a turn: the last two turns were drawn, then a whole turn was loaded in front and all four are drawn. Every
    // key moved by 30, so each old raw key names an entry of the same kind again (you:30 → a question, agent:59 → a
    // reply) and the two keys past the old end read as appended to the tail, though no row arrived
    const drawnBefore = ["you:30", "agent:59", "you:60", "agent:89"];
    const loaded = ["you:0", "agent:29", "you:30", "agent:59", "you:60", "agent:89", "you:90", "agent:119"];
    const idle = { reduceMotion: false, catchingUp: false, wasCatchingUp: false };

    it("reads the last turn's rows as arrivals by raw key (the trap drawnStill guards)", () => {
        expect([...tailArrivals(drawnBefore, loaded)]).toEqual(["you:90", "agent:119"]);
    });

    it("draws nothing as an arrival in the render where keyOffset moved", () => {
        expect(drawnStill({ ...idle, keyOffset: 30, drawnAtOffset: 0 })).toBe(true);
        // a trim on leaving moves it the other way
        expect(drawnStill({ ...idle, keyOffset: -10, drawnAtOffset: 0 })).toBe(true);
    });

    it("lets a row appended at the tail arrive: the keyOffset is the one the last render drew at", () => {
        expect(drawnStill({ ...idle, keyOffset: 30, drawnAtOffset: 30 })).toBe(false);
        expect(drawnStill({ ...idle, keyOffset: 0, drawnAtOffset: 0 })).toBe(false);
        expect([...tailArrivals(drawnBefore, [...drawnBefore, "you:120", "agent:149"])]).toEqual([
            "you:120",
            "agent:149",
        ]);
    });

    it("stays still under reduced motion, while a kept window catches up and in the render where it stops", () => {
        const same = { keyOffset: 0, drawnAtOffset: 0 };
        expect(drawnStill({ ...idle, ...same, reduceMotion: true })).toBe(true);
        expect(drawnStill({ ...idle, ...same, catchingUp: true })).toBe(true);
        expect(drawnStill({ ...idle, ...same, wasCatchingUp: true })).toBe(true);
    });
});

describe("arrivalFrom", () => {
    it("opens a short row from nothing", () => {
        expect(arrivalFrom(0)).toBeNull();
        expect(arrivalFrom(ARRIVAL_CAP_PX)).toBeNull();
    });

    it("opens a tall row only over its last ARRIVAL_CAP_PX", () => {
        expect(ARRIVAL_CAP_PX).toBe(320);
        expect(arrivalFrom(900)).toBe(580);
        expect(arrivalFrom(320.6)).toBe(1);
    });
});
