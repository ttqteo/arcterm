// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { filesTreeMode, filesTreeToggle, TREE_TOO_NARROW_TITLE } from "./railfilesmode";

const CHORD = "Ctrl+Shift+Y";
const base = { hasTree: true, fileOpen: true, on: true, width: 780 };

describe("filesTreeMode", () => {
    it("is none while the owner has no tree, whatever else holds", () => {
        expect(filesTreeMode({ ...base, hasTree: false })).toBe("none");
        expect(filesTreeMode({ ...base, hasTree: false, fileOpen: false })).toBe("none");
    });

    it("shows the tree beside an open file while the switch is on and the strip fits", () => {
        expect(filesTreeMode(base)).toBe("shown");
        expect(filesTreeMode({ ...base, on: false })).toBe("hidden");
    });

    it("hides it at 610px and shows it again at 611px (the file keeps 360px inside the panel's 1px border), the switch unchanged", () => {
        expect(filesTreeMode({ ...base, width: 611 })).toBe("shown");
        expect(filesTreeMode({ ...base, width: 610 })).toBe("hidden");
    });

    it("shows the tree with no file open, whatever the switch and the width say", () => {
        expect(filesTreeMode({ ...base, fileOpen: false, on: false })).toBe("shown");
        expect(filesTreeMode({ ...base, fileOpen: false, width: 360 })).toBe("shown");
    });
});

describe("filesTreeToggle", () => {
    it("is absent with no tree and with no file open", () => {
        expect(filesTreeToggle({ ...base, hasTree: false }, CHORD)).toBeNull();
        expect(filesTreeToggle({ ...base, fileOpen: false }, CHORD)).toBeNull();
    });

    it("reads Hide file tree while the tree shows, pressed, with its key", () => {
        expect(filesTreeToggle(base, CHORD)).toEqual({
            shown: true,
            disabled: false,
            label: "Hide file tree",
            title: "Hide file tree (Ctrl+Shift+Y)",
        });
    });

    it("reads Show file tree while the switch is off, not pressed", () => {
        expect(filesTreeToggle({ ...base, on: false }, CHORD)).toEqual({
            shown: false,
            disabled: false,
            label: "Show file tree",
            title: "Show file tree (Ctrl+Shift+Y)",
        });
    });

    it("is disabled and says why when the panel is too narrow (610px, the file would keep 359px inside the border), whichever way the switch is", () => {
        for (const on of [true, false]) {
            const t = filesTreeToggle({ ...base, on, width: 610 }, CHORD);
            expect(t?.disabled).toBe(true);
            expect(t?.shown).toBe(false);
            expect(t?.title).toBe(TREE_TOO_NARROW_TITLE);
            expect(t?.title).toMatch(/too narrow/);
        }
        expect(filesTreeToggle({ ...base, width: 611 }, CHORD)?.disabled).toBe(false);
    });
});
