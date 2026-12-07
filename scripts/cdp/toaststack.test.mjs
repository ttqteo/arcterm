import { describe, expect, it } from "vitest";
import { frameOverlaps, openShort, readOrder, swapVerdict, verdictLine, visibleRect } from "./toaststack.mjs";

const rect = (top, bottom, left = 0, right = 320) => ({ left, top, right, bottom });
// a toast as the page reports it: its card's rect, its slot's rect and computed overflow (null with no slot) and its
// effective opacity
const toast = (title, item, slot = null, overflow = null, opacity = 1) => ({ title, item, slot, overflow, opacity });
const frame = (t, ...toasts) => ({ t, toasts });

describe("visibleRect", () => {
    it("is the card's own rect with no slot", () => {
        expect(visibleRect(rect(0, 60), null, null)).toEqual(rect(0, 60));
    });

    it("is the card's own rect when the slot does not clip, however short the slot is", () => {
        expect(visibleRect(rect(0, 60), rect(0, 20), "visible")).toEqual(rect(0, 60));
    });

    it("clips the card by a slot whose overflow is hidden", () => {
        expect(visibleRect(rect(0, 60), rect(0, 20), "hidden")).toEqual(rect(0, 20));
        expect(visibleRect(rect(0, 60), rect(10, 50, 20, 300), "hidden")).toEqual(rect(10, 50, 20, 300));
    });

    it("clips for every overflow that is not visible", () => {
        expect(visibleRect(rect(0, 60), rect(0, 20), "clip")).toEqual(rect(0, 20));
        expect(visibleRect(rect(0, 60), rect(0, 20), "auto")).toEqual(rect(0, 20));
    });

    it("leaves nothing of a card whose slot has not opened, or lies elsewhere", () => {
        const closed = visibleRect(rect(100, 160), rect(100, 100), "hidden");
        expect(closed.bottom - closed.top).toBe(0);
        const apart = visibleRect(rect(0, 60), rect(200, 260), "hidden");
        expect(apart.bottom - apart.top).toBe(0);
    });
});

describe("frameOverlaps", () => {
    it("finds nothing in a stack whose cards stand one under another", () => {
        expect(frameOverlaps(frame(0, toast("a", rect(0, 40)), toast("b", rect(48, 88))))).toEqual([]);
    });

    it("does not count edges that only touch (0px)", () => {
        expect(frameOverlaps(frame(0, toast("a", rect(0, 40)), toast("b", rect(40, 80))))).toEqual([]);
        expect(frameOverlaps(frame(0, toast("a", rect(0, 40, 0, 100)), toast("b", rect(0, 40, 100, 200))))).toEqual([]);
    });

    it("counts a 1px overlap, with its size", () => {
        expect(frameOverlaps(frame(0, toast("a", rect(0, 41)), toast("b", rect(40, 80))))).toEqual([
            { a: "a", b: "b", w: 320, h: 1 },
        ]);
    });

    it("needs the share in both axes: cards side by side do not overlap", () => {
        expect(frameOverlaps(frame(0, toast("a", rect(0, 40, 0, 100)), toast("b", rect(10, 30, 200, 300))))).toEqual([]);
    });

    it("counts a card drawn past a slot that is shorter than it and does not clip", () => {
        const a = toast("a", rect(0, 60), rect(0, 20), "visible");
        const b = toast("b", rect(40, 100), rect(40, 100), "visible");
        expect(frameOverlaps(frame(0, a, b))).toEqual([{ a: "a", b: "b", w: 320, h: 20 }]);
    });

    it("does not count the same card when its slot clips it", () => {
        const a = toast("a", rect(0, 60), rect(0, 20), "hidden");
        const b = toast("b", rect(40, 100), rect(40, 100), "hidden");
        expect(frameOverlaps(frame(0, a, b))).toEqual([]);
    });

    it("does not count a toast that is faded out, and counts one barely there", () => {
        expect(frameOverlaps(frame(0, toast("a", rect(0, 60), null, null, 0), toast("b", rect(40, 100))))).toEqual([]);
        expect(frameOverlaps(frame(0, toast("a", rect(0, 60), null, null, 0.01), toast("b", rect(40, 100))))).toEqual([]);
        expect(frameOverlaps(frame(0, toast("a", rect(0, 60), null, null, 0.02), toast("b", rect(40, 100))))).toHaveLength(1);
    });

    it("lists every pair that shares a pixel", () => {
        const f = frame(0, toast("a", rect(0, 60)), toast("b", rect(20, 80)), toast("c", rect(40, 100)));
        expect(frameOverlaps(f).map((o) => `${o.a}${o.b}`)).toEqual(["ab", "ac", "bc"]);
    });

    it("reads a frame with no toasts as clear", () => {
        expect(frameOverlaps({ t: 0, toasts: [] })).toEqual([]);
        expect(frameOverlaps({ t: 0 })).toEqual([]);
    });
});

