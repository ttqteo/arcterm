import { describe, expect, it } from "vitest";
import { median, parseLaunchLine, summarize } from "./launchbench.mjs";

describe("parseLaunchLine", () => {
    it("reads the last launch: line's origin and marks", () => {
        const log = [
            "2026-11-30 [tauri] something",
            "launch: ms from created (1000.0 epoch ms) main=1.0 frame=500.0",
            "launch: ms from created (2000.5 epoch ms) main=12.3 wavesrv.ready=300.1 frame=812.4",
        ].join("\r\n");
        expect(parseLaunchLine(log)).toEqual({
            originName: "created",
            origin: 2000.5,
            marks: { main: 12.3, "wavesrv.ready": 300.1, frame: 812.4 },
        });
    });

    it("is null with no launch: line, and keeps the origin name of a launch that counted from its first mark", () => {
        expect(parseLaunchLine("nothing here\n")).toBeNull();
        expect(parseLaunchLine("launch: ms from main (5.0 epoch ms) main=0.0").originName).toBe("main");
    });
});

describe("summarize", () => {
    it("takes cold and warm medians per measure, spawn→created first", () => {
        const s = (kind, gap, frame) => ({ kind, spawnToCreated: gap, marks: { frame } });
        const rows = summarize([s("cold", 50, 900), s("warm", 5, 400), s("cold", 70, 1100), s("warm", 7, 420), s("cold", 60, 1000)]);
        expect(rows).toEqual([
            { name: "spawn→created", cold: 60, warm: 6, gap: 54 },
            { name: "frame", cold: 1000, warm: 410, gap: 590 },
        ]);
    });

    it("leaves a measure no sample has out of its median", () => {
        expect(median([3, NaN, 1, undefined])).toBe(2);
        expect(Number.isNaN(median([]))).toBe(true);
    });
});
