// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { anchorShift, pickAnchor, type AnchorBox } from "./widthanchor";

const box = (node: string, top: number, bottom: number, kids: AnchorBox<string>[] = [], skip = false) => ({
    node,
    top,
    bottom,
    skip,
    children: () => kids,
});

describe("pickAnchor", () => {
    it("takes the first block that starts in view", () => {
        const root = box("root", -500, 900, [box("a", -500, -100), box("b", 20, 300), box("c", 300, 900)]);
        expect(pickAnchor(root.children())).toEqual({ node: "b", place: { offset: 20 } });
    });

    it("goes into a block cut by the view's top", () => {
        const reply = box("reply", -400, 600, [box("p1", -400, -50), box("p2", -50, 150), box("p3", 150, 600)]);
        const root = box("root", -400, 600, [reply]);
        expect(pickAnchor(root.children())).toEqual({ node: "p2", place: { fraction: 0.25 } });
    });

    it("passes over sticky boxes and boxes with no height", () => {
        const root = box("root", -100, 800, [box("pin", 0, 40, [], true), box("empty", 10, 10), box("item", 60, 400)]);
        expect(pickAnchor(root.children())).toEqual({ node: "item", place: { offset: 60 } });
    });

    it("gives null when nothing reaches into the view", () => {
        expect(pickAnchor([box("a", -900, -10)])).toBeNull();
        expect(pickAnchor([])).toBeNull();
    });
});

describe("anchorShift", () => {
    it("keeps a block's distance from the view's top", () => {
        // the column narrowed: what was 20px down is now 260px down, so scroll 240px further
        expect(anchorShift({ offset: 20 }, 260, 500)).toBe(240);
        expect(anchorShift({ offset: 20 }, 20, 500)).toBe(0);
    });

    it("keeps the share of a cut block above the view's top", () => {
        // a quarter of a 200px paragraph was above; wrapped to 400px, 100px of it goes above
        expect(anchorShift({ fraction: 0.25 }, 100, 500)).toBe(200);
    });
});
