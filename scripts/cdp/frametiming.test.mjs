import { describe, expect, it } from "vitest";
import {
    LOAD_TICK_MS,
    MIN_QUIET_MS,
    OTHERS_MAX,
    cpuTotals,
    judgeFrames,
    loadWindows,
    startLoadSampler,
} from "./frametiming.mjs";

const BAR = 20;
const VSYNC = 1000 / 75;

// ticks of LOAD_TICK_MS from 0, one per share
const ticks = (shares) => shares.map((share, i) => ({ from: i * LOAD_TICK_MS, to: (i + 1) * LOAD_TICK_MS, share }));
// frame timestamps from `from` up to `to`, VSYNC apart, with the intervals `slow(t)` names (ms) in place of VSYNC
const framesBetween = (from, to, slow = () => null) => {
    const out = [from];
    for (;;) {
        const next = out.at(-1) + (slow(out.at(-1)) ?? VSYNC);
        if (next > to) return out;
        out.push(next);
    }
};
const SPAN = { from: 0, to: 6000 };
const N = SPAN.to / LOAD_TICK_MS;

describe("cpuTotals", () => {
    it("sums busy (user, nice, sys, irq) and idle time over every CPU", () => {
        const cpu = (user, sys, idle) => ({ times: { user, nice: 0, sys, irq: 1, idle } });
        expect(cpuTotals([cpu(10, 5, 85), cpu(20, 0, 80)])).toEqual({ busy: 37, total: 202, cpus: 2 });
    });
});

describe("loadWindows", () => {
    it("is the busy share between consecutive readings, null when the counters did not move", () => {
        const snaps = [
            { at: 0, busy: 100, total: 1000 },
            { at: 250, busy: 400, total: 4000 },
            { at: 500, busy: 400, total: 4000 },
        ];
        expect(loadWindows(snaps)).toEqual([
            { from: 0, to: 250, share: 0.1 },
            { from: 250, to: 500, share: null },
        ]);
    });
});

describe("startLoadSampler", () => {
    it("reads at the start and at stop, with the clock it is given", () => {
        let t = 0;
        const read = () => [{ times: { user: t, nice: 0, sys: 0, irq: 0, idle: 100 } }];
        const sampler = startLoadSampler({ read, now: () => t, tickMs: 60_000 });
        t = 40;
        expect(sampler.stop()).toEqual([
            { at: 0, busy: 0, total: 100, cpus: 1 },
            { at: 40, busy: 40, total: 140, cpus: 1 },
        ]);
    });
});

