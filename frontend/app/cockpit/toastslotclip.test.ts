import { describe, expect, it } from "vitest";
import { slotClips } from "./toastslotclip";

// the content is a card plus its mt-2: 56 + 8 here
const CONTENT = 64;

describe("slotClips", () => {
    it("clips a slot that has not started opening", () => {
        expect(slotClips(0, CONTENT)).toBe(true);
    });

    it("clips a slot part-way open", () => {
        expect(slotClips(30, CONTENT)).toBe(true);
    });

    it("does not clip a slot 0.4px short: sub-pixel layout", () => {
        expect(slotClips(CONTENT - 0.4, CONTENT)).toBe(false);
    });

    it("clips a slot 1px short", () => {
        expect(slotClips(CONTENT - 1, CONTENT)).toBe(true);
    });

    it("does not clip a slot at its full height", () => {
        expect(slotClips(CONTENT, CONTENT)).toBe(false);
    });

    it("does not clip a slot taller than its content", () => {
        expect(slotClips(CONTENT + 10, CONTENT)).toBe(false);
    });
});
