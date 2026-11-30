// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { framesCover, launchFrame, launchLine, longFrameLine, longTaskLine } from "./launchmarks";

describe("launchFrame", () => {
    it("keeps the frame's epoch start, its script and style+layout ms, and its longest script", () => {
        const f = launchFrame(
            {
                startTime: 100,
                duration: 800,
                styleAndLayoutStart: 600,
                scripts: [
                    { invokerType: "user-callback", invoker: "FrameRequestCallback", duration: 120 },
                    { invokerType: "event-listener", invoker: "WebSocket.onmessage", duration: 300 },
                ],
            },
            1000
        );
        expect(f).toEqual({
            start: 1100,
            duration: 800,
            script: 420,
            layout: 300,
            top: "300 event-listener:WebSocket.onmessage",
        });
    });

    it("splits the time before the rendering from the rendering's callbacks", () => {
        const f = launchFrame({ startTime: 100, duration: 100, renderStart: 197, styleAndLayoutStart: 199 }, 0);
        expect(f).toMatchObject({ script: 0, tasks: 97, callbacks: 2, layout: 1 });
        expect(launchFrame({ startTime: 0, duration: 60, renderStart: 50 }, 0)).toMatchObject({
            tasks: 50,
            callbacks: 10,
        });
    });

    it("counts no style+layout when the frame did not reach it, and no top without scripts", () => {
        expect(launchFrame({ startTime: 0, duration: 60 }, 0)).toEqual({
            start: 0,
            duration: 60,
            script: 0,
            layout: 0,
            top: undefined,
        });
    });
});

describe("longFrameLine", () => {
    const shell = { created: 1000, marks: [["main", 1020]] as [string, number][] };

    it("counts the frames before the first frame and shows each with its split, from the line's origin", () => {
        const frames = [
            { start: 3000, duration: 800, script: 50, layout: 740 },
            { start: 2000, duration: 460, script: 451, layout: 5, top: "440 user-callback:x" },
            { start: 5000, duration: 90, script: 90, layout: 0 }, // after the frame
        ];
        expect(longFrameLine(shell, [], frames, 4000)).toBe(
            "launch long frames: 2, 1260 ms before frame: 1000+460 (script=451 style+layout=5; top 440 user-callback:x)" +
                " 2000+800 (script=50 style+layout=740)"
        );
    });

    it("says when none of the frames ran through the first frame's rAF", () => {
        const frames = [{ start: 2000, duration: 460, script: 451, layout: 5 }];
        expect(longFrameLine(shell, [], frames, 4000, 3500)).toBe(
            "launch long frames: 1, 460 ms before frame: 1000+460 (script=451 style+layout=5); none ran through raf"
        );
        expect(longFrameLine(shell, [], frames, 4000, 2300)).toBe(
            "launch long frames: 1, 460 ms before frame: 1000+460 (script=451 style+layout=5)"
        );
    });

    it("shows a frame's tasks and callbacks when it has them", () => {
        const frames = [{ start: 2000, duration: 100, script: 0, layout: 1, tasks: 97, callbacks: 2 }];
        expect(longFrameLine(shell, [], frames, 4000)).toBe(
            "launch long frames: 1, 100 ms before frame: 1000+100 (script=0 tasks=97 callbacks=2 style+layout=1)"
        );
    });

    it("is null when long frames could not be observed", () => {
        expect(longFrameLine(shell, [], null, 4000)).toBeNull();
        expect(longFrameLine(shell, [], [], 4000)).toBe("launch long frames: 0, 0 ms before frame");
    });
});

describe("framesCover", () => {
    const frames = [{ start: 2000, duration: 500, script: 0, layout: 0 }];

    it("is true only for a time inside one of the frames, ends included", () => {
        expect(framesCover(frames, 2000)).toBe(true);
        expect(framesCover(frames, 2500)).toBe(true);
        expect(framesCover(frames, 1999)).toBe(false);
        expect(framesCover(frames, 2501)).toBe(false);
        expect(framesCover([], 2000)).toBe(false);
        expect(framesCover(null, 2000)).toBe(false);
    });
});

describe("longTaskLine", () => {
    const shell = { created: 1000, marks: [["main", 1020]] as [string, number][] };

    it("counts the long tasks before the frame and shows the longest in time order, from the line's origin", () => {
        const tasks: [number, number][] = [
            [1500, 60],
            [1600, 400],
            [1300, 90],
            [2500, 70], // after the frame
        ];
        expect(longTaskLine(shell, [], tasks, 2000)).toBe(
            "launch long tasks: 3, 550 ms before frame: 300+90 500+60 600+400"
        );
    });

    it("keeps only the eight longest and says how many it left out", () => {
        const tasks: [number, number][] = Array.from(
            { length: 10 },
            (_, i) => [1100 + i * 100, 51 + i] as [number, number]
        );
        const line = longTaskLine(shell, [], tasks, 5000);
        expect(line).toMatch(/^launch long tasks: 10, 555 ms before frame: 300\+53 .* 1000\+60 \(\+2 shorter\)$/);
    });

    it("is null when long tasks could not be observed, and says none when there were none", () => {
        expect(longTaskLine(shell, [], null, 2000)).toBeNull();
        expect(longTaskLine(shell, [], [], 2000)).toBe("launch long tasks: 0, 0 ms before frame");
    });
});

describe("launchLine", () => {
    it("counts every mark from the process's creation, shell and page marks in time order", () => {
        const shell = {
            created: 1000,
            marks: [
                ["main", 1020.04],
                ["wavesrv.ready", 1300],
            ] as [string, number][],
        };
        const page: [string, number][] = [
            ["page", 1150],
            ["frame", 1812.25],
        ];
        expect(launchLine(shell, page)).toBe(
            "launch: ms from created (1000.0 epoch ms) main=20.0 page=150.0 wavesrv.ready=300.0 frame=812.3"
        );
    });

    it("counts from the first mark when the shell could not read the creation time", () => {
        const shell = { created: 0, marks: [["main", 500]] as [string, number][] };
        expect(
            launchLine(shell, [
                ["page", 400],
                ["frame", 900],
            ])
        ).toBe("launch: ms from page (400.0 epoch ms) page=0.0 main=100.0 frame=500.0");
    });

    it("still writes the page's marks when the shell sent none", () => {
        expect(
            launchLine(undefined, [
                ["page", 10],
                ["frame", 15],
            ])
        ).toBe("launch: ms from page (10.0 epoch ms) page=0.0 frame=5.0");
        expect(launchLine(undefined, [])).toBe("launch: no marks");
    });
});
