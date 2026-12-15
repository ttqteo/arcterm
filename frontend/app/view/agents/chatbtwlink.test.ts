// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { AgentEntry } from "./agentsviewmodel";
import { isBtwLink, itemAfter, lastItemKey, sameBtwChats, withBtwLinks } from "./chatbtwlink";
import { chatItems, type ChatItem } from "./chatmodel";

// you asked, the agent worked and spoke twice (one group), you asked again, it answered again
const entries: AgentEntry[] = [
    { kind: "user", text: "fix the bug", uuid: "u1" },
    { kind: "action", verb: "Read", target: "a.ts" },
    { kind: "message", text: "Looking.", uuid: "m1" },
    { kind: "action", verb: "Edit", target: "a.ts" },
    { kind: "message", text: "Fixed.", uuid: "m2" },
    { kind: "user", text: "thanks", uuid: "u2" },
    { kind: "message", text: "Welcome.", uuid: "m3" },
];

const chat = (
    id: string,
    question: string,
    anchor: string,
    ts: number,
    over: Partial<SideChatThread> = {}
): SideChatThread => ({
    id,
    blockid: "b1",
    btw: true,
    anchor,
    ts,
    messages: [{ id: `m-${id}`, question, state: "done", ts }],
    ...over,
});

const kinds = (items: ChatItem[]): string[] =>
    items.map((i) => (isBtwLink(i) ? `link:${(i as any).sideChat.chatId}` : i.kind));

describe("withBtwLinks", () => {
    const items = chatItems(entries);

    it("starts from the conversation the test thinks it has", () => {
        expect(items.map((i) => i.kind)).toEqual(["you", "agent", "you", "agent"]);
    });

    it("draws the link as a you command carrying its chat, right after the message holding its anchor", () => {
        const out = withBtwLinks(items, [chat("c1", "Which tests cover the TTL change?", "u2", 10)]);
        expect(kinds(out)).toEqual(["you", "agent", "you", "link:c1", "agent"]);
        expect(out[3]).toEqual({
            kind: "you",
            key: "you:btw:c1",
            command: "/btw Which tests cover the TTL change?",
            sideChat: { chatId: "c1", question: "Which tests cover the TTL change?" },
        });
    });

    it("puts a link whose anchor is one part of an agent group after the whole group", () => {
        // m1 is the first of the group's two prose parts: the link goes after the group, not between its parts
        const out = withBtwLinks(items, [chat("c1", "why", "m1", 10)]);
        expect(kinds(out)).toEqual(["you", "agent", "link:c1", "you", "agent"]);
        expect((out[1] as Extract<ChatItem, { kind: "agent" }>).parts).toEqual(
            (items[1] as Extract<ChatItem, { kind: "agent" }>).parts
        );
    });

    it("puts a link whose anchor is empty at the head of the conversation (the /btw was the first thing typed)", () => {
        const out = withBtwLinks(items, [chat("c1", "why", "", 10)]);
        expect(kinds(out)).toEqual(["link:c1", "you", "agent", "you", "agent"]);
    });

    it("draws none for a chat whose anchor is gone, one that /btw did not start, or one with no question", () => {
        expect(withBtwLinks(items, [chat("c1", "why", "gone", 10)])).toBe(items);
        expect(withBtwLinks(items, [chat("c2", "why", "u2", 10, { btw: false })])).toBe(items);
        expect(withBtwLinks(items, [chat("c3", "why", "u2", 10, { btw: undefined })])).toBe(items);
        expect(withBtwLinks(items, [chat("c4", "why", "u2", 10, { messages: [] })])).toBe(items);
        expect(withBtwLinks(items, [])).toBe(items);
    });

    it("keeps the other links when one anchor is gone", () => {
        const out = withBtwLinks(items, [chat("c1", "gone one", "gone", 20), chat("c2", "kept", "u1", 10)]);
        expect(kinds(out)).toEqual(["you", "link:c2", "agent", "you", "agent"]);
    });

    it("draws several links at one place in the order the chats started, though the chats come newest first", () => {
        const out = withBtwLinks(items, [chat("c2", "second", "u2", 20), chat("c1", "first", "u2", 10)]);
        expect(kinds(out)).toEqual(["you", "agent", "you", "link:c1", "link:c2", "agent"]);
        const head = withBtwLinks(items, [chat("c4", "four", "", 40), chat("c3", "three", "", 30)]);
        expect(kinds(head).slice(0, 2)).toEqual(["link:c3", "link:c4"]);
    });

    it("orders by when the chat started, not by when it was last answered", () => {
        const older = chat("c1", "first", "u2", 10, { ts: 999 });
        const newer = chat("c2", "second", "u2", 20, { ts: 30 });
        expect(kinds(withBtwLinks(items, [newer, older])).slice(3, 5)).toEqual(["link:c1", "link:c2"]);
    });

    it("names a chat by its first question on one line", () => {
        const out = withBtwLinks(items, [chat("c1", "  which\n  tests\tcover it? ", "u2", 10)]);
        expect((out[3] as any).sideChat.question).toBe("which tests cover it?");
        expect((out[3] as any).command).toBe("/btw which tests cover it?");
    });

    it("holds an anchor on a prompt arcterm typed, which draws as a card (a /btw asked before the agent's first reply)", () => {
        const sent = chatItems([
            {
                kind: "user",
                text: '[Message from agent "mit-thesis" (tab t-9), sent with wsh agents send. Not typed by the user.]\nrename the helper\n',
                uuid: "s1",
            },
            { kind: "action", verb: "Read", target: "a.ts" },
        ]);
        expect(sent[0].kind).toBe("sent");
        expect(kinds(withBtwLinks(sent, [chat("c1", "why", "s1", 10)]))).toEqual(["sent", "link:c1", "agent"]);
    });
});

