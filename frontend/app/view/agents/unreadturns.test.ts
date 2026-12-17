// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { ChatItem } from "./chatmodel";
import {
    chatTurns,
    countAfterRead,
    LAST_LINE_PX,
    returnsToKeptPlace,
    scrollsDown,
    sinceYourLast,
    type TurnAt,
    turnsFromItem,
    turnsRead,
    unreadRuleLabel,
    unreadTurns,
} from "./unreadturns";

const you = (key: string): ChatItem => ({ kind: "you", key, text: "go on" });
const command = (key: string, cmd: string, more: Partial<Extract<ChatItem, { command: string }>> = {}): ChatItem => ({
    kind: "you",
    key,
    command: cmd,
    ...more,
});
const sent = (key: string): ChatItem => ({ kind: "sent", key, from: "cockpit", header: "Task", lines: [] });
const agent = (key: string): ChatItem => ({ kind: "agent", key, parts: [] });
const notification = (key: string): ChatItem =>
    ({ kind: "marker", key, item: { kind: "notification", summary: "done", status: "completed" } }) as ChatItem;
const compaction = (key: string): ChatItem =>
    ({ kind: "marker", key, item: { kind: "compaction", trigger: "auto" } }) as ChatItem;

describe("chatTurns", () => {
    it("runs a turn from your message to the agent's last item before the next message", () => {
        const items = [you("y1"), agent("a1"), compaction("c1"), agent("a2"), you("y2"), agent("a3")];
        expect(chatTurns(items)).toEqual([
            { start: "y1", end: "a2" },
            { start: "y2", end: "a3" },
        ]);
    });

    it("starts a turn at a message arcterm typed and at a finished task that woke the agent", () => {
        const items = [sent("s1"), agent("a1"), notification("n1"), agent("a2")];
        expect(chatTurns(items)).toEqual([
            { start: "s1", end: "a1" },
            { start: "n1", end: "a2" },
        ]);
    });

    it("starts a turn at a message another session sent, never at one this agent sent", () => {
        const peer = (key: string, dir: "in" | "out"): ChatItem =>
            ({ kind: "marker", key, item: { kind: "notification", summary: "m", peer: { dir } } }) as ChatItem;
        const items = [you("y1"), agent("a1"), peer("o1", "out"), agent("a2"), peer("i1", "in"), agent("a3")];
        expect(chatTurns(items)).toEqual([
            { start: "y1", end: "a2" },
            { start: "i1", end: "a3" },
        ]);
    });

    it("puts the reply to Arc's notice of a brainstorm's run in the turn before it, as the count leaves it out", () => {
        const notice = (key: string, text: string): ChatItem => ({ kind: "you", key, text });
        const items = [
            you("y1"),
            agent("a1"),
            notice("r1", "brainstorm: run 63bdddb9-6ba6-4eb8-b385-dfeb28046571"),
            agent("a2"),
            notice("q1", "brainstorm: queued q-3f2a"),
            agent("a3"),
            notice("x1", "brainstorm: approved"),
            agent("a4"),
        ];
        expect(chatTurns(items)).toEqual([
            { start: "y1", end: "a3" },
            { start: "x1", end: "a4" },
        ]);
        // nor is the notice your last message, which no unread turn may start above
        expect(sinceYourLast(items.slice(0, 4), chatTurns(items.slice(0, 4)))).toEqual([{ start: "y1", end: "a2" }]);
    });

    it("puts the reply to Arc's notice of a save for later in the turn before it too, whatever words name the initiative", () => {
        const notice = (key: string, text: string): ChatItem => ({ kind: "you", key, text });
        const items = [
            you("y1"),
            agent("a1"),
            notice("s1", "brainstorm: saved Dark mode and the theme tokens"),
            agent("a2"),
            notice("x1", "brainstorm: saved"), // no initiative: not Arc's line, a message that starts a turn
            agent("a3"),
            notice("x2", "tell me about brainstorm: saved lines"),
            agent("a4"),
        ];
        expect(chatTurns(items)).toEqual([
            { start: "y1", end: "a2" },
            { start: "x1", end: "a3" },
            { start: "x2", end: "a4" },
        ]);
        expect(sinceYourLast(items.slice(0, 4), chatTurns(items.slice(0, 4)))).toEqual([{ start: "y1", end: "a2" }]);
    });

    it("makes woken turns that follow each other one turn, as the unread count does", () => {
        const items = [
            you("y1"),
            agent("a1"),
            notification("n1"),
            agent("a2"),
            notification("n2"),
            agent("a3"),
            you("y2"),
            agent("a4"),
            notification("n3"),
            agent("a5"),
        ];
        expect(chatTurns(items)).toEqual([
            { start: "y1", end: "a1" },
            { start: "n1", end: "a3" },
            { start: "y2", end: "a4" },
            { start: "n3", end: "a5" },
        ]);
    });

    it("takes the link to a side chat as no boundary: a /btw typed mid-turn neither splits the turn nor starts one", () => {
        const link: ChatItem = {
            kind: "you",
            key: "l1",
            command: "/btw why",
            sideChat: { chatId: "c1", question: "why" },
        };
        const items = [you("y1"), agent("a1"), link, agent("a2")];
        expect(chatTurns(items)).toEqual([{ start: "y1", end: "a2" }]);
        // as your last message it starts nothing either: every turn is still unread-able from y1
        expect(sinceYourLast([you("y1"), agent("a1"), link], chatTurns([you("y1"), agent("a1"), link]))).toEqual([
            { start: "y1", end: "a1" },
        ]);
    });

    it("takes a skill or slash command as a start, but not a `!` command, a /btw or a panel", () => {
        const items = [
            command("k1", "/review PR #4"),
            agent("a1"),
            command("b1", "! git status"),
            command("t1", "/config", { terminal: true }),
            command("w1", "/btw why", { btw: { question: "why", answer: "because" } as never }),
            agent("a2"),
        ];
        expect(chatTurns(items)).toEqual([{ start: "k1", end: "a2" }]);
    });

    it("leaves out a stretch with no reply, and what the window holds before its first start", () => {
        const items = [agent("a0"), you("y1"), command("m1", "/model sonnet"), you("y2"), agent("a1")];
        expect(chatTurns(items)).toEqual([{ start: "y2", end: "a1" }]);
    });
});

