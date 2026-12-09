// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { MotionGlobalConfig } from "motion/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    finishRunning,
    installHiddenMotion,
    pageHidden,
    pollWhileShown,
    resetHiddenMotionForTest,
    trackRun,
    whileShown,
} from "./pagehidden";

function run() {
    let resolve!: () => void;
    const finished = new Promise<void>((r) => (resolve = r));
    const r = { complete: vi.fn(() => resolve()), finished };
    return r;
}

function anim(endTime: number, playState: AnimationPlayState = "running") {
    return {
        playState,
        effect: { getComputedTiming: () => ({ endTime }) },
        finish: vi.fn(),
    } as unknown as Animation & { finish: ReturnType<typeof vi.fn> };
}

/** a document stand-in whose visibility the test sets, firing visibilitychange as a browser would */
function fakeDoc(animations: Animation[] = []) {
    const listeners = new Set<() => void>();
    const doc = {
        visibilityState: "visible" as DocumentVisibilityState,
        getAnimations: () => animations,
        addEventListener: (_: string, fn: () => void) => listeners.add(fn),
        removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
        listening: () => listeners.size,
        set(state: DocumentVisibilityState) {
            doc.visibilityState = state;
            listeners.forEach((fn) => fn());
        },
    };
    return doc;
}

afterEach(() => {
    resetHiddenMotionForTest();
    vi.useRealTimers();
});

describe("pageHidden", () => {
    it("is true only for a hidden page", () => {
        expect(pageHidden({ visibilityState: "hidden" })).toBe(true);
        expect(pageHidden({ visibilityState: "visible" })).toBe(false);
        expect(pageHidden(undefined)).toBe(false);
    });
});

describe("finishRunning", () => {
    it("completes every tracked run once", () => {
        const a = trackRun(run());
        const b = trackRun(run());
        finishRunning({ getAnimations: () => [] });
        finishRunning({ getAnimations: () => [] });
        expect(a.complete).toHaveBeenCalledTimes(1);
        expect(b.complete).toHaveBeenCalledTimes(1);
    });

    it("forgets a run that finished on its own", async () => {
        const a = trackRun(run());
        a.complete();
        await a.finished;
        await Promise.resolve();
        finishRunning({ getAnimations: () => [] });
        expect(a.complete).toHaveBeenCalledTimes(1);
    });

    it("finishes running Web Animations and leaves endless, finished and idle ones", () => {
        const running = anim(300);
        const endless = anim(Infinity);
        const done = anim(300, "finished");
        const idle = anim(300, "idle");
        finishRunning({ getAnimations: () => [running, endless, done, idle] });
        expect(running.finish).toHaveBeenCalledTimes(1);
        expect(endless.finish).not.toHaveBeenCalled();
        expect(done.finish).not.toHaveBeenCalled();
        expect(idle.finish).not.toHaveBeenCalled();
    });

    it("carries on past an animation whose finish throws", () => {
        const bad = anim(300);
        bad.finish.mockImplementation(() => {
            throw new Error("InvalidStateError");
        });
        const good = anim(300);
        expect(() => finishRunning({ getAnimations: () => [bad, good] })).not.toThrow();
        expect(good.finish).toHaveBeenCalledTimes(1);
    });
});

describe("installHiddenMotion", () => {
    it("makes motion instant while hidden and ends what was running on each change", () => {
        const css = anim(200);
        const doc = fakeDoc([css]);
        installHiddenMotion(doc as unknown as Document);
        expect(MotionGlobalConfig.instantAnimations).toBe(false);

        const spring = trackRun(run());
        doc.set("hidden");
        expect(MotionGlobalConfig.instantAnimations).toBe(true);
        expect(spring.complete).toHaveBeenCalledTimes(1);
        expect(css.finish).toHaveBeenCalledTimes(1);

        const stuck = trackRun(run());
        doc.set("visible");
        expect(MotionGlobalConfig.instantAnimations).toBe(false);
        expect(stuck.complete).toHaveBeenCalledTimes(1);
    });

    it("starts instant when the window boots hidden", () => {
        const doc = fakeDoc();
        doc.visibilityState = "hidden";
        installHiddenMotion(doc as unknown as Document);
        expect(MotionGlobalConfig.instantAnimations).toBe(true);
    });
});