describe("isBtwLink and the items around links", () => {
    const items = withBtwLinks(chatItems(entries), [chat("c1", "why", "m3", 10)]);

    it("tells a link from a message, a command and a /btw card of an old transcript", () => {
        expect(isBtwLink(items[items.length - 1])).toBe(true);
        expect(isBtwLink(items[0])).toBe(false);
        expect(isBtwLink({ kind: "you", key: "k", command: "/btw why", btw: { answer: "a" } })).toBe(false);
        expect(isBtwLink({ kind: "you", key: "k", command: "/review" })).toBe(false);
    });

    it("finds the last item that is no link, so a link after a live turn leaves it the last one", () => {
        expect(lastItemKey(items)).toBe(items[items.length - 2].key);
        expect(lastItemKey(chatItems(entries))).toBe(chatItems(entries).at(-1)!.key);
        expect(lastItemKey([])).toBeNull();
    });

    it("finds the item after one, past the links between", () => {
        const two = withBtwLinks(chatItems(entries), [chat("c1", "a", "u2", 10), chat("c2", "b", "u2", 20)]);
        const at = two.findIndex((i) => i.key === "you:btw:c1");
        expect(itemAfter(two, at - 1)?.key).toBe(two[at + 2].key);
        expect(itemAfter(two, two.length - 1)).toBeUndefined();
        expect(itemAfter(items, items.length - 2)).toBeUndefined();
    });
});

describe("sameBtwChats", () => {
    it("is true while the links the chats make are the same, however their answers move", () => {
        const a = [chat("c1", "why", "u2", 10)];
        const answered = [{ ...a[0], ts: 99, messages: [{ ...a[0].messages[0], answer: "because", state: "done" }] }];
        expect(sameBtwChats(a, answered)).toBe(true);
        expect(sameBtwChats([], [])).toBe(true);
    });

    it("is false when a /btw chat starts, goes, or is anchored or worded otherwise", () => {
        const a = [chat("c1", "why", "u2", 10)];
        expect(sameBtwChats(a, [])).toBe(false);
        expect(sameBtwChats(a, [chat("c1", "why not", "u2", 10)])).toBe(false);
        expect(sameBtwChats(a, [chat("c1", "why", "m3", 10)])).toBe(false);
        expect(sameBtwChats(a, [chat("c2", "why", "u2", 10)])).toBe(false);
    });

    it("leaves out a chat that is no /btw", () => {
        expect(sameBtwChats([chat("c1", "why", "u2", 10, { btw: false })], [])).toBe(true);
    });
});
