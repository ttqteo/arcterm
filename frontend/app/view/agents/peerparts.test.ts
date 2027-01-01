// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { peerMessages, peerPinSource, peerPinStep, peerStepLists } from "./peerparts";

const user = (text: string, ts: number) => ({ role: "user", text, ts });
const said = (text: string, ts: number) => ({ role: "assistant", text, ts });
const steps = (...lines: string[]) => ["```arc-steps", ...lines, "```"].join("\n");

describe("peerMessages", () => {
    it("cuts a review block out of a reply, and leaves a prompt whole", () => {
        const review = '```arc-review\n{"kind":"code","pass":true,"findings":[]}\n```';
        const [prompt, reply] = peerMessages([user(review, 1), said(`Before\n\n${review}\n\nAfter`, 2)]);
        expect(prompt.pieces).toEqual([]);
        expect(reply.pieces.map((p) => (p.kind === "prose" ? p.text : p.kind))).toEqual(["Before", "verdict", "After"]);
    });
});

describe("a background task's end", () => {
    const task = { role: "task", text: "Background command completed", status: "completed", ts: 3 };
    const convo = peerMessages([user("go", 1), said(steps("[>] one"), 2), task, said(steps("[x] one"), 4)]);
    it("has no pieces, and leaves the turn's checklist in one", () => {
        expect(convo[2].pieces).toEqual([]);
        expect([...peerStepLists(convo, "idle").values()].map((s) => s?.steps[0].state)).toEqual(["done", undefined]);
    });
});

describe("peerStepLists", () => {
    const convo = peerMessages([
        user("go", 1),
        said(steps("[>] one", "[ ] two"), 2),
        said(steps("[x] one", "[>] two"), 3),
    ]);
    it("draws one list a turn, at its first block with its newest steps", () => {
        const [first, second] = [...peerStepLists(convo, "working").values()];
        expect(first?.steps.map((s) => s.state)).toEqual(["done", "working"]);
        expect(first?.phase).toBe("live");
        expect(second).toBeNull();
    });
    it("follows what the agent does", () => {
        const phase = (state: string) => [...peerStepLists(convo, state).values()][0]?.phase;
        expect(phase("asking")).toBe("waiting");
        expect(phase("idle")).toBe("over");
    });
});

describe("peerPinSource", () => {
    it("names a message by its time and who wrote it", () => {
        expect(peerPinSource(user("go", 5), undefined)).toEqual({ uuid: "5:user", who: "you", text: "go", at: 5 });
        expect(peerPinSource(said("done", 6), undefined)).toMatchObject({ uuid: "6:assistant", who: "agent" });
    });
    it("leaves out what the agent says in the turn under way, not the prompt it answers nor the turns before", () => {
        expect(peerPinSource(said("looking", 8), 7)).toBeNull();
        expect(peerPinSource(said("", 0), undefined)).toBeNull();
        expect(peerPinSource(user("go", 7), 7)?.uuid).toBe("7:user");
        expect(peerPinSource(said("done", 6), 7)?.uuid).toBe("6:assistant");
    });
    it("leaves out a background task's end", () => {
        expect(peerPinSource({ role: "task", text: "Build completed", ts: 3 }, undefined)).toBeNull();
    });
});

describe("peerPinStep", () => {
    const read = { messages: [user("go", 50)], before: 900, reading: false, older: false, olderErr: "" };
    it("reads back while older messages may hold it", () => {
        expect(peerPinStep(read, 10, false)).toBe("older");
    });
    it("waits for a read on its way", () => {
        expect(peerPinStep(null, 10, false)).toBe("wait");
        expect(peerPinStep({ ...read, older: true }, 10, true)).toBe("wait");
        expect(peerPinStep({ ...read, reading: true }, 10, false)).toBe("wait");
    });
    it("is gone once its time was read past, or the conversation's start was", () => {
        expect(peerPinStep(read, 60, false)).toBe("gone");
        expect(peerPinStep({ ...read, before: 0 }, 10, true)).toBe("gone");
        expect(peerPinStep({ ...read, messages: null }, 10, false)).toBe("gone");
    });
    it("tries again after a read that failed before it, and stops when its own fails", () => {
        expect(peerPinStep({ ...read, olderErr: "no answer" }, 10, false)).toBe("older");
        expect(peerPinStep({ ...read, olderErr: "no answer" }, 10, true)).toBe("failed");
    });
});
