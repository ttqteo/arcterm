// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { addMenuRows, addMenuTitle, besidePlace } from "./launcheraddmenu";

describe("addMenuRows", () => {
    const fresh = { resume: false, home: false };

    it("an agent with flags has every row, in order", () => {
        for (const runtime of ["claude", "codex", "opencode", "agy"] as const) {
            expect(addMenuRows({ runtime, ...fresh })).toEqual(["attach", "flags", "worktree", "command"]);
        }
    });
    it("an agent with no flags in the catalog has no flag row", () => {
        expect(addMenuRows({ runtime: "pi", ...fresh })).toEqual(["attach", "worktree", "command"]);
    });
    it("a resume and No folder have no worktree row", () => {
        const rows = ["attach", "flags", "command"];
        expect(addMenuRows({ runtime: "claude", resume: true, home: false })).toEqual(rows);
        expect(addMenuRows({ runtime: "claude", resume: false, home: true })).toEqual(rows);
        expect(addMenuRows({ runtime: "pi", resume: true, home: false })).toEqual(["attach", "command"]);
    });
    it("a terminal has no menu", () => {
        expect(addMenuRows({ runtime: "terminal", ...fresh })).toEqual([]);
    });
});

describe("addMenuTitle", () => {
    it("names only the rows the menu holds", () => {
        expect(addMenuTitle(["attach", "flags", "worktree", "command"])).toBe("Attach files, flags, worktree, command");
        expect(addMenuTitle(["attach", "command"])).toBe("Attach files, command");
    });
});

describe("besidePlace", () => {
    it("stands at the menu's right when it fits", () => {
        expect(besidePlace({ left: 270, width: 200 }, 452, 1280)).toEqual({ left: 475, width: 452, side: "right" });
    });
    it("stands at the left when only the left has room", () => {
        expect(besidePlace({ left: 600, width: 200 }, 452, 1000)).toEqual({ left: 143, width: 452, side: "left" });
    });
    it("narrows on the side with more room when neither fits", () => {
        expect(besidePlace({ left: 100, width: 200 }, 452, 700)).toEqual({ left: 305, width: 387, side: "right" });
        expect(besidePlace({ left: 400, width: 200 }, 452, 700)).toEqual({ left: 8, width: 387, side: "left" });
    });
    it("never leaves the window, over the menu if it must", () => {
        const at = besidePlace({ left: 100, width: 200 }, 452, 420);
        expect(at).toEqual({ left: 132, width: 280, side: "right" });
        expect(at.left + at.width).toBeLessThanOrEqual(420 - 8);
        expect(besidePlace({ left: 8, width: 200 }, 452, 240)).toEqual({ left: 8, width: 224, side: "right" });
    });
});
