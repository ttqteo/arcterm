// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { AgentEntry } from "./agentsviewmodel";
import { sameChatItem } from "./chatitemeq";
import { chatItems, type ChatItem } from "./chatmodel";

// the items of a transcript, rebuilt from scratch as the conversation does on every append
const items = (entries: AgentEntry[]): ChatItem[] => chatItems(JSON.parse(JSON.stringify(entries)));

const read = (extra: Record<string, unknown> = {}): AgentEntry =>
    ({
        kind: "action",
        verb: "read",
        target: "a.ts",
        path: "/r/a.ts",
        ...extra,
    }) as AgentEntry;

const base: AgentEntry[] = [
    { kind: "user", text: "do it" },
    { kind: "message", text: "I will read it." },
    read({ outcome: "ok", durationMs: 1000, detail: { kind: "read", snippet: "one\ntwo" } }),
    { kind: "message", text: "Done." },
];

describe("sameChatItem", () => {
    it("sees an item rebuilt from the same entries as the same: nothing keeps its identity across an append", () => {
        const a = items(base);
        const b = items(base);
        expect(a).toHaveLength(2);
        a.forEach((item, i) => {
            expect(item).not.toBe(b[i]);
            expect(sameChatItem(item, b[i])).toBe(true);
        });
    });

    it("keeps the items before a new entry the same, and changes only the one it joins", () => {
        const before = items(base);
        const after = items([...base, { kind: "message", text: "One more thing." }]);
        expect(sameChatItem(before[0], after[0])).toBe(true);
        expect(sameChatItem(before[1], after[1])).toBe(false); // the agent group gained a part
    });

    it("tells a tool whose result landed from the same call without one", () => {
        const pending = items([read()]);
        const done = items([read({ outcome: "ok", durationMs: 800, detail: { kind: "read", snippet: "x" } })]);
        expect(sameChatItem(pending[0], done[0])).toBe(false);
        const failed = items([read({ outcome: "fail", durationMs: 800 })]);
        const ok = items([read({ outcome: "ok", durationMs: 800 })]);
        expect(sameChatItem(failed[0], ok[0])).toBe(false);
    });

    it("tells a detail that grew, by size, without reading it", () => {
        const short = items([read({ outcome: "ok", detail: { kind: "read", snippet: "a" } })]);
        const long = items([read({ outcome: "ok", detail: { kind: "read", snippet: "a\nb\nc" } })]);
        expect(sameChatItem(short[0], long[0])).toBe(false);
        const edit = (n: number): AgentEntry =>
            ({
                kind: "action",
                verb: "edited",
                target: "a.ts",
                outcome: "ok",
                detail: {
                    kind: "edit",
                    files: [{ path: "/r/a.ts", badge: "M", adds: n, dels: 0, lines: [{ sign: "+", text: "x" }] }],
                },
            }) as AgentEntry;
        expect(sameChatItem(items([edit(1)])[0], items([edit(2)])[0])).toBe(false);
        expect(sameChatItem(items([edit(1)])[0], items([edit(1)])[0])).toBe(true);
    });

    it("tells an answer that landed on a question the agent asked", () => {
        const ask = (picked: string[]): AgentEntry =>
            ({
                kind: "action",
                verb: "asked",
                target: "Which?",
                outcome: "ok",
                detail: { kind: "ask", questions: [{ question: "Which?", options: [{ label: "A" }], picked }] },
            }) as AgentEntry;
        expect(sameChatItem(items([ask([])])[0], items([ask(["A"])])[0])).toBe(false);
        expect(sameChatItem(items([ask(["A"])])[0], items([ask(["A"])])[0])).toBe(true);
    });

    describe("the verdict, handoff, run-start, council-start and Doc review parts", () => {
        const review = (summary: string): string =>
            `\`\`\`arc-review\n${JSON.stringify({ kind: "code", pass: false, findings: [{ severity: "Minor", file: "a.ts", summary }] })}\n\`\`\``;
        const spawn = (toolUseId: string): AgentEntry =>
            ({
                kind: "action",
                verb: "agent",
                target: "Review it",
                subagent: { description: "Review it", subagentType: "code-reviewer", toolUseId },
            }) as AgentEntry;
        const ask = (picked: string[]): AgentEntry =>
            ({
                kind: "action",
                verb: "asked",
                target: "Handoff",
                detail: {
                    kind: "ask",
                    questions: [
                        { question: "Run `p.md`?", header: "Handoff", options: [{ label: "Arc engine" }], picked },
                    ],
                },
            }) as AgentEntry;
        const start = (output: string): AgentEntry =>
            ({
                kind: "action",
                verb: "bash",
                target: "wsh runs start",
                outcome: "ok",
                detail: { kind: "bash", command: "wsh runs start --plan p.md", output, exit: 0 },
            }) as AgentEntry;
        const council = (output: string): AgentEntry =>
            ({
                kind: "action",
                verb: "bash",
                target: "wsh council start",
                outcome: "ok",
                detail: { kind: "bash", command: 'wsh council start --feature "x"', output, exit: 0 },
            }) as AgentEntry;
        const docReview = (picked: string[], typed?: string): AgentEntry =>
            ({
                kind: "action",
                verb: "asked",
                target: "Doc review",
                detail: {
                    kind: "ask",
                    questions: [
                        {
                            question: "paper/intro.tex\n- one",
                            header: "Doc review",
                            options: [{ label: "Approve" }, { label: "Request changes" }],
                            picked,
                            ...(typed != null ? { typed } : {}),
                        },
                    ],
                },
            }) as AgentEntry;
        const at = (entries: AgentEntry[]): ChatItem => items([{ kind: "user", text: "go" }, ...entries])[1];

        it("sees the same verdict, rebuilt, as the same, and a verdict with other findings as another", () => {
            const say = (text: string): AgentEntry => ({ kind: "message", text });
            expect(sameChatItem(at([say(review("one"))]), at([say(review("one"))]))).toBe(true);
            expect(sameChatItem(at([say(review("one"))]), at([say(review("two"))]))).toBe(false);
        });

        it("tells a verdict that found its reviewer call from the same one that did not", () => {
            const say = (text: string): AgentEntry => ({ kind: "message", text });
            const withCall = at([spawn("t1"), say(review("one"))]);
            expect(sameChatItem(withCall, at([spawn("t1"), say(review("one"))]))).toBe(true);
            expect(sameChatItem(withCall, at([spawn("t2"), say(review("one"))]))).toBe(false);
            expect(sameChatItem(withCall, at([say(review("one"))]))).toBe(false);
        });

        it("tells a handoff once it was answered", () => {
            expect(sameChatItem(at([ask([])]), at([ask([])]))).toBe(true);
            expect(sameChatItem(at([ask([])]), at([ask(["Arc engine"])]))).toBe(false);
        });

        it("tells a run-start part by the run it names", () => {
            expect(
                sameChatItem(at([start("started run aaaaaaaa (x)\n")]), at([start("started run aaaaaaaa (x)\n")]))
            ).toBe(true);
            expect(
                sameChatItem(at([start("started run aaaaaaaa (x)\n")]), at([start("started run bbbbbbbb (x)\n")]))
            ).toBe(false);
            expect(sameChatItem(at([start("started run aaaaaaaa (x)\n")]), at([start("queued aaaaaaaa\n")]))).toBe(
                false
            );
        });

        it("tells a council-start part by the council and the line it names", () => {
            const started = (id: string, estimate = "≈ 14 calls · ~0.9M tokens"): string =>
                `council ${id} started: x · review · g · 4 experts · ${estimate}\n`;
            expect(sameChatItem(at([council(started("aaaa1111"))]), at([council(started("aaaa1111"))]))).toBe(true);
            expect(sameChatItem(at([council(started("aaaa1111"))]), at([council(started("bbbb2222"))]))).toBe(false);
            expect(
                sameChatItem(
                    at([council(started("aaaa1111"))]),
                    at([council(started("aaaa1111", "≈ 9 calls · ~1M tokens"))])
                )
            ).toBe(false);
            const queued = "Queued after cccc3333 · council aaaa1111 starts by itself when it ends\n";
            expect(sameChatItem(at([council(started("aaaa1111"))]), at([council(queued)]))).toBe(false);
            expect(sameChatItem(at([council(queued)]), at([council(queued)]))).toBe(true);
        });

        it("tells a board-draw part by the call and the board it names", () => {
            const draw = (command: string, output = ""): AgentEntry =>
                ({
                    kind: "action",
                    verb: "ran",
                    target: "Draw it",
                    outcome: "ok",
                    detail: { kind: "bash", command, output, exit: 0 },
                }) as AgentEntry;
            const running = (command: string): AgentEntry =>
                ({ kind: "action", verb: "ran", target: command }) as AgentEntry;
            const A = 'wsh board draw --board startup --context "x"';
            expect(sameChatItem(at([draw(A)]), at([draw(A)]))).toBe(true);
            expect(sameChatItem(at([draw(A)]), at([draw('wsh board draw --board auth --context "x"')]))).toBe(false);
            // the call as it runs and as it finishes: the result changes the tool line, which the work part's compare sees
            expect(sameChatItem(at([running(A)]), at([running(A)]))).toBe(true);
            expect(sameChatItem(at([running(A)]), at([draw(A, "Drawn on board")]))).toBe(false);
            // the part is there only for a call that is a draw
            expect(sameChatItem(at([draw(A)]), at([draw("wsh board list")]))).toBe(false);
        });

        it("tells a Doc review once it was answered, and by what it was answered", () => {
            expect(sameChatItem(at([docReview([])]), at([docReview([])]))).toBe(true);
            expect(sameChatItem(at([docReview([])]), at([docReview(["Approve"])]))).toBe(false);
            expect(
                sameChatItem(
                    at([docReview(["Request changes"], "1. [a] x")]),
                    at([docReview(["Request changes"], "1. [a] x")])
                )
            ).toBe(true);
            expect(
                sameChatItem(
                    at([docReview(["Request changes"], "1. [a] x")]),
                    at([docReview(["Request changes"], "1. [a] y")])
                )
            ).toBe(false);
        });
    });

    it("tells your message and the output of a command you ran", () => {
        const you = (text: string): AgentEntry => ({ kind: "user", text });
        expect(sameChatItem(items([you("a")])[0], items([you("a")])[0])).toBe(true);
        expect(sameChatItem(items([you("a")])[0], items([you("b")])[0])).toBe(false);
        const bash = (output: string): AgentEntry => ({
            kind: "command",
            name: "!",
            args: "ls",
            shell: { output, error: "" },
        });
        expect(sameChatItem(items([bash("x")])[0], items([bash("x")])[0])).toBe(true);
        expect(sameChatItem(items([bash("x")])[0], items([bash("y")])[0])).toBe(false);
        // a command that printed nothing yet and the one whose output landed
        const bare: AgentEntry = { kind: "command", name: "!", args: "ls" };
        expect(sameChatItem(items([bare])[0], items([bash("x")])[0])).toBe(false);
    });

    it("tells the pill a slash command draws: its name, its args, and whether it is a skill", () => {
        const slash = (name: string, args?: string, isSkill?: boolean): AgentEntry => ({
            kind: "command",
            name,
            ...(args != null ? { args } : {}),
            ...(isSkill != null ? { isSkill } : {}),
        });
        const one = (entry: AgentEntry) => items([entry])[0];
        expect(sameChatItem(one(slash("/compact", "x")), one(slash("/compact", "x")))).toBe(true);
        expect(sameChatItem(one(slash("/compact", "x")), one(slash("/compact", "y")))).toBe(false);
        // a built-in and a skill (Claude's /review, pi's own flag) draw another pill
        expect(sameChatItem(one(slash("/compact")), one(slash("/review")))).toBe(false);
        expect(sameChatItem(one(slash("compact")), one(slash("compact", undefined, true)))).toBe(false);
        // the same words with a skill's slash on one side only: `command` alone would call these the same
        const a = one(slash("/review", "PR"));
        const b = { ...a, slash: { name: "review", args: "PR", isSkill: false } } as typeof a;
        expect(sameChatItem(a, b)).toBe(false);
        // a command with no pill (a bash-mode one) against one with
        const withPill = { ...one(slash("/clear")), slash: { name: "clear", args: "", isSkill: false } };
        const noPill = { ...withPill, slash: undefined };
        expect(sameChatItem(withPill, noPill)).toBe(false);
    });

    it("tells a panel command that gained its output from the one still showing on Claude Code's screen", () => {
        const panel: AgentEntry = { kind: "command", name: "/theme" };
        const said: AgentEntry = { kind: "command", name: "/theme", shell: { output: "Theme set to dark", error: "" } };
        expect(sameChatItem(items([panel])[0], items([panel])[0])).toBe(true);
        expect(sameChatItem(items([panel])[0], items([said])[0])).toBe(false);
    });

    it("tells the link to a side chat by its chat: two links of different chats differ, and a link is no plain command", () => {
        const link = (chatId: string, question = "why"): ChatItem => ({
            kind: "you",
            key: "you:btw:x",
            command: `/btw ${question}`,
            sideChat: { chatId, question },
        });
        expect(sameChatItem(link("c1"), link("c1"))).toBe(true);
        expect(sameChatItem(link("c1"), link("c2"))).toBe(false);
        expect(sameChatItem(link("c1", "why"), link("c1", "why not"))).toBe(false);
        // the same words typed as a command with no chat behind them
        expect(sameChatItem(link("c1"), { kind: "you", key: "you:btw:x", command: "/btw why" })).toBe(false);
        expect(sameChatItem({ kind: "you", key: "you:btw:x", command: "/btw why" }, link("c1"))).toBe(false);
    });

    it("tells the same text under another record uuid apart: Fork from here cuts at the uuid", () => {
        const you = (uuid: string): AgentEntry => ({ kind: "user", text: "a", uuid });
        expect(sameChatItem(items([you("u1")])[0], items([you("u1")])[0])).toBe(true);
        expect(sameChatItem(items([you("u1")])[0], items([you("u2")])[0])).toBe(false);
        const says = (uuid: string): AgentEntry => ({ kind: "message", text: "a", uuid });
        expect(sameChatItem(items([says("a1")])[0], items([says("a1")])[0])).toBe(true);
        expect(sameChatItem(items([says("a1")])[0], items([says("a2")])[0])).toBe(false);
    });

    it("tells different kinds and keys apart", () => {
        const a = items([{ kind: "user", text: "x" }]);
        const b = items([{ kind: "message", text: "x" }]);
        expect(sameChatItem(a[0], b[0])).toBe(false);
        const c = items([
            { kind: "message", text: "a" },
            { kind: "user", text: "u" },
        ]);
        const d = items([{ kind: "user", text: "u" }]);
        expect(sameChatItem(c[1], d[0])).toBe(false); // same text and kind, another place in the transcript
    });

    it("tells a marker whose summary changed", () => {
        const compaction = (summary: string): AgentEntry => ({ kind: "compaction", summary });
        expect(sameChatItem(items([compaction("a")])[0], items([compaction("a")])[0])).toBe(true);
        expect(sameChatItem(items([compaction("a")])[0], items([compaction("b")])[0])).toBe(false);
    });
});
