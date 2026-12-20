// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { AgentAsk, AgentVM } from "@/app/view/agents/agentsviewmodel";
import { NO_LINEAGE, type Lineage, type RunInfo, type RunRole } from "@/app/view/agents/runlineage";
import { describe, expect, it } from "vitest";
import { listTiles, scopeTiles, sidecarSnapshot, wallAgentIds, type CockpitScope } from "./sidecarsnapshot";
import type { SidecarTile, SidecarTileState } from "./sidecartypes";

const NOW = 1_800_000_000_000;

function agent(over: Partial<AgentVM> & { id: string }): AgentVM {
    return { name: over.id, task: "", state: "idle", ...over };
}

function ask(over: Partial<AgentAsk> = {}): AgentAsk {
    return {
        questions: [{ question: "Which one?", options: [{ label: "A" }, { label: "B" }, { label: "C" }] }],
        askId: "ask-1",
        ...over,
    };
}

function build(agents: AgentVM[], extra: { sent?: string[] } = {}) {
    return sidecarSnapshot(agents, new Set(extra.sent ?? []), NOW);
}

describe("sidecarSnapshot order and counts", () => {
    it("orders asking, working, review, idle, asleep, and counts need you / working / idle", () => {
        const snap = build([
            agent({ id: "asleep", sleeping: { since: NOW - 5000, freedBytes: 1 } }),
            agent({ id: "idle" }),
            agent({ id: "working", state: "working", activeMs: 10 }),
            agent({ id: "review", edited: true }),
            agent({ id: "committed", committed: true }),
            agent({ id: "asking", state: "asking", ask: ask() }),
        ]);
        expect(snap.tiles.map((t) => [t.id, t.state])).toEqual([
            ["asking", "asking"],
            ["working", "working"],
            ["review", "review"],
            ["committed", "review"],
            ["idle", "idle"],
            ["asleep", "asleep"],
        ]);
        expect(snap.counts).toEqual({ asking: 1, working: 1, idle: 4 });
        expect(snap.now).toBe(NOW);
    });

    it("puts the longest-blocked asking agent first and the longest-running working agent first", () => {
        const snap = build([
            agent({ id: "a-short", state: "asking", blockedMs: 1000, ask: ask() }),
            agent({ id: "a-long", state: "asking", blockedMs: 90_000, ask: ask() }),
            agent({ id: "w-short", state: "working", activeMs: 2000 }),
            agent({ id: "w-long", state: "working", activeMs: 600_000 }),
        ]);
        expect(snap.tiles.map((t) => t.id)).toEqual(["a-long", "a-short", "w-long", "w-short"]);
    });

    it("keeps roster order within review, idle and asleep", () => {
        const snap = build([
            agent({ id: "i1" }),
            agent({ id: "s1", sleeping: { since: 1, freedBytes: 1 } }),
            agent({ id: "r1", edited: true }),
            agent({ id: "i2" }),
            agent({ id: "s2", sleeping: { since: 2, freedBytes: 1 } }),
            agent({ id: "r2", committed: true }),
        ]);
        expect(snap.tiles.map((t) => t.id)).toEqual(["r1", "r2", "i1", "i2", "s1", "s2"]);
    });

    it("reads a sleeping agent as asleep even when it has edits", () => {
        const [t] = build([agent({ id: "x", edited: true, sleeping: { since: 5, freedBytes: 1 } })]).tiles;
        expect(t.state).toBe("asleep");
    });

    it("leaves plain terminals and tools out and keeps background agents", () => {
        const snap = build([
            agent({ id: "term", kind: "terminal" }),
            agent({ id: "tool", kind: "terminal", toolId: "lazygit" }),
            agent({ id: "bg", kind: "background", state: "working" }),
            agent({ id: "ag", kind: "agent" }),
            agent({ id: "plain" }),
        ]);
        expect(snap.tiles.map((t) => t.id)).toEqual(["bg", "ag", "plain"]);
        expect(snap.counts).toEqual({ asking: 0, working: 1, idle: 2 });
    });

    it("is empty for an empty roster", () => {
        expect(build([])).toEqual({ now: NOW, counts: { asking: 0, working: 0, idle: 0 }, tiles: [] });
    });

    it("does not mutate the roster", () => {
        const roster = [agent({ id: "i" }), agent({ id: "w", state: "working" })];
        build(roster);
        expect(roster.map((a) => a.id)).toEqual(["i", "w"]);
    });
});

