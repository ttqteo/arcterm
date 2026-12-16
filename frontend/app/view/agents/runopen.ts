// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Opening a run from an agent (a brainstorm's tree line, its pane's Open run, Chat's run card): the run shows in the
// Agent tree first, under its lead's row with its lanes unfolded, the lead selected, rather than sending the person to
// Jarvis. A run with no tab in the tree (its lead closed, every task queued or done) opens in Jarvis as before.
//
// A run an initiative's conductor started nests under the conductor's row (conductorEffort), so its fold opens too, or the
// row would stay hidden under the folded conductor (docs/superpowers/specs/2026-12-16-kael-sync-conductor-tree-row-design.md, D4).

import { globalStore } from "@/app/store/jotaiStore";
import { openTarget } from "@/app/view/jarvis/openref";
import type { AgentsViewModel } from "./agents";
import { runTreeAgent } from "./runlineage";
import { openRunFold } from "./runlineagestore";

export async function openRunFromAgent(model: AgentsViewModel, runId: string): Promise<void> {
    const lineage = globalStore.get(model.lineageAtom);
    const agents = globalStore.get(model.agentsAtom);
    const agent = runTreeAgent(lineage, agents, runId);
    if (agent == null) {
        await openTarget(model, { kind: "run", runId });
        return;
    }
    openRunFold(runId);
    const effortId = lineage.runs[runId]?.conductorEffort;
    if (effortId) {
        // every conductor tab on that initiative: two flagged for one initiative can both hold the fold key a row reads.
        // A tab that holds no runs has no fold to open, so opening its key changes nothing
        for (const a of agents) {
            if (a.conductor && a.effortId === effortId) {
                openRunFold(a.id);
            }
        }
    }
    await openTarget(model, { kind: "agent", tabId: agent.id });
}
