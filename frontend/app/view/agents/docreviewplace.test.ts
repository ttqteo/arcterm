// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it } from "vitest";
import { clearReviewPlaces, keepReviewPlace, placeAt, reviewPlace, topForPlace, type RowMark } from "./docreviewplace";

// a 100px head, then rows stacked from there
const stack = (...rows: [key: string, height: number][]): RowMark[] => {
    let y = 100;
    return rows.map(([key, h]) => {
        const mark = { key, top: y, bottom: y + h };
        y += h;
        return mark;
    });
};
const BAR = 30;

describe("placeAt and topForPlace", () => {
    const rows = stack(["s0", 40], ["s0p0", 200], ["s0p1", 200]);

    it("comes back to the same row at the same depth", () => {
        const place = placeAt(rows, 250, BAR);
        expect(place).toEqual({ key: "s0p0", offset: 140, top: 250 });
        expect(topForPlace(rows, place, BAR)).toBe(250);
    });

    it("keeps the row when what is above it grew or unfolded", () => {
        const place = placeAt(rows, 250, BAR);
        const taller = stack(["run0", 30], ["s0", 40], ["s0x", 500], ["s0p0", 200], ["s0p1", 200]);
        const top = topForPlace(taller, place, BAR);
        expect(placeAt(taller, top, BAR)).toMatchObject({ key: "s0p0", offset: 140 });
    });

    it("above the first row it keeps the pixel offset", () => {
        const place = placeAt(rows, 20, BAR);
        expect(place).toEqual({ key: null, offset: 0, top: 20 });
        expect(topForPlace(rows, place, BAR)).toBe(20);
        expect(topForPlace([], place, BAR)).toBe(20);
    });

    it("goes to the nearest row before one that folded away", () => {
        const whole = stack(["s0", 40], ["s0p0", 200], ["s2", 40], ["s2p0", 300], ["s10", 40], ["s10p0", 300]);
        const place = placeAt(whole, whole[3].top + 10, BAR);
        expect(place.key).toBe("s2p0");
        const folded = stack(["s0", 40], ["s0p0", 200], ["run1", 30], ["s10", 40], ["s10p0", 300]);
        expect(topForPlace(folded, place, BAR)).toBe(folded[2].top - BAR);
    });

    it("keeps within a row that got shorter", () => {
        const place = placeAt(rows, 250, BAR);
        const shorter = stack(["s0", 40], ["s0p0", 50], ["s0p1", 200]);
        expect(topForPlace(shorter, place, BAR)).toBe(shorter[1].bottom - BAR);
    });
});

describe("reviewPlace", () => {
    beforeEach(clearReviewPlaces);

    it("is kept per agent, for one ask: a new ask starts at the top", () => {
        const place = { key: "s0p0", offset: 4, top: 90 };
        keepReviewPlace("a", "ask1", place);
        keepReviewPlace("b", "ask9", { ...place, top: 5 });
        expect(reviewPlace("a", "ask1")).toEqual(place);
        expect(reviewPlace("b", "ask9")?.top).toBe(5);
        expect(reviewPlace("a", "ask2")).toBeUndefined();
        keepReviewPlace("a", "ask2", { ...place, top: 7 });
        expect(reviewPlace("a", "ask1")).toBeUndefined();
    });
});
