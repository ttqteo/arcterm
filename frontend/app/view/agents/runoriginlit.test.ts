// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { ProjectTreeRow } from "./agentsidebarmodel";
import type { AgentVM } from "./agentsviewmodel";
import type { AgentTreeRow } from "./agenttreemodel";
import { originLitTargets, runOriginAgents, sameTargets, type AgentRun } from "./runoriginlit";

const agent = (id: string, over: Partial<AgentVM> = {}): AgentVM =>
    ({ id, name: id, task: "", state: "idle", agent: "claude", ...over }) as AgentVM;

const run = (oid: string, over: Partial<AgentRun> = {}): AgentRun => ({ oid, ...over });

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

    it("lights an agent's own row while it is drawn, a sleeping one's too", () => {
        const rows = [group("p", true), parent("a", "p"), parent("s", "p")];
        expect([...originLitTargets(rows, [], roots)]).toEqual([
            ["a", "agent:a"],
            ["s", "agent:s"],
        ]);
    });
    it("lights the folded folder that hides the agent", () => {
        const rows = [group("p", false), group("q", false)];
        const tree = [treeGroup("p"), treeParent("a", "p"), treeGroup("q"), treeParent("s", "q")];
        expect([...originLitTargets(rows, tree, roots)]).toEqual([
            ["a", "folder:p"],
            ["s", "folder:q"],
        ]);
    });
    it("compares targets by their entries", () => {
        expect(sameTargets(new Map([["a", "x"]]), new Map([["a", "x"]]))).toBe(true);
        expect(sameTargets(new Map([["a", "x"]]), new Map([["a", "y"]]))).toBe(false);
        expect(sameTargets(new Map(), new Map([["a", "y"]]))).toBe(false);
    });
});
