// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { judgePauseOf, plainMessage, sendEndsRound } from "./chatjudgepause";

const of = (state: string, role = "worker", stopreason = "") => ({ pair: { id: "p1", state, stopreason }, role });

describe("judgePauseOf", () => {
    it("pauses a relaying pair and resumes a stopped one, for its working agent only", () => {
        expect(judgePauseOf(of("relaying"))).toEqual({ pairId: "p1", paused: false });
        expect(judgePauseOf(of("stopped", "worker", "no-new-points"))).toEqual({ pairId: "p1", paused: true });
        expect(judgePauseOf(of("stopped", "worker", "paused"))).toEqual({ pairId: "p1", paused: true });
        expect(judgePauseOf(of("relaying", "judge"))).toBeNull();
        expect(judgePauseOf(of("ended"))).toBeNull();
        expect(judgePauseOf(null)).toBeNull();
    });

    it("shows nothing once no judge is left", () => {
        expect(judgePauseOf(of("stopped", "worker", "judges-gone"))).toBeNull();
    });
});

describe("plainMessage", () => {
    it("is a message the agent answers, not a command", () => {
        expect(plainMessage("xem list 36 ID trước đã", false)).toBe(true);
        expect(plainMessage("!git status", true)).toBe(false);
        expect(plainMessage("/compact", false)).toBe(false);
        expect(plainMessage("  /btw hi", false)).toBe(false);
        expect(plainMessage("   ", false)).toBe(false);
    });
});

describe("sendEndsRound", () => {
    it("ends a stopped round on a plain message to its working agent", () => {
        expect(sendEndsRound(of("stopped", "worker", "no-new-points"), "nâng cấp board đi", false)).toBe(true);
        expect(sendEndsRound(of("stopped", "worker", "judges-gone"), "go on", false)).toBe(true);
    });

    it("leaves a relaying pair, a judge, a command and no pair alone", () => {
        expect(sendEndsRound(of("relaying"), "go on", false)).toBe(false);
        expect(sendEndsRound(of("stopped", "judge"), "go on", false)).toBe(false);
        expect(sendEndsRound(of("stopped"), "/compact", false)).toBe(false);
        expect(sendEndsRound(null, "go on", false)).toBe(false);
    });
});
