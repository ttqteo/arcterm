// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { railNarrow } from "./railnarrow";

describe("railNarrow", () => {
    it("is narrow while Chat would get under 700px beside the tree and the rail", () => {
        // 78 + 280 + 300 + 700
        expect(railNarrow(1357, 78)).toBe(true);
        expect(railNarrow(1358, 78)).toBe(false);
    });
    it("gives the icon-only nav rail's room to Chat", () => {
        expect(railNarrow(1336, 56)).toBe(false);
        expect(railNarrow(1335, 56)).toBe(true);
    });
    it("reads a window not measured yet as wide", () => {
        expect(railNarrow(0, 78)).toBe(false);
    });
});
