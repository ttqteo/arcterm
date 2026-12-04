// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { ProjectTreeRow } from "./agentsidebarmodel";
import type { AgentVM } from "./agentsviewmodel";
import type { AgentTreeRow } from "./agenttreemodel";
import {
    nestedRunIds,
    openedNext,
    openedPruned,
    originLitTargets,
    parseRunOpened,
    runEndedAt,
    runMarks,
    runOriginAgents,
    sameTargets,
    type AgentRun,
    type RunOpened,
} from "./runoriginasleep";

const agent = (id: string, over: Partial<AgentVM> = {}): AgentVM =>
    ({ id, name: id, task: "", state: "idle", agent: "claude", ...over }) as AgentVM;

const run = (oid: string, over: Partial<AgentRun> = {}): AgentRun => ({
    oid,
    status: "executing",
    phases: [],
    ...over,
});

describe("runOriginAgents", () => {
    const roster = [agent("a", { transcriptPath: "/t/a.jsonl" }), agent("b")];

    it("names the agent whose tab started the run, and the one whose brainstorm names it", () => {
        const map = runOriginAgents(
            [run("r1", { origintabid: "a" }), run("r2", { origintabid: "b" })],
            { b: "r3", gone: "r4" },
            roster
        );
        expect([...map]).toEqual([
            ["r1", "a"],
            ["r2", "b"],
            ["r3", "b"],
        ]);
    });
    it("leaves out a run whose origin tab is off the roster, and one an earlier session in the tab started", () => {
        const map = runOriginAgents(
            [
                run("r1", { origintabid: "closed" }),
                run("r2", { origintabid: "a", origintranscript: "/t/earlier.jsonl" }),
                run("r3", { origintabid: "a", origintranscript: "/t/a.jsonl" }),
            ],
            {},
            roster
        );
        expect([...map]).toEqual([["r3", "a"]]);
    });
    it("keeps the origin tab when a brainstorm names the same run", () => {
        expect([...runOriginAgents([run("r1", { origintabid: "a" })], { b: "r1" }, roster)]).toEqual([["r1", "a"]]);
    });
});

describe("nestedRunIds", () => {
    it("is the run of each agent lineage nests under the agent that started it", () => {
        const roster = [agent("s"), agent("q", { runId: "run-q" }), agent("w", { runId: "run-w" })];
        expect([...nestedRunIds(roster, { q: "s" })]).toEqual(["run-q"]);
        expect(nestedRunIds(roster, undefined).size).toBe(0);
    });
});

describe("runEndedAt", () => {
    it("reads completedts, then cancelledts, then the latest phase's end; nothing while the run goes", () => {
        expect(runEndedAt(run("r", { status: "executing", completedts: 5 }))).toBeUndefined();
        expect(runEndedAt(run("r", { status: "done", completedts: 50, cancelledts: 40 }))).toBe(50);
        expect(runEndedAt(run("r", { status: "cancelled", cancelledts: 40 }))).toBe(40);
        expect(
            runEndedAt(
                run("r", {
                    status: "failed",
                    phases: [
                        { kind: "a", state: "done", donets: 10 },
                        { kind: "b", state: "failed", donets: 30 },
                    ],
                })
            )
        ).toBe(30);
        expect(runEndedAt(run("r", { status: "failed" }))).toBeUndefined();
    });
});

describe("runMarks", () => {
    const opened: RunOpened = { since: 100, at: { a: 500 } };
    const origins = new Map([
        ["go", "a"],
        ["done-old", "a"],
        ["done-new", "b"],
        ["quick", "c"],
        ["nested", "d"],
        ["approve-quick", "e"],
        ["queued", "f"],
    ]);

    it("marks an agent running while one of its runs is not terminal", () => {
        const m = runMarks([run("go")], origins, new Set(), opened);
        expect([...m.running]).toEqual(["a"]);
        expect(m.held.size).toBe(0);
    });
    it("holds an agent whose run ended after it was last opened, and none whose run ended before", () => {
        const m = runMarks(
            [
                run("done-old", { status: "done", completedts: 400 }),
                run("done-new", { status: "failed", completedts: 300 }),
            ],
            origins,
            new Set(),
            opened
        );
        // a was opened at 500, after its run ended at 400; b was never opened since its run ended at 300
        expect([...m.held]).toEqual(["b"]);
    });
    it("marks nothing for a run that ended before the bookkeeping first ran", () => {
        const m = runMarks([run("done-new", { status: "done", completedts: 50 })], origins, new Set(), opened);
        expect(m.held.size).toBe(0);
    });
    it("holds an agent with a run still going once another of its runs ended: the result wins", () => {
        const m = runMarks(
            [run("go"), run("done-old", { status: "cancelled", cancelledts: 900 })],
            origins,
            new Set(),
            opened
        );
        expect([...m.held]).toEqual(["a"]);
        expect(m.running.size).toBe(0);
    });
    it("leaves out a run nesting under its origin's row: a quick run from `wsh runs start`, or one lineage nests", () => {
        const m = runMarks(
            [
                run("quick", { mode: "quick", origintabid: "c" }),
                run("nested", { mode: "orchestrator", origintabid: "d" }),
                run("approve-quick", { mode: "quick" }),
            ],
            origins,
            new Set(["nested"]),
            opened
        );
        // the quick run Approve started has no origin tab and never nests: it counts
        expect([...m.running]).toEqual(["e"]);
    });
    it("leaves out a run with no origin agent", () => {
        expect(runMarks([run("stray")], origins, new Set(), opened)).toEqual({ running: new Set(), held: new Set() });
    });
});

