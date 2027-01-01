// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    isSentPrompt,
    newestTs,
    peerDoing,
    peerWorkingLine,
    sentPromptRead,
    withPeerTurn,
    withPromptsAsWritten,
} from "./peerturn";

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

describe("peerWorkingLine", () => {
    it("says Working from the send to the end of the turn, whatever the agent runs", () => {
        expect(peerWorkingLine({ state: "idle", awaited: true, offline: false })).toBe("Working");
        expect(peerWorkingLine({ state: "working", awaited: true, offline: false })).toBe("Working");
        expect(peerWorkingLine({ state: "working", awaited: false, offline: false })).toBe("Working");
        expect(peerWorkingLine({ state: "idle", awaited: false, offline: false })).toBeNull();
    });

    it("says Waking while the send wakes an asleep agent", () => {
        expect(peerWorkingLine({ state: "sleeping", awaited: true, offline: false })).toBe("Waking…");
        expect(peerWorkingLine({ state: "sleeping", awaited: false, offline: false })).toBeNull();
    });

    it("leaves an agent that asks, and a machine out of reach, to their own words", () => {
        expect(peerWorkingLine({ state: "asking", awaited: true, offline: false })).toBeNull();
        expect(peerWorkingLine({ state: "working", awaited: true, offline: true })).toBeNull();
    });
});

describe("peerDoing", () => {
    it("says the tool it runs and on what, null when none runs", () => {
        const doing = (tool: string, toolarg?: string) => peerDoing({ messages: [], tool, toolarg });
        expect(doing("Bash", "go test\n ./...")).toBe("$ go test ./...");
        expect(doing("PowerShell", "dir")).toBe("$ dir");
        expect(doing("Edit", "C:\\src\\app.ts")).toBe("edit app.ts");
        expect(doing("Read", "/src/app.ts")).toBe("read app.ts");
        expect(doing("mcp__x__y")).toBe("mcp__x__y");
        expect(peerDoing({ messages: [] })).toBeNull();
    });
});

describe("sentPromptRead", () => {
    const before = [user("ok", 1), said("done", 2)];

    it("does not take an earlier prompt of the same words for the one just sent", () => {
        const sent = { text: "ok", after: newestTs(before) };
        expect(sentPromptRead(before, sent)).toBe(false);
        expect(sentPromptRead([...before, user("ok", 3)], sent)).toBe(true);
        // more was said since
        expect(sentPromptRead([...before, user("ok", 3), said("on it", 4), user("and?", 5)], sent)).toBe(true);
    });

    it("counts from the newest message with a time: a reply being written has none", () => {
        expect(newestTs([...before, said("so", 0)])).toBe(2);
        expect(newestTs([])).toBe(0);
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