describe("sidecarSnapshot tile fields", () => {
    it("names the project and the runtime with its model", () => {
        const snap = build([
            agent({ id: "c", agent: "claude", model: "opus 5.5", project: "arcterm" }),
            agent({ id: "p", agent: "pi", model: "" }),
            agent({ id: "x", agent: "codex" }),
            agent({ id: "n" }),
        ]);
        const by = Object.fromEntries(snap.tiles.map((t) => [t.id, t]));
        expect(by.c.runtime).toBe("Claude · opus 5.5");
        expect(by.c.project).toBe("arcterm");
        expect(by.p.runtime).toBe("Pi");
        expect(by.x.runtime).toBe("Codex");
        expect(by.n.runtime).toBe("Agent");
        expect(by.n.project).toBeUndefined();
        expect(by.c.name).toBe("c");
    });

    it("carries the context percent, rounded, only when the agent reports one", () => {
        const snap = build([
            agent({ id: "a", usage: { contextpct: 61.4 } }),
            agent({ id: "b", usage: {} }),
            agent({ id: "c" }),
            agent({ id: "d", usage: { contextpct: Number.NaN } }),
        ]);
        const by = Object.fromEntries(snap.tiles.map((t) => [t.id, t]));
        expect(by.a.ctxPct).toBe(61);
        expect(by.b.ctxPct).toBeUndefined();
        expect(by.c.ctxPct).toBeUndefined();
        expect(by.d.ctxPct).toBeUndefined();
    });

    it("takes since from stateSince, else the age fields, else idleSince or sleeping.since", () => {
        const snap = build([
            agent({ id: "ask1", state: "asking", stateSince: 111, blockedMs: 5000, ask: ask() }),
            agent({ id: "ask2", state: "asking", blockedMs: 5000, ask: ask() }),
            agent({ id: "ask3", state: "asking", ask: ask() }),
            agent({ id: "work1", state: "working", stateSince: 222, activeMs: 9000 }),
            agent({ id: "work2", state: "working", activeMs: 9000 }),
            agent({ id: "idle1", idleSince: 333 }),
            agent({ id: "rev1", edited: true, idleSince: 444 }),
            agent({ id: "idle2" }),
            agent({ id: "sl1", idleSince: 1, sleeping: { since: 555, freedBytes: 1 } }),
        ]);
        const by = Object.fromEntries(snap.tiles.map((t) => [t.id, t.since]));
        expect(by.ask1).toBe(111);
        expect(by.ask2).toBe(NOW - 5000);
        expect(by.ask3).toBeUndefined();
        expect(by.work1).toBe(222);
        expect(by.work2).toBe(NOW - 9000);
        expect(by.idle1).toBe(333);
        expect(by.rev1).toBe(444);
        expect(by.idle2).toBeUndefined();
        expect(by.sl1).toBe(555);
    });

    it("gives only an asking agent an ask", () => {
        const snap = build([
            agent({ id: "w", state: "working", ask: ask() }),
            agent({ id: "i", ask: ask() }),
            agent({ id: "a", state: "asking", ask: ask() }),
        ]);
        const by = Object.fromEntries(snap.tiles.map((t) => [t.id, t]));
        expect(by.w.ask).toBeUndefined();
        expect(by.i.ask).toBeUndefined();
        expect(by.a.ask).toBeDefined();
    });
});