describe("unreadTurns", () => {
    const turns = [
        { start: "y1", end: "a1" },
        { start: "y2", end: "a2" },
        { start: "y3", end: "a3" },
    ];

    it("is the last `count` turns, clamped to the turns found", () => {
        expect(unreadTurns(turns, 2).map((t) => t.start)).toEqual(["y2", "y3"]);
        expect(unreadTurns(turns, 7).map((t) => t.start)).toEqual(["y1", "y2", "y3"]);
        expect(unreadTurns(turns, 0)).toEqual([]);
    });
});

describe("sinceYourLast", () => {
    it("starts at the turn your last message opened: what came before it you saw as you sent it", () => {
        const items = [you("y1"), agent("a1"), you("y2"), agent("a2"), notification("n1"), agent("a3")];
        expect(sinceYourLast(items, chatTurns(items)).map((t) => t.start)).toEqual(["y2", "n1"]);
    });

    it("keeps every turn when you typed nothing in the window", () => {
        const items = [sent("s1"), agent("a1"), notification("n1"), agent("a2")];
        expect(sinceYourLast(items, chatTurns(items)).map((t) => t.start)).toEqual(["s1", "n1"]);
    });

    it("is none while your last message has no reply yet", () => {
        const items = [you("y1"), agent("a1"), you("y2")];
        expect(sinceYourLast(items, chatTurns(items))).toEqual([]);
    });

    it("passes over a `!` command, which starts no turn", () => {
        const items = [you("y1"), agent("a1"), command("b1", "! ls"), agent("a2")];
        expect(sinceYourLast(items, chatTurns(items)).map((t) => t.start)).toEqual(["y1"]);
    });

    // chat-unread-unfocused step C: the two turns that end while the agent is off screen are your question and the wake
    // of a finished task after its reply. Both are unread, and the rule opens over the question
    it("keeps your question and the wake after its reply: both turns, the rule over the question", () => {
        const items = [you("q10"), agent("a10"), notification("n1"), agent("a11")];
        const since = sinceYourLast(items, chatTurns(items));
        expect(since).toEqual([
            { start: "q10", end: "a10" },
            { start: "n1", end: "a11" },
        ]);
        expect(unreadTurns(since, 2).map((t) => t.start)).toEqual(["q10", "n1"]);
    });

    // the window as it was left, before those two turns were read, ends at the turn before: only one turn is found, so a
    // rule fixed on it counts 1 and stands over the turn already read. Chat waits for the read instead (catchingUp)
    it("finds one turn on the window as it was left, which is why the rule waits for the read", () => {
        const items = [you("q9"), agent("a9")];
        const since = sinceYourLast(items, chatTurns(items));
        expect(unreadTurns(since, 2).map((t) => t.start)).toEqual(["q9"]);
    });
});

describe("turnsRead", () => {
    const unread = [
        { start: "y1", end: "a1" },
        { start: "y2", end: "a2" },
        { start: "y3", end: "a3" },
    ];
    const bottoms: Record<string, number | null> = { a1: 300, a2: 900, a3: null };
    const endBottom = (key: string) => bottoms[key] ?? null;

    it("counts each turn whose last line is in the view or above it", () => {
        expect(turnsRead(unread, endBottom, 500, false)).toBe(1);
        expect(turnsRead(unread, endBottom, 900, false)).toBe(2);
    });

    it("counts a turn once its last line has entered, not only once its whole item is in", () => {
        expect(turnsRead(unread, endBottom, 900 - LAST_LINE_PX, false)).toBe(2);
        expect(turnsRead(unread, endBottom, 900 - LAST_LINE_PX - 1, false)).toBe(1);
    });

    it("does not count a turn whose end is not drawn, and counts all of them at the end", () => {
        expect(turnsRead(unread, endBottom, 10_000, false)).toBe(2);
        expect(turnsRead(unread, endBottom, 0, true)).toBe(3);
    });
});

