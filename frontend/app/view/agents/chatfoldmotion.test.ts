// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from "vitest";
import { ARRIVAL_CAP_PX } from "./chatarrival";
import { foldFrom, foldSpan } from "./chatfoldmotion";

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