describe("whileShown", () => {
    // the pulse driver's pace: a tick a frame at 12 frames a second
    const FRAME_MS = 1000 / 12;

    /** a 12/s timer run under whileShown, counting its ticks */
    function pulse(doc: ReturnType<typeof fakeDoc>) {
        const counter = { ticks: 0 };
        const dispose = whileShown(
            () => {
                const t = setInterval(() => counter.ticks++, FRAME_MS);
                return () => clearInterval(t);
            },
            doc as unknown as Document
        );
        return { counter, dispose };
    }

    it("schedules no tick while the page is hidden and picks up again when it shows", () => {
        vi.useFakeTimers();
        const doc = fakeDoc();
        const { counter } = pulse(doc);
        vi.advanceTimersByTime(1000);
        expect(counter.ticks).toBe(12);

        doc.set("hidden");
        vi.advanceTimersByTime(60_000);
        // 720 ticks a minute before: none now
        expect(counter.ticks).toBe(12);
        expect(vi.getTimerCount()).toBe(0);

        doc.set("visible");
        vi.advanceTimersByTime(1000);
        expect(counter.ticks).toBe(24);
    });

    it("does not start while the page boots hidden", () => {
        vi.useFakeTimers();
        const doc = fakeDoc();
        doc.visibilityState = "hidden";
        const { counter } = pulse(doc);
        vi.advanceTimersByTime(5000);
        expect(counter.ticks).toBe(0);
        doc.set("visible");
        vi.advanceTimersByTime(1000);
        expect(counter.ticks).toBe(12);
    });

    it("starts once however many times the page says it shows", () => {
        const doc = fakeDoc();
        const start = vi.fn(() => () => {});
        whileShown(start, doc as unknown as Document);
        doc.set("visible");
        doc.set("visible");
        expect(start).toHaveBeenCalledTimes(1);
    });

    it("stops and stops listening when disposed", () => {
        vi.useFakeTimers();
        const doc = fakeDoc();
        const { counter, dispose } = pulse(doc);
        dispose();
        expect(doc.listening()).toBe(0);
        doc.set("hidden");
        doc.set("visible");
        vi.advanceTimersByTime(1000);
        expect(counter.ticks).toBe(0);
    });
});

describe("pollWhileShown", () => {
    it("reads on its cadence while shown, never while hidden, and at once when the page shows again", () => {
        vi.useFakeTimers();
        const doc = fakeDoc();
        const read = vi.fn();
        pollWhileShown(read, 10_000, doc as unknown as Document);
        // the caller made its own first read: none at set-up
        expect(read).not.toHaveBeenCalled();
        vi.advanceTimersByTime(20_000);
        expect(read).toHaveBeenCalledTimes(2);

        doc.set("hidden");
        vi.advanceTimersByTime(10 * 60_000);
        expect(read).toHaveBeenCalledTimes(2);

        doc.set("visible");
        expect(read).toHaveBeenCalledTimes(3);
        vi.advanceTimersByTime(10_000);
        expect(read).toHaveBeenCalledTimes(4);
    });

    it("reads when a page that booted hidden first shows", () => {
        vi.useFakeTimers();
        const doc = fakeDoc();
        doc.visibilityState = "hidden";
        const read = vi.fn();
        pollWhileShown(read, 10_000, doc as unknown as Document);
        vi.advanceTimersByTime(60_000);
        expect(read).not.toHaveBeenCalled();
        doc.set("visible");
        expect(read).toHaveBeenCalledTimes(1);
    });

    it("stops reading and listening when disposed", () => {
        vi.useFakeTimers();
        const doc = fakeDoc();
        const read = vi.fn();
        const dispose = pollWhileShown(read, 10_000, doc as unknown as Document);
        dispose();
        expect(doc.listening()).toBe(0);
        vi.advanceTimersByTime(60_000);
        doc.set("hidden");
        doc.set("visible");
        expect(read).not.toHaveBeenCalled();
    });
});
