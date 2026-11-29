// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { MotionGlobalConfig } from "motion/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { finishRunning, installHiddenMotion, pageHidden, resetHiddenMotionForTest, trackRun } from "./pagehidden";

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
    const listeners: Array<() => void> = [];
    const doc = {
        visibilityState: "visible" as DocumentVisibilityState,
        getAnimations: () => animations,
        addEventListener: (_: string, fn: () => void) => listeners.push(fn),
        set(state: DocumentVisibilityState) {
            doc.visibilityState = state;
            listeners.forEach((fn) => fn());
        },
    };
    return doc;
}

afterEach(() => resetHiddenMotionForTest());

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
