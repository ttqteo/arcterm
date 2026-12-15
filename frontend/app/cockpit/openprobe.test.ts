// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { formatOpenProbe, shouldLogOpen, type OpenProbe } from "./openprobe";

const probe = (over: Partial<OpenProbe> = {}): OpenProbe => ({
    surface: "jarvis",
    from: "agent",
    input: 1000,
    render: 1010,
    domBefore: 4000,
    reads: {},
    ...over,
});

describe("formatOpenProbe", () => {
    it("names every step of a finished switch, the forced style and layout, and the reads", () => {
        const line = formatOpenProbe(
            probe({
                styleMs: 400.4,
                layoutMs: 900.6,
                committed: 2400,
                effects: 2600,
                frame: 2650,
                reads: { "header fit": 12.2, "cursor scroll": 150 },
            }),
            ["dom 6000 (+2000)", "brief: no snapshot"]
        );
        expect(line).toBe(
            "[open] jarvis from agent: 1650ms | input→render 10ms, render→commit 1390ms (style 400ms, layout 901ms)," +
                " effects 200ms, →frame 50ms | reads: header fit 12ms, cursor scroll 150ms | dom 6000 (+2000); brief: no snapshot"
        );
    });

    it("leaves out reads under a millisecond and steps that never came", () => {
        const line = formatOpenProbe(probe({ committed: 1100, reads: { "header fit": 0.3 } }), []);
        expect(line).toBe("[open] jarvis from agent: 100ms | input→render 10ms, render→commit 90ms");
    });
});

describe("shouldLogOpen", () => {
    it("logs every Jarvis open, fast ones too", () => {
        expect(shouldLogOpen(probe({ frame: 1050 }))).toBe(true);
    });

    it("logs another surface only when its switch ran long", () => {
        expect(shouldLogOpen(probe({ surface: "library", frame: 1200 }))).toBe(false);
        expect(shouldLogOpen(probe({ surface: "library", frame: 1300 }))).toBe(true);
    });
});
