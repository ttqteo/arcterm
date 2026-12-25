// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { peerPlace } from "./peerplace";

const agents = [
    { id: "t-self", name: "lead", task: "" },
    { id: "t-a", name: "S0 theo đơn vị v3, luật H", task: "" },
    { id: "t-b", name: "my label", task: "Fix the footer" },
    { id: "t-c", name: "twin", task: "" },
    { id: "t-d", name: "twin", task: "" },
    { id: "t-sh", name: "zsh", task: "", kind: "terminal" as const },
];

describe("peerPlace", () => {
    it("finds the one open agent with the name", () => {
        expect(peerPlace({ dir: "out", name: "S0 theo đơn vị v3, luật H" }, agents)).toEqual({
            kind: "open",
            id: "t-a",
        });
    });
    it("finds an agent you gave a label of your own by its conversation's title", () => {
        expect(peerPlace({ dir: "in", name: "Fix the  footer" }, agents)).toEqual({ kind: "open", id: "t-b" });
    });
    it("says missing when no open agent has the name, a plain terminal's included", () => {
        expect(peerPlace({ dir: "out", name: "Desktop chat" }, agents)).toEqual({ kind: "missing" });
        expect(peerPlace({ dir: "out", name: "zsh" }, agents)).toEqual({ kind: "missing" });
    });
    it("says nothing when two open agents share the name, or the message names no one", () => {
        expect(peerPlace({ dir: "out", name: "twin" }, agents)).toBeNull();
        expect(peerPlace({ dir: "in" }, agents)).toBeNull();
    });
    it("never points at the agent whose Chat it is", () => {
        expect(peerPlace({ dir: "out", name: "lead" }, agents, "t-self")).toEqual({ kind: "missing" });
    });
    it("says nothing of a send that was refused: it went nowhere", () => {
        expect(peerPlace({ dir: "out", name: "S0 theo đơn vị v3, luật H", failed: true }, agents)).toBeNull();
    });
    it("knows a message to a subagent, whatever the roster holds", () => {
        expect(peerPlace({ dir: "out", name: "ab24e9e39016fcce4", subagent: true }, agents)).toEqual({
            kind: "subagent",
        });
    });
});
