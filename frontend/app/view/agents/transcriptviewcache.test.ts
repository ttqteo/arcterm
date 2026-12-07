// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { FILL_LINES, FIRST_LINES, firstReadLines, opensAboveEnd } from "./transcriptviewcache";

describe("first read of a switch", () => {
    it("a Chat opening at its end reads the last few dozen lines first", () => {
        expect(opensAboveEnd(0, false)).toBe(false);
        expect(firstReadLines(false)).toBe(FIRST_LINES);
    });

    it("a Chat opening at an unread turn or a kept place reads the whole first window before it draws", () => {
        expect(opensAboveEnd(2, false)).toBe(true);
        expect(opensAboveEnd(0, true)).toBe(true);
        expect(firstReadLines(true)).toBe(FILL_LINES);
    });
});
