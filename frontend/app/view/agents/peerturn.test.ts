// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { peerDoing, withPeerTurn } from "./peerturn";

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
