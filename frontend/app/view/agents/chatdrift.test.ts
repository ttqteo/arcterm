// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { DRIFT_INPUT_MS, isUnaskedJump, keyMayScroll } from "./chatdrift";

describe("isUnaskedJump", () => {
    const jump = { shift: 4000, viewHeight: 1000, sinceInput: DRIFT_INPUT_MS + 1, nearEnd: false };

    it("counts a move of most of a screen with no input before it", () => {
        expect(isUnaskedJump(jump)).toBe(true);
        expect(isUnaskedJump({ ...jump, shift: -800 })).toBe(true);
    });

    it("ignores a small move, a move after input, and the tail pinning the end", () => {
        expect(isUnaskedJump({ ...jump, shift: 700 })).toBe(false);
        expect(isUnaskedJump({ ...jump, sinceInput: DRIFT_INPUT_MS })).toBe(false);
        expect(isUnaskedJump({ ...jump, nearEnd: true })).toBe(false);
    });

    it("ignores a view with no size", () => {
        expect(isUnaskedJump({ ...jump, viewHeight: 0 })).toBe(false);
    });
});

describe("keyMayScroll", () => {
    it("counts keys outside a text field and bindings inside one, not typing", () => {
        expect(keyMayScroll(false, false)).toBe(true);
        expect(keyMayScroll(true, true)).toBe(true);
        expect(keyMayScroll(true, false)).toBe(false);
    });
});
