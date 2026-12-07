// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { AgentEntry } from "./agentsviewmodel";
import {
    applyUpdate,
    canInsert,
    escTakesQuoteBack,
    quotePill,
    stateLine,
    threadBusy,
    turnLines,
} from "./sidechatmodel";

const msg = (over: Partial<SideChatMessage>): SideChatMessage => ({
    id: "m1",
    question: "why?",
    state: "done",
    ts: 1_000,
    ...over,
});

describe("turnLines", () => {
    it("is the person's messages, the agent's and its tool calls, oldest first, one line each", () => {
        const entries: AgentEntry[] = [
            { kind: "user", text: "fix the\nlogin bug" },
            { kind: "message", text: "Looking at   auth.ts now.\n\nFound it." },
            { kind: "action", verb: "read", target: "auth.ts" },
            { kind: "action", verb: "edited", target: "auth.ts", outcome: "ok" },
            { kind: "message", text: "Fixed." },
        ];
        expect(turnLines(entries)).toEqual([
            "person: fix the login bug",
            "agent: Looking at auth.ts now. Found it.",
            "ran: read auth.ts",
            "ran: edited auth.ts",
            "agent: Fixed.",
        ]);
    });

    it("keeps the newest turns, in order, when there are more than max", () => {
        const entries: AgentEntry[] = Array.from({ length: 30 }, (_, i) => ({
            kind: "message" as const,
            text: `reply ${i}`,
        }));
        const lines = turnLines(entries, 20);
        expect(lines).toHaveLength(20);
        expect(lines[0]).toBe("agent: reply 10");
        expect(lines[19]).toBe("agent: reply 29");
        expect(turnLines(entries)).toHaveLength(20);
        expect(turnLines(entries, 3)).toEqual(["agent: reply 27", "agent: reply 28", "agent: reply 29"]);
    });

    it("leaves out what Chat draws but is no turn: commands, notices, an API error's line, an empty message", () => {
        const entries: AgentEntry[] = [
            { kind: "user", text: "go" },
            { kind: "command", name: "compact" },
            { kind: "compaction", trigger: "auto" },
            { kind: "notification", summary: "task done" },
            { kind: "interrupted" },
            { kind: "message", text: "Usage limit reached", apiError: true },
            { kind: "message", text: "   \n " },
            { kind: "message", text: "done" },
        ];
        expect(turnLines(entries)).toEqual(["person: go", "agent: done"]);
    });

    it("drops what a pasted picture brought along from the person's message", () => {
        const entries: AgentEntry[] = [{ kind: "user", text: "what is this?\n\nAttached images:\n- /a.png" }];
        expect(turnLines(entries)).toEqual(["person: what is this?"]);
    });

    it("says a tool call by its verb alone when it has no target", () => {
        expect(turnLines([{ kind: "action", verb: "think", target: "" }])).toEqual(["ran: think"]);
    });

    it("is empty for no entries", () => {
        expect(turnLines([])).toEqual([]);
    });
});

describe("quotePill", () => {
    it("folds a passage to one line", () => {
        expect(quotePill("  first line\n\n  second\tline  ")).toBe("first line second line");
    });

    it("is empty for a blank passage", () => {
        expect(quotePill(" \n ")).toBe("");
    });
});

describe("stateLine", () => {
    it("says Waiting for a slot while queued, with no seconds and no dot", () => {
        expect(stateLine(msg({ state: "queued", ts: 1_000 }), 9_000)).toEqual({
            dot: false,
            text: "Waiting for a slot",
        });
    });

    it("counts from StartTs once answering", () => {
        const m = msg({ state: "answering", ts: 1_000, startts: 5_000 });
        expect(stateLine(m, 5_000)).toEqual({ dot: true, text: "Answering · 0 s" });
        expect(stateLine(m, 9_400)).toEqual({ dot: true, text: "Answering · 4 s" });
        expect(stateLine(m, 65_000)).toEqual({ dot: true, text: "Answering · 60 s" });
    });

    it("does not count from the time the question was asked, which the queue may have held", () => {
        expect(stateLine(msg({ state: "answering", ts: 1_000, startts: 30_000 }), 31_000)?.text).toBe(
            "Answering · 1 s"
        );
    });

    it("never counts below zero when the clock is behind StartTs", () => {
        expect(stateLine(msg({ state: "answering", startts: 5_000 }), 4_000)?.text).toBe("Answering · 0 s");
    });

    it("says Answering with no clock when StartTs is missing", () => {
        expect(stateLine(msg({ state: "answering" }), 9_000)).toEqual({ dot: true, text: "Answering" });
    });

    it("is null for a message that is done or failed", () => {
        expect(stateLine(msg({ state: "done", answer: "x" }), 9_000)).toBeNull();
        expect(stateLine(msg({ state: "failed", error: "boom" }), 9_000)).toBeNull();
    });
});