// a toast whose slot is `h` tall, opening or closing in place, with its card drawn full height at the slot's top
const slotted = (title, top, h, full = 40) => toast(title, rect(top, top + full), rect(top, top + h), "hidden");

describe("swapVerdict", () => {
    it("fails a sample with no frames, reduced motion or not", () => {
        for (const reduce of [false, true]) {
            const v = swapVerdict([], { reduce });
            expect(v).toMatchObject({ ok: false, frames: 0, overlaps: 0, first: null, moving: 0 });
        }
    });

    it("passes a slot that opens without sharing a pixel, and counts the frames it was mid-way", () => {
        const frames = [0, 12, 30, 40, 40].map((h, i) => frame(i * 16, slotted("a", 0, h)));
        const v = swapVerdict(frames, { reduce: false });
        expect(v).toEqual({ ok: true, frames: 5, overlaps: 0, first: null, moving: 2 });
    });

    it("fails a vacuous sample (nothing moved) unless the page reduces motion", () => {
        const frames = [0, 16, 32].map((t) => frame(t, slotted("a", 0, 40), slotted("b", 48, 40)));
        expect(swapVerdict(frames, { reduce: false })).toMatchObject({ ok: false, overlaps: 0, moving: 0 });
        expect(swapVerdict(frames, { reduce: true })).toMatchObject({ ok: true, overlaps: 0, moving: 0 });
    });

    it("fails on an overlap, and names the first pair and frame", () => {
        const frames = [
            frame(0, toast("a", rect(0, 40)), toast("b", rect(48, 88))),
            frame(16, toast("a", rect(0, 40)), toast("b", rect(30, 70))),
            frame(32, toast("a", rect(0, 40)), toast("b", rect(20, 60))),
        ];
        const v = swapVerdict(frames, { reduce: true });
        expect(v.ok).toBe(false);
        expect(v.overlaps).toBe(2);
        expect(v.first).toEqual({ frame: 1, t: 16, a: "a", b: "b", w: 320, h: 10 });
    });

    it("counts a leaving slot against the largest height it had, since it has no final height", () => {
        // closes 40 -> 0 and is gone: 30 and 10 are mid-way, the 40 it started at is not, nor the 0 it ended at
        const frames = [40, 30, 10, 0].map((h, i) => frame(i * 16, slotted("gone", 0, h)));
        expect(swapVerdict(frames, { reduce: false })).toMatchObject({ ok: true, moving: 2 });
    });

    it("counts frames, not toasts, and measures each toast against its own largest height", () => {
        const frames = [
            frame(0, slotted("a", 0, 40), slotted("b", 48, 40, 80)),
            frame(16, slotted("a", 0, 40), slotted("b", 48, 80, 80)),
            frame(32, slotted("a", 0, 20), slotted("b", 48, 20, 80)),
        ];
        // frame 0: b is 40 of 80, mid-way; frame 1: both at their largest; frame 2: both mid-way, counted once
        expect(swapVerdict(frames, { reduce: false })).toMatchObject({ frames: 3, moving: 2 });
    });

    it("does not count a toast with no slot as moving", () => {
        const frames = [0, 16].map((t) => frame(t, toast("a", rect(0, 40))));
        expect(swapVerdict(frames, { reduce: false })).toMatchObject({ ok: false, moving: 0 });
    });

    it("does not count a settled slot that rounds 0.01px under its tallest as moving", () => {
        const frames = [40, 39.99, 40, 39.99].map((h, i) => frame(i * 16, slotted("a", 0, h)));
        expect(swapVerdict(frames, { reduce: false })).toMatchObject({ ok: false, overlaps: 0, moving: 0 });
    });

    it("counts a slot only once it is more than 0.5px under its tallest", () => {
        const under = (h) => swapVerdict([40, h].map((x, i) => frame(i * 16, slotted("a", 0, x))), { reduce: false }).moving;
        expect(under(39.5)).toBe(0);
        expect(under(39.4)).toBe(1);
    });
});

