// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { launchLine } from "./launchmarks";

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