describe("judgeFrames", () => {
    it("passes smooth frames on a quiet machine", () => {
        const v = judgeFrames({
            frames: framesBetween(0, 6000),
            windows: ticks(Array(N).fill(0.2)),
            span: SPAN,
            barMs: BAR,
        });
        expect(v.judged).toBe(true);
        expect(v.met).toBe(true);
        expect(v.quietFrames).toBe(v.frames);
        expect(v.quiet.p95).toBeLessThanOrEqual(BAR);
    });

    // the regression the step is for: a cost in Chat's own code shows on a quiet machine
    it("fails on a quiet machine when every block's frame runs long", () => {
        // a 40 ms frame at each block, 150 ms apart
        const slow = (t) => (Math.floor(t / 150) !== Math.floor((t + VSYNC) / 150) ? 40 : null);
        const v = judgeFrames({
            frames: framesBetween(0, 6000, slow),
            windows: ticks(Array(N).fill(0.2)),
            span: SPAN,
            barMs: BAR,
        });
        expect(v.judged).toBe(true);
        expect(v.met).toBe(false);
        expect(v.quiet.p95).toBeGreaterThan(BAR);
    });

    // run 8d84477f's round-2 Final: the header at 87-100% CPU, a p50 of 41 ms and a p95 of 323 ms
    it("does not judge a sample the machine was busy for: the frames measured the machine", () => {
        const late = (t) => (Math.floor(t) % 10 === 0 ? 323 : 41);
        const v = judgeFrames({
            frames: framesBetween(0, 6000, late),
            windows: ticks(Array(N).fill(0.95)),
            span: SPAN,
            barMs: BAR,
        });
        expect(v.judged).toBe(false);
        expect(v.met).toBe(false);
        expect(v.quietFrames).toBe(0);
        expect(v.othersPct).toEqual({ median: 95, busiest: 95 });
    });

    it("judges a burst of another process's work out, and the quiet frames around it in", () => {
        // ticks 8 to 11 (2000 to 3000 ms) busy, and the frames in them late: enough of them to put every frame's p95 over
        // the bar
        const shares = Array.from({ length: N }, (_, i) => (i >= 8 && i < 12 ? 0.9 : 0.15));
        const slow = (t) => (t >= 2000 && t < 3000 ? 40 : null);
        const v = judgeFrames({ frames: framesBetween(0, 6000, slow), windows: ticks(shares), span: SPAN, barMs: BAR });
        expect(v.judged).toBe(true);
        expect(v.met).toBe(true);
        expect(v.all.p95).toBeGreaterThan(BAR);
        expect(v.quietMs).toBe(5000);
        expect(v.quietTicks).toBe(`${N - 4}/${N}`);
    });

    it("takes the page's own renderer out of the machine's load", () => {
        const share = OTHERS_MAX + 0.1;
        const windows = ticks(Array(N).fill(share));
        const frames = framesBetween(0, 6000);
        expect(judgeFrames({ frames, windows, span: SPAN, barMs: BAR }).judged).toBe(false);
        expect(judgeFrames({ frames, windows, span: SPAN, rendererShare: 0.15, barMs: BAR }).judged).toBe(true);
    });

    it("counts a tick whose counters did not move as busy", () => {
        const v = judgeFrames({
            frames: framesBetween(0, 6000),
            windows: ticks(Array(N).fill(null)),
            span: SPAN,
            barMs: BAR,
        });
        expect(v.judged).toBe(false);
    });

    it("puts the page's frames on the sampler's clock, and leaves out frames the sampler did not cover", () => {
        // the page's clock runs 10 s behind the sampler's; the sampler covers 0-6000, the frames 1000 ms past it too
        const frames = framesBetween(-10_000, -3000);
        const v = judgeFrames({ frames, offsetMs: 10_000, windows: ticks(Array(N).fill(0.1)), span: SPAN, barMs: BAR });
        expect(v.judged).toBe(true);
        expect(v.met).toBe(true);
        expect(v.quietFrames).toBeLessThan(v.frames);
        expect(v.quietFrames).toBeGreaterThan(v.frames * 0.8);
    });

    it("counts a frame within the clock's slack of a busy tick as in it", () => {
        const shares = Array.from({ length: N }, (_, i) => (i === 12 ? 0.9 : 0.1));
        const frames = framesBetween(0, 6000);
        const near = judgeFrames({ frames, windows: ticks(shares), span: SPAN, barMs: BAR });
        const wide = judgeFrames({ frames, slackMs: 40, windows: ticks(shares), span: SPAN, barMs: BAR });
        expect(wide.quietFrames).toBeLessThan(near.quietFrames);
    });

    it("needs MIN_QUIET_MS of quiet time", () => {
        const quietTicks = MIN_QUIET_MS / LOAD_TICK_MS;
        const just = Array.from({ length: N }, (_, i) => (i < quietTicks ? 0.1 : 0.9));
        const short = Array.from({ length: N }, (_, i) => (i < quietTicks - 1 ? 0.1 : 0.9));
        const frames = framesBetween(0, 6000);
        expect(judgeFrames({ frames, windows: ticks(just), span: SPAN, barMs: BAR }).judged).toBe(true);
        expect(judgeFrames({ frames, windows: ticks(short), span: SPAN, barMs: BAR }).judged).toBe(false);
    });

    // a page that draws nothing while the machine is quiet is Chat's failure, not the machine's
    it("fails a quiet machine on which the page drew no frames", () => {
        const v = judgeFrames({ frames: [], windows: ticks(Array(N).fill(0.1)), span: SPAN, barMs: BAR });
        expect(v.judged).toBe(true);
        expect(v.met).toBe(false);
        expect(v.quiet).toBe(null);
    });
});
