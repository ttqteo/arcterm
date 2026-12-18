import { describe, expect, it } from "vitest";
import { DRAWN_FRAMES, DRAWN_MAX_MS, STILL_FRAMES, waitDrawn, waitDrawnExpr } from "./drawn.mjs";

// A page that draws only when the test says so: a hand-stepped requestAnimationFrame, a clock and its timers that move
// only with frame() and advance(), and a fake getAnimations. The expression runs on these in place of the browser's.
function fakePage({ animations = [], extra = {} } = {}) {
    let now = 0;
    let nextId = 1;
    const timers = new Map();
    let queue = [];
    const asked = { getAnimations: [] };
    const doc = {
        getAnimations: (opts) => {
            asked.getAnimations.push(opts);
            return animations;
        },
    };
    const page = {
        document: doc,
        performance: { now: () => now },
        setTimeout: (fn, ms) => {
            const id = nextId++;
            timers.set(id, { at: now + ms, fn });
            return id;
        },
        clearTimeout: (id) => timers.delete(id),
        requestAnimationFrame: (fn) => {
            queue.push(fn);
            return queue.length;
        },
        ...extra,
    };
    // the clock moves by ms, firing the timers that fall due on the way, earliest first
    const advance = (ms) => {
        const end = now + ms;
        for (;;) {
            const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
            if (!due) break;
            timers.delete(due[0]);
            now = Math.max(now, due[1].at);
            due[1].fn();
        }
        now = end;
    };
    const frame = (ms = 16) => {
        advance(ms);
        const run = queue;
        queue = [];
        run.forEach((fn) => fn());
    };
    const run = (expr) => {
        const answer = { value: undefined, done: false, error: undefined };
        new Function(...Object.keys(page), `return (${expr})`)(...Object.values(page))
            .then((v) => ((answer.value = v), (answer.done = true)))
            .catch((e) => ((answer.error = e), (answer.done = true)));
        return answer;
    };
    return { page, doc, run, frame, advance, asked, framesAsked: () => queue.length, timersLeft: () => timers.size };
}

// the promise's .then runs in a microtask, after the frame that resolved it
const flush = () => new Promise((r) => setTimeout(r, 0));

const finite = (state = "running", endTime = 140) => ({ playState: state, effect: { getComputedTiming: () => ({ endTime }) } });
const infinite = () => ({ playState: "running", effect: { getComputedTiming: () => ({ endTime: Infinity }) } });

describe("the constants", () => {
    it("are two frames, three still frames and five seconds", () => {
        expect([DRAWN_FRAMES, STILL_FRAMES, DRAWN_MAX_MS]).toEqual([2, 3, 5000]);
    });
});

