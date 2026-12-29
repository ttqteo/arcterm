// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it } from "vitest";
import { clearDocPlaces, docPlaceOf, docScale, docScrollFor, keepDocPlace, keptDocPlace } from "./docxmodel";

describe("docScale", () => {
    it("draws the pages at their own size in a wide pane and fits them in a narrow one", () => {
        expect(docScale({ pagesW: 800, paneW: 1200, zoom: 100 })).toBe(1);
        expect(docScale({ pagesW: 800, paneW: 400, zoom: 100 })).toBe(0.5);
        expect(docScale({ pagesW: 800, paneW: 400, zoom: 150 })).toBe(0.75);
    });

    it("is 1 before the pages are measured", () => {
        expect(docScale({ pagesW: 0, paneW: 400, zoom: 150 })).toBe(1);
    });
});

describe("the place in the document", () => {
    it("stays in the middle of the pane through a zoom", () => {
        const place = docPlaceOf(1000, 600, 0.5);
        expect(place).toBe(2600);
        expect(docScrollFor(place, 600, 1)).toBe(2300);
        expect(docScrollFor(place, 600, 0.5)).toBe(1000);
    });

    it("keeps the top at the top", () => {
        expect(docScrollFor(docPlaceOf(0, 600, 0.5), 600, 2)).toBe(0);
        expect(docScrollFor(100, 600, 1)).toBe(0);
    });
});

describe("kept places", () => {
    beforeEach(clearDocPlaces);

    it("keeps each document's own, and starts a new one at its top", () => {
        keepDocPlace("a.docx", { place: 2600, zoom: 125 });
        expect(keptDocPlace("a.docx")).toEqual({ place: 2600, zoom: 125 });
        expect(keptDocPlace("b.docx")).toEqual({ place: 0, zoom: 100 });
    });
});
