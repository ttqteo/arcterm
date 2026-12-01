// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { AgentVM } from "./agentsviewmodel";
import type { AgentTreeRow } from "./agenttreemodel";
import { pinAgentRows, pinnedAgentIds } from "./pinmodel";

type Row = Exclude<AgentTreeRow, { kind: "group" }>;

const vm = (id: string): AgentVM => ({ id, name: id, task: "", state: "idle", project: "p" });
const parent = (id: string, depth?: number): Row => ({ kind: "parent", agent: vm(id), project: "p", depth });
const check = (id: string): Row => ({
    kind: "check",
    agent: vm(id),
    project: "p",
    stageRole: "judge",
    state: "reading",
});
const ids = (rows: Row[]) => rows.map((r) => ("agent" in r && r.agent != null ? r.agent.id : r.kind));

describe("pinnedAgentIds", () => {
    it("names the agents whose session is pinned, by the session id in their transcript's name", () => {
        const marks = { s1: 10 };
        const agents = [
            { id: "a", transcriptPath: "/x/projects/p/s1.jsonl" },
            { id: "b", transcriptPath: "/x/projects/p/s2.jsonl" },
            { id: "c" }, // no transcript yet: no session to pin
        ];
        expect([...pinnedAgentIds(marks, agents)]).toEqual(["a"]);
    });
});

describe("pinAgentRows", () => {
    it("moves the pinned agents to the top in the order they had, each with what nests under it", () => {
        const rows = [parent("a"), parent("b"), parent("b-waiter", 1), check("b-judge"), parent("c"), parent("d")];
        expect(ids(pinAgentRows(rows, new Set(["d", "b"])))).toEqual(["b", "b-waiter", "b-judge", "d", "a", "c"]);
    });

    it("leaves a pinned agent nested under another where it is, and a run's rows never move", () => {
        const run = { runId: "r" } as never;
        const lead: Row = { kind: "lead", agent: vm("lead"), project: "p", run, open: true, live: 1 };
        const rows = [lead, parent("a"), parent("n", 1), parent("b")];
        expect(ids(pinAgentRows(rows, new Set(["n", "lead"])))).toEqual(["lead", "a", "n", "b"]);
    });

    it("returns the rows as they were with nothing pinned", () => {
        const rows = [parent("a"), parent("b")];
        expect(pinAgentRows(rows, new Set())).toEqual(rows);
    });
});
