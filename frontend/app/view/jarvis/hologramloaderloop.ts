// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The startup loader's hologram, paced: which frame to draw and when to look again. The loader shows while the page's
// main thread reads the roster, renders the cockpit for the first time and compiles its code, so a hologram drawn from
// that thread got a frame only between those tasks: on 2026-12-01 a launch's first 2.5 s were six frames of 100 to 660
// ms. The scene's own cost is small (0.5-0.8 ms a frame with the GPU's part, 176 px, Intel UHD 730), so the loader's
// hologram is drawn by a worker (hologramloader.worker.ts) on a canvas handed over to it, and keeps its pace whatever
// the page is doing. This is the worker's loop, kept apart from it so it runs under test; the corner hologram's loop
// (hologramview.tsx) stays on the page, where its pose comes from.

import {
    HOLOGRAM_AMBIENT_FPS,
    HOLOGRAM_STILL_T,
    hologramFps,
    hologramWaitMs,
    type HologramPose,
} from "./hologrammodel";

// the HUD at work, pulses running in along its struts: arcterm is busy, and nothing waits on you yet
export const LOADING_POSE: HologramPose = { sphere: 0, busy: true, activity: 0.6, speaking: false, quiet: false };

export interface LoaderLoopState {
    // the scene's clock, seconds
    t: number;
    // when the last frame was drawn (the caller's clock, ms)
    lastDraw: number;
    // the still frame of reduced motion is on the canvas
    stillDrawn: boolean;
}

export const LOADER_LOOP_START: LoaderLoopState = { t: 0, lastDraw: -Infinity, stillDrawn: false };

export interface LoaderTick {
    state: LoaderLoopState;
    // the frame to draw now, or null: its time, and whether it is the still frame
    draw: { t: number; still: boolean } | null;
    // how long to sleep before the next look; 0 is the next display frame
    waitMs: number;
}

/** Pure: one look of the loader's loop at `now`. `shown` is false while the canvas is out of sight or the page is
 * hidden; `reduce` is reduced motion, which holds one still frame. */
export function loaderTick(state: LoaderLoopState, now: number, shown: boolean, reduce: boolean): LoaderTick {
    if (!shown) {
        // the clock follows, so the form moves on from where it stood; a still frame is drawn again when it shows
        return {
            state: { ...state, lastDraw: now, stillDrawn: false },
            draw: null,
            waitMs: hologramWaitMs("off", 0, 0),
        };
    }
    if (reduce) {
        const draw = state.stillDrawn ? null : { t: HOLOGRAM_STILL_T, still: true };
        return { state: { ...state, stillDrawn: true }, draw, waitMs: hologramWaitMs("still", 0, 0) };
    }
    const fps = hologramFps(LOADING_POSE, LOADING_POSE.sphere);
    const dt = now - state.lastDraw;
    if (dt < 1000 / fps - 1) {
        // woken a refresh early: the next one is the draw's
        return { state: { ...state, stillDrawn: false }, draw: null, waitMs: 0 };
    }
    // after a gap the form steps on by one ambient frame, never by the whole gap
    const step = Math.min(dt, 1000 / HOLOGRAM_AMBIENT_FPS + 25);
    const t = state.t + step / 1000;
    return {
        state: { t, lastDraw: now, stillDrawn: false },
        draw: { t, still: false },
        waitMs: hologramWaitMs("moving", fps, 0),
    };
}

// What the page and the worker say to each other.
export type LoaderWorkerRequest =
    | {
          type: "init";
          canvas: OffscreenCanvas;
          sizePx: number;
          dpr: number;
          // the theme's custom properties the scene reads (readHologramColours), by name
          colours: Record<string, string>;
          shown: boolean;
          reduce: boolean;
      }
    | { type: "state"; shown: boolean; reduce: boolean }
    | { type: "dispose" };

// "fail": no GL context, or it was lost: the page shows Sprout instead
export type LoaderWorkerReply = { type: "fail" };

/** The custom properties readHologramColours asks for, so the page can read them for the worker, which has no DOM. */
export const HOLOGRAM_COLOUR_TOKENS = ["--color-conn-1", "--color-conn-6", "--color-warning-soft"] as const;
