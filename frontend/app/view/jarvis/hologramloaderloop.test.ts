// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { LOADER_LOOP_START, LOADING_POSE, loaderTick, type LoaderLoopState } from "./hologramloaderloop";
import {
    HOLOGRAM_AMBIENT_FPS,
    HOLOGRAM_LIVE_FPS,
    HOLOGRAM_POLL_MS,
    HOLOGRAM_STILL_T,
    hologramFps,
} from "./hologrammodel";

const FRAME = 1000 / HOLOGRAM_LIVE_FPS;

describe("loaderTick", () => {
    it("the loading pose draws at the live rate", () => {
        expect(hologramFps(LOADING_POSE, LOADING_POSE.sphere)).toBe(HOLOGRAM_LIVE_FPS);
    });

    it("draws the first frame at once, a short step into the build", () => {
        const tick = loaderTick(LOADER_LOOP_START, 5000, true, false);
        expect(tick.draw).toEqual({ t: tick.state.t, still: false });
        // the first gap is unbounded: the form steps on by one ambient frame, not by the page's whole uptime
        expect(tick.state.t).toBeCloseTo((1000 / HOLOGRAM_AMBIENT_FPS + 25) / 1000);
        expect(tick.state.lastDraw).toBe(5000);
        expect(tick.waitMs).toBeGreaterThan(0);
        expect(tick.waitMs).toBeLessThan(FRAME);
    });

    it("keeps the live rate: a look before the frame is due draws nothing and asks for the next display frame", () => {
        const first = loaderTick(LOADER_LOOP_START, 1000, true, false);
        const early = loaderTick(first.state, 1000 + FRAME / 2, true, false);
        expect(early.draw).toBeNull();
        expect(early.waitMs).toBe(0);
        expect(early.state.t).toBe(first.state.t);
        const due = loaderTick(early.state, 1000 + FRAME, true, false);
        expect(due.draw?.still).toBe(false);
        expect(due.state.t).toBeCloseTo(first.state.t + FRAME / 1000);
    });

    it("thirty looks a frame apart are thirty frames and a second of the scene", () => {
        let state: LoaderLoopState = loaderTick(LOADER_LOOP_START, 0, true, false).state;
        const start = state.t;
        let drawn = 0;
        for (let i = 1; i <= 30; i++) {
            const tick = loaderTick(state, i * FRAME, true, false);
            state = tick.state;
            drawn += tick.draw == null ? 0 : 1;
        }
        expect(drawn).toBe(30);
        expect(state.t - start).toBeCloseTo(1);
    });

    it("out of sight it draws nothing, polls, and moves on from where it stood", () => {
        const first = loaderTick(LOADER_LOOP_START, 0, true, false);
        const hidden = loaderTick(first.state, 60_000, false, false);
        expect(hidden.draw).toBeNull();
        expect(hidden.waitMs).toBe(HOLOGRAM_POLL_MS);
        expect(hidden.state.t).toBe(first.state.t);
        const back = loaderTick(hidden.state, 60_000 + FRAME, true, false);
        expect(back.state.t).toBeCloseTo(first.state.t + FRAME / 1000);
    });

    it("reduced motion draws the still frame once, and again after a hide", () => {
        const first = loaderTick(LOADER_LOOP_START, 0, true, true);
        expect(first.draw).toEqual({ t: HOLOGRAM_STILL_T, still: true });
        expect(first.waitMs).toBe(HOLOGRAM_POLL_MS);
        const second = loaderTick(first.state, 100, true, true);
        expect(second.draw).toBeNull();
        const hidden = loaderTick(second.state, 200, false, true);
        const back = loaderTick(hidden.state, 300, true, true);
        expect(back.draw).toEqual({ t: HOLOGRAM_STILL_T, still: true });
    });

    it("motion turned back on moves again", () => {
        const still = loaderTick(LOADER_LOOP_START, 0, true, true);
        const moving = loaderTick(still.state, 100, true, false);
        expect(moving.draw?.still).toBe(false);
    });
});
