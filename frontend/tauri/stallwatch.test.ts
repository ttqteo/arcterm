// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { focusedAt, formatLagWindow, formatLongFrame } from "./stallwatch";

describe("formatLagWindow", () => {
    const script = (ms: number, invoker: string, fn: string, forced = 0) => ({
        invokerType: "event-listener",
        invoker,
        sourceURL: "tauri://localhost/assets/main-ab12.js",
        sourceCharPosition: 77,
        sourceFunctionName: fn,
        duration: ms,
        forcedStyleAndLayoutDuration: forced,
    });

    it("sums the window's slow frames, splits their time and names what ran longest", () => {
        const line = formatLagWindow(
            [
                {
                    startTime: 0,
                    duration: 1500,
                    styleAndLayoutStart: 1300,
                    scripts: [script(900, "MessagePort.onmessage", "dt", 600)],
                },
                { startTime: 5000, duration: 300, scripts: [script(250, "MessagePort.onmessage", "dt")] },
                { startTime: 9000, duration: 400, scripts: [script(100, "DIV.onclick", "open")] },
            ],
            10,
            312.4
        );
        expect(line).toBe(
            "[lag] last 10m: 3 slow frames (>=200ms), 2.2 s in all, worst 1500ms;" +
                " script 1.25 s (forced layout 0.60 s), style+layout 0.20 s, other 0.75 s; js heap 312 MB" +
                " | 1.15 s event-listener:MessagePort.onmessage main-ab12.js:77 dt" +
                " | 0.10 s event-listener:DIV.onclick main-ab12.js:77 open"
        );
    });

    it("says none when no frame was slow", () => {
        expect(formatLagWindow([], 10, undefined)).toBe("[lag] last 10m: no slow frames (>=200ms)");
    });

    it("with counts, names its frames as in focus and adds the long frames and the ones out of focus", () => {
        const counts = { busy: { count: 42, ms: 6240 }, away: { count: 480, ms: 190_120 } };
        const slow = [{ startTime: 0, duration: 300, scripts: [script(250, "DIV.onclick", "open")] }];
        expect(formatLagWindow(slow, 10, undefined, counts)).toBe(
            "[lag] last 10m, in focus: 1 slow frames (>=200ms), 0.3 s in all, worst 300ms;" +
                " script 0.25 s (forced layout 0.00 s), style+layout 0.00 s, other 0.05 s" +
                "; long frames (>=50ms) 42, 6.24 s; out of focus 480 slow frames, 190.1 s" +
                " | 0.25 s event-listener:DIV.onclick main-ab12.js:77 open"
        );
        expect(formatLagWindow([], 10, undefined, counts)).toBe(
            "[lag] last 10m, in focus: no slow frames (>=200ms); long frames (>=50ms) 42, 6.24 s;" +
                " out of focus 480 slow frames, 190.1 s"
        );
    });
});

describe("focusedAt", () => {
    const changes = [
        { t: 0, focused: true },
        { t: 100, focused: false },
        { t: 250, focused: true },
    ];

    it("takes the last change at or before the time", () => {
        expect(focusedAt(changes, 50)).toBe(true);
        expect(focusedAt(changes, 100)).toBe(false);
        expect(focusedAt(changes, 249)).toBe(false);
        expect(focusedAt(changes, 900)).toBe(true);
    });

    it("reads a time before the first note as the first note, and no notes as focused", () => {
        expect(focusedAt([{ t: 10, focused: false }], 0)).toBe(false);
        expect(focusedAt([], 5)).toBe(true);
    });
});

describe("formatLongFrame", () => {
    it("names the frame's split and its longest scripts first", () => {
        const line = formatLongFrame({
            startTime: 1520.4,
            duration: 19800,
            styleAndLayoutStart: 1520.4 + 19000,
            scripts: [
                {
                    invokerType: "event-listener",
                    invoker: "WebSocket.onmessage",
                    sourceURL: "tauri://localhost/assets/index-ab12.js?x=1",
                    sourceCharPosition: 4410,
                    sourceFunctionName: "a",
                    duration: 300,
                },
                {
                    invokerType: "classic-script",
                    invoker: "MessagePort.onmessage",
                    sourceURL: "tauri://localhost/assets/index-ab12.js",
                    sourceCharPosition: 99,
                    duration: 18500,
                    forcedStyleAndLayoutDuration: 1200,
                },
            ],
        });
        expect(line).toBe(
            "[stall] frame at 1520ms ran 19800ms script=18800ms forced-layout=1200ms style+layout=800ms" +
                " | 18500ms classic-script:MessagePort.onmessage index-ab12.js:99 (anonymous)" +
                " | 300ms event-listener:WebSocket.onmessage index-ab12.js:4410 a"
        );
    });

    it("caps the scripts it lists and says how many it left out", () => {
        const scripts = [1, 2, 3, 4, 5].map((d) => ({ duration: d * 100, sourceURL: "x.js" }));
        const line = formatLongFrame({ startTime: 0, duration: 2000, scripts });
        expect(line).toContain("| 500ms ?:? x.js:? (anonymous)");
        expect(line).not.toContain("| 100ms");
        expect(line).toMatch(/\| \+2 more$/);
    });

    it("reads a frame with no scripts", () => {
        expect(formatLongFrame({ startTime: 10, duration: 1500 })).toBe(
            "[stall] frame at 10ms ran 1500ms script=0ms forced-layout=0ms style+layout=0ms"
        );
    });
});
