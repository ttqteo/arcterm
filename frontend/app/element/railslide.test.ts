import { describe, expect, it } from "vitest";
import { railSlides } from "./railslide";

const open = { open: true, forceCollapsed: false };
const shut = { open: false, forceCollapsed: false };

describe("railSlides", () => {
    it("slides when the rail opens or collapses", () => {
        expect(railSlides(shut, open)).toBe(true);
        expect(railSlides(open, shut)).toBe(true);
        expect(railSlides(open, { ...open, forceCollapsed: true })).toBe(true);
        expect(railSlides({ ...open, forceCollapsed: true }, open)).toBe(true);
    });

    // the width the rail is open at (Overview's, a wide tab's, a dragged edge) is not part of the mode: any change of it
    // snaps
    it("snaps a change of width while the rail stays open or shut", () => {
        expect(railSlides(open, open)).toBe(false);
        expect(railSlides(shut, shut)).toBe(false);
    });
});
