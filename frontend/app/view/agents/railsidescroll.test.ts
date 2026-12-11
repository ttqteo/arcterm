import { describe, expect, it } from "vitest";
import { sideFade, sideFadeMask, sideWheel } from "./railsidescroll";

describe("sideFade", () => {
    it("a row that fits fades no edge", () => {
        expect(sideFade(0, 253, 253)).toEqual({ left: false, right: false });
    });
    it("a pixel of rounding is not overflow", () => {
        expect(sideFade(0, 253, 254)).toEqual({ left: false, right: false });
    });
    it("at the start of a wide row only the right edge hides tabs", () => {
        expect(sideFade(0, 253, 272)).toEqual({ left: false, right: true });
    });
    it("in the middle both edges hide some", () => {
        expect(sideFade(10, 253, 300)).toEqual({ left: true, right: true });
    });
    it("at the end only the left edge hides some", () => {
        expect(sideFade(19, 253, 272)).toEqual({ left: true, right: false });
    });
});

describe("sideFadeMask", () => {
    it("no mask while the row shows whole", () => {
        expect(sideFadeMask({ left: false, right: false })).toBeUndefined();
    });
    it("fades only the edges that hide some", () => {
        expect(sideFadeMask({ left: false, right: true })).toBe(
            "linear-gradient(to right, black, black calc(100% - 14px), transparent)"
        );
        expect(sideFadeMask({ left: true, right: false })).toBe(
            "linear-gradient(to right, transparent, black 14px, black)"
        );
    });
});

describe("sideWheel", () => {
    it("a vertical notch scrolls a row that overflows", () => {
        expect(sideWheel(0, 40, 253, 272)).toBe(40);
    });
    it("leaves a row that fits alone, so the panel under it scrolls", () => {
        expect(sideWheel(0, 40, 253, 253)).toBeNull();
    });
    it("leaves a sideways scroll to the row itself", () => {
        expect(sideWheel(12, 40, 253, 272)).toBeNull();
    });
});
