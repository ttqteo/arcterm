// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { DEFAULT_HEADER_BUTTONS, HEADER_BUTTON_ROWS, headerButtonsOf, inHeader } from "./headerbuttons";

describe("headerButtonsOf", () => {
    it("takes the defaults for nothing stored or a bad value", () => {
        expect(headerButtonsOf(null)).toEqual(DEFAULT_HEADER_BUTTONS);
        expect(headerButtonsOf("yes")).toEqual(DEFAULT_HEADER_BUTTONS);
        expect(headerButtonsOf({ split: "on" })).toEqual(DEFAULT_HEADER_BUTTONS);
    });

    it("keeps what was stored and defaults the rest", () => {
        expect(headerButtonsOf({ split: true })).toEqual({ split: true, float: false, fullscreen: false });
        expect(headerButtonsOf({ float: true, fullscreen: true })).toEqual({
            split: false,
            float: true,
            fullscreen: true,
        });
    });

    it("keeps a stored choice for Float, on or off", () => {
        expect(headerButtonsOf({ float: true }).float).toBe(true);
        expect(headerButtonsOf({ float: false }).float).toBe(false);
    });

    it("has every button off by default, so a fresh header is the one row of the boards", () => {
        expect(DEFAULT_HEADER_BUTTONS).toEqual({ split: false, float: false, fullscreen: false });
        expect(headerButtonsOf(undefined)).toEqual({ split: false, float: false, fullscreen: false });
    });
});

describe("HEADER_BUTTON_ROWS", () => {
    const desc = (button: string) => HEADER_BUTTON_ROWS.find((r) => r.button === button)?.desc ?? "";

    it("names the ⋯ menu's View as the place of Float and Fullscreen", () => {
        expect(desc("float")).toContain("⋯ menu's View");
        expect(desc("fullscreen")).toContain("⋯ menu's View");
    });

    it("names the ⋯ menu as the place of Split, which has a row of its own there", () => {
        expect(desc("split")).toContain("⋯ menu");
        expect(desc("split")).not.toContain("View");
    });

    it("no longer sends anyone to a More menu in the header", () => {
        for (const r of HEADER_BUTTON_ROWS) {
            expect(r.desc, r.id).not.toContain("More");
        }
    });
});

describe("inHeader", () => {
    const all = { split: true, float: true, fullscreen: true };

    it("follows the setting in a wide header", () => {
        expect(inHeader(all, "split", false)).toBe(true);
        expect(inHeader(DEFAULT_HEADER_BUTTONS, "split", false)).toBe(false);
        expect(inHeader(DEFAULT_HEADER_BUTTONS, "float", false)).toBe(false);
        expect(inHeader(DEFAULT_HEADER_BUTTONS, "fullscreen", false)).toBe(false);
        expect(inHeader({ ...DEFAULT_HEADER_BUTTONS, float: true }, "float", false)).toBe(true);
    });

    it("folds every button into the ⋯ menu in a narrow header, whatever the setting", () => {
        expect(inHeader(all, "split", true)).toBe(false);
        expect(inHeader(all, "float", true)).toBe(false);
        expect(inHeader(all, "fullscreen", true)).toBe(false);
    });
});
