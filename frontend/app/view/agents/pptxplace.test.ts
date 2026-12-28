// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it } from "vitest";
import { clearDeckPlaces, keepDeckPlace, keptDeckPlace } from "./pptxplace";

describe("where the reader left a deck", () => {
    beforeEach(clearDeckPlaces);

    it("keeps the slide and the zoom of each deck", () => {
        keepDeckPlace("C:\\d\\a.pptx", { place: { slide: 6, at: 0.4 }, zoom: 150 });
        expect(keptDeckPlace("C:\\d\\a.pptx")).toEqual({ place: { slide: 6, at: 0.4 }, zoom: 150 });
    });

    it("opens a deck it has not seen at the top, fitted to the width", () => {
        keepDeckPlace("C:\\d\\a.pptx", { place: { slide: 6, at: 0.4 }, zoom: 150 });
        expect(keptDeckPlace("C:\\d\\b.pptx")).toEqual({ place: { slide: 0, at: 0 }, zoom: 100 });
    });

    it("the last place wins", () => {
        keepDeckPlace("a.pptx", { place: { slide: 2, at: 0.5 }, zoom: 100 });
        keepDeckPlace("a.pptx", { place: { slide: 0, at: 0 }, zoom: 75 });
        expect(keptDeckPlace("a.pptx")).toEqual({ place: { slide: 0, at: 0 }, zoom: 75 });
    });

    it("forgets the deck read longest ago past its cap", () => {
        for (let i = 0; i <= 50; i++) {
            keepDeckPlace(`${i}.pptx`, { place: { slide: 3, at: 0 }, zoom: 100 });
        }
        expect(keptDeckPlace("0.pptx").place.slide).toBe(0);
        expect(keptDeckPlace("50.pptx").place.slide).toBe(3);
    });
});
