import { describe, expect, it } from "vitest";
import { DRAW_STEP, drawMore, nearListEnd } from "./listend";

describe("drawMore", () => {
    it("draws one step more", () => {
        expect(drawMore(DRAW_STEP, 500)).toBe(2 * DRAW_STEP);
    });
    it("stops at the list's length", () => {
        expect(drawMore(DRAW_STEP, DRAW_STEP + 5)).toBe(DRAW_STEP + 5);
        expect(drawMore(10, 3)).toBe(3);
    });
});

describe("nearListEnd", () => {
    it("is true for a list with no scrollbar", () => {
        expect(nearListEnd({ scrollHeight: 300, scrollTop: 0, clientHeight: 300 })).toBe(true);
    });
    it("is false at the top of a long list", () => {
        expect(nearListEnd({ scrollHeight: 2000, scrollTop: 0, clientHeight: 400 })).toBe(false);
    });
    it("is true with 100 px left", () => {
        expect(nearListEnd({ scrollHeight: 2000, scrollTop: 1500, clientHeight: 400 })).toBe(true);
    });
    it("is false with 200 px left", () => {
        expect(nearListEnd({ scrollHeight: 2000, scrollTop: 1400, clientHeight: 400 })).toBe(false);
    });
});
