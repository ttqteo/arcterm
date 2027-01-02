// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { petEventOf, routeNotify, stillWaiting, type RouteCtx } from "./notifyevents";
import { peerEvents } from "./peernotify";

const PC = "desktop-winbox1";
const agent = (tabid: string, state: string, extra: Partial<AgentInfo> = {}): AgentInfo =>
    ({ tabid, name: `agent ${tabid}`, state, project: "loom", harness: "claude", ...extra }) as AgentInfo;
const ask = { questions: [{ question: "Drop the index?\nIt is big" }] } as unknown as AgentInfo["ask"];
const ctx = (over: Partial<RouteCtx> = {}): RouteCtx => ({
    focused: true,
    size: "full",
    viewing: new Set(),
    settings: { os: true, toast: true, reply: true },
    ...over,
});

describe("peerEvents", () => {
    it("says an agent there that starts to wait on you, with its question", () => {
        const [e, ...rest] = peerEvents(PC, [agent("t1", "working")], [agent("t1", "asking", { ask })]);
        expect(rest).toEqual([]);
        expect(e).toMatchObject({
            kind: "request",
            target: { kind: "peer", machine: PC, tab: "t1" },
            body: "Drop the index?",
            tone: "asking",
            loud: true,
        });
        expect(e.meta).toMatch(/^loom · /);
    });
    it("says what a permission prompt is for, and that one in its terminal waits", () => {
        const perm = {
            id: "p",
            toolname: "Bash",
            summary: "make release",
            answerable: true,
            ts: 1,
        } as AgentInfo["perm"];
        expect(peerEvents(PC, [agent("t1", "working")], [agent("t1", "asking", { perm })])[0].body).toContain(
            "make release"
        );
        expect(peerEvents(PC, [agent("t1", "working")], [agent("t1", "asking")])[0].body).toBe(
            "Waiting for your input"
        );
    });
    it("says a finished turn, quietly", () => {
        const [e] = peerEvents(PC, [agent("t1", "working")], [agent("t1", "idle")]);
        expect(e).toMatchObject({ kind: "reply", tone: "done", loud: false });
    });
    it("says nothing for a first list, a state that stands, or an agent not listed before", () => {
        expect(peerEvents(PC, [], [agent("t1", "asking", { ask }), agent("t2", "idle")])).toEqual([]);
        expect(peerEvents(PC, [agent("t1", "asking")], [agent("t1", "asking")])).toEqual([]);
        expect(peerEvents(PC, [agent("t1", "working")], [agent("t1", "working"), agent("t2", "asking")])).toEqual([]);
    });
    it("says no finished turn of a run's agent, but the question one asks you", () => {
        const was = [agent("t1", "working"), agent("t2", "working")];
        expect(
            peerEvents(PC, was, [agent("t1", "idle", { quiet: true }), agent("t2", "idle", { runid: "r" })])
        ).toEqual([]);
        expect(peerEvents(PC, was, [agent("t1", "asking", { quiet: true, ask })])).toHaveLength(1);
        expect(peerEvents(PC, was, [agent("t1", "asking", { quiet: true })])).toEqual([]);
    });
    it("says no end of a turn for an agent that woke, slept or was answered", () => {
        expect(peerEvents(PC, [agent("t1", "sleeping")], [agent("t1", "idle")])).toEqual([]);
        expect(peerEvents(PC, [agent("t1", "idle")], [agent("t1", "sleeping")])).toEqual([]);
        expect(peerEvents(PC, [agent("t1", "asking")], [agent("t1", "working")])).toEqual([]);
    });
});

describe("where another machine's agent is said", () => {
    const [request] = peerEvents(PC, [agent("t1", "working")], [agent("t1", "asking", { ask })]);
    const [reply] = peerEvents(PC, [agent("t1", "working")], [agent("t1", "idle")]);

    it("toasts both in the full window: no other event of it reaches Sprout there", () => {
        expect(routeNotify(request, ctx())).toBe("toast");
        expect(routeNotify(reply, ctx())).toBe("toast");
    });
    it("goes to the OS in the background", () => {
        expect(routeNotify(request, ctx({ focused: false }))).toBe("os");
    });
    it("says nothing while its page is in view", () => {
        const viewing = new Set([`peer:${PC}:t1`]);
        expect(routeNotify(request, ctx({ viewing }))).toBe("none");
        expect(routeNotify(reply, ctx({ viewing }))).toBe("none");
    });
    it("is Sprout's to say in Float and folded", () => {
        expect(routeNotify(request, ctx({ size: "float" }))).toBe("avatar");
        expect(petEventOf(request, 1000, "float")).toMatchObject({
            kind: "ask",
            text: "agent t1: Drop the index?",
            project: request.meta,
        });
        expect(petEventOf(reply, 1000, "sprout")).toMatchObject({ kind: "notify", text: "agent t1 finished" });
    });
    it("is still waiting while that machine says it asks", () => {
        expect(stillWaiting(request, [], [], (m, t) => m === PC && t === "t1")).toBe(true);
        expect(stillWaiting(request, [], [], () => false)).toBe(false);
        expect(stillWaiting(request, [], [])).toBe(false);
    });
});
