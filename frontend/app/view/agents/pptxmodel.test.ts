// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    deckLayout,
    deckReducer,
    placeAfterRedraw,
    placeOf,
    scrollFor,
    slideAt,
    slidesNear,
    stepZoom,
    wheelZoom,
    type DeckEvent,
    type DeckView,
} from "./pptxmodel";

// 16:9 slides in a 960 px pane: each is 960 x 540 at 100%
const layout = (over: Partial<Parameters<typeof deckLayout>[0]> = {}) =>
    deckLayout({ count: 44, slideW: 1280, slideH: 720, paneW: 960, zoom: 100, ...over });

describe("deckLayout", () => {
    it("fits a slide to the pane's width at 100%", () => {
        const l = layout();
        expect(l.width).toBe(960);
        expect(l.height).toBe(540);
        expect(l.count).toBe(44);
    });

    it("scales the slide with the zoom and leaves the gap alone", () => {
        const at100 = layout();
        const at200 = layout({ zoom: 200 });
        expect(at200.width).toBe(1920);
        expect(at200.height).toBe(1080);
        expect(at100.step).toBeGreaterThan(at100.height);
        expect(at200.step - at200.height).toBe(at100.step - at100.height);
    });

    it("is empty in an empty pane", () => {
        const l = layout({ paneW: 0 });
        expect(l.width).toBe(0);
        expect(l.height).toBe(0);
    });
});

describe("slideAt", () => {
    const l = layout();

    it("is the slide covering the middle of the pane", () => {
        expect(slideAt(l, 0, 600)).toBe(0);
        expect(slideAt(l, 4 * l.step, 600)).toBe(4);
        expect(slideAt(l, l.step - 301, 600)).toBe(0);
        expect(slideAt(l, l.step - 300, 600)).toBe(1);
    });

    it("takes the slide above for a middle in a gap", () => {
        expect(slideAt(l, l.height + 1 - 300, 600)).toBe(0);
    });

    it("clamps at both ends", () => {
        expect(slideAt(l, -5000, 600)).toBe(0);
        expect(slideAt(l, 100 * l.step, 600)).toBe(43);
    });

    it("stays on the only slide of a one-slide deck", () => {
        expect(slideAt(layout({ count: 1 }), 0, 2000)).toBe(0);
    });

    it("answers in an empty pane", () => {
        expect(slideAt(layout({ paneW: 0 }), 0, 0)).toBe(0);
    });
});

describe("slidesNear", () => {
    const l = layout();

    it("reaches one and a half panes past each edge", () => {
        const viewH = 600;
        const top = 10 * l.step;
        expect(slidesNear(l, top, viewH)).toEqual({
            from: Math.floor((top - 1.5 * viewH) / l.step),
            to: Math.floor((top + 2.5 * viewH) / l.step),
        });
        expect(slidesNear(l, top, viewH)).toEqual({ from: 8, to: 12 });
    });

    it("clamps at both ends", () => {
        expect(slidesNear(l, 0, 600).from).toBe(0);
        expect(slidesNear(l, 43 * l.step, 600).to).toBe(43);
        expect(slidesNear(layout({ count: 1 }), 0, 600)).toEqual({ from: 0, to: 0 });
    });

    it("is no slide in an empty pane", () => {
        const { from, to } = slidesNear(layout({ paneW: 0 }), 0, 600);
        expect(to).toBeLessThan(from);
    });
});

describe("placeOf and scrollFor", () => {
    const viewH = 600;
    const before = layout();

    it("gives back the same scroll on the same layout", () => {
        for (const top of [500, 3 * before.step + 17, before.step + before.height - 290]) {
            expect(scrollFor(before, placeOf(before, top, viewH), viewH)).toBeCloseTo(top);
        }
    });

    it("keeps the same point of the same slide in the middle across a zoom", () => {
        const after = layout({ zoom: 200 });
        const top = 3 * before.step + before.height / 4 - viewH / 2;
        const next = scrollFor(after, placeOf(before, top, viewH), viewH);
        expect(next + viewH / 2).toBeCloseTo(3 * after.step + after.height / 4);
    });

    it("keeps it across a resize", () => {
        const after = layout({ paneW: 480 });
        const top = 7 * before.step + before.height / 2 - 300;
        const next = scrollFor(after, placeOf(before, top, viewH), 400);
        expect(next + 200).toBeCloseTo(7 * after.step + after.height / 2);
    });

    it("keeps a middle in a gap in that gap", () => {
        const after = layout({ zoom: 50 });
        const top = 2 * before.step + before.height + 4 - 300;
        const next = scrollFor(after, placeOf(before, top, viewH), viewH);
        expect(next + 300).toBeCloseTo(2 * after.step + after.height + 4);
    });

    it("never scrolls above the top", () => {
        expect(scrollFor(layout({ zoom: 50 }), { slide: 0, at: 0 }, viewH)).toBe(0);
    });

    it("does not run past the only slide of a deck shorter than the pane", () => {
        const one = layout({ count: 1, paneW: 200 });
        const after = layout({ count: 1, paneW: 200, zoom: 400 });
        const next = scrollFor(after, placeOf(one, 0, viewH), viewH);
        expect(next + viewH / 2).toBeLessThanOrEqual(after.step);
    });

    it("answers numbers in an empty pane", () => {
        const empty = layout({ paneW: 0 });
        const place = placeOf(empty, 0, 0);
        expect(place).toEqual({ slide: 0, at: 0 });
        expect(scrollFor(empty, place, 0)).toBe(0);
    });
});

