// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { FIGURES_BAR_PX, figuresInBar, statusPlace, WIDE_WINDOW_PX } from "./widewindow";

describe("statusPlace", () => {
    it("the breakpoint is 1536 CSS px", () => {
        expect(WIDE_WINDOW_PX).toBe(1536);
    });

    it("has no footer at 1535", () => {
        expect(statusPlace(1535)).toBe("bar");
    });

    it("has the footer at 1536", () => {
        expect(statusPlace(1536)).toBe("footer");
    });

    it("has none below, and has it above", () => {
        expect(statusPlace(1280)).toBe("bar");
        expect(statusPlace(0)).toBe("bar");
        expect(statusPlace(1920)).toBe("footer");
    });
});

describe("figuresInBar", () => {
    it("the Jobs chip, the CPU and the RAM are on the app bar from 1200 CSS px, a wide window included", () => {
        expect(FIGURES_BAR_PX).toBe(1200);
        expect(figuresInBar(1199)).toBe(false);
        expect(figuresInBar(1200)).toBe(true);
        expect(figuresInBar(1920)).toBe(true);
    });

    it("a 1680 px Mac screen at zoom 1.1 has them, though its footer never comes", () => {
        const css = 1680 / 1.1;
        expect(statusPlace(css)).toBe("bar");
        expect(figuresInBar(css)).toBe(true);
    });
});
