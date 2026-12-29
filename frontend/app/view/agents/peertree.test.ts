// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { keepOlder, peerNextUnread, peerTreeRows } from "./peertree";

const agent = (tabid: string, state: string, extra: Partial<AgentInfo> = {}): AgentInfo => ({
    tabid,
    name: tabid,
    project: "arcterm",
    projectpath: "",
    runid: "",
    harness: "claude",
    state,
    ...extra,
});
const draw = (agents: AgentInfo[], all: string[] = []) =>
    peerTreeRows(agents, new Set(all)).map((r) =>
        r.kind === "agent" ? "  ".repeat(r.depth) + r.agent.tabid : `${r.kind} ${r.project} ${r.count}`
    );

describe("peerTreeRows", () => {
    it("draws a folder per project, the one that needs you first, and what belongs to an agent under it", () => {
        expect(
            draw([
                agent("notes", "idle", { project: "thesis" }),
                agent("lead", "idle"),
                agent("w2", "idle", { under: "lead" }),
                agent("w1", "working", { under: "lead" }),
                agent("sub", "idle", { under: "w1" }),
                agent("plain", "idle"),
            ])
        ).toEqual(["folder arcterm 5", "lead", "  w1", "    sub", "  w2", "plain", "folder thesis 1", "notes"]);
    });

    it("stands an agent asleep where the agent asking under it would, in its owner's folder", () => {
        expect(
            draw([
                agent("busy", "working"),
                agent("lead", "sleeping"),
                agent("w", "asking", { under: "lead", project: "elsewhere" }),
            ])
        ).toEqual(["folder arcterm 3", "lead", "  w", "busy"]);
    });

    it("keeps an agent whose owner is not listed, and two that name each other", () => {
        expect(draw([agent("a", "idle", { under: "gone" })])).toEqual(["folder arcterm 1", "a"]);
        const loop = draw([agent("a", "idle", { under: "b" }), agent("b", "idle", { under: "a" })]);
        expect(
            loop
                .slice(1)
                .map((x) => x.trim())
                .sort()
        ).toEqual(["a", "b"]);
        const tail = draw([
            agent("a", "idle", { under: "b" }),
            agent("b", "idle", { under: "a" }),
            agent("c", "idle", { under: "a" }),
        ]);
        expect(tail).toContain("  c");
    });

    it("lists the five that slept last in each folder and counts the rest", () => {
        const asleep = Array.from({ length: 7 }, (_, i) => agent(`s${i}`, "sleeping", { sleptat: i + 1 }));
        expect(draw([...asleep, agent("up", "idle")])).toEqual([
            "folder arcterm 8",
            "up",
            "s6",
            "s5",
            "s4",
            "s3",
            "s2",
            "more arcterm 2",
        ]);
        expect(draw(asleep, ["arcterm"])).toHaveLength(9);
        expect(draw(asleep, ["thesis"])).toHaveLength(7);
    });
});

describe("peerNextUnread", () => {
    const step = (had: [string, number][], from: string, to: AgentInfo, viewing: string | null = null) => [
        ...peerNextUnread(new Map(had), [agent("a", from)], [to], viewing),
    ];

    it("counts a turn that ended out of sight, on top of what was unread", () => {
        expect(step([], "working", agent("a", "idle"))).toEqual([["a", 1]]);
        expect(step([["a", 1]], "working", agent("a", "idle"))).toEqual([["a", 2]]);
        expect(step([["a", 1]], "idle", agent("a", "sleeping"))).toEqual([["a", 1]]);
    });

    it("counts nothing on the page being read, for an agent that asks, or one first seen idle", () => {
        expect(step([["a", 1]], "working", agent("a", "idle"), "a")).toEqual([]);
        expect(step([["a", 1]], "working", agent("a", "asking"))).toEqual([]);
        expect([...peerNextUnread(new Map(), [], [agent("a", "idle")], null)]).toEqual([]);
    });

    it("leaves out a run's worker and a notice's turn, and counts woken turns once", () => {
        expect(step([], "working", agent("a", "idle", { quiet: true, runid: "r" }))).toEqual([]);
        expect(step([["a", 1]], "working", agent("a", "idle", { quiet: true }))).toEqual([["a", 1]]);
        expect(step([], "working", agent("a", "idle", { woken: true }))).toEqual([["a", 1]]);
        expect(step([["a", 1]], "working", agent("a", "idle", { woken: true }))).toEqual([["a", 1]]);
    });
});

describe("keepOlder", () => {
    const m = (role: string, ts: number, text = ""): SessionPeekMessage => ({ role, ts, text });

    it("keeps the pages scrolled up to in front of a fresh read", () => {
        const had = [m("user", 1), m("assistant", 2), m("user", 3), m("assistant", 4, "clipped")];
        const fresh = [m("user", 3), m("assistant", 4, "whole"), m("user", 5)];
        expect(keepOlder(had, fresh)).toEqual([had[0], had[1], ...fresh]);
    });

    it("gives nothing when the two share no message", () => {
        expect(keepOlder([m("user", 1)], [m("user", 9)])).toBeNull();
        expect(keepOlder([m("user", 1)], [])).toBeNull();
    });
});
