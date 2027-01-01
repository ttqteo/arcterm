// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { formatCensus, formatDrawn, formatMemory, formatWiring, type CensusDrawn } from "./launchcensus";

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

    // routed rpcs grew 14 -> 62 while the open ones stayed 9-18 (2026-12-09): the router's calls name theirs too
    it("names the commands of the calls the router still routes", () => {
        const lines = formatWiring(13, {
            events: 4,
            handlers: 9,
            files: 2,
            openRpcs: 1,
            routedRpcs: 3,
            routes: 5,
            openCommands: ["consult"],
            routedCommands: ["getrtinfo", "consult", "getrtinfo"],
        });
        expect(lines[1]).toBe(
            "[census] wiring: events 4 (handlers 9), file subjects 2, open rpcs 1 (consult 1), routed rpcs 3 (getrtinfo 2, consult 1), routes 5"
        );
    });
});

const MB = 1 << 20;
const row = (role: string, mem: number, name = "msedgewebview2.exe"): ProcessInfo => ({
    pid: 1,
    name,
    role,
    depth: 0,
    mem,
    mempct: 0,
    cpu: 0,
    numthreads: 1,
});

describe("formatMemory", () => {
    it("sums arcterm's processes by role, heaviest first, with the total", () => {
        expect(
            formatMemory([
                row("Renderer", 500 * MB),
                row("Backend", 480 * MB, "wavesrv.x64.exe"),
                row("Renderer", 46 * MB),
                row("GPU", 318 * MB),
                row("Host", 22 * MB, "wave-tauri.exe"),
            ])
        ).toBe("[census] memory: Renderer 546 MB, Backend 480 MB, GPU 318 MB, Host 22 MB; total 1366 MB");
    });

    it("names a row with no role by its image and leaves out the unreadable", () => {
        expect(formatMemory([row("", 12 * MB, "git.exe"), row("GPU", -1)])).toBe(
            "[census] memory: git.exe 12 MB; total 12 MB"
        );
    });

    it("folds the small ones past the sixth into one count", () => {
        const rows = ["A", "B", "C", "D", "E", "F", "G", "H"].map((r, i) => row(r, (80 - i * 10) * MB));
        expect(formatMemory(rows)).toBe(
            "[census] memory: A 80 MB, B 70 MB, C 60 MB, D 50 MB, E 40 MB, F 30 MB, 2 more 30 MB; total 360 MB"
        );
    });

    it("says unread when the sampler has nothing yet", () => {
        expect(formatMemory(undefined)).toBe("[census] memory: unread");
    });
});

describe("formatDrawn", () => {
    const none: CensusDrawn = {
        nodes: 0,
        svgs: 0,
        svgNodes: 0,
        math: 0,
        code: 0,
        images: 0,
        imageBytes: 0,
        canvases: 0,
        canvasBytes: 0,
        iframes: 0,
        textChars: 0,
    };

    it("counts the page by kind, pixels as MB", () => {
        const page = {
            ...none,
            nodes: 1500,
            svgs: 40,
            svgNodes: 300,
            math: 2,
            code: 5,
            images: 1,
            imageBytes: 4 << 20,
        };
        expect(formatDrawn({ ...page, canvases: 2, canvasBytes: 3 << 19, iframes: 1, textChars: 9000 }, [])).toEqual([
            "[census] drawn: 1500 nodes, svg 40 (300 nodes), math 2, code 5, images 1 (~4.0 MB), canvases 2 (~1.5 MB), iframes 1, text 9000 chars",
        ]);
    });

    it("lists each mounted Chat, the one with most nodes first", () => {
        const lines = formatDrawn(none, [
            { ...none, agentId: "aaaaaaaa-1", items: 3, shown: false, nodes: 200 },
            { ...none, agentId: "bbbbbbbb-2", items: 16, shown: true, nodes: 900, svgs: 4, svgNodes: 500 },
        ]);
        expect(lines[1]).toBe(
            "[census] chat bbbbbbbb shown: 16 items, 900 nodes, svg 4 (500 nodes), math 0, code 0, images 0 (~0.0 MB), canvases 0 (~0.0 MB), iframes 0, text 0 chars"
        );
        expect(lines[2].startsWith("[census] chat aaaaaaaa hidden: 3 items, 200 nodes")).toBe(true);
    });
});