describe("waitDrawnExpr", () => {
    it("settles on the second frame, not the first, with nothing running", async () => {
        const p = fakePage();
        const a = p.run(waitDrawnExpr());
        p.frame();
        await flush();
        expect(a.done).toBe(false);
        p.frame();
        await flush();
        expect(a.value).toEqual({ frames: 2, settled: true, ms: 32, running: 0, still: null });
    });

    it("asks for no frame and leaves no timer once it has answered", async () => {
        const p = fakePage();
        p.run(waitDrawnExpr());
        expect(p.timersLeft()).toBe(1);
        p.frame();
        p.frame();
        await flush();
        expect(p.framesAsked()).toBe(0);
        expect(p.timersLeft()).toBe(0);
    });

    it("looks at the page's animations under the root, subtree included", async () => {
        const p = fakePage();
        p.run(waitDrawnExpr());
        p.frame();
        p.frame();
        expect(p.asked.getAnimations.length).toBeGreaterThan(0);
        expect(p.asked.getAnimations.every((o) => o.subtree === true)).toBe(true);
    });

    it("waits for a finite running animation to finish", async () => {
        const fade = finite();
        const p = fakePage({ animations: [fade] });
        const a = p.run(waitDrawnExpr());
        for (let i = 0; i < 6; i++) p.frame();
        await flush();
        expect(a.done).toBe(false);
        fade.playState = "finished";
        p.frame();
        await flush();
        expect(a.value).toEqual({ frames: 7, settled: true, ms: 7 * 16, running: 0, still: null });
    });

    it("is not held by an animation that is not running", async () => {
        const p = fakePage({ animations: [finite("paused"), finite("idle"), finite("finished")] });
        const a = p.run(waitDrawnExpr());
        p.frame();
        p.frame();
        await flush();
        expect(a.value.settled).toBe(true);
        expect(a.value.frames).toBe(2);
    });

    it("is not held by an infinite animation", async () => {
        const p = fakePage({ animations: [infinite(), { playState: "running", effect: null }] });
        const a = p.run(waitDrawnExpr());
        p.frame();
        p.frame();
        await flush();
        expect(a.value).toEqual({ frames: 2, settled: true, ms: 32, running: 0, still: null });
    });

    it("is held by the finite animation beside an infinite one", async () => {
        const fade = finite();
        const p = fakePage({ animations: [infinite(), fade] });
        const a = p.run(waitDrawnExpr());
        for (let i = 0; i < 4; i++) p.frame();
        await flush();
        expect(a.done).toBe(false);
        fade.playState = "finished";
        p.frame();
        await flush();
        expect(a.value.settled).toBe(true);
    });

    it("holds while the still value moves, and lets go on the third equal frame", async () => {
        const state = { v: 0 };
        const p = fakePage({ extra: { state } });
        const a = p.run(waitDrawnExpr("document", "state.v"));
        // frames 1-3 read 1, 2, 3: moving
        for (const v of [1, 2, 3]) {
            state.v = v;
            p.frame();
        }
        // frame 4 reads 3 again: two equal frames, not three
        p.frame();
        await flush();
        expect(a.done).toBe(false);
        // frame 5: 3, 3, 3
        p.frame();
        await flush();
        expect(a.value).toEqual({ frames: 5, settled: true, ms: 5 * 16, running: 0, still: "3" });
    });

    it("needs three frames of a value that never moved, not two", async () => {
        const p = fakePage({ extra: { state: { v: { h: 120 } } } });
        const a = p.run(waitDrawnExpr("document", "state.v"));
        p.frame();
        p.frame();
        await flush();
        expect(a.done).toBe(false);
        p.frame();
        await flush();
        expect(a.value).toEqual({ frames: 3, settled: true, ms: 48, running: 0, still: '{"h":120}' });
    });

    it("holds a moving value that comes back to an earlier one", async () => {
        const state = { v: "a" };
        const p = fakePage({ extra: { state } });
        const a = p.run(waitDrawnExpr("document", "state.v"));
        for (const v of ["a", "b", "a", "a"]) {
            state.v = v;
            p.frame();
        }
        await flush();
        expect(a.done).toBe(false);
        p.frame();
        await flush();
        expect(a.value.settled).toBe(true);
        expect(a.value.frames).toBe(5);
    });

    it("holds on both: a running animation and a moving value", async () => {
        const fade = finite();
        const state = { v: 1 };
        const p = fakePage({ animations: [fade], extra: { state } });
        const a = p.run(waitDrawnExpr("document", "state.v"));
        for (let i = 0; i < 5; i++) p.frame();
        await flush();
        // the value has been still since frame 1, the fade runs
        expect(a.done).toBe(false);
        fade.playState = "finished";
        p.frame();
        await flush();
        expect(a.value.settled).toBe(true);
        expect(a.value.frames).toBe(6);
    });

    it("answers settled: false at DRAWN_MAX_MS when no frame comes, and asks for no frame after that", async () => {
        const state = { reads: 0 };
        const p = fakePage({
            extra: {
                state: {
                    get v() {
                        return ++state.reads;
                    },
                },
            },
        });
        const a = p.run(waitDrawnExpr("document", "state.v"));
        p.advance(DRAWN_MAX_MS - 1);
        await flush();
        expect(a.done).toBe(false);
        p.advance(1);
        await flush();
        expect(a.value).toEqual({ frames: 0, settled: false, ms: DRAWN_MAX_MS, running: 0, still: null });
        // the frame that was waiting comes late: it neither reads still nor asks for another
        expect(p.framesAsked()).toBe(1);
        p.frame();
        expect(p.framesAsked()).toBe(0);
        expect(state.reads).toBe(0);
    });

    it("answers settled: false at DRAWN_MAX_MS while frames come but a finite animation never ends", async () => {
        const p = fakePage({ animations: [finite()] });
        const a = p.run(waitDrawnExpr());
        // a frame a second: the fifth one's clock reaches the timer
        for (let i = 0; i < 4; i++) p.frame(1000);
        await flush();
        expect(a.done).toBe(false);
        p.frame(1000);
        await flush();
        expect(a.value).toEqual({ frames: 4, settled: false, ms: DRAWN_MAX_MS, running: 1, still: null });
        // the frame that was queued when the timer fired has run and asked for no other
        expect(p.framesAsked()).toBe(0);
    });

    it("answers settled: false with the last value read when a still value never holds", async () => {
        const state = { v: 0 };
        const p = fakePage({
            extra: {
                state: {
                    get v() {
                        return ++state.v;
                    },
                },
            },
        });
        const a = p.run(waitDrawnExpr("document", "state.v"));
        // a frame a second: the fifth one's clock reaches the timer before its callback runs, so four frames are seen
        for (let i = 0; i < 5; i++) p.frame(1000);
        await flush();
        expect(a.value).toEqual({ frames: 4, settled: false, ms: DRAWN_MAX_MS, running: 0, still: "4" });
        expect(p.framesAsked()).toBe(0);
    });

    it("waits for frames only when the root evaluates to null", async () => {
        // an animation that never finishes, on the document, which a null root does not look at
        const p = fakePage({ animations: [finite()], extra: { host: { el: null } } });
        const a = p.run(waitDrawnExpr("host.el"));
        p.frame();
        await flush();
        expect(a.done).toBe(false);
        p.frame();
        await flush();
        expect(a.value).toEqual({ frames: 2, settled: true, ms: 32, running: 0, still: null });
        expect(p.asked.getAnimations).toEqual([]);
    });

    it("looks under the root it is given, and an animation elsewhere does not hold it", async () => {
        const inside = finite();
        const asked = [];
        const el = {
            getAnimations: (opts) => {
                asked.push(opts);
                return [inside];
            },
        };
        // the document has a finite animation of its own that never ends
        const p = fakePage({ animations: [finite()], extra: { host: { el } } });
        const a = p.run(waitDrawnExpr("host.el"));
        for (let i = 0; i < 3; i++) p.frame();
        await flush();
        expect(a.done).toBe(false);
        inside.playState = "finished";
        p.frame();
        await flush();
        expect(a.value.settled).toBe(true);
        expect(asked.every((o) => o.subtree === true)).toBe(true);
        expect(p.asked.getAnimations).toEqual([]);
    });

    it("is not rejected by a root with no getAnimations", async () => {
        const p = fakePage({ extra: { host: { el: {} } } });
        const a = p.run(waitDrawnExpr("host.el"));
        p.frame();
        p.frame();
        await flush();
        expect(a.value.settled).toBe(true);
    });

    // a state that never arrives still fails, so a `still` that throws is not read as a value that held: the frame loop
    // stops and the answer comes at DRAWN_MAX_MS with settled false (and the step reads, and fails, on what it finds)
    it("does not settle when the still expression throws", async () => {
        const p = fakePage({
            extra: {
                state: {
                    get v() {
                        throw new Error("gone");
                    },
                },
            },
        });
        const a = p.run(waitDrawnExpr("document", "state.v"));
        const loop = (fn) => {
            try {
                fn();
            } catch {
                // the browser reports an error in a frame callback and carries on
            }
        };
        for (let i = 0; i < 3; i++) loop(() => p.frame());
        p.advance(DRAWN_MAX_MS);
        await flush();
        expect(a.value.settled).toBe(false);
        expect(a.error).toBeUndefined();
    });
});

describe("waitDrawn", () => {
    it("evaluates the expression through h.ev and returns its answer", async () => {
        const seen = [];
        const h = {
            ev: async (expr) => {
                seen.push(expr);
                return { frames: 2, settled: true, ms: 40, running: 0, still: null };
            },
        };
        expect(await waitDrawn(h, "host.el", "host.h")).toEqual({ frames: 2, settled: true, ms: 40, running: 0, still: null });
        expect(seen).toEqual([waitDrawnExpr("host.el", "host.h")]);
        await waitDrawn(h);
        expect(seen[1]).toBe(waitDrawnExpr("document", null));
    });

    it("lets an h.ev error through", async () => {
        const h = {
            ev: async () => {
                throw new Error("Execution context was destroyed");
            },
        };
        await expect(waitDrawn(h)).rejects.toThrow("Execution context was destroyed");
    });
});
