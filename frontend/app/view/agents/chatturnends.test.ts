// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { AgentPart, ChatItem } from "./chatmodel";
import { turnEnds } from "./chatturnends";

const you = (n: number): ChatItem => ({ kind: "you", key: `you:${n}`, text: "do it" });
const sent = (n: number): ChatItem => ({
    kind: "sent",
    key: `sent:${n}`,
    from: "run",
    header: "run prompt",
    lines: [],
});
const btw = (n: number): ChatItem => ({ kind: "you", key: `you:${n}`, command: "/btw hi", btw: { answer: "hi" } });
const sideChat = (n: number): ChatItem => ({
    kind: "you",
    key: `you:${n}`,
    command: "/btw hi",
    sideChat: { chatId: "c", question: "hi" },
});
const marker = (n: number, kind: "compaction" | "interrupted" | "notification"): ChatItem => ({
    kind: "marker",
    key: `marker:${n}`,
    item: { kind, index: n, summary: "done" } as any,
});
const prose = (text: string): AgentPart => ({ kind: "prose", text });
const agent = (n: number, ...texts: string[]): ChatItem => ({
    kind: "agent",
    key: `agent:${n}`,
    parts: texts.map(prose),
});

const textsOf = (parts: readonly AgentPart[] | undefined) => parts?.map((p) => (p.kind === "prose" ? p.text : p.kind));

describe("turnEnds", () => {
    it("gives a turn over several agent items to its last one, with every part of the turn in order", () => {
        const t = turnEnds(
            [
                you(1),
                agent(2, "a", "b"),
                marker(3, "compaction"),
                agent(4, "c"),
                btw(5),
                sideChat(6),
                agent(7, "d"),
                marker(8, "interrupted"),
            ],
            false
        );
        expect([...t.ends.keys()]).toEqual(["agent:7"]);
        expect(textsOf(t.ends.get("agent:7")?.parts)).toEqual(["a", "b", "c", "d"]);
        expect(["agent:2", "agent:4", "agent:7"].map((k) => t.endOf.get(k))).toEqual(["agent:7", "agent:7", "agent:7"]);
    });

    it("starts a turn at a message of yours, a card arcterm sent and a notice that woke the agent", () => {
        const t = turnEnds(
            [sent(1), agent(2, "a"), you(3), agent(4, "b"), marker(5, "notification"), agent(6, "c")],
            false
        );
        expect([...t.ends.keys()]).toEqual(["agent:2", "agent:4", "agent:6"]);
        expect(textsOf(t.ends.get("agent:6")?.parts)).toEqual(["c"]);
    });

    it("has only the last turn under way, and only while Chat is active", () => {
        const items = [you(1), agent(2, "a"), you(3), agent(4, "b")];
        const lives = (live: boolean) => [...turnEnds(items, live).ends.values()].map((turn) => turn.live);
        expect(lives(true)).toEqual([false, true]);
        expect(lives(false)).toEqual([false, false]);
    });

    it("counts the turn before a message queued mid-work as over, with nothing after it yet", () => {
        const t = turnEnds([you(1), agent(2, "a"), you(3)], true);
        expect(t.ends.get("agent:2")?.live).toBe(false);
        expect(t.ends.size).toBe(1);
    });

    it("reads a conversation that starts on an agent item, and one with none", () => {
        expect([...turnEnds([agent(1, "a"), agent(2, "b")], false).ends.keys()]).toEqual(["agent:2"]);
        expect(turnEnds([you(1)], true).ends.size).toBe(0);
        expect(turnEnds([], true).endOf.size).toBe(0);
    });
});
