// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { HOLOGRAM_AMBIENT_FPS, hologramWaitMs } from "@/app/view/jarvis/hologrammodel";
import { nextTick } from "@/app/view/jarvis/petwalk";
import { FRAME_MS as OFFICE_FRAME_MS } from "@/app/view/office/officeclock";
import { afterEach, describe, expect, it, vi } from "vitest";
import { followOnScreen, observeOnScreen, whileOnScreen, type OnScreenEnv } from "./onscreen";

/**
 * A document and the two observers, driven by the test as a browser would drive them: `box` is the element's size
 * (a ResizeObserver reports a new element only when it has one), `view` whether it intersects the viewport (an
 * IntersectionObserver always reports a new element, false under display:none). `settle` delivers the observers'
 * first reports, which a browser makes at the next rendering step.
 */
function fakeScreen(start: { box: boolean; view: boolean; hidden?: boolean }) {
    const pageListeners = new Set<() => void>();
    let boxReport: ((b: boolean) => void) | null = null;
    let viewReport: ((v: boolean) => void) | null = null;
    const state = { ...start };
    const doc = {
        visibilityState: (start.hidden ? "hidden" : "visible") as DocumentVisibilityState,
        addEventListener: (_: string, fn: () => void) => pageListeners.add(fn),
        removeEventListener: (_: string, fn: () => void) => pageListeners.delete(fn),
    };
    const env: OnScreenEnv = {
        doc: doc as unknown as Document,
        watchBox: (_el, report) => {
            boxReport = report;
            return () => (boxReport = null);
        },
        watchView: (_el, report) => {
            viewReport = report;
            return () => (viewReport = null);
        },
    };
    return {
        env,
        el: {} as Element,
        settle() {
            if (state.box) {
                boxReport?.(true);
            }
            viewReport?.(state.view);
        },
        box(b: boolean) {
            state.box = b;
            boxReport?.(b);
        },
        view(v: boolean) {
            state.view = v;
            viewReport?.(v);
        },
        page(hidden: boolean) {
            doc.visibilityState = hidden ? "hidden" : "visible";
            pageListeners.forEach((fn) => fn());
        },
        watching: () => (boxReport != null ? 1 : 0) + (viewReport != null ? 1 : 0) + pageListeners.size,
    };
}

afterEach(() => {
    vi.useRealTimers();
});

