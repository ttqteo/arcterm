// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { statusPlace, WIDE_WINDOW_PX } from "./widewindow";

describe("statusPlace", () => {
    it("the breakpoint is 1536 CSS px", () => {
        expect(WIDE_WINDOW_PX).toBe(1536);
    });

    it("keeps the figures on the app bar at 1535", () => {
        expect(statusPlace(1535)).toBe("bar");
    });

    it("moves them to the footer at 1536", () => {
        expect(statusPlace(1536)).toBe("footer");
    });

    it("keeps them on the bar below, and in the footer above", () => {
        expect(statusPlace(1280)).toBe("bar");
        expect(statusPlace(0)).toBe("bar");
        expect(statusPlace(1920)).toBe("footer");
    });
});
