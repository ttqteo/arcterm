// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Draws the startup loader's hologram off the page's main thread (hologramloaderloop.ts says why). The page hands over
// its canvas (transferControlToOffscreen) and says when it is on screen and whether motion is reduced; this builds the
// same scene the page would (hologramscene.ts) and runs the loader's loop on its own clock.

import {
    LOADER_LOOP_START,
    LOADING_POSE,
    loaderTick,
    type LoaderWorkerReply,
    type LoaderWorkerRequest,
} from "./hologramloaderloop";
import { HologramScene, readHologramColours } from "./hologramscene";

// a dedicated worker's global, typed without the "webworker" lib (the app compiles against "dom")
const scope = self as unknown as {
    onmessage: ((ev: MessageEvent<LoaderWorkerRequest>) => void) | null;
    postMessage(msg: LoaderWorkerReply): void;
    requestAnimationFrame?: (cb: (now: number) => void) => number;
    cancelAnimationFrame?: (id: number) => void;
    close(): void;
};

let scene: HologramScene | null = null;
let state = LOADER_LOOP_START;
let shown = false;
let reduce = false;
let raf = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let stopped = false;

function fail() {
    if (!stopped) {
        scope.postMessage({ type: "fail" });
    }
}

// the next display frame where the worker has them, else a timer at the display's usual pace
function onFrame(cb: (now: number) => void) {
    if (scope.requestAnimationFrame != null) {
        raf = scope.requestAnimationFrame(cb);
    } else {
        timer = setTimeout(() => cb(performance.now()), 16);
    }
}

function next(waitMs: number) {
    if (waitMs <= 0) {
        onFrame(frame);
        return;
    }
    timer = setTimeout(() => {
        timer = undefined;
        onFrame(frame);
    }, waitMs);
}

function frame(now: number) {
    if (stopped || scene == null) {
        return;
    }
    const tick = loaderTick(state, now, shown, reduce);
    state = tick.state;
    if (tick.draw != null) {
        scene.draw(
            tick.draw.t,
            {
                activity: LOADING_POSE.activity,
                speaking: LOADING_POSE.speaking,
                quiet: LOADING_POSE.quiet,
                still: tick.draw.still,
            },
            LOADING_POSE.sphere
        );
    }
    next(tick.waitMs);
}

function stop() {
    stopped = true;
    clearTimeout(timer);
    if (raf !== 0) {
        scope.cancelAnimationFrame?.(raf);
    }
    scene?.dispose();
    scene = null;
}

scope.onmessage = (ev) => {
    const msg = ev.data;
    if (msg.type === "dispose") {
        stop();
        scope.close();
        return;
    }
    if (msg.type === "state") {
        shown = msg.shown;
        reduce = msg.reduce;
        return;
    }
    // one canvas, one scene: anything else (a second init, a message this does not know) changes nothing
    if (msg.type !== "init" || scene != null || stopped) {
        return;
    }
    shown = msg.shown;
    reduce = msg.reduce;
    try {
        const colours = readHologramColours((name) => msg.colours[name] ?? "");
        scene = HologramScene.create(msg.canvas, msg.sizePx, colours, fail, true, msg.dpr);
    } catch {
        scene = null;
    }
    if (scene == null) {
        fail();
        return;
    }
    onFrame(frame);
};