describe("the opened bookkeeping", () => {
    const prev: RunOpened = { since: 100, at: { a: 200 } };

    it("records a held agent as opened when it is the one open", () => {
        expect(openedNext(prev, new Set(["b"]), "b", 900)).toEqual({ since: 100, at: { a: 200, b: 900 } });
    });
    it("records nothing for an agent opened before its run ended, or with none open", () => {
        expect(openedNext(prev, new Set(), "b", 900)).toBe(prev);
        expect(openedNext(prev, new Set(["b"]), null, 900)).toBe(prev);
    });
    it("opening before the end does not count: the run ending later holds the agent again", () => {
        const before = openedNext(prev, new Set(), "b", 300);
        const m = runMarks([run("r", { status: "done", completedts: 400 })], new Map([["r", "b"]]), new Set(), before);
        expect([...m.held]).toEqual(["b"]);
    });
    it("drops the agents gone from the roster", () => {
        expect(openedPruned(prev, new Set(["a"]))).toBe(prev);
        expect(openedPruned(prev, new Set(["z"]))).toEqual({ since: 100, at: {} });
    });
    it("parses what it stored, and reads anything broken as none", () => {
        expect(parseRunOpened({ since: 5, at: { a: 7, b: "x" } })).toEqual({ since: 5, at: { a: 7 } });
        expect(parseRunOpened({ at: {} })).toBeNull();
        expect(parseRunOpened("nope")).toBeNull();
        expect(parseRunOpened(null)).toBeNull();
    });
});

describe("originLitTargets", () => {
    const roots = new Map<string, string>();
    const parent = (id: string, project: string): ProjectTreeRow => ({ kind: "parent", agent: agent(id), project });
    const group = (project: string, open: boolean, over: Partial<Extract<ProjectTreeRow, { kind: "group" }>> = {}) =>
        ({
            kind: "group",
            project,
            agents: 1,
            terminals: 0,
            services: 0,
            attn: 0,
            running: 0,
            open,
            ...over,
        }) as ProjectTreeRow;
    const treeGroup = (project: string): AgentTreeRow => ({ kind: "group", project, count: 1, attn: 0, running: 0 });
    const treeParent = (id: string, project: string): AgentTreeRow => ({ kind: "parent", agent: agent(id), project });

    it("lights an agent's own row while it is drawn, the one open above its folded group too", () => {
        const rows = [
            group("p", true),
            parent("a", "p"),
            parent("s1", "p"),
            { kind: "asleep", project: "p", count: 2, ids: ["s1", "s2"], open: false } as ProjectTreeRow,
        ];
        expect([...originLitTargets(rows, [], roots)]).toEqual([
            ["a", "agent:a"],
            ["s1", "agent:s1"],
            ["s2", "asleep:p"],
        ]);
    });
    it("lights a Flat line's sleepers by the line, and the * row's by it only while it is folded", () => {
        const star = (open: boolean, ids: string[]) =>
            ({ kind: "asleep", project: "*", count: ids.length, ids, open }) as ProjectTreeRow;
        const line = (p: string, open: boolean, ids: string[]) =>
            ({ kind: "asleep", project: `*:${p}`, count: ids.length, ids, open, label: p, nest: 1 }) as ProjectTreeRow;
        expect([...originLitTargets([star(false, ["s1", "s2"])], [], roots)]).toEqual([
            ["s1", "asleep:*"],
            ["s2", "asleep:*"],
        ]);
        expect([
            ...originLitTargets(
                [star(true, ["s1", "s2"]), line("p", false, ["s1"]), line("q", true, ["s2"])],
                [],
                roots
            ),
        ]).toEqual([["s1", "asleep:*:p"]]);
    });
    it("lights the folded folder that hides the agent, a folder of sleepers only too", () => {
        const rows = [group("p", false), group("q", false, { sleepers: { count: 1, ids: ["s"] } })];
        const tree = [treeGroup("p"), treeParent("a", "p"), treeGroup("q"), treeParent("s", "q")];
        expect([...originLitTargets(rows, tree, roots)]).toEqual([
            ["s", "folder:q"],
            ["a", "folder:p"],
        ]);
    });
    it("compares targets by their entries", () => {
        expect(sameTargets(new Map([["a", "x"]]), new Map([["a", "x"]]))).toBe(true);
        expect(sameTargets(new Map([["a", "x"]]), new Map([["a", "y"]]))).toBe(false);
        expect(sameTargets(new Map(), new Map([["a", "y"]]))).toBe(false);
    });
});
