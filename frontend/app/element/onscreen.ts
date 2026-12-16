// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Draw loops while the window shows but their element does not. pagehidden.ts stops what runs while the whole page is
// hidden; this stops a loop whose own element is not on screen while the page shows: under display:none (the window
// folded to Sprout hides PetView; the Agent surface stays mounted under `hidden` while another surface shows), with no
// box, or outside the viewport. On 2026-12-01 the corner hologram drew 323 frames in 25 s (204 ms of the main thread)
// into a canvas with a 0x0 box. A loop under whileOnScreen starts the moment its element is seen again, so nothing
// anyone sees changes.
//
// On screen = the page shows (whileShown) + the element has a box (ResizeObserver) + it is in the viewport
// (IntersectionObserver, false under display:none). Both observers are needed: a rendered 0x0 element counts as
// intersecting, and a box that grows from 0x0 while it stays "intersecting" crosses no threshold, so only a
// ResizeObserver hears it. Neither forces a layout. A ResizeObserver reports a new element only when its size is not
// 0x0, so `hasBox` starts false and an element that never has a box is never on screen.

import { useEffect, useRef, useState, type RefObject } from "react";
import { whileShown, type VisibilityDoc } from "./pagehidden";

export interface OnScreenEnv {
    doc: VisibilityDoc;
    /** Reports whether the element has a box, each time its size changes. Returns the stop. */
    watchBox: (el: Element, report: (hasBox: boolean) => void) => () => void;
    /** Reports whether the element is in the viewport (false under display:none). Returns the stop. */
    watchView: (el: Element, report: (inView: boolean) => void) => () => void;
}

/** The browser's observers. Without one (a unit test under node) that half counts as on screen. */
export function browserOnScreenEnv(): OnScreenEnv {
    return {
        doc: document,
        watchBox: (el, report) => {
            if (typeof ResizeObserver === "undefined") {
                report(true);
                return () => {};
            }
            const observer = new ResizeObserver((entries) => {
                const r = entries[entries.length - 1].contentRect;
                report(r.width > 0 && r.height > 0);
            });
            observer.observe(el);
            return () => observer.disconnect();
        },
        watchView: (el, report) => {
            if (typeof IntersectionObserver === "undefined") {
                report(true);
                return () => {};
            }
            const observer = new IntersectionObserver((entries) => report(entries[entries.length - 1].isIntersecting));
            observer.observe(el);
            return () => observer.disconnect();
        },
    };
}

/**
 * Calls `onChange` each time `el` comes on screen or leaves it. It starts off screen and reports the first time it is
 * seen, after the observers' first callbacks (the next rendering step). Returns the dispose, which reports nothing.
 */
export function observeOnScreen(
    el: Element,
    onChange: (onScreen: boolean) => void,
    env: OnScreenEnv = browserOnScreenEnv()
): () => void {
    let page = false;
    let hasBox = false;
    let inView = false;
    let last = false;
    let disposed = false;
    const sync = () => {
        const now = page && hasBox && inView;
        if (now !== last && !disposed) {
            last = now;
            onChange(now);
        }
    };
    const stopBox = env.watchBox(el, (b) => {
        hasBox = b;
        sync();
    });
    const stopView = env.watchView(el, (v) => {
        inView = v;
        sync();
    });
    const stopPage = whileShown(() => {
        page = true;
        sync();
        return () => {
            page = false;
            sync();
        };
    }, env.doc);
    return () => {
        disposed = true;
        stopPage();
        stopBox();
        stopView();
    };
}

/**
 * Runs `start` while `el` is on screen, and the stop it returns when it leaves: for a loop that only draws into `el`
 * (a canvas's frames). Never for one that keeps state a signal reads. Returns the dispose, which stops it too.
 */
export function whileOnScreen(el: Element, start: () => () => void, env?: OnScreenEnv): () => void {
    let stop: (() => void) | null = null;
    const dispose = observeOnScreen(
        el,
        (on) => {
            if (on) {
                stop ??= start();
            } else {
                stop?.();
                stop = null;
            }
        },
        env
    );
    return () => {
        dispose();
        stop?.();
        stop = null;
    };
}

/** observeOnScreen on whatever element `ref` holds, moved when that changes: `sync` after each commit. A component that
 * draws nothing until its first measure (the pet walker, which renders null until its first step) puts its element in
 * the ref one commit after the hook's first effect has run, so an observer attached once, at mount, never saw it: the
 * walker's timer stayed off and the creature stepped only when an input changed. `report(false)` goes out when the
 * element changes, since a disposed observer reports nothing. */
export function followOnScreen(
    ref: RefObject<Element | null>,
    onChange: (onScreen: boolean) => void,
    env: OnScreenEnv = browserOnScreenEnv()
): { sync: () => void; dispose: () => void } {
    let watched: Element | null = null;
    let stop: (() => void) | null = null;
    let reported = false;
    const report = (on: boolean) => {
        if (on !== reported) {
            reported = on;
            onChange(on);
        }
    };
    return {
        sync() {
            const el = ref.current;
            if (el === watched) {
                return;
            }
            stop?.();
            stop = null;
            watched = el;
            report(false);
            if (el != null) {
                stop = observeOnScreen(el, report, env);
            }
        },
        dispose() {
            stop?.();
            stop = null;
            watched = null;
        },
    };
}

/** Whether the element in `ref` is on screen (observeOnScreen): false until it is first seen. The element may mount
 * after the component does (followOnScreen). */
export function useOnScreen(ref: RefObject<Element | null>): boolean {
    const [onScreen, setOnScreen] = useState(false);
    const follow = useRef<ReturnType<typeof followOnScreen> | null>(null);
    // after every commit, for an element that came with this one; a no-op while it is the one already watched
    useEffect(() => {
        follow.current ??= followOnScreen(ref, setOnScreen);
        follow.current.sync();
    });
    useEffect(
        () => () => {
            follow.current?.dispose();
            follow.current = null;
        },
        []
    );
    return onScreen;
}