describe("countAfterRead", () => {
    it("drops the count by the turns read", () => {
        expect(countAfterRead(3, 3, 1)).toBe(2);
        expect(countAfterRead(3, 3, 0)).toBe(3);
    });

    it("is 0 once every turn found is read, the leftover the wakes made going with them", () => {
        expect(countAfterRead(3, 3, 3)).toBe(0);
        expect(countAfterRead(5, 2, 2)).toBe(0);
        expect(countAfterRead(5, 2, 1)).toBe(4);
        expect(countAfterRead(2, 0, 0)).toBe(0);
    });
});

describe("unreadRuleLabel", () => {
    it("follows the conversation's language", () => {
        expect(unreadRuleLabel(3, true)).toBe("3 lượt mới");
        expect(unreadRuleLabel(3, false)).toBe("3 new turns");
        expect(unreadRuleLabel(1, false)).toBe("1 new turn");
    });
});

describe("turnsFromItem", () => {
    const items = [agent("a0"), you("y1"), agent("a1"), agent("a2"), you("y2"), agent("a3"), you("y3"), agent("a4")];
    const turns = chatTurns(items);

    it("counts the item's turn and every later one", () => {
        expect(turnsFromItem(items, turns, "a1")).toBe(3);
        expect(turnsFromItem(items, turns, "a2")).toBe(3);
        expect(turnsFromItem(items, turns, "a3")).toBe(2);
        expect(turnsFromItem(items, turns, "a4")).toBe(1);
    });

    it("is null for an item in no turn or not in the conversation", () => {
        expect(turnsFromItem(items, turns, "a0")).toBeNull();
        expect(turnsFromItem(items, turns, "gone")).toBeNull();
    });
});

describe("scrollsDown", () => {
    it("takes the keys that scroll down and nothing else", () => {
        for (const key of ["ArrowDown", "PageDown", "End", " "]) {
            expect(scrollsDown(key, false)).toBe(true);
        }
        for (const key of ["ArrowUp", "PageUp", "Home", "q", "Enter", "ArrowLeft", "Escape"]) {
            expect(scrollsDown(key, false)).toBe(false);
        }
    });

    it("reads Shift+Space as a scroll up", () => {
        expect(scrollsDown(" ", true)).toBe(false);
        expect(scrollsDown("PageDown", true)).toBe(true);
    });
});

describe("returnsToKeptPlace", () => {
    const anchored = (key: number, uuid = "u1", back = 0): TurnAt => ({ key, anchor: { uuid, back } });

    it("goes back to the kept place on the turn Chat already opened at", () => {
        expect(returnsToKeptPlace(anchored(7), anchored(7), true)).toBe(true);
    });

    it("names the turn by its key when its records carry no uuid (Pi, Codex, OpenCode, Agy, an older Claude)", () => {
        expect(returnsToKeptPlace({ key: 7 }, { key: 7 }, true)).toBe(true);
        expect(returnsToKeptPlace({ key: 7 }, { key: 9 }, true)).toBe(false);
    });

    it("trusts the anchors over the keys when both turns have one: the window read again from another line", () => {
        // the same record, a key that counts from another first line
        expect(returnsToKeptPlace(anchored(7), anchored(41), true)).toBe(true);
        // another record at the same key
        expect(returnsToKeptPlace(anchored(7, "u1"), anchored(7, "u2"), true)).toBe(false);
        expect(returnsToKeptPlace(anchored(7, "u1", 0), anchored(7, "u1", 1), true)).toBe(false);
    });

    it("falls back to the keys when only one of the turns has an anchor", () => {
        expect(returnsToKeptPlace(anchored(7), { key: 7 }, true)).toBe(true);
        expect(returnsToKeptPlace({ key: 7 }, anchored(7), true)).toBe(true);
        expect(returnsToKeptPlace(anchored(7), { key: 9 }, true)).toBe(false);
        expect(returnsToKeptPlace({ key: 7 }, anchored(9), true)).toBe(false);
    });

    it("jumps when Chat never opened at an unread turn, or none was found", () => {
        expect(returnsToKeptPlace(undefined, anchored(7), true)).toBe(false);
        expect(returnsToKeptPlace(anchored(7), undefined, true)).toBe(false);
        expect(returnsToKeptPlace({ key: 7 }, undefined, true)).toBe(false);
        expect(returnsToKeptPlace(undefined, { key: 7 }, true)).toBe(false);
    });

    it("jumps when the reader left no place", () => {
        expect(returnsToKeptPlace(anchored(7), anchored(7), false)).toBe(false);
        expect(returnsToKeptPlace({ key: 7 }, { key: 7 }, false)).toBe(false);
    });
});
