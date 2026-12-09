// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Motion while the window is hidden. arcterm keeps the Mac awake while agents run, so with the display asleep (or the
// window covered) the page is hidden but rows, replies and judge cards keep arriving. WKWebView stops animation frames
// for a hidden page, so a spring or fade that starts then stands still part-way, and on wake WebKit can keep showing
// that half-drawn layer (a judge card at half opacity over the reply it belongs under). Two guards:
//   - while the page is hidden, every motion animation is instant (MotionGlobalConfig.instantAnimations) and a caller
//     that animates by hand asks pageHidden() first and draws its end state instead;
//   - on hiding and again on showing, every animation still running is taken to its end: the imperative runs callers
//     register with trackRun (whose own `finished` handlers then clear their temporary styles), and the page's Web
//     Animations (motion's accelerated opacity and transform, CSS transitions). An endless one (a spinner) is left alone.

import { MotionGlobalConfig } from "motion/react";

/** the part of a motion run this needs: take it to its end, and know when it is over */
export type TrackedRun = { complete: () => void; finished: Promise<unknown> };

const runs = new Set<TrackedRun>();

/** whether the page is hidden now (display asleep, window minimised or covered) */
export function pageHidden(doc: Pick<Document, "visibilityState"> | undefined = globalThis.document): boolean {
    return doc?.visibilityState === "hidden";
}

/** Registers an imperative run (motion's `animate`) so a hide or a show takes it to its end. Returns the run. */
export function trackRun<T extends TrackedRun>(run: T): T {
    runs.add(run);
    const drop = () => runs.delete(run);
    run.finished.then(drop, drop);
    return run;
}

/** Takes every tracked run and every finite Web Animation on the page to its end. */
export function finishRunning(doc: Pick<Document, "getAnimations"> | undefined = globalThis.document): void {
    for (const run of [...runs]) {
        runs.delete(run);
        try {
            run.complete();
        } catch {
            // a run already stopped has nothing left to finish
        }
    }
    let anims: Animation[] = [];
    try {
        anims = doc?.getAnimations?.() ?? [];
    } catch {
        return;
    }
    for (const a of anims) {
        const timing = a.effect?.getComputedTiming?.();
        if (timing == null || timing.endTime === Infinity || a.playState === "finished" || a.playState === "idle") {
            continue;
        }
        try {
            a.finish();
        } catch {
            // finish() throws on an endless or a detached animation: leave it as it is
        }
    }
}

export type VisibilityDoc = Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;

/**
 * Runs `start` while the page shows, and the stop it returns when the page hides: for a timer that only draws (a pulse,
 * a layout check), which a hidden page has no use for. Chromium keeps a hidden page's timers at full pace in arcterm
 * (src-tauri/src/pagevisible.rs), so such a timer would otherwise run on while the window is minimized. Never for one
 * that keeps state a signal reads (a poll, a flush, a toast's coalescing): the hidden page must keep listening.
 * Returns the dispose, which stops it too.
 */
export function whileShown(start: () => () => void, doc: VisibilityDoc = document): () => void {
    let stop: (() => void) | null = null;
    const sync = () => {
        if (pageHidden(doc)) {
            stop?.();
            stop = null;
        } else if (stop == null) {
            stop = start();
        }
    };
    sync();
    doc.addEventListener("visibilitychange", sync);
    return () => {
        doc.removeEventListener("visibilitychange", sync);
        stop?.();
        stop = null;
    };
}

/**
 * Calls `read` every `intervalMs` while the page shows, and once at once each time it shows again, for a poll whose
 * answers only draw (the Diff list, the commit list, the rail's servers): each tick ran git or a process scan while the
 * window was minimized. The caller makes its own first read. Never for a poll a signal reads (asks, runs landing,
 * toasts, the tray): the hidden page must keep listening. Returns the dispose. With no document (a store's unit test
 * under node) the page counts as shown, as pageHidden counts it.
 */
export function pollWhileShown(
    read: () => void,
    intervalMs: number,
    doc: VisibilityDoc | undefined = globalThis.document
): () => void {
    if (doc == null) {
        const timer = setInterval(read, intervalMs);
        return () => clearInterval(timer);
    }
    // true only through the start whileShown makes as it is set up, which the caller's own first read covers
    let settingUp = true;
    const dispose = whileShown(() => {
        if (!settingUp) {
            // on screen again: what changed while it was hidden
            read();
        }
        const timer = setInterval(read, intervalMs);
        return () => clearInterval(timer);
    }, doc);
    settingUp = false;
    return dispose;
}

let installed = false;

/** Installs the guards once, for the window's whole life. */
export function installHiddenMotion(doc: Document = document): void {
    if (installed) {
        return;
    }
    installed = true;
    const apply = () => {
        const hidden = pageHidden(doc);
        MotionGlobalConfig.instantAnimations = hidden;
        finishRunning(doc);
    };
    MotionGlobalConfig.instantAnimations = pageHidden(doc);
    doc.addEventListener("visibilitychange", apply);
}

/** test-only: forget the tracked runs and the install */
export function resetHiddenMotionForTest(): void {
    runs.clear();
    installed = false;
    MotionGlobalConfig.instantAnimations = false;
}
