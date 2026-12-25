// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { dropPlace } from "./dropplace";

describe("dropPlace", () => {
    it("opens under the button while the room below holds what the menu wants", () => {
        // 1000 - 330 - 4 - 8 = 658 below
        expect(dropPlace({ top: 300, bottom: 330 }, 1000, 300)).toEqual({ up: false, offset: 334, room: 658 });
    });

    it("opens over a button near the window's foot, where the room below cut the menu to a row and a half", () => {
        // the resume step of 2026-12-25: a tall dialog, some 100px left under the model label
        expect(dropPlace({ top: 830, bottom: 858 }, 958, 300)).toEqual({ up: true, offset: 132, room: 818 });
    });

    it("stays under the button when both sides are short and below has more", () => {
        expect(dropPlace({ top: 100, bottom: 130 }, 340, 300)).toEqual({ up: false, offset: 134, room: 198 });
    });

    it("opens over the button when both sides are short and above has more", () => {
        expect(dropPlace({ top: 200, bottom: 230 }, 340, 300)).toEqual({ up: true, offset: 144, room: 188 });
    });

    it("never answers a negative room", () => {
        expect(dropPlace({ top: 2, bottom: 30 }, 36, 300).room).toBe(0);
    });
});
