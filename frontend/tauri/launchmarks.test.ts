// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { launchLine, longTaskLine } from "./launchmarks";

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