describe("whileOnScreen: the corner hologram's loop", () => {
    // useHologramCanvas at its ambient pace: a frame, then a sleep of hologramWaitMs("moving") before the next one
    const FRAME_MS = 1000 / HOLOGRAM_AMBIENT_FPS;

    /** the hologram's loop shape (a frame on a refresh after a sleep), counting what it draws */
    function hologram(screen: ReturnType<typeof fakeScreen>) {
        const counter = { draws: 0 };
        const dispose = whileOnScreen(
            screen.el,
            () => {
                let timer: ReturnType<typeof setTimeout> | undefined;
                const frame = () => {
                    counter.draws++;
                    timer = setTimeout(frame, hologramWaitMs("moving", HOLOGRAM_AMBIENT_FPS, 0) + 1);
                };
                timer = setTimeout(frame, 0);
                return () => clearTimeout(timer);
            },
            screen.env
        );
        return { counter, dispose };
    }

    it("draws nothing into a canvas with no box while the window shows, and picks up the moment it has one", () => {
        vi.useFakeTimers();
        // folded to Sprout: PetView's corner hologram is still in the tree, with no box
        const screen = fakeScreen({ box: false, view: true });
        const { counter } = hologram(screen);
        screen.settle();
        vi.advanceTimersByTime(25_000);
        // 2026-12-01 trace: 323 frames in these 25 s, 204 ms of the main thread. None now.
        expect(counter.draws).toBe(0);
        expect(vi.getTimerCount()).toBe(0);

        screen.box(true);
        vi.advanceTimersByTime(1000);
        expect(counter.draws).toBeGreaterThanOrEqual(HOLOGRAM_AMBIENT_FPS - 1);
        expect(counter.draws).toBeLessThanOrEqual(HOLOGRAM_AMBIENT_FPS + 1);
    });

    it("stops under display:none and outside the viewport, and draws again on the first report it is in view", () => {
        vi.useFakeTimers();
        const screen = fakeScreen({ box: true, view: true });
        const { counter } = hologram(screen);
        screen.settle();
        vi.advanceTimersByTime(1000);
        const shown = counter.draws;
        expect(shown).toBeGreaterThan(0);

        // another surface: the canvas's ancestor goes display:none, which the IntersectionObserver reports
        screen.view(false);
        vi.advanceTimersByTime(60_000);
        expect(counter.draws).toBe(shown);
        expect(vi.getTimerCount()).toBe(0);

        screen.view(true);
        // the first frame is on the next refresh, the one after a frame's sleep later
        vi.advanceTimersByTime(16);
        expect(counter.draws).toBe(shown + 1);
        vi.advanceTimersByTime(FRAME_MS);
        expect(counter.draws).toBe(shown + 2);
    });

    it("draws nothing before the observers first report, and nothing for an element that never has a box", () => {
        vi.useFakeTimers();
        const screen = fakeScreen({ box: false, view: true });
        const { counter } = hologram(screen);
        vi.advanceTimersByTime(5000);
        expect(counter.draws).toBe(0);
        // a 0x0 element: the ResizeObserver stays silent, the IntersectionObserver says it intersects
        screen.settle();
        vi.advanceTimersByTime(5000);
        expect(counter.draws).toBe(0);
    });

    it("stops while the page is hidden even with a box in view, and starts once when it shows", () => {
        vi.useFakeTimers();
        const screen = fakeScreen({ box: true, view: true, hidden: true });
        const { counter } = hologram(screen);
        screen.settle();
        vi.advanceTimersByTime(5000);
        expect(counter.draws).toBe(0);
        screen.page(false);
        screen.page(false);
        vi.advanceTimersByTime(1000);
        expect(counter.draws).toBeLessThanOrEqual(HOLOGRAM_AMBIENT_FPS + 1);
        expect(counter.draws).toBeGreaterThan(0);
    });

    it("stops the loop and every observer when disposed", () => {
        vi.useFakeTimers();
        const screen = fakeScreen({ box: true, view: true });
        const { counter, dispose } = hologram(screen);
        screen.settle();
        vi.advanceTimersByTime(1000);
        const before = counter.draws;
        dispose();
        expect(screen.watching()).toBe(0);
        vi.advanceTimersByTime(5000);
        expect(counter.draws).toBe(before);
        expect(vi.getTimerCount()).toBe(0);
    });
});

