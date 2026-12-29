// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { isSentPrompt, peerDoing, withPeerTurn, withPromptsAsWritten } from "./peerturn";

const user = (text: string, ts: number) => ({ role: "user", text, ts });
const said = (text: string, ts: number) => ({ role: "assistant", text, ts });
const texts = (convo: SessionPeekMessage[]) => convo.map((m) => m.text);

describe("withPeerTurn", () => {
    const read = [user("one", 1), said("answer one", 2), user("two", 3), said("looking", 4)];

    it("draws all that was said in the turn once, then the reply being written", () => {
        const turn = {
            messages: [user("one", 1), said("answer one", 2), user("two", 3), said("looking", 4), said("found it", 5)],
            live: "So the fix",
        };
        expect(texts(withPeerTurn(read, turn))).toEqual([
            "one",
            "answer one",
            "two",
            "looking",
            "found it",
            "So the fix",
        ]);
    });

    it("keeps what was read before the turn's first message", () => {
        expect(texts(withPeerTurn(read, { messages: [user("two", 3)] }))).toEqual(["one", "answer one", "two"]);
    });

    it("leaves the page alone with no turn, or one with nothing in it", () => {
        expect(withPeerTurn(read, null)).toEqual(read);
        expect(withPeerTurn(read, { messages: [] })).toEqual(read);
    });

    it("closes a code block that is still being written", () => {
        expect(withPeerTurn([], { messages: [], live: "```go\nx := 1" })[0].text).toBe("```go\nx := 1\n```");
    });
});

describe("peerDoing", () => {
    it("says the tool it runs and on what", () => {
        const doing = (tool: string, toolarg?: string) => peerDoing({ messages: [], tool, toolarg });
        expect(doing("Bash", "go test\n ./...")).toEqual({ text: "$ go test ./...", mono: true });
        expect(doing("Edit", "C:\\src\\app.ts").text).toBe("edit app.ts");
        expect(doing("Read", "/src/app.ts").text).toBe("read app.ts");
        expect(doing("mcp__x__y").text).toBe("mcp__x__y");
        expect(peerDoing({ messages: [] }).text).toBe("Working…");
    });
});

describe("isSentPrompt", () => {
    const wrapped = (text: string) => `<pasted_content id="902a">\n${text}\n</pasted_content id="902a">`;
    it("knows a prompt Claude Code recorded inside a paste tag, or with other line ends", () => {
        expect(isSentPrompt(wrapped("one\ntwo"), "one\ntwo")).toBe(true);
        expect(isSentPrompt("one\r\ntwo ", "one\ntwo")).toBe(true);
        expect(isSentPrompt("one", "one\ntwo")).toBe(false);
        expect(isSentPrompt(undefined, "one")).toBe(false);
    });
    it("knows a prompt quoting a paste, whose inner tag Claude Code escapes", () => {
        const sent = 'look:\n<pasted_content id="1">\na\n</pasted_content id="1">';
        expect(isSentPrompt(wrapped(sent.replace(/<(\/?pasted)/g, "<\\$1")), sent)).toBe(true);
    });
    it("knows a very long prompt by the part the machine sent", () => {
        const long = "word ".repeat(9000).trim();
        expect(isSentPrompt(`${long.slice(0, 32000)}…`, long)).toBe(true);
    });
    it("draws the prompt without the tag", () => {
        const convo = [{ role: "user", text: wrapped("hi\nthere"), ts: 1 }] as SessionPeekMessage[];
        expect(withPromptsAsWritten(convo)[0].text).toBe("hi\nthere");
    });
});