describe("placeAfterRedraw", () => {
    it("keeps the slide", () => {
        expect(placeAfterRedraw({ slide: 4, at: 0.3 }, 44)).toEqual({ slide: 4, at: 0.3 });
    });

    it("takes the last slide when the new deck is shorter", () => {
        expect(placeAfterRedraw({ slide: 40, at: 0.3 }, 12)).toEqual({ slide: 11, at: 0.3 });
        expect(placeAfterRedraw({ slide: 3, at: 0.3 }, 1)).toEqual({ slide: 0, at: 0.3 });
    });
});

describe("zoom", () => {
    it("steps through the fixed zooms", () => {
        const up = [50];
        while (up.at(-1)! < 400) {
            up.push(stepZoom(up.at(-1)!, 1));
        }
        expect(up).toEqual([50, 75, 100, 125, 150, 200, 300, 400]);
        expect(stepZoom(400, -1)).toBe(300);
        expect(stepZoom(75, -1)).toBe(50);
    });

    it("steps from a zoom the wheel left between two steps", () => {
        expect(stepZoom(110, 1)).toBe(125);
        expect(stepZoom(110, -1)).toBe(100);
    });

    it("stops at both ends", () => {
        expect(stepZoom(400, 1)).toBe(400);
        expect(stepZoom(50, -1)).toBe(50);
    });

    it("moves freely with the wheel, up for a negative delta", () => {
        const inward = wheelZoom(100, -4);
        expect(inward).toBeGreaterThan(100);
        expect(inward).toBeLessThan(125);
        expect(wheelZoom(100, 4)).toBeLessThan(100);
        expect(wheelZoom(inward, 4)).toBeCloseTo(100);
    });

    it("holds the wheel between 50 and 400", () => {
        expect(wheelZoom(100, -100000)).toBe(400);
        expect(wheelZoom(100, 100000)).toBe(50);
    });
});

describe("deckReducer", () => {
    type View = DeckView<string, string>;
    type Event = DeckEvent<string, string>;
    const start: View = { deck: null, failure: null, stale: false, triesLeft: 0 };
    const run = (s: View, ...events: Event[]) => events.reduce(deckReducer<string, string>, s);
    const changed: Event = { type: "changed" };
    const parsed = (deck: string): Event => ({ type: "parsed", deck });
    const failed = (retry = true): Event => ({ type: "failed", failure: "damaged", retry });
    const fails = (n: number): Event[] => Array.from({ length: n }, () => failed());
    const shown = run(start, changed, parsed("old"));

    it("gives 10 tries on a change and keeps the deck and the note", () => {
        const stale = run(shown, changed, failed(false));
        expect(run(stale, changed)).toEqual({ deck: "old", failure: null, stale: true, triesLeft: 10 });
    });

    it("uses one try per failure", () => {
        expect(run(shown, changed, failed()).triesLeft).toBe(9);
    });

    it("turns the deck on screen stale once no try is left", () => {
        expect(run(shown, changed, ...fails(9))).toEqual({
            deck: "old",
            failure: null,
            stale: false,
            triesLeft: 1,
        });
        expect(run(shown, changed, ...fails(10))).toEqual({
            deck: "old",
            failure: null,
            stale: true,
            triesLeft: 0,
        });
        expect(run(shown, changed, ...fails(11)).triesLeft).toBe(0);
    });

    it("turns stale at once on a failure that is not retried", () => {
        expect(run(shown, changed, failed(false))).toEqual({
            deck: "old",
            failure: null,
            stale: true,
            triesLeft: 0,
        });
    });

    it("keeps the note while a newer change is retried", () => {
        expect(run(shown, changed, failed(false), changed, failed()).stale).toBe(true);
    });

    it("sets the failure at once when there is no deck", () => {
        expect(run(start, changed, failed())).toEqual({
            deck: null,
            failure: "damaged",
            stale: false,
            triesLeft: 9,
        });
        expect(run(start, changed, ...fails(10)).stale).toBe(false);
    });

    it("clears the failure and the note when a deck parses", () => {
        expect(run(start, changed, failed(), parsed("new"))).toMatchObject({
            deck: "new",
            failure: null,
            stale: false,
        });
        expect(run(shown, changed, failed(false), changed, parsed("new"))).toMatchObject({
            deck: "new",
            failure: null,
            stale: false,
        });
    });
});
