// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    anchorIndex,
    anchorOf,
    firstItemBelow,
    keepTranscriptPlace,
    layoutPerScreenPx,
    leftAtEnd,
    PLACE_CAP,
    transcriptPlace,
} from "./transcriptplace";

describe("transcript places", () => {
    it("keeps where a transcript was left, by its id", () => {
        keepTranscriptPlace("kept", { key: 42, offset: 17 });
        expect(transcriptPlace("kept")).toEqual({ key: 42, offset: 17 });
        expect(transcriptPlace("never-kept")).toBeUndefined();
    });

    it("forgets the place of a transcript read to its end", () => {
        keepTranscriptPlace("read-to-end", { key: 3, offset: 0 });
        keepTranscriptPlace("read-to-end", null);
        expect(transcriptPlace("read-to-end")).toBeUndefined();
    });

    it("tells a transcript left at its end from one never kept, and forgets it once a place is kept", () => {
        expect(leftAtEnd("end-never")).toBe(false);
        keepTranscriptPlace("end-left", null);
        expect(leftAtEnd("end-left")).toBe(true);
        expect(transcriptPlace("end-left")).toBeUndefined();
        keepTranscriptPlace("end-left", { key: 4, offset: 2 });
        expect(leftAtEnd("end-left")).toBe(false);
    });

    it("keeps at most PLACE_CAP places, dropping the one kept longest ago", () => {
        for (let i = 0; i <= PLACE_CAP; i++) {
            keepTranscriptPlace(`cap-${i}`, { key: i, offset: 0 });
        }
        expect(transcriptPlace("cap-0")).toBeUndefined();
        expect(transcriptPlace("cap-1")).toEqual({ key: 1, offset: 0 });
        expect(transcriptPlace(`cap-${PLACE_CAP}`)).toEqual({ key: PLACE_CAP, offset: 0 });
    });

    it("counts a place kept again as the newest", () => {
        for (let i = 0; i < PLACE_CAP; i++) {
            keepTranscriptPlace(`renew-${i}`, { key: i, offset: 0 });
        }
        keepTranscriptPlace("renew-0", { key: 0, offset: 5 });
        keepTranscriptPlace("renew-new", { key: 1, offset: 0 });
        expect(transcriptPlace("renew-0")).toEqual({ key: 0, offset: 5 });
        expect(transcriptPlace("renew-1")).toBeUndefined();
    });
});

describe("firstItemBelow", () => {
    const bottoms = [10, 20, 30];
    const below = (viewTop: number, of = bottoms) => firstItemBelow(of.length, (i) => of[i], viewTop);

    it("finds the item the top of the view cuts through", () => {
        expect(below(15)).toBe(1);
    });

    it("skips an item whose bottom edge is exactly at the top of the view", () => {
        expect(below(20)).toBe(2);
    });

    it("is the first item when the view starts above every item", () => {
        expect(below(-100)).toBe(0);
    });

    it("is the item count when the view starts below every item", () => {
        expect(below(30)).toBe(3);
        expect(below(0, [])).toBe(0);
    });
});

describe("layoutPerScreenPx", () => {
    it("is 1 for a box drawn at its laid-out size", () => {
        expect(layoutPerScreenPx(600, 600)).toBe(1);
    });

    it("turns a distance read on a box a scale shrinks back into layout px", () => {
        // a chat window entering at scale(0.94): 5000 layout px read as 4700 on screen
        expect(4700 * layoutPerScreenPx(600, 564)).toBeCloseTo(5000);
    });

    it("is 1 when the two heights differ by under one px: offsetHeight is a whole number, the rect's is not", () => {
        expect(layoutPerScreenPx(780, 780.4)).toBe(1);
        expect(layoutPerScreenPx(780, 779.6)).toBe(1);
    });

    it("is still a ratio at a difference of exactly one px", () => {
        expect(layoutPerScreenPx(781, 780)).toBeCloseTo(781 / 780);
        expect(layoutPerScreenPx(781, 780)).not.toBe(1);
    });

    it("is 1 for a box with no size (hidden)", () => {
        expect(layoutPerScreenPx(0, 0)).toBe(1);
        expect(layoutPerScreenPx(600, 0)).toBe(1);
    });
});

describe("anchorOf / anchorIndex", () => {
    // a window as first read, and the same transcript read again from 3 entries further up: the key of an entry differs
    // between the two, its anchor does not
    const first = [{ uuid: "u1" }, {}, { uuid: "u2" }, { uuid: "u2" }, {}, {}, { uuid: "u3" }];
    const reread = [{ uuid: "a" }, {}, { uuid: "b" }, ...first];

    it("names an entry by the nearest record at or before it, from that record's first entry", () => {
        expect(anchorOf(first, 5)).toEqual({ uuid: "u2", back: 3 });
        expect(anchorOf(first, 3)).toEqual({ uuid: "u2", back: 1 });
        expect(anchorOf(first, 6)).toEqual({ uuid: "u3", back: 0 });
        expect(anchorOf([{}, {}], 1)).toBeUndefined();
    });

    it("finds the same entry in a window read from another line", () => {
        const anchor = anchorOf(first, 5)!;
        expect(anchorIndex(first, anchor)).toBe(5);
        expect(anchorIndex(reread, anchor)).toBe(8);
    });

    it("is -1 while the record is above the lines read", () => {
        expect(anchorIndex(first.slice(4), { uuid: "u2", back: 3 })).toBe(-1);
    });
});
