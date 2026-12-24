// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { scrollTopOnShow } from "./scrollshow";

describe("scrollTopOnShow", () => {
    it("puts a region that was hidden and left above its end back where the reader left it", () => {
        expect(scrollTopOnShow(0, 480, false, 1234)).toBe(1234);
    });

    it("leaves a region stuck to its end to pin to the tail", () => {
        expect(scrollTopOnShow(0, 480, true, 1234)).toBeNull();
    });

    it("does nothing for a region that was already shown", () => {
        expect(scrollTopOnShow(480, 520, false, 1234)).toBeNull();
        expect(scrollTopOnShow(480, 480, false, 1234)).toBeNull();
    });

    it("does nothing while the region is hidden", () => {
        expect(scrollTopOnShow(480, 0, false, 1234)).toBeNull();
        expect(scrollTopOnShow(0, 0, false, 1234)).toBeNull();
    });

    it("restores a place at the very top as well", () => {
        expect(scrollTopOnShow(0, 480, false, 0)).toBe(0);
    });

    it("leaves a region whose place was already put back as it was shown (Chat's hold, by the row)", () => {
        expect(scrollTopOnShow(0, 480, false, 1234, 5678)).toBeNull();
    });
});