describe("sidecarSnapshot asks", () => {
    const askTile = (a: AgentAsk | undefined) => build([agent({ id: "a", state: "asking", ask: a })]).tiles[0].ask!;

    it("answers one single-select question with 1 to 9 options from the tile", () => {
        expect(askTile(ask())).toEqual({
            question: "Which one?",
            options: ["A", "B", "C"],
            answerable: true,
            key: "ask-1",
        });
        const nine = Array.from({ length: 9 }, (_, i) => ({ label: `o${i + 1}` }));
        expect(askTile(ask({ questions: [{ question: "q", options: nine }] })).answerable).toBe(true);
        expect(askTile(ask({ questions: [{ question: "q", options: [{ label: "only" }] }] })).answerable).toBe(true);
    });

    it("does not answer several questions, a multi-select, no options or more than 9 from the tile", () => {
        const opts = [{ label: "A" }, { label: "B" }];
        const two = askTile(
            ask({
                questions: [
                    { question: "first?", options: opts },
                    { question: "second?", options: opts },
                ],
            })
        );
        expect(two.answerable).toBe(false);
        expect(two.question).toBe("first?");
        expect(two.options).toEqual(["A", "B"]);

        expect(askTile(ask({ questions: [{ question: "q", multiSelect: true, options: opts }] })).answerable).toBe(
            false
        );
        expect(askTile(ask({ questions: [{ question: "q", options: [] }] })).answerable).toBe(false);
        expect(askTile(ask({ questions: [{ question: "q" }] })).answerable).toBe(false);
        const ten = Array.from({ length: 10 }, (_, i) => ({ label: `o${i + 1}` }));
        // an ask with no id has nothing an answer could name: it is answered in the main window
        expect(askTile(ask({ askId: undefined })).answerable).toBe(false);
        const tooMany = askTile(ask({ questions: [{ question: "q", options: ten }] }));
        expect(tooMany.answerable).toBe(false);
        expect(tooMany.options).toHaveLength(10);
    });

    it("says what an asking agent with no structured ask waits on, and does not offer to answer it", () => {
        const prompt = build([agent({ id: "p", state: "asking", atPrompt: true })]).tiles[0].ask!;
        expect(prompt.answerable).toBe(false);
        expect(prompt.options).toEqual([]);
        expect(prompt.question).toBe("A permission prompt is waiting in its terminal.");
        const text = build([agent({ id: "t", state: "asking", ask: ask({ questions: [] }) })]).tiles[0].ask!;
        expect(text.answerable).toBe(false);
        expect(text.question).toBe("It asked in its terminal; the choices are there.");
    });

    it("flags sent from the ask's id, and only while that ask is the current one", () => {
        const roster = [
            agent({ id: "a", state: "asking", ask: ask({ askId: "k1" }) }),
            agent({ id: "b", state: "asking", ask: ask({ askId: "k2" }) }),
            agent({ id: "c", state: "asking", ask: ask({ askId: undefined }) }),
        ];
        const by = Object.fromEntries(build(roster, { sent: ["k1", ""] }).tiles.map((t) => [t.id, t]));
        expect(by.a.sent).toBe(true);
        expect(by.b.sent).toBeFalsy();
        expect(by.c.sent).toBeFalsy();
    });
});

describe("wallAgentIds", () => {
    const scope = (over: Partial<CockpitScope> = {}): CockpitScope => ({
        now: NOW,
        dismissed: new Set(),
        backgrounded: new Set(),
        projectFilter: "all",
        liveOnly: false,
        hidden: new Set(),
        lineage: NO_LINEAGE,
        needsYou: new Set(),
        ...over,
    });
    const ids = (agents: AgentVM[], over: Partial<CockpitScope> = {}) => [...wallAgentIds(agents, scope(over))].sort();

    it("shows the asking, the working and the agents idle for under 5 minutes, not the older idle ones", () => {
        const agents = [
            agent({ id: "ask", state: "asking" }),
            agent({ id: "work", state: "working" }),
            agent({ id: "fresh", idleSince: NOW - 60_000 }),
            agent({ id: "old", idleSince: NOW - 6 * 3_600_000 }),
            agent({ id: "never" }),
            agent({ id: "asleep", idleSince: NOW - 2 * 86_400_000, sleeping: { since: NOW - 86_400_000 } } as AgentVM),
        ];
        expect(ids(agents)).toEqual(["ask", "fresh", "work"]);
    });

    it("leaves out a dismissed just-finished agent, the Background lane, the hidden and the terminals", () => {
        const agents = [
            agent({ id: "fresh", idleSince: NOW - 60_000 }),
            agent({ id: "bg", state: "working" }),
            agent({ id: "empty", state: "working" }),
            agent({ id: "term", state: "working", kind: "terminal" } as AgentVM),
            agent({ id: "work", state: "working" }),
        ];
        expect(
            ids(agents, {
                dismissed: new Set([`fresh:${NOW - 60_000}`]),
                backgrounded: new Set(["bg"]),
                hidden: new Set(["empty"]),
            })
        ).toEqual(["work"]);
    });

    it("a dismissal of an earlier idle episode does not hide the new one", () => {
        expect(ids([agent({ id: "a", idleSince: NOW - 1000 })], { dismissed: new Set(["a:123"]) })).toEqual(["a"]);
    });

    it("follows the Cockpit's project filter and Live only", () => {
        const agents = [
            agent({ id: "arc", state: "working", project: "arcterm" }),
            agent({ id: "arc-done", project: "arcterm", idleSince: NOW - 1000 }),
            agent({ id: "thesis", state: "working", project: "mit-thesis" }),
        ];
        expect(ids(agents, { projectFilter: "arcterm" })).toEqual(["arc", "arc-done"]);
        expect(ids(agents, { liveOnly: true })).toEqual(["arc", "thesis"]);
    });

    it("keeps an asking agent whatever the project filter or its lane", () => {
        const agents = [
            agent({ id: "arc", state: "working", project: "arcterm" }),
            agent({ id: "thesis", state: "asking", project: "mit-thesis" }),
            agent({ id: "bg-ask", state: "asking", project: "arcterm" }),
            agent({ id: "bg-work", state: "working", project: "arcterm" }),
        ];
        const shown = ids(agents, { projectFilter: "arcterm", backgrounded: new Set(["bg-ask", "bg-work"]) });
        expect([...shown].sort()).toEqual(["arc", "bg-ask", "thesis"]);
    });
});

