// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { isUrgentKind, waitsHere, waitsTitle } from "./waitsmodel";

// One test per AttentionItem kind of pkg/jarvis/attention.go and attentioninitiative.go, so a new kind that is not added
// there reads slow, not urgent.
describe("isUrgentKind", () => {
    it.each([
        ["ask"],
        ["escalation"],
        ["dag-gate"],
        ["dag-blocked"],
        ["plan-review"],
        ["run-unverified"],
        ["run-land-held"],
        ["run-queue-blocked"],
    ])("%s is urgent: a run or an agent is stopped until you act", (kind) => {
        expect(isUrgentKind(kind)).toBe(true);
    });

    it.each([
        ["chunk-due"],
        ["learn-proposal"],
        ["session-ideas"],
        ["council"],
        ["bug-reports"],
        ["clean-slate"],
        ["worker-orphan"],
        ["initiative-checkin"],
        ["initiative-paused"],
        ["initiative-done"],
        ["initiative-review"],
    ])("%s can wait", (kind) => {
        expect(isUrgentKind(kind)).toBe(false);
    });

    it("reads a kind it does not know, and an initiative kind added later, as slow", () => {
        expect(isUrgentKind("something-new")).toBe(false);
        expect(isUrgentKind("initiative-stalled")).toBe(false);
        expect(isUrgentKind("")).toBe(false);
    });
});

describe("waitsHere", () => {
    const item = (key: string, kind: string, elsewhere?: string): AttentionItem => ({
        key,
        kind,
        source: "s",
        text: "t",
        action: "Open",
        waitingsince: 0,
        channelid: "",
        phaseidx: 0,
        ...(elsewhere != null ? { elsewhere } : {}),
    });

    it("splits this machine's by whether they can wait, in the list's order", () => {
        const waits = waitsHere([
            item("due", "chunk-due"),
            item("gate", "dag-gate"),
            item("ideas", "session-ideas"),
            item("ask", "ask"),
        ]);
        expect(waits.urgent.map((i) => i.key)).toEqual(["gate", "ask"]);
        expect(waits.slow.map((i) => i.key)).toEqual(["due", "ideas"]);
    });

    it("leaves another machine's out of both, an urgent one too", () => {
        const waits = waitsHere([
            item("done", "initiative-done", "Other machine"),
            item("due", "chunk-due", "Windows"),
            item("plan", "plan-review", "Windows"),
            item("mine", "plan-review"),
        ]);
        expect(waits.urgent.map((i) => i.key)).toEqual(["mine"]);
        expect(waits.slow).toEqual([]);
    });

    it("has nothing before the first list lands", () => {
        expect(waitsHere(null)).toEqual({ urgent: [], slow: [] });
        expect(waitsHere([])).toEqual({ urgent: [], slow: [] });
    });
});

describe("waitsTitle", () => {
    it("counts the urgent ones, then what can wait", () => {
        expect(waitsTitle(0, 0)).toBe("Nothing waiting on you");
        expect(waitsTitle(2, 0)).toBe("2 waiting on you");
        expect(waitsTitle(2, 3)).toBe("2 waiting on you · 3 can wait");
        expect(waitsTitle(0, 3)).toBe("3 can wait");
    });
});
