// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from "vitest";
import { ARRIVAL_CAP_PX } from "./chatarrival";
import { foldChoices, foldFrom, foldSpan, foldView, type FoldBox, type FoldChoice } from "./chatfoldmotion";

const GAP = 8;

describe("foldSpan: a short member", () => {
    it("closes from its own height to nothing, taking its gap back and fading out", () => {
        expect(foldSpan({ shut: true, full: 120, gap: GAP, from: null })).toEqual({
            height: [120, 0],
            margin: [0, -GAP],
            opacity: [1, 0],
        });
    });

    it("opens from nothing to its own height, its gap coming back and fading in", () => {
        expect(foldSpan({ shut: false, full: 120, gap: GAP, from: null })).toEqual({
            height: [0, 120],
            margin: [-GAP, 0],
            opacity: [0, 1],
        });
    });

    it("treats a member exactly as tall as the cap as short", () => {
        expect(foldSpan({ shut: true, full: ARRIVAL_CAP_PX, gap: GAP, from: null }).height).toEqual([
            ARRIVAL_CAP_PX,
            0,
        ]);
        expect(foldSpan({ shut: false, full: ARRIVAL_CAP_PX, gap: GAP, from: null }).height).toEqual([
            0,
            ARRIVAL_CAP_PX,
        ]);
    });
});

describe("foldSpan: a member taller than ARRIVAL_CAP_PX", () => {
    it("closes from the cap to nothing, so it ends at the height it set out to close (no blank gap before the answer jumps)", () => {
        const span = foldSpan({ shut: true, full: 900, gap: GAP, from: null });
        expect(span.height).toEqual([ARRIVAL_CAP_PX, 0]);
        // the closing never ends at a rest height above 0: display: none follows at the end of the spring
        expect(span.height[1]).toBe(0);
        expect(span.margin).toEqual([0, -GAP]);
        expect(span.opacity).toEqual([1, 0]);
    });

    it("opens over its last ARRIVAL_CAP_PX only: the rest is there at once", () => {
        const span = foldSpan({ shut: false, full: 900, gap: GAP, from: null });
        expect(span.height).toEqual([900 - ARRIVAL_CAP_PX, 900]);
        expect(span.margin).toEqual([-GAP, 0]);
        expect(span.opacity).toEqual([0, 1]);
    });
});

describe("foldSpan: a run cut short mid-motion", () => {
    const cut = { height: 150, opacity: 0.4, margin: -3 };

    it("goes on from where it got when it reverses: height, opacity and margin all carried", () => {
        // it was opening and a press shuts it again
        expect(foldSpan({ shut: true, full: 500, gap: GAP, from: cut })).toEqual({
            height: [150, 0],
            margin: [-3, -GAP],
            opacity: [0.4, 0],
        });
        // it was closing and a press opens it again
        expect(foldSpan({ shut: false, full: 500, gap: GAP, from: cut })).toEqual({
            height: [150, 500],
            margin: [-3, 0],
            opacity: [0.4, 1],
        });
    });

    it("does not restart the margin at 0 or at the gap: no hop of the member's gap at the press", () => {
        const closing = foldSpan({ shut: true, full: 500, gap: GAP, from: { ...cut, margin: -5.5 } });
        const opening = foldSpan({ shut: false, full: 500, gap: GAP, from: { ...cut, margin: -5.5 } });
        expect(closing.margin[0]).toBe(-5.5);
        expect(opening.margin[0]).toBe(-5.5);
    });

    it("starts a close of a tall member from at most the cap, as a close from rest does", () => {
        const tall = foldSpan({ shut: true, full: 900, gap: GAP, from: { height: 700, opacity: 1, margin: 0 } });
        expect(tall.height).toEqual([ARRIVAL_CAP_PX, 0]);
        const low = foldSpan({ shut: true, full: 900, gap: GAP, from: { height: 90, opacity: 0.2, margin: -6 } });
        expect(low.height).toEqual([90, 0]);
    });

    it("an opening cut short at height 0 still opens from 0, not from the rest height", () => {
        expect(
            foldSpan({ shut: false, full: 900, gap: GAP, from: { height: 0, opacity: 0, margin: -GAP } }).height
        ).toEqual([0, 900]);
    });
});

describe("foldFrom: a finished run", () => {
    const where = { height: 150, opacity: 0.4, margin: -3 };

    it("is read while the run is going on", () => {
        const read = vi.fn(() => where);
        expect(foldFrom({ over: false }, read)).toEqual(where);
        expect(read).toHaveBeenCalledTimes(1);
    });

    it("is null once the run ended by itself, and the element is not measured: the next press starts from rest", () => {
        const read = vi.fn(() => where);
        expect(foldFrom({ over: true }, read)).toBeNull();
        expect(read).not.toHaveBeenCalled();
        // the next open, after an animated close, springs as a fresh one does: from nothing (from the rest height when it is
        // taller than the cap), with the fade and the gap, never from the height the closed run ended at
        const next = (full: number) => foldSpan({ shut: false, full, gap: GAP, from: foldFrom({ over: true }, read) });
        expect(next(200)).toEqual({ height: [0, 200], margin: [-GAP, 0], opacity: [0, 1] });
        expect(next(900).height).toEqual([900 - ARRIVAL_CAP_PX, 900]);
    });

    it("is null when no run was on the member", () => {
        const read = vi.fn(() => where);
        expect(foldFrom(null, read)).toBeNull();
        expect(read).not.toHaveBeenCalled();
    });
});

