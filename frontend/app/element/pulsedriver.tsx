// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Always-mounted (cockpit root) driver for the status-dot pulse. Renders nothing. A dot opts in with one of
// the PULSES classes (pulse.ts); every tick this sets each such dot's opacity (or its spec's prop) from its curve, so the pulse
// costs 12 frames a second instead of the display rate a CSS animation holds the page at. A 6px dot fading
// over 0.8s has no visible steps at 12fps.
//
// Each dot's phase starts when the driver first sees it, as a CSS animation's starts at mount; a dot that
// stops pulsing gets its own opacity back and restarts from the top if it pulses again.

import { useEffect } from "react";
import { whileShown } from "./pagehidden";
import { PULSES, pulseStart, pulseValue, type PulseSpec } from "./pulse";

const PULSE_FRAME_MS = 1_000 / 12;
const DEFAULT_PROP = "opacity";

export function PulseDriver() {
    useEffect(() => {
        // One live list per pulse class, in PULSES' order (an element with two of the classes pulses as the first, as
        // it always did). The browser keeps such a list itself and hands it over at no cost; asking for every dot with
        // one selector list of all the classes walked the whole document at each tick, 12 ms of every second with a
        // long Chat on screen (2026-11-30).
        const lists: { spec: PulseSpec; els: HTMLCollectionOf<Element> }[] = Object.keys(PULSES).map((cls) => ({
            spec: PULSES[cls],
            els: document.getElementsByClassName(cls),
        }));
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
        const startedAt = new WeakMap<Element, number>();
        // each element's own jitter sequence (pulse.ts noiseAt), handed out as the driver first sees it
        const seeds = new WeakMap<Element, number>();
        let nextSeed = 1;
        const shown = new WeakMap<Element, string>();
        // the property each element's curve went to, kept because a released element may have lost its class
        const written = new WeakMap<Element, string>();
        let active = new Set<HTMLElement>();

        const release = (el: HTMLElement) => {
            el.style.removeProperty(written.get(el) ?? DEFAULT_PROP);
            written.delete(el);
            startedAt.delete(el);
            seeds.delete(el);
            shown.delete(el);
        };

        const tick = () => {
            const now = performance.now();
            const next = new Set<HTMLElement>();
            if (!reduce.matches) {
                for (const { spec, els } of lists) {
                    for (let i = 0; i < els.length; i++) {
                        const el = els[i] as HTMLElement;
                        // a dot under display:none (the Agent surface off screen, a grid cell that is not shown) is not
                        // drawn: writing its style 12 times a second was 180 writes a second with 12 agents in the tree
                        // (2026-11-30). Tailwind's `hidden` is how every such box is hidden here, and reading a class
                        // asks the browser for no layout. It is released below, and starts over when it shows again.
                        if (next.has(el) || el.closest(".hidden") != null) {
                            continue;
                        }
                        let start = startedAt.get(el);
                        if (start == null) {
                            start = pulseStart(now, spec, el.dataset.pulseLag);
                            startedAt.set(el, start);
                            seeds.set(el, nextSeed++);
                        }
                        const value = pulseValue(spec, now - start, seeds.get(el)).toFixed(3);
                        // an unchanged write would still invalidate the dot's style
                        if (shown.get(el) !== value) {
                            const prop = spec.prop ?? DEFAULT_PROP;
                            el.style.setProperty(prop, value);
                            written.set(el, prop);
                            shown.set(el, value);
                        }
                        next.add(el);
                    }
                }
            }
            for (const el of active) {
                if (!next.has(el)) {
                    release(el);
                }
            }
            active = next;
        };

        // a hidden page (the window minimized or hidden) draws no dot: no tick until it shows, where each dot picks up
        // its curve at the time it has reached
        const stop = whileShown(() => {
            tick();
            const timer = setInterval(tick, PULSE_FRAME_MS);
            return () => clearInterval(timer);
        });
        return () => {
            stop();
            active.forEach(release);
        };
    }, []);
    return null;
}
