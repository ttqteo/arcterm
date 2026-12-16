import { describe, expect, it } from "vitest";
import { DRAW_PROBE_TIMEOUT_MS, DRAW_PROBE_TRIES, MIN_DRAW_FPS, drawRate, notDrawingReason, probeDrawing } from "./drawrate.mjs";

// the gap between tries passes at once; the probe's time limit never comes, so the page's answer always wins the race
const noWait = (ms) => (ms >= DRAW_PROBE_TIMEOUT_MS ? new Promise(() => {}) : Promise.resolve());
// every wait passes at once, the probe's time limit too
const timesOut = () => Promise.resolve();
const answers = (list) => {
    let calls = 0;
    const ev = async () => list[Math.min(calls++, list.length - 1)];
    return { ev, calls: () => calls };
};

describe("drawRate", () => {
    it("is frames a second, 0 for no answer", () => {
        expect(drawRate({ frames: 60, ms: 1000 })).toBe(60);
        expect(drawRate({ frames: 2, ms: 1500 })).toBe(1.3);
        expect(drawRate(null)).toBe(0);
        expect(drawRate({ frames: 0, ms: 0 })).toBe(0);
    });
});

describe("probeDrawing", () => {
    it("is drawing at the first try that draws", async () => {
        const s = answers([{ frames: 60, ms: 1000 }]);
        expect(await probeDrawing(s.ev, noWait)).toEqual({ fps: 60, drawing: true });
        expect(s.calls()).toBe(1);
    });

    // a page just booted or reloaded can stall for a moment
    it("tries again before it says the page is not drawing", async () => {
        const s = answers([{ frames: 1, ms: 1000 }, { frames: 58, ms: 1000 }]);
        expect(await probeDrawing(s.ev, noWait)).toEqual({ fps: 58, drawing: true });
        expect(s.calls()).toBe(2);
    });

    // the covered window of run 0b3a8217's round 2 Final: about one frame a second
    it("is not drawing when every try sees about one frame a second", async () => {
        const s = answers([{ frames: 1, ms: 1000 }]);
        const got = await probeDrawing(s.ev, noWait);
        expect(got).toEqual({ fps: 1, drawing: false });
        expect(s.calls()).toBe(DRAW_PROBE_TRIES);
    });

    it("counts a probe that throws as no frame", async () => {
        const ev = async () => {
            throw new Error("Execution context was destroyed");
        };
        expect(await probeDrawing(ev, noWait)).toEqual({ fps: 0, drawing: false });
    });

    it("counts a probe that never answers as no frame", async () => {
        const ev = () => new Promise(() => {});
        expect(await probeDrawing(ev, timesOut, 1)).toEqual({ fps: 0, drawing: false });
    });
});

describe("notDrawingReason", () => {
    it("names the rate, the floor and the likely cause", () => {
        expect(notDrawingReason(1, "after save-later")).toBe(
            `the page drew 1 frames a second after save-later (under ${MIN_DRAW_FPS}): its window is covered or minimized, so every screenshot would time out`
        );
    });
});
