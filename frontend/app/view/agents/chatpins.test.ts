// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { ChatItem } from "./chatmodel";
import {
    drawStartOf,
    itemOfRecord,
    parsePins,
    PIN_SESSIONS_MAX,
    PIN_TEXT_MAX,
    pinScrollBy,
    pinText,
    togglePin,
    withoutPin,
    type ChatPin,
    type ChatPins,
} from "./chatpins";

const pin = (uuid: string, over: Partial<ChatPin> = {}): ChatPin => ({
    uuid,
    who: "agent",
    text: uuid,
    pinnedAt: 1,
    ...over,
});

describe("pinText", () => {
    it("reads a reply by its first line that says something, without Markdown marks", () => {
        expect(pinText("agent", "\n## **Plan** for `sync`\n\nbody")).toBe("Plan for sync");
        expect(pinText("agent", "```ts\nconst a = 1;\n```\nThen run it.")).toBe("Then run it.");
    });
    it("a reply that is only code is named by its first line of code", () => {
        expect(pinText("agent", "```ts\nconst a = 1;\n```")).toBe("const a = 1;");
    });
    it("reads your message by its first line, cut at the limit", () => {
        expect(pinText("you", "  fix the sync\nplease")).toBe("fix the sync");
        const long = pinText("you", "word ".repeat(100));
        expect(long.length).toBeLessThanOrEqual(PIN_TEXT_MAX + 1);
        expect(long.endsWith("…")).toBe(true);
    });
});

describe("togglePin", () => {
    it("pins a message with one line of it and when it was sent", () => {
        const next = togglePin({}, "s1", { uuid: "a1", who: "agent", text: "# Done\nmore", at: 50 }, 99);
        expect(next).toEqual({ s1: [{ uuid: "a1", who: "agent", text: "Done", at: 50, pinnedAt: 99 }] });
    });
    it("lists the pins in the order the messages were sent", () => {
        let pins: ChatPins = {};
        pins = togglePin(pins, "s1", { uuid: "late", who: "you", text: "late", at: 30 }, 100);
        pins = togglePin(pins, "s1", { uuid: "early", who: "you", text: "early", at: 10 }, 101);
        expect(pins.s1.map((p) => p.uuid)).toEqual(["early", "late"]);
    });
    it("a second press takes the pin out, and a conversation with none left goes", () => {
        const src = { uuid: "a1", who: "agent" as const, text: "Done" };
        const pins = togglePin({ s2: [pin("b")] }, "s1", src, 1);
        expect(togglePin(pins, "s1", src, 2)).toEqual({ s2: [pin("b")] });
    });
    it("past the limit, the conversation pinned in longest ago goes", () => {
        const full = Object.fromEntries(
            Array.from({ length: PIN_SESSIONS_MAX }, (_, i) => [`s${i}`, [pin("x", { pinnedAt: i + 10 })]])
        );
        const next = togglePin(full, "new", { uuid: "a1", who: "agent", text: "Done" }, 9999);
        expect(Object.keys(next)).toHaveLength(PIN_SESSIONS_MAX);
        expect(next.s0).toBeUndefined();
        expect(next.s1).toBeDefined();
        expect(next.new).toHaveLength(1);
    });
});

describe("withoutPin", () => {
    it("gives the same pins back when the message has none", () => {
        const pins = { s1: [pin("a")] };
        expect(withoutPin(pins, "s1", "b")).toBe(pins);
        expect(withoutPin(pins, "s2", "a")).toBe(pins);
        expect(withoutPin({ s1: [pin("a"), pin("b")] }, "s1", "a")).toEqual({ s1: [pin("b")] });
    });
});

describe("parsePins", () => {
    it("keeps pins and drops what is not one", () => {
        expect(parsePins({ s1: [pin("a"), { uuid: "" }, null, "x"], s2: "no", s3: [] })).toEqual({ s1: [pin("a")] });
        expect(parsePins(null)).toEqual({});
        expect(parsePins([1])).toEqual({});
    });
});

describe("itemOfRecord", () => {
    const items: ChatItem[] = [
        { kind: "you", key: "you:0", text: "hi", uuid: "u1" },
        { kind: "you", key: "you:1", command: "/clear" },
        {
            kind: "agent",
            key: "agent:2",
            parts: [
                { kind: "prose", text: "one", uuid: "a1" },
                { kind: "prose", text: "two", uuid: "a2" },
            ],
        },
        { kind: "sent", key: "sent:3", from: "run", header: "h", lines: [], uuid: "s1" },
    ];
    it("finds your message and any text of a reply", () => {
        expect(itemOfRecord(items, "u1")).toBe(0);
        expect(itemOfRecord(items, "a2")).toBe(2);
    });
    it("a record that is no message of the two is not found", () => {
        expect(itemOfRecord(items, "s1")).toBe(-1);
        expect(itemOfRecord(items, "gone")).toBe(-1);
    });
});

describe("drawStartOf", () => {
    const items: ChatItem[] = [
        { kind: "agent", key: "agent:0", parts: [] },
        { kind: "you", key: "you:1", text: "one" },
        { kind: "agent", key: "agent:2", parts: [] },
        { kind: "you", key: "you:3", command: "/model" },
        { kind: "you", key: "you:4", text: "two" },
        { kind: "agent", key: "agent:5", parts: [] },
    ];
    const isTurn = (item: ChatItem) => item.kind === "you" && !("command" in item);
    it("a reply and its prompt are drawn from the prompt of the turn before", () => {
        expect(drawStartOf(items, 5, isTurn)).toBe(1);
        expect(drawStartOf(items, 4, isTurn)).toBe(1);
    });
    it("with no turn before its own, from its own prompt", () => {
        expect(drawStartOf(items, 2, isTurn)).toBe(1);
        expect(drawStartOf(items, 1, isTurn)).toBe(1);
    });
    it("with no prompt read above it, from itself", () => {
        expect(drawStartOf(items, 0, isTurn)).toBe(0);
        expect(drawStartOf(items, -1, isTurn)).toBe(-1);
    });
});

describe("pinScrollBy", () => {
    it("a message of yours stands the margin under the band", () => {
        expect(pinScrollBy(500, null, 40, 20)).toBe(440);
    });
    it("a reply whose short prompt would stay just in view goes up until the prompt is past the top", () => {
        expect(pinScrollBy(500, 442, 40, 20)).toBe(443);
        expect(pinScrollBy(500, 440, 40, 20)).toBe(441);
    });
    it("a prompt already above, or too far down to pass without the band covering the reply, changes nothing", () => {
        expect(pinScrollBy(500, 300, 40, 20)).toBe(440);
        expect(pinScrollBy(500, 460, 40, 20)).toBe(440);
    });
});
