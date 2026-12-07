// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { EARLIER_REACH_PX, earlierAction, readerScrolls } from "./chatearlier";

const at = { armed: true, topGap: 0, hidden: 0, itemCount: 10, canLoad: true, reachedAt: null };

describe("earlierAction", () => {
    it("does nothing before the reader scrolled, so the first load and a restored place read nothing more", () => {
        expect(earlierAction({ ...at, armed: false, hidden: 5 })).toBe("none");
        expect(earlierAction({ ...at, armed: false })).toBe("none");
    });

    it("draws the hidden items first, then asks for earlier lines", () => {
        expect(earlierAction({ ...at, hidden: 5 })).toBe("grow");
        expect(earlierAction(at)).toBe("reach");
    });

    it("starts a little before the top and not further down", () => {
        expect(earlierAction({ ...at, topGap: EARLIER_REACH_PX })).toBe("reach");
        expect(earlierAction({ ...at, topGap: EARLIER_REACH_PX + 1 })).toBe("none");
    });

    it("asks once per item count, and never with nothing earlier to read", () => {
        expect(earlierAction({ ...at, reachedAt: 10 })).toBe("none");
        expect(earlierAction({ ...at, reachedAt: 8 })).toBe("reach");
        expect(earlierAction({ ...at, canLoad: false })).toBe("none");
        expect(earlierAction({ ...at, canLoad: false, hidden: 3 })).toBe("grow");
    });
});

describe("readerScrolls", () => {
    it("counts a wheel or a key only when it goes up", () => {
        expect(readerScrolls({ type: "wheel", deltaY: -40 })).toBe(true);
        expect(readerScrolls({ type: "wheel", deltaY: 40 })).toBe(false);
        expect(readerScrolls({ type: "keydown", key: "PageUp" })).toBe(true);
        expect(readerScrolls({ type: "keydown", key: "PageDown" })).toBe(false);
    });

    it("counts a touch or a press on the scrollbar either way, and not a scroll event (a jump fires those too)", () => {
        expect(readerScrolls({ type: "touchmove" })).toBe(true);
        expect(readerScrolls({ type: "pointerdown" })).toBe(true);
        expect(readerScrolls({ type: "scroll" })).toBe(false);
    });
});
