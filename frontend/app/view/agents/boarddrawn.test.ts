// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { isBootMessage, loadKey, waitsForBoot } from "./boarddrawn";

describe("waitsForBoot", () => {
    it("waits for the design runtime on a .dc.html board, whatever its case", () => {
        expect(waitsForBoot("Main.dc.html")).toBe(true);
        expect(waitsForBoot("A-card.DC.HTML")).toBe(true);
    });

    it("takes a plain page as drawn on its load", () => {
        expect(waitsForBoot("spike.html")).toBe(false);
        expect(waitsForBoot("dc.html.bak")).toBe(false);
    });
});

describe("isBootMessage", () => {
    it("knows the runtime's boot message", () => {
        expect(isBootMessage({ type: "__dc_booted", rootName: "Root" })).toBe(true);
    });

    it("ignores the board script's own messages and anything else", () => {
        expect(isBootMessage({ type: "arc-canvas-height", h: 800 })).toBe(false);
        expect(isBootMessage("__dc_booted")).toBe(false);
        expect(isBootMessage(null)).toBe(false);
        expect(isBootMessage(undefined)).toBe(false);
    });
});

describe("loadKey", () => {
    it("is null while there is no page", () => {
        expect(loadKey(null, 3)).toBeNull();
    });

    it("changes with the src and with a reload", () => {
        const a = loadKey("http://x/canvas/t/topic/project/Main.dc.html", 0);
        expect(loadKey("http://x/canvas/t/topic/project/Main.dc.html", 1)).not.toBe(a);
        expect(loadKey("http://x/canvas/t/topic/project/Many.dc.html", 0)).not.toBe(a);
        expect(loadKey("http://x/canvas/t/topic/project/Main.dc.html", 0)).toBe(a);
    });
});
