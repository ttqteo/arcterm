// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pure: the agent that started a run, and the row a hovered run lights for it. A run is an agent's when its origintabid
// is the agent's tab (`wsh runs start`), or it is the run the agent's brainstorm.json names (Approve). Hovering a run's
// row lights its origin's row, or the folded folder that holds it. No React, no Wave runtime.

import { treeFolder, type ProjectTreeRow } from "./agentsidebarmodel";
import type { AgentVM } from "./agentsviewmodel";
import type { AgentTreeRow } from "./agenttreemodel";

/** The fields of a run read here. */
export type AgentRun = Pick<Run, "oid" | "origintabid" | "origintranscript">;

/** Pure: run id -> the agent on the roster that started it. A run's origin tab names it while its origin transcript is
 *  the agent's (a tab outlives its session: a run another session in it started is not this one's, as runsStartedBy
 *  reads it); else the agent whose brainstorm names the run (`brainstormRuns`, agent id -> its brainstorm.json `run`),
 *  which an Approve run carries no origin tab for. */
export function runOriginAgents(
    runs: readonly Pick<AgentRun, "oid" | "origintabid" | "origintranscript">[],
    brainstormRuns: Readonly<Record<string, string | null | undefined>>,
    roster: readonly Pick<AgentVM, "id" | "transcriptPath">[]
): Map<string, string> {
    const byId = new Map(roster.map((a) => [a.id, a]));
    const out = new Map<string, string>();
    for (const r of runs) {
        const agent = r.origintabid ? byId.get(r.origintabid) : undefined;
        if (agent == null) {
            continue;
        }
        if (r.origintranscript && agent.transcriptPath && r.origintranscript !== agent.transcriptPath) {
            continue;
        }
        out.set(r.oid, agent.id);
    }
    for (const [agentId, runId] of Object.entries(brainstormRuns)) {
        if (runId && byId.has(agentId) && !out.has(runId)) {
            out.set(runId, agentId);
        }
    }
    return out;
}

/** Pure: the row a hovered run's origin agent lights, by agent id: `agent:<id>` for its own row, `folder:<project>` for
 *  the folded folder that holds it. `rows` is projectTree's output, `tree` the buildAgentTree rows it was built from
 *  (which say an agent's folder while a fold hides its row), `roots` the folders' roots. An agent with neither is not in
 *  the map, and lights nothing. */
export function originLitTargets(
    rows: readonly ProjectTreeRow[],
    tree: readonly AgentTreeRow[],
    roots: ReadonlyMap<string, string>
): Map<string, string> {
    const out = new Map<string, string>();
    for (const r of rows) {
        if ("agent" in r && r.agent != null && !out.has(r.agent.id)) {
            out.set(r.agent.id, `agent:${r.agent.id}`);
        }
    }
    const folded = new Set(rows.flatMap((r) => (r.kind === "group" && !r.open ? [r.project] : [])));
    if (folded.size > 0) {
        let folder = "";
        for (const r of tree) {
            if (r.kind === "group") {
                folder = treeFolder(r.project, roots);
            } else if ("agent" in r && r.agent != null && folded.has(folder) && !out.has(r.agent.id)) {
                out.set(r.agent.id, `folder:${folder}`);
            }
        }
    }
    return out;
}

/** Pure: the same targets, compared by their entries, so the store writes only a change. */
export function sameTargets(a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string>): boolean {
    if (a.size !== b.size) {
        return false;
    }
    for (const [k, v] of a) {
        if (b.get(k) !== v) {
            return false;
        }
    }
    return true;
}