describe("observeOnScreen: the office clock and the pet walker", () => {
    it("ticks the office's frame clock only while the office is on screen", () => {
        vi.useFakeTimers();
        // useFrameClock(need, on && useOnScreen(scrollRef)): the clock runs while the hook reports on screen
        const screen = fakeScreen({ box: true, view: true });
        const counter = { ticks: 0 };
        let timer: ReturnType<typeof setInterval> | undefined;
        observeOnScreen(
            screen.el,
            (on) => {
                clearInterval(timer);
                timer = on ? setInterval(() => counter.ticks++, OFFICE_FRAME_MS) : undefined;
            },
            screen.env
        );
        screen.settle();
        vi.advanceTimersByTime(OFFICE_FRAME_MS * 10);
        expect(counter.ticks).toBe(10);

        // the Agent surface stays mounted under display:none while Jarvis shows
        screen.view(false);
        vi.advanceTimersByTime(60_000);
        // 133 re-renders of an office nobody saw before: none now
        expect(counter.ticks).toBe(10);

        screen.view(true);
        vi.advanceTimersByTime(OFFICE_FRAME_MS * 10);
        expect(counter.ticks).toBe(20);
    });

    it("steps the pet walker only while the sprite is on screen, and steps it to now when it is seen again", () => {
        vi.useFakeTimers();
        // the walker's loop: a step, then nextTick(delayMs, !onScreen) before the next; an on-screen change steps
        const WALK_MS = 125;
        const screen = fakeScreen({ box: true, view: true });
        let onScreen = false;
        const counter = { steps: 0 };
        let timer: ReturnType<typeof setTimeout> | undefined;
        const run = () => {
            clearTimeout(timer);
            counter.steps++;
            const delay = nextTick(WALK_MS, !onScreen);
            timer = delay == null ? undefined : setTimeout(run, delay);
        };
        observeOnScreen(
            screen.el,
            (on) => {
                onScreen = on;
                run();
            },
            screen.env
        );
        // the first step places it before the first paint, and schedules nothing until it is seen
        run();
        vi.advanceTimersByTime(1000);
        expect(counter.steps).toBe(1);
        screen.settle();
        vi.advanceTimersByTime(1000);
        expect(counter.steps).toBe(2 + 1000 / WALK_MS);

        // folded to Sprout: PetView under display:none
        const folded = counter.steps;
        screen.view(false);
        vi.advanceTimersByTime(60_000);
        // one step as it leaves (it schedules nothing), then none: 480 a minute before
        expect(counter.steps).toBe(folded + 1);
        expect(vi.getTimerCount()).toBe(0);

        screen.view(true);
        expect(counter.steps).toBe(folded + 2);
    });

    it("starts the walker's loop for a sprite that mounts one commit after the hook (the walker crawled one cell per input change)", () => {
        vi.useFakeTimers();
        // PetSprite renders null until its first step, so its root is not in the ref when useOnScreen's first effect
        // runs: attached once, at mount, the observers never saw it and the loop stayed off for good (2026-12-10 on)
        const WALK_MS = 125;
        const screen = fakeScreen({ box: true, view: true });
        const ref: { current: Element | null } = { current: null };
        let onScreen = false;
        const counter = { steps: 0 };
        let timer: ReturnType<typeof setTimeout> | undefined;
        const run = () => {
            clearTimeout(timer);
            counter.steps++;
            const delay = nextTick(WALK_MS, !onScreen);
            timer = delay == null ? undefined : setTimeout(run, delay);
        };
        const follow = followOnScreen(
            ref,
            (on) => {
                onScreen = on;
                run();
            },
            screen.env
        );
        // commit 1: the hook's effect, with nothing drawn; the layout effect's first step
        follow.sync();
        run();
        // commit 2: the root is drawn, and the effect that runs after every commit finds it
        ref.current = screen.el;
        follow.sync();
        screen.settle();
        vi.advanceTimersByTime(1000);
        expect(onScreen).toBe(true);
        expect(counter.steps).toBe(2 + 1000 / WALK_MS);
    });

    it("watches the element the ref holds now: nothing before it mounts, once after, and nothing when it leaves", () => {
        const screen = fakeScreen({ box: true, view: true });
        const ref: { current: Element | null } = { current: null };
        const seen: boolean[] = [];
        const follow = followOnScreen(ref, (on) => seen.push(on), screen.env);
        follow.sync();
        expect(screen.watching()).toBe(0);

        ref.current = screen.el;
        follow.sync();
        const watching = screen.watching();
        expect(watching).toBeGreaterThan(0);
        screen.settle();
        expect(seen).toEqual([true]);

        // the effect runs after every commit: the same element is no new observer
        follow.sync();
        follow.sync();
        expect(screen.watching()).toBe(watching);
        expect(seen).toEqual([true]);

        // unmounted: reported off, and no observer left behind
        ref.current = null;
        follow.sync();
        expect(seen).toEqual([true, false]);
        expect(screen.watching()).toBe(0);
    });

    it("moves to a new element, reporting off until the new one is seen, and stops on dispose", () => {
        const screen = fakeScreen({ box: true, view: true });
        const ref: { current: Element | null } = { current: screen.el };
        const seen: boolean[] = [];
        const follow = followOnScreen(ref, (on) => seen.push(on), screen.env);
        follow.sync();
        screen.settle();
        expect(seen).toEqual([true]);

        ref.current = {} as Element;
        follow.sync();
        expect(seen).toEqual([true, false]);
        screen.settle();
        expect(seen).toEqual([true, false, true]);

        follow.dispose();
        expect(screen.watching()).toBe(0);
        screen.view(false);
        expect(seen).toEqual([true, false, true]);
    });

    it("reports only changes, and nothing once disposed", () => {
        const screen = fakeScreen({ box: true, view: true });
        const seen: boolean[] = [];
        const dispose = observeOnScreen(screen.el, (on) => seen.push(on), screen.env);
        screen.settle();
        screen.box(true);
        screen.view(true);
        screen.view(false);
        screen.box(false);
        screen.view(true);
        screen.box(true);
        dispose();
        screen.box(false);
        expect(seen).toEqual([true, false, true]);
        expect(screen.watching()).toBe(0);
    });
});
