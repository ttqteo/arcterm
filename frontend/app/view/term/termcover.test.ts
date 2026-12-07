// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { isTermCovered, onTermCoverChange, setTermCovered } from "./termcover";

describe("termcover", () => {
    it("tells the terminal only when its cover changes", () => {
        let calls = 0;
        const stop = onTermCoverChange("blk-a", () => calls++);
        setTermCovered("blk-a", true);
        setTermCovered("blk-a", true);
        expect(isTermCovered("blk-a")).toBe(true);
        expect(calls).toBe(1);
        setTermCovered("blk-a", false);
        expect(isTermCovered("blk-a")).toBe(false);
        expect(calls).toBe(2);
        stop();
        setTermCovered("blk-a", true);
        expect(calls).toBe(2);
        setTermCovered("blk-a", false);
    });

    it("a stop from a listener already replaced leaves the new one", () => {
        let first = 0;
        let second = 0;
        const stopFirst = onTermCoverChange("blk-b", () => first++);
        onTermCoverChange("blk-b", () => second++);
        stopFirst();
        setTermCovered("blk-b", true);
        expect(first).toBe(0);
        expect(second).toBe(1);
        setTermCovered("blk-b", false);
    });
});