// a settled toast as the page reads it: its slot `slotHeight` tall (null: no slot) and holding `content`, the card plus its margin
const settledToast = (title, slotHeight, content = 48) => ({
    ...toast(title, rect(0, content), slotHeight == null ? null : rect(0, slotHeight), slotHeight == null ? null : "visible"),
    content,
});

describe("openShort", () => {
    it("lists nothing for slots at their full height, or taller", () => {
        expect(openShort([settledToast("a", 48), settledToast("b", 60)])).toEqual([]);
    });

    it("does not list a slot 0.4px short, nor one exactly 0.5px short: sub-pixel layout", () => {
        expect(openShort([settledToast("a", 47.6)])).toEqual([]);
        expect(openShort([settledToast("a", 47.5)])).toEqual([]);
    });

    it("lists a slot 2px short, with its height and what it holds", () => {
        expect(openShort([settledToast("a", 46)])).toEqual([{ title: "a", slot: 46, content: 48 }]);
    });

    it("lists a slot that has not opened at all", () => {
        expect(openShort([settledToast("a", 0)])).toEqual([{ title: "a", slot: 0, content: 48 }]);
    });

    it("does not list a toast with no slot: the overflow check names it", () => {
        expect(openShort([settledToast("a", null)])).toEqual([]);
    });

    it("lists only the short ones, in the order given, each against its own content", () => {
        const rest = [settledToast("a", 48), settledToast("b", 20, 72), settledToast("c", 56, 56), settledToast("d", 10)];
        expect(openShort(rest)).toEqual([
            { title: "b", slot: 20, content: 72 },
            { title: "d", slot: 10, content: 48 },
        ]);
    });

    it("reads nothing as nothing", () => {
        expect(openShort([])).toEqual([]);
        expect(openShort(undefined)).toEqual([]);
    });
});

describe("readOrder", () => {
    it("reads the titles top to bottom", () => {
        const settled = [toast("c", rect(96, 136)), toast("a", rect(0, 40)), toast("b", rect(48, 88))];
        expect(readOrder(settled)).toEqual(["a", "b", "c"]);
    });

    it("reads by the visible rect, so a clipped card sits where its slot shows it", () => {
        const settled = [toast("a", rect(10, 50)), toast("b", rect(0, 60), rect(50, 60), "hidden")];
        expect(readOrder(settled)).toEqual(["a", "b"]);
    });

    it("keeps the given order for toasts at one height, and reads nothing as nothing", () => {
        expect(readOrder([toast("x", rect(0, 40)), toast("y", rect(0, 40))])).toEqual(["x", "y"]);
        expect(readOrder([])).toEqual([]);
    });
});

describe("verdictLine", () => {
    it("says what a sample with no frames lacks", () => {
        expect(verdictLine(swapVerdict([], { reduce: false }))).toBe("no frames sampled");
    });

    it("names the first overlapping pair and frame", () => {
        const frames = [frame(0, toast("A one", rect(0, 40)), toast("A two", rect(30, 70)))];
        expect(verdictLine(swapVerdict(frames, { reduce: false }))).toBe(
            'frame 0 (0 ms): "A one" and "A two" share 320x10px; 1 overlapping pair in 1 frame'
        );
    });

    it("says when nothing moved", () => {
        const frames = [frame(0, slotted("a", 0, 40))];
        expect(verdictLine(swapVerdict(frames, { reduce: false }))).toBe("no slot was mid-way in 1 frame: nothing moved");
    });

    it("counts the frames of a pass", () => {
        const frames = [0, 20, 40].map((h, i) => frame(i * 16, slotted("a", 0, h)));
        expect(verdictLine(swapVerdict(frames, { reduce: false }))).toBe("3 frames, no overlap, 1 with a slot mid-way");
    });
});