describe("threadBusy", () => {
    const thread = (...states: string[]): SideChatThread => ({
        blockid: "b1",
        ts: 1,
        messages: states.map((state, i) => msg({ id: `m${i}`, state })),
    });

    it("is true while a turn is queued or answering", () => {
        expect(threadBusy(thread("done", "queued"))).toBe(true);
        expect(threadBusy(thread("done", "answering"))).toBe(true);
    });

    it("is false once every turn is done or failed", () => {
        expect(threadBusy(thread("done", "failed", "done"))).toBe(false);
    });

    it("is false for an empty thread and for none", () => {
        expect(threadBusy(thread())).toBe(false);
        expect(threadBusy(undefined)).toBe(false);
        expect(threadBusy(null)).toBe(false);
    });
});

describe("applyUpdate", () => {
    const upd = (over: Partial<SideChatUpdateData>): SideChatUpdateData => ({
        blockid: "b1",
        msgid: "m1",
        state: "answering",
        ...over,
    });

    it("takes the update's state and answer whole, and keeps what it does not carry", () => {
        const m = msg({ state: "queued", quote: "q", tokens: 3 });
        expect(applyUpdate(m, upd({ answer: "Be", startts: 5_000 }))).toEqual({
            ...m,
            state: "answering",
            answer: "Be",
            startts: 5_000,
        });
    });

    it("keeps the start time an update leaves out, and takes the end time and the error it brings", () => {
        const m = msg({ state: "answering", startts: 5_000, answer: "Be" });
        expect(applyUpdate(m, upd({ state: "failed", error: "boom", endts: 7_000 }))).toEqual({
            ...m,
            state: "failed",
            answer: undefined,
            error: "boom",
            endts: 7_000,
        });
    });

    it("returns the message itself for an update that is behind it", () => {
        const done = msg({ state: "done", answer: "final", endts: 8_000 });
        expect(applyUpdate(done, upd({ state: "answering", answer: "fin" }))).toBe(done);
        const answering = msg({ state: "answering", answer: "Be" });
        expect(applyUpdate(answering, upd({ state: "queued" }))).toBe(answering);
    });

    it("lets an end replace an end, and an answering one replace an answering one", () => {
        expect(applyUpdate(msg({ state: "answering", answer: "a" }), upd({ answer: "ab" })).answer).toBe("ab");
        expect(applyUpdate(msg({ state: "done", answer: "a" }), upd({ state: "done", answer: "ab" })).answer).toBe(
            "ab"
        );
    });
});

describe("escTakesQuoteBack", () => {
    it("is true only with a passage staged, an empty box and no turn running", () => {
        expect(escTakesQuoteBack("a passage", "", false)).toBe(true);
    });

    it("counts a box of only whitespace as empty", () => {
        expect(escTakesQuoteBack("a passage", "  \n\t ", false)).toBe(true);
    });

    it("is false with no passage staged: the box keeps its own Esc", () => {
        expect(escTakesQuoteBack(undefined, "", false)).toBe(false);
        expect(escTakesQuoteBack("", "", false)).toBe(false);
    });

    it("is false once words are typed, even with spaces around them", () => {
        expect(escTakesQuoteBack("a passage", "why", false)).toBe(false);
        expect(escTakesQuoteBack("a passage", "  why  ", false)).toBe(false);
    });

    it("is false while a turn runs and the box is locked", () => {
        expect(escTakesQuoteBack("a passage", "", true)).toBe(false);
    });
});

describe("canInsert", () => {
    it("is true for an answered message while the agent has a chat box", () => {
        expect(canInsert(msg({ state: "done", answer: "because" }), true)).toBe(true);
    });

    it("is false when the agent has no chat box", () => {
        expect(canInsert(msg({ state: "done", answer: "because" }), false)).toBe(false);
    });

    it("is false for a message with no answer: queued, answering, failed or empty", () => {
        expect(canInsert(msg({ state: "queued" }), true)).toBe(false);
        expect(canInsert(msg({ state: "answering", answer: "bec" }), true)).toBe(false);
        expect(canInsert(msg({ state: "failed", error: "boom" }), true)).toBe(false);
        expect(canInsert(msg({ state: "done", answer: "  " }), true)).toBe(false);
    });
});
