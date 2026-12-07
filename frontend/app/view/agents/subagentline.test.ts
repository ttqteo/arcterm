// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { AgentActionEntry } from "./agentsviewmodel";
import type { SubagentState, SubagentVM } from "./session-models/sessionviewmodel";
import {
    subagentCallWords,
    subagentElapsed,
    subagentFacts,
    subagentLineText,
    subagentOutcomeWord,
} from "./subagentline";

const START = 1_000_000;
const NOW = START + 230_000; // 3m 50s in

const sub = (over: Partial<SubagentVM> = {}): SubagentVM => ({
    id: "fxfindparse",
    type: "Explore",
    state: "working",
    startedAtMs: START,
    ...over,
});

// a call with no result yet: what the child is waiting on
const call = (verb: string, target: string, extra: Partial<AgentActionEntry> = {}): AgentActionEntry => ({
    kind: "action",
    verb,
    target,
    ...extra,
});

describe("subagentOutcomeWord", () => {
    it.each([
        ["working", "running"],
        ["success", "done"],
        ["done", "done"],
        ["failure", "failed"],
        ["stopped", "stopped"],
    ] as [SubagentState, string][])("%s reads %s", (state, word) => {
        expect(subagentOutcomeWord(state)).toBe(word);
    });
});

describe("subagentElapsed", () => {
    it("runs from its start to now while it works", () => {
        expect(subagentElapsed(sub(), NOW)).toBe("3m 50s");
    });

    it("ignores an end it already carries while it works", () => {
        expect(subagentElapsed(sub({ endedAtMs: START + 5_000, lastWriteMs: START + 9_000 }), NOW)).toBe("3m 50s");
    });

    it("is a duration to its last record once it ended", () => {
        expect(subagentElapsed(sub({ state: "success", endedAtMs: START + 60_000 }), NOW)).toBe("1m 00s");
    });

    it("falls back to its file's last write when no end was read", () => {
        expect(subagentElapsed(sub({ state: "stopped", lastWriteMs: START + 5_000 }), NOW)).toBe("5s");
    });

    it("prefers its end over its last write", () => {
        expect(
            subagentElapsed(sub({ state: "done", endedAtMs: START + 60_000, lastWriteMs: START + 90_000 }), NOW)
        ).toBe("1m 00s");
    });

    it("is undefined when an end of the span is unknown", () => {
        expect(subagentElapsed(sub({ startedAtMs: undefined }), NOW)).toBeUndefined();
        expect(subagentElapsed(sub({ state: "stopped" }), NOW)).toBeUndefined();
        expect(subagentElapsed(sub({ state: "done", startedAtMs: undefined, endedAtMs: START }), NOW)).toBeUndefined();
    });

    it("never goes below zero when the clock is behind its start", () => {
        expect(subagentElapsed(sub(), START - 1_000)).toBe("0s");
    });
});

describe("subagentCallWords", () => {
    it("is null with no call", () => {
        expect(subagentCallWords(sub())).toBeNull();
    });

    it("words the call as a step row does, running: a search and its pattern", () => {
        expect(subagentCallWords(sub({ currentCall: call("grep", "parseplan") }))).toBe("Searching parseplan");
    });

    it("names a file by its base name", () => {
        const read = call("read", "plan.go", { path: "/repo/pkg/jarvis/plan.go" });
        expect(subagentCallWords(sub({ currentCall: read }))).toBe("Reading plan.go");
    });

    it("keeps a fetched address whole", () => {
        expect(subagentCallWords(sub({ currentCall: call("webfetch", "apple.com") }))).toBe("Fetching apple.com");
    });

    it("is a command's text alone, with no verb", () => {
        const run = call("ran", "go test ./pkg/jarvis", { command: "go test ./pkg/jarvis" });
        expect(subagentCallWords(sub({ currentCall: run }))).toBe("go test ./pkg/jarvis");
    });

    it("says what it touched past the chips shown", () => {
        const edit: AgentActionEntry = call("edited", "a.ts", {
            detail: {
                kind: "edit",
                files: ["a.ts", "b.ts", "c.ts", "d.ts", "e.ts"].map((path) => ({
                    path,
                    badge: "M",
                    adds: 1,
                    dels: 0,
                    lines: [],
                })),
            },
        });
        expect(subagentCallWords(sub({ currentCall: edit }))).toBe("Editing a.ts b.ts c.ts +2");
    });

    it("names a tool we have no word for by its own name", () => {
        expect(subagentCallWords(sub({ currentCall: call("mcp__github__get_pull_request", "") }))).toBe(
            "Using mcp__github__get_pull_request"
        );
    });
});

describe("subagentFacts", () => {
    it.each([
        ["running with a count", sub({ toolCount: 9 }), "running · 3m 50s · 9 tools"],
        ["done", sub({ state: "success", endedAtMs: START + 60_000, toolCount: 14 }), "done · 1m 00s · 14 tools"],
        [
            "failed with one tool",
            sub({ state: "failure", endedAtMs: START + 5_000, toolCount: 1 }),
            "failed · 5s · 1 tool",
        ],
        ["no count asked", sub({ state: "done", endedAtMs: START + 60_000 }), "done · 1m 00s"],
        ["a count of none", sub({ toolCount: 0 }), "running · 3m 50s · 0 tools"],
        // the parent ended before the child wrote an end: no span to show
        ["stopped with no span", sub({ state: "stopped", toolCount: 9 }), "stopped · 9 tools"],
        ["stopped with nothing else", sub({ state: "stopped" }), "stopped"],
    ] as [string, SubagentVM, string][])("%s", (_name, s, text) => {
        expect(subagentFacts(s, NOW)).toBe(text);
    });
});

describe("subagentLineText", () => {
    const grep = call("grep", "parseplan");

    it("leads with its call while it works", () => {
        expect(subagentLineText(sub({ currentCall: grep, toolCount: 9 }), NOW)).toBe(
            "Searching parseplan · 3m 50s · 9 tools"
        );
    });

    it("leads with the word running between calls", () => {
        expect(subagentLineText(sub({ toolCount: 9 }), NOW)).toBe("running · 3m 50s · 9 tools");
    });

    it("leads with the outcome word once it stopped working, even holding a call", () => {
        expect(
            subagentLineText(sub({ state: "stopped", currentCall: grep, endedAtMs: START + 60_000, toolCount: 9 }), NOW)
        ).toBe("stopped · 1m 00s · 9 tools");
    });

    it("reads done with its duration and count", () => {
        expect(subagentLineText(sub({ state: "success", endedAtMs: START + 60_000, toolCount: 14 }), NOW)).toBe(
            "done · 1m 00s · 14 tools"
        );
    });

    it("drops the count when none was asked for", () => {
        expect(subagentLineText(sub({ currentCall: grep }), NOW)).toBe("Searching parseplan · 3m 50s");
    });
});
