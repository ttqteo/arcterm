// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { formatCensus, formatWiring } from "./launchcensus";

describe("formatCensus", () => {
    it("sums the buffers and lists the terminals biggest first", () => {
        const lines = formatCensus(
            [
                { blockId: "aaaaaaaa-1", cols: 100, lines: 1000, renderer: "dom" },
                { blockId: "bbbbbbbb-2", cols: 200, lines: 10000, renderer: "webgl" },
            ],
            { tab: 3, block: 12 },
            4321
        );
        // (100*1000 + 200*10000) cells * 12 bytes = 25,200,000 bytes ~ 24.0 MB
        expect(lines[0]).toBe(
            "[census] 2 terminals (1 webgl), buffers ~24.0 MB; objects block=12 tab=3; dom 4321 nodes"
        );
        expect(lines[1]).toBe("[census] term bbbbbbbb 200x10000 lines ~22.9 MB webgl");
        expect(lines[2]).toBe("[census] term aaaaaaaa 100x1000 lines ~1.1 MB dom");
    });

    it("lists the runs each store holds", () => {
        expect(formatCensus([], {}, 1, { origin: 769, history: 0 })[1]).toBe(
            "[census] runs held: origin=769 history=0"
        );
    });

    it("lists the transcript each store holds", () => {
        expect(formatCensus([], {}, 1, {}, { "live-entries": "9/1200", "parent-lines": "3/6000" })[1]).toBe(
            "[census] transcripts held: live-entries=9/1200 parent-lines=3/6000"
        );
    });

    it("says none for an empty cache", () => {
        expect(formatCensus([], {}, 10)[0]).toBe(
            "[census] 0 terminals (0 webgl), buffers ~0.0 MB; objects none; dom 10 nodes"
        );
    });
});

describe("formatWiring", () => {
    it("heads the census with its minute and counts the subscriptions and open calls", () => {
        expect(formatWiring(13, { events: 4, handlers: 9, files: 2, openRpcs: 3, routedRpcs: 1, routes: 5 })).toEqual([
            "[census] at 13m",
            "[census] wiring: events 4 (handlers 9), file subjects 2, open rpcs 3, routed rpcs 1, routes 5",
        ]);
    });

    // a count that keeps growing names its command: the stream left open on 2026-12-08 took a day of logs to find
    it("names the commands of the open calls, most first", () => {
        const lines = formatWiring(13, {
            events: 4,
            handlers: 9,
            files: 2,
            openRpcs: 4,
            routedRpcs: 4,
            routes: 5,
            openCommands: ["streamagenttranscript", "consult", "streamagenttranscript", "streamagenttranscript"],
        });
        expect(lines[1]).toBe(
            "[census] wiring: events 4 (handlers 9), file subjects 2, open rpcs 4 (streamagenttranscript 3, consult 1), routed rpcs 4, routes 5"
        );
    });
});