// A run in the lineage, as much of it as the wall reads: the roles by agent id and the run's dag status and land.
function runOf(runId: string, over: Partial<RunInfo> = {}): RunInfo {
    return {
        runId,
        channelId: "ch",
        title: `Run ${runId}`,
        project: "arcterm",
        dag: { status: "running", tasks: [] } as unknown as RunInfo["dag"],
        ...over,
    };
}

function lineageOf(roles: Record<string, RunRole>, runs: RunInfo[], origins?: Record<string, string>): Lineage {
    return { roles, runs: Object.fromEntries(runs.map((r) => [r.runId, r])), ...(origins != null ? { origins } : {}) };
}

describe("wallAgentIds: a run's lead", () => {
    const scope = (over: Partial<CockpitScope> = {}): CockpitScope => ({
        now: NOW,
        dismissed: new Set(),
        backgrounded: new Set(),
        projectFilter: "all",
        liveOnly: false,
        hidden: new Set(),
        lineage: NO_LINEAGE,
        needsYou: new Set(),
        ...over,
    });
    const ids = (agents: AgentVM[], over: Partial<CockpitScope> = {}) => [...wallAgentIds(agents, scope(over))].sort();
    const lead = (over: Partial<AgentVM> = {}) =>
        agent({ id: "lead", project: "arcterm", idleSince: NOW - 40 * 60_000, ...over });
    const active = lineageOf({ lead: { kind: "lead", runId: "r1" } }, [runOf("r1")]);

    it("keeps the lead of an active run past the grace: a lead idles between wakes", () => {
        expect(ids([lead()])).toEqual([]);
        expect(ids([lead()], { lineage: active })).toEqual(["lead"]);
    });

    it("keeps it past a dismissal and Live only", () => {
        const dismissed = new Set([`lead:${NOW - 40 * 60_000}`]);
        expect(ids([lead()], { lineage: active, dismissed })).toEqual(["lead"]);
        expect(ids([lead()], { lineage: active, liveOnly: true })).toEqual(["lead"]);
        // a plain idle agent past the grace is still gone under the same scope
        expect(ids([agent({ id: "plain", idleSince: NOW - 40 * 60_000 })], { lineage: active })).toEqual([]);
    });

    it("keeps it under the project filter, and not from the Background lane", () => {
        expect(ids([lead()], { lineage: active, projectFilter: "arcterm" })).toEqual(["lead"]);
        expect(ids([lead()], { lineage: active, projectFilter: "mit-thesis" })).toEqual([]);
        expect(ids([lead()], { lineage: active, backgrounded: new Set(["lead"]) })).toEqual([]);
    });

    it("leaves out a terminal and an agent with nothing to show, as for any agent", () => {
        expect(ids([lead({ kind: "terminal" })], { lineage: active })).toEqual([]);
        expect(ids([lead()], { lineage: active, hidden: new Set(["lead"]) })).toEqual([]);
    });

    it("lets go of a lead once its run's card is let go: a landed, cancelled or never-planned run", () => {
        const landed = lineageOf({ lead: { kind: "lead", runId: "r1" } }, [
            runOf("r1", { dag: { status: "done" } as unknown as RunInfo["dag"], land: { state: "landed" } as never }),
        ]);
        const cancelled = lineageOf({ lead: { kind: "lead", runId: "r1" } }, [
            runOf("r1", { dag: { status: "cancelled" } as unknown as RunInfo["dag"] }),
        ]);
        const unplanned = lineageOf({ lead: { kind: "lead", runId: "r1" } }, [runOf("r1", { dag: undefined })]);
        expect(ids([lead()], { lineage: landed })).toEqual([]);
        expect(ids([lead()], { lineage: cancelled })).toEqual([]);
        expect(ids([lead()], { lineage: unplanned })).toEqual([]);
    });

    it("keeps the lead of a finished run whose land is still under way or held, not a dismissed one", () => {
        const done = (land: object) =>
            lineageOf({ lead: { kind: "lead", runId: "r1" } }, [
                runOf("r1", { dag: { status: "done" } as unknown as RunInfo["dag"], land: land as never }),
            ]);
        expect(ids([lead()], { lineage: done({ state: "held" }) })).toEqual(["lead"]);
        expect(ids([lead()], { lineage: done({ state: "queued" }) })).toEqual(["lead"]);
        expect(ids([lead()], { lineage: done({ state: "held", dismissed: true }) })).toEqual([]);
    });

    it("takes one lead a run: the tab the run names now, not one a relaunch left behind", () => {
        const roles: Record<string, RunRole> = {
            old: { kind: "lead", runId: "r1" },
            new: { kind: "lead", runId: "r1" },
        };
        const lineage = lineageOf(roles, [runOf("r1", { leadTabIds: ["new"] })]);
        const agents = [
            agent({ id: "old", idleSince: NOW - 40 * 60_000 }),
            agent({ id: "new", idleSince: NOW - 40 * 60_000 }),
        ];
        expect(ids(agents, { lineage })).toEqual(["new"]);
    });
});

