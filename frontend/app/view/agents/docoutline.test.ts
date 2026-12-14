// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { activeItem, atScrollEnd, outlineItems, scrollTarget } from "./docoutline";

describe("outlineItems", () => {
    it("indents from the shallowest heading", () => {
        const items = outlineItems([
            { level: 2, text: "Goal" },
            { level: 3, text: "Task 1:  Pull" },
            { level: 2, text: "Verify" },
        ]);
        expect(items).toEqual([
            { index: 0, depth: 0, text: "Goal" },
            { index: 1, depth: 1, text: "Task 1: Pull" },
            { index: 2, depth: 0, text: "Verify" },
        ]);
    });

    it("drops headings too deep, keeping each one's index", () => {
        const items = outlineItems([
            { level: 1, text: "Plan" },
            { level: 4, text: "Step 1" },
            { level: 2, text: "Task 1" },
        ]);
        expect(items.map((it) => [it.index, it.text])).toEqual([
            [0, "Plan"],
            [2, "Task 1"],
        ]);
    });

    it("is empty when there is nothing to navigate", () => {
        expect(outlineItems([])).toEqual([]);
        expect(outlineItems([{ level: 1, text: "Only" }])).toEqual([]);
        expect(
            outlineItems([
                { level: 1, text: "A" },
                { level: 2, text: "  " },
            ])
        ).toEqual([]);
    });
});

describe("activeItem", () => {
    it("is the last heading above the reading line", () => {
        expect(activeItem([0, 400, 900], 450, 24)).toBe(1);
        expect(activeItem([0, 400, 900], 880, 24)).toBe(2);
    });

    it("is the first before anything scrolls up", () => {
        expect(activeItem([120, 400], 0, 24)).toBe(0);
    });

    it("is -1 with no headings", () => {
        expect(activeItem([], 0, 24)).toBe(-1);
        expect(activeItem([], 0, 24, true)).toBe(-1);
    });

    it("is the last heading at the end, whatever the tops", () => {
        // the last heading sits near the bottom of the view, below the reading line, and can never scroll up to it
        expect(activeItem([0, 700], 400, 24, true)).toBe(1);
        expect(activeItem([0, 400, 900], 450, 24, true)).toBe(2);
        expect(activeItem([120, 400], 0, 24, true)).toBe(1);
        expect(activeItem([300], 0, 24, true)).toBe(0);
    });

    it("keeps the reading line when not at the end", () => {
        expect(activeItem([0, 700], 400, 24, false)).toBe(0);
        expect(activeItem([0, 700], 400, 24)).toBe(0);
        expect(activeItem([0, 400, 900], 450, 24, false)).toBe(1);
    });
});

describe("atScrollEnd", () => {
    it("is true when the view reaches the content's bottom", () => {
        expect(atScrollEnd(600, 400, 1000)).toBe(true);
    });

    it("tolerates a fractional scroll position", () => {
        expect(atScrollEnd(599.4, 400, 1000)).toBe(true);
        expect(atScrollEnd(598, 400, 1000)).toBe(true);
        expect(atScrollEnd(590, 400, 1000)).toBe(false);
    });

    it("is false above the end", () => {
        expect(atScrollEnd(300, 400, 1000)).toBe(false);
    });

    it("is false at the top, even of a document that barely overflows", () => {
        expect(atScrollEnd(0, 400, 401)).toBe(false);
        expect(atScrollEnd(0, 400, 1000)).toBe(false);
    });
});

describe("scrollTarget", () => {
    it("takes the first item to the document's top, whatever sits above its heading", () => {
        // a frontmatter card above the first heading: its top is 78, the margin is 12
        expect(scrollTarget(0, 78, 12)).toBe(0);
        expect(scrollTarget(0, 0, 12)).toBe(0);
    });

    it("takes another item to its heading less the margin", () => {
        expect(scrollTarget(1, 900, 12)).toBe(888);
        expect(scrollTarget(2, 400, 12)).toBe(388);
    });

    it("does not go above the top", () => {
        expect(scrollTarget(1, 5, 12)).toBe(0);
    });
});
