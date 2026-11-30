// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { offersJudgeSkip, skipRides } from "./chatjudgeskip";

describe("offersJudgeSkip", () => {
    it("is the working agent of a relaying pair only", () => {
        expect(offersJudgeSkip({ pair: { state: "relaying" }, role: "worker" })).toBe(true);
        expect(offersJudgeSkip({ pair: { state: "stopped" }, role: "worker" })).toBe(false);
        expect(offersJudgeSkip({ pair: { state: "relaying" }, role: "judge" })).toBe(false);
        expect(offersJudgeSkip(null)).toBe(false);
    });
});

describe("skipRides", () => {
    it("rides a plain message, not a command", () => {
        expect(skipRides("xem list 36 ID trước đã", false)).toBe(true);
        expect(skipRides("!git status", true)).toBe(false);
        expect(skipRides("/compact", false)).toBe(false);
        expect(skipRides("  /btw hi", false)).toBe(false);
        expect(skipRides("   ", false)).toBe(false);
    });
});