describe("wallAgentIds: a run's workers", () => {
    const scope = (over: Partial<CockpitScope> = {}): CockpitScope => ({
        now: NOW,
        dismissed: new Set(),
        backgrounded: new Set(),
        projectFilter: "all",
        liveOnly: false,
        hidden: new Set(),
        lineage: NO_LINEAGE,
        needsYou: new Set(),
        ...over,
    });
    const ids = (agents: AgentVM[], over: Partial<CockpitScope> = {}) => [...wallAgentIds(agents, scope(over))].sort();
    const lineage = lineageOf(
        {
            lead: { kind: "lead", runId: "r1" },
            w1: { kind: "worker", leadRunId: "r1", taskId: "t-1" },
            w2: { kind: "worker", leadRunId: "r1", taskId: "t-2" },
            verifier: { kind: "stage", leadRunId: "r1", stageRole: "verifier" },
        },
        [runOf("r1", { leadTabIds: ["lead"] })],
        { helper: "lead" }
    );
    const roster = (over: Record<string, Partial<AgentVM>> = {}) => [
        agent({ id: "lead", state: "working", ...over.lead }),
        agent({ id: "w1", state: "working", ...over.w1 }),
        agent({ id: "w2", idleSince: NOW - 60_000, ...over.w2 }),
        agent({ id: "verifier", idleSince: NOW - 60_000, ...over.verifier }),
        agent({ id: "helper", state: "working", ...over.helper }),
    ];

    it("gives a worker no line while all is well: working, just finished, or a stage session", () => {
        // with no lineage they are plain agents, and each shows by the ordinary rules
        expect(ids(roster())).toEqual(["helper", "lead", "verifier", "w1", "w2"]);
        // helper has no role: a `wsh agents start` worker (origins only) keeps its line (decision 8)
        expect(ids(roster(), { lineage })).toEqual(["helper", "lead"]);
    });

    it("gives a worker that asks a line, past the project filter, the lane and the grace", () => {
        const asking = roster({ w1: { state: "asking", project: "elsewhere" } });
        expect(ids(asking, { lineage, projectFilter: "arcterm", backgrounded: new Set(["w1"]) })).toContain("w1");
    });

    it("gives a worker in needsYou a line until it is not, past the filter, the lane and the grace", () => {
        const agents = roster({ w2: { idleSince: NOW - 3_600_000, project: "elsewhere" } });
        const scoped = { lineage, projectFilter: "arcterm", backgrounded: new Set(["w2"]) };
        expect(ids(agents, scoped)).not.toContain("w2");
        expect(ids(agents, { ...scoped, needsYou: new Set(["w2"]) })).toContain("w2");
        expect(ids(agents, { ...scoped, needsYou: new Set() })).not.toContain("w2");
    });

    it("counts a stage session as a worker: its role is not lead", () => {
        expect(ids(roster(), { lineage })).not.toContain("verifier");
        expect(ids(roster(), { lineage, needsYou: new Set(["verifier"]) })).toContain("verifier");
    });

    it("still leaves out a terminal and an agent with nothing to show", () => {
        const needs = new Set(["w1", "w2"]);
        const agents = roster({ w1: { kind: "terminal" } as Partial<AgentVM> });
        expect(ids(agents, { lineage, needsYou: needs, hidden: new Set(["w2"]) })).toEqual(["helper", "lead"]);
    });

    it("keeps an agent in needsYou that is no worker to the ordinary rules", () => {
        const plain = [agent({ id: "plain", idleSince: NOW - 3_600_000 })];
        expect(ids(plain, { lineage, needsYou: new Set(["plain"]) })).toEqual([]);
    });
});