// A fold of `n` members of 60 px, the first at `top`, each as foldChoices reads it from the open layout
const MEMBER_PX = 60;
const members = (n: number, top: number, over: Partial<FoldBox> = {}): FoldBox[] =>
    Array.from({ length: n }, (_, i) => ({
        top: top + i * MEMBER_PX,
        bottom: top + (i + 1) * MEMBER_PX,
        shut: false,
        drawn: false,
        ...over,
    }));
const count = (choices: readonly FoldChoice[], choice: FoldChoice) => choices.filter((c) => c === choice).length;
const VIEW = { top: 0, bottom: 800 };

describe("foldChoices: a fold opening", () => {
    it("moves only the members within ARRIVAL_CAP_PX of the view when the line is near the top; the rest wait", () => {
        const choices = foldChoices(members(100, 60), VIEW);
        // the view ends at 800 and the cap reaches 320 past it: the members that start above 1120, 60 + 60 i < 1120
        expect(count(choices, "move")).toBe(18);
        expect(choices.slice(0, 18).every((c) => c === "move")).toBe(true);
        expect(choices.slice(18).every((c) => c === "wait")).toBe(true);
        expect(count(choices, "now")).toBe(0);
    });

    it("moves the same number however long the fold is", () => {
        expect(count(foldChoices(members(1000, 60), VIEW), "move")).toBe(18);
        expect(count(foldChoices(members(1000, 60), VIEW), "wait")).toBe(982);
    });

    it("moves the members nearest the end, and the first ones wait, while the view is the last screenful", () => {
        // members 60..6060, the answer under them: the open layout is 6200 px tall and the view now is at its top
        const view = foldView(VIEW, { scrollTop: 0, scrollHeight: 6200, clientHeight: 800 });
        const choices = foldChoices(members(100, 60), view);
        // the view is 5400..6200: a member moves when it ends below 5080
        expect(count(choices, "move")).toBe(17);
        expect(choices.slice(83).every((c) => c === "move")).toBe(true);
        expect(choices.slice(0, 83).every((c) => c === "wait")).toBe(true);
    });

    it("draws every member at once when none is near the view, and none waits", () => {
        const choices = foldChoices(members(10, 5000), VIEW);
        expect(choices).toEqual(Array(10).fill("now"));
    });

    it("draws a member with no height at once, with the others moving", () => {
        const boxes = members(3, 60);
        boxes[1] = { ...boxes[1], bottom: boxes[1].top };
        expect(foldChoices(boxes, VIEW)).toEqual(["move", "now", "move"]);
    });

    it("moves a tall member that reaches into the near zone", () => {
        const choices = foldChoices([{ top: 60, bottom: 3000, shut: false, drawn: false }], VIEW);
        expect(choices).toEqual(["move"]);
    });

    it("moves a member above the view as well when it is within the cap", () => {
        const above = { top: -300, bottom: -250, shut: false, drawn: false };
        const far = { top: -900, bottom: -850, shut: false, drawn: false };
        expect(foldChoices([far, above, ...members(1, 60)], VIEW)).toEqual(["wait", "move", "move"]);
    });
});

describe("foldChoices: a fold closing", () => {
    it("moves the members in the view and takes the others away at once", () => {
        const choices = foldChoices(members(100, 60, { shut: true, drawn: true }), VIEW);
        // 60 + 60 i < 800
        expect(count(choices, "move")).toBe(13);
        expect(choices.slice(0, 13).every((c) => c === "move")).toBe(true);
        expect(choices.slice(13).every((c) => c === "now")).toBe(true);
        expect(count(choices, "wait")).toBe(0);
    });

    it("takes a member that is not drawn at once, in the view or not: it stays hidden and never flashes", () => {
        const boxes = members(3, 60, { shut: true, drawn: true });
        boxes[1] = { ...boxes[1], drawn: false };
        expect(foldChoices(boxes, VIEW)).toEqual(["move", "now", "move"]);
    });

    it("takes a member with no height away at once", () => {
        const boxes = members(2, 60, { shut: true, drawn: true });
        boxes[0] = { ...boxes[0], bottom: boxes[0].top };
        expect(foldChoices(boxes, VIEW)).toEqual(["now", "move"]);
    });

    it("does not make a closing member wait, with an opening one moving in the same commit", () => {
        const closing = members(1, 2000, { shut: true, drawn: true });
        expect(foldChoices([...members(1, 60), ...closing], VIEW)).toEqual(["move", "now"]);
    });
});

describe("foldView", () => {
    it("is the scroller's box while the scroll stays where it is", () => {
        expect(foldView({ top: 100, bottom: 900 }, null)).toEqual({ top: 100, bottom: 900 });
    });

    it("is the last screenful of the open layout while the scroller follows its tail", () => {
        // 6200 px of content in an 800 px box at scrollTop 0: the pin takes it 5400 px down
        expect(foldView({ top: 100, bottom: 900 }, { scrollTop: 0, scrollHeight: 6200, clientHeight: 800 })).toEqual({
            top: 5500,
            bottom: 6300,
        });
    });

    it("is the scroller's box when it already stands at the end of the open layout", () => {
        expect(foldView(VIEW, { scrollTop: 5400, scrollHeight: 6200, clientHeight: 800 })).toEqual(VIEW);
    });
});
