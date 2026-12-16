// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { AgentEntry } from "./agentsviewmodel";
import {
    anyBusy,
    applyUpdate,
    btwAnchor,
    canAskWholeSession,
    chatBusy,
    chatTitle,
    engineLabel,
    escTakesQuoteBack,
    fallbackText,
    isBeyond,
    isOlderNews,
    lastClosed,
    neighbourTab,
    quoteText,
    stateLine,
    takesForkFallback,
    turnLines,
    withTab,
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

describe("quoteText", () => {
    it("keeps the passage's own line breaks, dropping the blank space around it and at each line's end", () => {
        expect(quoteText("  first line  \n\n  second\tline  ")).toBe("first line\n\n  second\tline");
    });

    it("is empty for a blank passage", () => {
        expect(quoteText(" \n ")).toBe("");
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

const chatOf = (...states: string[]): SideChatThread => ({
    id: "c1",
    blockid: "b1",
    ts: 1,
    messages: states.map((state, i) => msg({ id: `m${i}`, state })),
});

describe("chatBusy", () => {
    it("is true while a turn is queued or answering", () => {
        expect(chatBusy(chatOf("done", "queued"))).toBe(true);
        expect(chatBusy(chatOf("done", "answering"))).toBe(true);
    });

    it("is false once every turn is done or failed", () => {
        expect(chatBusy(chatOf("done", "failed", "done"))).toBe(false);
    });

    it("is false for an empty chat and for none", () => {
        expect(chatBusy(chatOf())).toBe(false);
        expect(chatBusy(undefined)).toBe(false);
        expect(chatBusy(null)).toBe(false);
    });
});

describe("anyBusy", () => {
    it("is true when any one of the chats runs a turn, whichever it is", () => {
        expect(anyBusy([chatOf("done"), chatOf("done", "answering"), chatOf("failed")])).toBe(true);
        expect(anyBusy([chatOf("queued"), chatOf("done")])).toBe(true);
    });

    it("is false when every chat's turns are over", () => {
        expect(anyBusy([chatOf("done"), chatOf("failed", "done")])).toBe(false);
    });

    it("is false for no chats", () => {
        expect(anyBusy([])).toBe(false);
        expect(anyBusy(undefined)).toBe(false);
        expect(anyBusy(null)).toBe(false);
    });
});

describe("engineLabel", () => {
    it("names each engine as the pane's head and a turn's label say it", () => {
        expect(engineLabel("session")).toBe("session fork");
        expect(engineLabel("sonnet")).toBe("sonnet");
        expect(engineLabel("resumed")).toBe("resumed session");
    });

    it("is empty for a message with no engine yet, and says an unknown one as it came", () => {
        expect(engineLabel(undefined)).toBe("");
        expect(engineLabel("")).toBe("");
        expect(engineLabel("haiku")).toBe("haiku");
    });
});

describe("fallbackText", () => {
    it("says why sonnet answered for a sleeping agent", () => {
        expect(fallbackText("asleep")).toMatch(/asleep/i);
        expect(fallbackText("asleep")).toMatch(/sonnet/i);
    });

    it("says why sonnet answered for an agent with no session mod", () => {
        expect(fallbackText("nomod")).toMatch(/session mod/i);
        expect(fallbackText("nomod")).toMatch(/sonnet/i);
    });

    it("carries the fork's own reason when the fork failed", () => {
        const t = fallbackText("fork: this session has not finished a turn since it started");
        expect(t).toMatch(/fork/i);
        expect(t).toContain("this session has not finished a turn since it started");
        expect(t).toMatch(/sonnet/i);
    });

    it("words a fork failure that gave no reason", () => {
        expect(fallbackText("fork")).toMatch(/fork/i);
        expect(fallbackText("fork:  ")).toBe(fallbackText("fork"));
    });

    it("is empty for no fallback, and says an unknown one as it came", () => {
        expect(fallbackText(undefined)).toBe("");
        expect(fallbackText("")).toBe("");
        expect(fallbackText("quota")).toBe("quota");
    });
});

describe("chatTitle", () => {
    it("is the chat's first question on one line", () => {
        const c: SideChatThread = {
            ...chatOf(),
            messages: [
                msg({ id: "m1", question: "  Which tests\n cover   the TTL\tchange? " }),
                msg({ id: "m2", question: "and then?" }),
            ],
        };
        expect(chatTitle(c)).toBe("Which tests cover the TTL change?");
    });

    it("is empty for a chat with no message and for none", () => {
        expect(chatTitle(chatOf())).toBe("");
        expect(chatTitle(undefined)).toBe("");
    });
});

describe("canAskWholeSession", () => {
    const asleep = (over: Partial<SideChatMessage> = {}) =>
        msg({ id: "m2", state: "done", model: "sonnet", fallback: "asleep", answer: "a", ...over });
    const chatWith = (...messages: SideChatMessage[]): SideChatThread => ({ ...chatOf(), messages });

    it("is on for a done sonnet answer given because the agent sleeps, a Claude agent's, last in its chat", () => {
        const m = asleep();
        expect(canAskWholeSession(chatWith(msg({ id: "m1", state: "done" }), m), m, "claude")).toBe(true);
    });

    it("counts an agent whose runtime is not named as Claude, as the rail does", () => {
        const m = asleep();
        expect(canAskWholeSession(chatWith(m), m, "")).toBe(true);
        expect(canAskWholeSession(chatWith(m), m, undefined)).toBe(true);
    });

    it("is off for a pi or codex agent, which has no session file to resume", () => {
        const m = asleep();
        expect(canAskWholeSession(chatWith(m), m, "pi")).toBe(false);
        expect(canAskWholeSession(chatWith(m), m, "codex")).toBe(false);
    });

    it("is off once the chat has a later message, whatever it is (the button has been used, or the person went on)", () => {
        const m = asleep({ id: "m1" });
        const later = msg({ id: "m2", state: "queued" });
        expect(canAskWholeSession(chatWith(m, later), m, "claude")).toBe(false);
    });

    it("is off while the answer is not done, and for a failed one", () => {
        for (const state of ["queued", "answering", "failed"]) {
            const m = asleep({ state });
            expect(canAskWholeSession(chatWith(m), m, "claude")).toBe(false);
        }
    });

    it("is off for any answer that is not sonnet's, or that sonnet gave for another reason", () => {
        for (const over of [
            { model: "session", fallback: undefined },
            { model: "resumed", fallback: undefined },
            { fallback: "nomod" },
            { fallback: "fork: boom" },
            { fallback: undefined },
        ]) {
            const m = asleep(over);
            expect(canAskWholeSession(chatWith(m), m, "claude")).toBe(false);
        }
    });

    it("is off for no chat", () => {
        expect(canAskWholeSession(undefined, asleep(), "claude")).toBe(false);
    });
});

describe("btwAnchor", () => {
    it("is the uuid of the last entry that has one", () => {
        const entries: AgentEntry[] = [
            { kind: "user", text: "go", uuid: "u1" },
            { kind: "message", text: "ok", uuid: "u2" },
            { kind: "action", verb: "read", target: "a.ts" },
            { kind: "message", text: "done", uuid: "u3" },
            { kind: "action", verb: "edited", target: "a.ts" },
        ];
        expect(btwAnchor(entries)).toBe("u3");
    });

    it("skips an entry whose uuid is missing or empty, to the one before it", () => {
        const entries: AgentEntry[] = [
            { kind: "user", text: "go", uuid: "u1" },
            { kind: "message", text: "ok", uuid: "" },
            { kind: "message", text: "still working" },
        ];
        expect(btwAnchor(entries)).toBe("u1");
    });

    it("is empty when no entry has one, and for no entries", () => {
        expect(btwAnchor([{ kind: "user", text: "go" }])).toBe("");
        expect(btwAnchor([])).toBe("");
    });
});

describe("applyUpdate", () => {
    const upd = (over: Partial<SideChatUpdateData>): SideChatUpdateData => ({
        blockid: "b1",
        chatid: "b1",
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

    it("takes the engine, the fallback and the tokens an update carries, and keeps them when it carries none", () => {
        const m = msg({ state: "answering", model: "session", answer: "" });
        // a fork that failed becomes a sonnet call on the same message
        const sonnet = applyUpdate(m, upd({ model: "sonnet", fallback: "fork: boom", answer: "Be" }));
        expect(sonnet).toMatchObject({ model: "sonnet", fallback: "fork: boom", answer: "Be" });
        const done = applyUpdate(sonnet, upd({ state: "done", answer: "Be done", tokens: 812 }));
        expect(done).toMatchObject({ model: "sonnet", fallback: "fork: boom", tokens: 812, state: "done" });
    });

    it("lets an end replace an end, and an answering one replace an answering one", () => {
        expect(applyUpdate(msg({ state: "answering", answer: "a" }), upd({ answer: "ab" })).answer).toBe("ab");
        expect(applyUpdate(msg({ state: "done", answer: "a" }), upd({ state: "done", answer: "ab" })).answer).toBe(
            "ab"
        );
    });

    describe("a fork that falls back to sonnet", () => {
        const WHY = "fork: the API answered an error (529)";
        const forking = () => msg({ state: "answering", model: "session", startts: 5_000, answer: "" });

        it("takes the fallback as the one step back a message takes: queued, by sonnet, with no start, so it waits for a slot", () => {
            const m = applyUpdate(forking(), upd({ state: "queued", model: "sonnet", fallback: WHY }));
            expect(m).toMatchObject({ state: "queued", model: "sonnet", fallback: WHY, question: "why?" });
            expect(m.startts).toBeUndefined();
            expect(m.answer).toBeUndefined();
            expect(m.error).toBeUndefined();
            expect(stateLine(m, 9_000)).toEqual({ dot: false, text: "Waiting for a slot" });
        });

        it("goes on as before once sonnet starts and ends, taking the start it carries", () => {
            const waiting = applyUpdate(forking(), upd({ state: "queued", model: "sonnet", fallback: WHY }));
            const answering = applyUpdate(
                waiting,
                upd({ model: "sonnet", fallback: WHY, startts: 8_000, answer: "Be" })
            );
            expect(answering).toMatchObject({ state: "answering", model: "sonnet", fallback: WHY, startts: 8_000 });
            expect(stateLine(answering, 10_000)).toEqual({ dot: true, text: "Answering · 2 s" });
            const done = applyUpdate(
                answering,
                upd({ state: "done", model: "sonnet", fallback: WHY, answer: "Be", tokens: 90 })
            );
            expect(done).toMatchObject({ state: "done", model: "sonnet", fallback: WHY, startts: 8_000, tokens: 90 });
        });

        it("ignores a fork's update that comes after the fallback, whatever its state", () => {
            const waiting = applyUpdate(forking(), upd({ state: "queued", model: "sonnet", fallback: WHY }));
            for (const state of ["queued", "answering", "done", "failed"]) {
                expect(applyUpdate(waiting, upd({ state, model: "session", answer: "x", startts: 6_000 }))).toBe(
                    waiting
                );
            }
            const answering = applyUpdate(waiting, upd({ model: "sonnet", startts: 8_000 }));
            expect(applyUpdate(answering, upd({ model: "session", startts: 6_000 }))).toBe(answering);
        });

        it("takes the fallback when it arrives with the fork's own state or later", () => {
            const m = applyUpdate(forking(), upd({ state: "answering", model: "sonnet", fallback: WHY }));
            expect(m).toMatchObject({ state: "answering", model: "sonnet", fallback: WHY });
            expect(m.startts).toBeUndefined();
            expect(stateLine(m, 9_000)).toEqual({ dot: true, text: "Answering" });
        });

        it("keeps the start of an update that names no fork fallback, as before", () => {
            const held = forking();
            expect(applyUpdate(held, upd({ model: "session", answer: "" })).startts).toBe(5_000);
            // sonnet for another reason is not the fork's fallback: it is behind the answering message and changes nothing
            expect(applyUpdate(held, upd({ state: "queued", model: "sonnet", fallback: "asleep" }))).toBe(held);
        });
    });
});

describe("isBeyond", () => {
    it("is true only for a message further along than the state: both ends are the same step", () => {
        expect(isBeyond(msg({ state: "answering" }), "queued")).toBe(true);
        expect(isBeyond(msg({ state: "done" }), "answering")).toBe(true);
        expect(isBeyond(msg({ state: "failed" }), "answering")).toBe(true);
        expect(isBeyond(msg({ state: "queued" }), "answering")).toBe(false);
        expect(isBeyond(msg({ state: "answering" }), "answering")).toBe(false);
        expect(isBeyond(msg({ state: "done" }), "failed")).toBe(false);
        expect(isBeyond(msg({ state: "failed" }), "done")).toBe(false);
    });
});

describe("takesForkFallback and isOlderNews", () => {
    const STATES = ["queued", "answering", "done", "failed"];
    const WHY = "fork: nothing-to-fork";
    const held = (over: Partial<SideChatMessage>) => msg(over);

    it("takesForkFallback: a session message and news of sonnet whose fallback starts with fork", () => {
        const session = held({ model: "session" });
        expect(takesForkFallback(session, { state: "queued", model: "sonnet", fallback: WHY })).toBe(true);
        expect(takesForkFallback(session, { state: "queued", model: "sonnet", fallback: "fork" })).toBe(true);
        expect(takesForkFallback(session, { state: "queued", model: "sonnet", fallback: "asleep" })).toBe(false);
        expect(takesForkFallback(session, { state: "queued", model: "sonnet", fallback: "forked" })).toBe(false);
        expect(takesForkFallback(session, { state: "queued", model: "sonnet" })).toBe(false);
        expect(takesForkFallback(session, { state: "queued", model: "session", fallback: WHY })).toBe(false);
        expect(takesForkFallback(held({ model: "sonnet" }), { state: "queued", model: "sonnet", fallback: WHY })).toBe(
            false
        );
        expect(takesForkFallback(held({}), { state: "queued", model: "sonnet", fallback: WHY })).toBe(false);
    });

    it("the fallback is newer than the fork's message whatever the two states are", () => {
        for (const from of STATES) {
            for (const to of STATES) {
                const news = { state: to, model: "sonnet", fallback: WHY };
                expect(isOlderNews(held({ model: "session", state: from }), news)).toBe(false);
            }
        }
    });

    it("once the message is the sonnet fallback, news naming the session is older, whatever its state", () => {
        for (const from of STATES) {
            for (const to of STATES) {
                const fallback = held({ model: "sonnet", fallback: WHY, state: from });
                expect(isOlderNews(fallback, { state: to, model: "session" })).toBe(true);
                expect(isOlderNews(fallback, { state: to, model: "session", fallback: undefined })).toBe(true);
            }
        }
    });

    it("anything else follows the step rule (news with no model, the same engine, an engine that is no fork fallback)", () => {
        const engines: Array<Partial<SideChatMessage>> = [
            {},
            { model: "session" },
            { model: "sonnet" },
            { model: "sonnet", fallback: "asleep" },
            { model: "resumed" },
        ];
        for (const from of STATES) {
            for (const to of STATES) {
                for (const m of engines) {
                    const h = held({ ...m, state: from });
                    // news that names no model, and news that names the held message's own engine and fallback
                    expect(isOlderNews(h, { state: to })).toBe(isBeyond(h, to));
                    expect(isOlderNews(h, { state: to, model: h.model, fallback: h.fallback })).toBe(isBeyond(h, to));
                }
            }
        }
    });

    it("on the sonnet fallback, news of sonnet or of no engine is judged by the step rule", () => {
        const fallback = held({ model: "sonnet", fallback: WHY, state: "answering" });
        expect(isOlderNews(fallback, { state: "queued" })).toBe(true);
        expect(isOlderNews(fallback, { state: "answering" })).toBe(false);
        expect(isOlderNews(fallback, { state: "done", model: "sonnet", fallback: WHY })).toBe(false);
        expect(isOlderNews(fallback, { state: "queued", model: "sonnet", fallback: WHY })).toBe(true);
    });

    it("sonnet's fallback for another reason is not the fork's: a session message is not taken back by it", () => {
        const asleep = held({ model: "sonnet", fallback: "asleep", state: "queued" });
        expect(isOlderNews(asleep, { state: "answering", model: "session" })).toBe(false);
        const session = held({ model: "session", state: "answering" });
        expect(isOlderNews(session, { state: "queued", model: "sonnet", fallback: "asleep" })).toBe(true);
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

describe("the tabs of a block", () => {
    const tab = (id: string): SideChatThread => ({ id, blockid: "b1", messages: [], ts: 0 });
    const chats = [tab("c3"), tab("c2"), tab("c1")];
    const idOf = (c: SideChatThread | undefined) => c?.id;

    it("withTab leaves out the closed chats, and is the same array when none of them is closed", () => {
        expect(withTab(chats, ["c2", "other"]).map((c) => c.id)).toEqual(["c3", "c1"]);
        expect(withTab(chats, ["other"])).toBe(chats);
    });

    it("neighbourTab is the newer one, the older one for the newest, none for the only one or one not held", () => {
        expect(idOf(neighbourTab(chats, "c2"))).toBe("c3");
        expect(idOf(neighbourTab(chats, "c3"))).toBe("c2");
        expect(neighbourTab([tab("c1")], "c1")).toBeUndefined();
        expect(neighbourTab(chats, "gone")).toBeUndefined();
    });

    it("lastClosed is this block's chat closed last", () => {
        expect(idOf(lastClosed(chats, ["c3", "c1", "another block's"]))).toBe("c1");
        expect(lastClosed(chats, [])).toBeUndefined();
    });
});