describe("scopeTiles", () => {
    it("keeps the named tiles in order and the whole roster's counts", () => {
        const snap = build([
            agent({ id: "a", state: "working" }),
            agent({ id: "b" }),
            agent({ id: "c", state: "asking" }),
        ]);
        const scoped = scopeTiles(snap, new Set(["a", "c"]));
        expect(scoped.tiles.map((t) => t.id)).toEqual(["c", "a"]);
        expect(scoped.counts).toEqual(snap.counts);
    });
});

describe("listTiles", () => {
    const t = (id: string, state: SidecarTileState, failed = false): SidecarTile => ({
        id,
        name: id,
        runtime: "Claude",
        state,
        ...(failed ? { failed } : {}),
    });
    const ids = (tiles: SidecarTile[], waiting: string[] = [], runLeads: string[] = []) =>
        listTiles(tiles, new Set(waiting), new Set(runLeads)).map((x) => x.id);

    it("keeps every awake tile in the snapshot's order when nothing ranks higher", () => {
        const tiles = [t("a", "working"), t("b", "review"), t("c", "idle")];
        expect(listTiles(tiles, new Set(), new Set())).toEqual(tiles);
    });

    it("puts failed, asking and waiting first, then working and a run's lead, then review and idle", () => {
        // in the snapshot's own order: asking, working, review, idle
        const tiles = [
            t("a1", "asking"),
            t("w1", "working"),
            t("w2", "working"),
            t("f1", "working", true),
            t("w3", "working"),
            t("r1", "review"),
            t("q1", "review"),
            t("r2", "review"),
            t("lead", "idle"),
            t("i1", "idle"),
            t("i2", "idle"),
        ];
        // q1 has a question row: it waits on you; lead leads an active run, so it stands after the working agents
        expect(ids(tiles, ["q1"], ["lead"])).toEqual([
            "a1",
            "f1",
            "q1",
            "w1",
            "w2",
            "w3",
            "lead",
            "r1",
            "r2",
            "i1",
            "i2",
        ]);
    });

    it("keeps each group in the order it was given", () => {
        const tiles = [t("w2", "working"), t("w1", "working"), t("i2", "idle"), t("i1", "idle")];
        expect(ids(tiles)).toEqual(["w2", "w1", "i2", "i1"]);
    });

    it("ranks a failed lead with the failed, whatever its run says", () => {
        expect(ids([t("w", "working"), t("lead", "idle", true)], [], ["lead"])).toEqual(["lead", "w"]);
    });

    it("leaves asleep agents out", () => {
        expect(ids([t("s1", "asleep"), t("w1", "working"), t("s2", "asleep")])).toEqual(["w1"]);
        // even one that waits on you or leads a run: asleep is not awake
        expect(ids([t("s1", "asleep")], ["s1"], ["s1"])).toEqual([]);
    });

    it("has no limit: 16 awake agents all have a line", () => {
        const tiles = Array.from({ length: 16 }, (_, i) => t(`w${i}`, i % 2 === 0 ? "working" : "idle"));
        expect(listTiles(tiles, new Set(), new Set())).toHaveLength(16);
        const many = [...Array.from({ length: 20 }, (_, i) => t(`w${i}`, "working")), t("a1", "asking")];
        const out = ids(many);
        expect(out).toHaveLength(21);
        expect(out[0]).toBe("a1");
    });

    it("does not mutate the tiles it is given", () => {
        const tiles = [t("w1", "working"), t("a1", "asking")];
        listTiles(tiles, new Set(), new Set());
        expect(tiles.map((x) => x.id)).toEqual(["w1", "a1"]);
    });
});
