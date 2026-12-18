// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { DRIFT_INPUT_MS, DRIFT_ROWS_NAMED, isUnaskedJump, keyMayScroll, rowChanges, type RowSize } from "./chatdrift";

describe("isUnaskedJump", () => {
    const jump = { shift: 4000, viewHeight: 1000, sinceInput: DRIFT_INPUT_MS + 1, nearEnd: false };

    it("counts a move of most of a screen with no input before it", () => {
        expect(isUnaskedJump(jump)).toBe(true);
        expect(isUnaskedJump({ ...jump, shift: -800 })).toBe(true);
    });

    it("ignores a small move, a move after input, and the tail pinning the end", () => {
        expect(isUnaskedJump({ ...jump, shift: 700 })).toBe(false);
        expect(isUnaskedJump({ ...jump, sinceInput: DRIFT_INPUT_MS })).toBe(false);
        expect(isUnaskedJump({ ...jump, nearEnd: true })).toBe(false);
    });

    it("ignores a view with no size", () => {
        expect(isUnaskedJump({ ...jump, viewHeight: 0 })).toBe(false);
    });
});

describe("keyMayScroll", () => {
    it("counts keys outside a text field and bindings inside one, not typing", () => {
        expect(keyMayScroll(false, false)).toBe(true);
        expect(keyMayScroll(true, true)).toBe(true);
        expect(keyMayScroll(true, false)).toBe(false);
    });
});

describe("rowChanges", () => {
    const row = (key: string, height: number, folded?: string): RowSize => ({ key, height, folded });
    const before = [row("you:40", 80), row("agent:41", 0, "shut"), row("agent:44", 600), row("you:48", 90)];

    it("says none when nothing moved past a line wrapping", () => {
        expect(rowChanges(before, before, "you:48")).toBe("none");
        expect(rowChanges(before, [row("you:40", 85), ...before.slice(1)], "you:48")).toBe("none");
    });

    it("names the rows that grew, biggest first, marking those in front of the top row", () => {
        const after = [row("you:40", 80), row("agent:41", 1600, "open"), row("agent:44", 620), row("you:48", 90)];
        expect(rowChanges(before, after, "you:48")).toBe("^agent:41 +1600px (shut -> open), ^agent:44 +20px");
        expect(rowChanges(before, after, "agent:44")).toBe("^agent:41 +1600px (shut -> open), agent:44 +20px");
    });

    it("names a fold that flipped with no change in height, and rows that came or went", () => {
        const after = [row("you:40", 80, "open"), row("agent:41", 0, "shut"), row("you:48", 90), row("agent:49", 200)];
        expect(rowChanges(before, after, "you:48")).toBe(
            "^agent:44 gone, agent:49 new 200px, ^you:40 +0px (no fold -> open)"
        );
    });

    it("names at most a few rows and counts the rest", () => {
        const many = Array.from({ length: DRIFT_ROWS_NAMED + 2 }, (_, n) => row(`agent:${n}`, 100));
        const grown = many.map((r, n) => ({ ...r, height: 100 + 10 * (n + 1) }));
        const line = rowChanges(many, grown);
        expect(line.split(", ")).toHaveLength(DRIFT_ROWS_NAMED + 1);
        expect(line.endsWith("+2 more")).toBe(true);
        expect(line.startsWith(`agent:${DRIFT_ROWS_NAMED + 1} +`)).toBe(true);
    });
});
