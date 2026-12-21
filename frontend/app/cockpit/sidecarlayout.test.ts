// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    layoutFor,
    pinButtonChange,
    resourcesColumnFor,
    SMALL_BREAK_PX,
    smallButtonChange,
    wallRootPx,
} from "./sidecarlayout";

describe("layoutFor", () => {
    it("the full window from 1100 px, the small form below it", () => {
        expect(SMALL_BREAK_PX).toBe(1100);
        expect(layoutFor(1099)).toBe("small");
        expect(layoutFor(1100)).toBe("wall");
    });

    it("the narrowest window and a wide screen land on their side", () => {
        expect(layoutFor(340)).toBe("small");
        expect(layoutFor(1920)).toBe("wall");
    });

    it("a window that fills a high-scale screen is the wall, whatever its CSS width", () => {
        // 1920 px at 175%: the screen and a maximized or full-screen window are both about 1097 CSS px
        expect(layoutFor(1097, 1097)).toBe("wall");
        expect(layoutFor(1085, 1097)).toBe("wall");
        // the same screen, the window dragged narrower: the small form
        expect(layoutFor(700, 1097)).toBe("small");
        expect(layoutFor(340, 1097)).toBe("small");
        // a screen that is not known reads as width alone
        expect(layoutFor(1097, 0)).toBe("small");
    });

    it("a window not measured yet (0 px) is the small form, not a crash", () => {
        expect(layoutFor(0)).toBe("small");
    });
});

describe("the S and pin buttons' changes", () => {
    it("S asks for the other form and says nothing of the pin", () => {
        expect(smallButtonChange({ small: false, pinned: false })).toEqual({ small: true });
        expect(smallButtonChange({ small: true, pinned: true })).toEqual({ small: false });
    });

    it("the pin flips the pin alone, small or not", () => {
        expect(pinButtonChange({ small: true, pinned: true })).toEqual({ pinned: false });
        expect(pinButtonChange({ small: true, pinned: false })).toEqual({ pinned: true });
        expect(pinButtonChange({ small: false, pinned: false })).toEqual({ pinned: true });
    });
});

describe("resourcesColumnFor", () => {
    it("a 1920 x 1080 wall shows the column at a third of the width, its parts zoomed up", () => {
        expect(resourcesColumnFor(1920, 1080)).toEqual({ width: 653, zoom: 1.166 });
    });

    it("no column below about 1650 px: its parts would draw smaller than their own sizes", () => {
        expect(resourcesColumnFor(1600, 900)).toBeNull();
        // 1920 x 1080 at 125%
        expect(resourcesColumnFor(1536, 864)).toBeNull();
        expect(resourcesColumnFor(1280, 800)).toBeNull();
        expect(resourcesColumnFor(0, 0)).toBeNull();
    });

    it("wherever the column shows, the agents' list keeps 24 em beside the left side", () => {
        for (let w = 1100; w <= 4000; w += 50) {
            for (let h = 600; h <= 2600; h += 100) {
                const col = resourcesColumnFor(w, h);
                if (col != null) {
                    const root = wallRootPx(w, h);
                    expect(w - col.width - 28.25 * root).toBeGreaterThanOrEqual(24 * root);
                }
            }
        }
    });

    it("an ultra-wide window stops the column growing; the list takes the rest", () => {
        expect(resourcesColumnFor(3440, 1440)).toEqual({ width: 896, zoom: 1.6 });
        expect(resourcesColumnFor(2560, 1440)?.zoom).toBeCloseTo(1.554, 3);
        expect(resourcesColumnFor(1920, 1200)).not.toBeNull();
    });

    it("the root font size is the dashboard's clamp", () => {
        expect(wallRootPx(1280, 800)).toBe(16);
        expect(wallRootPx(1920, 1080)).toBeCloseTo(21.6, 5);
        expect(wallRootPx(400, 300)).toBe(14);
        expect(wallRootPx(8000, 4000)).toBe(40);
    });
});
