// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Where a plan-review attention item opens: the agent that works the initiative while one is still open, else the
// initiative. One resolver, so the Needs you strip, the Brief's queue, the palette and Sprout's peek all land the
// same place. Pure: no React, no Wave runtime imports.

import type { AgentVM } from "@/app/view/agents/agentsviewmodel";
import { openAgentFor } from "./initiativework";

/** Pure: the live agent a plan-review item is about, or undefined for any other kind, an item that names no
 *  initiative, or an initiative no agent is open on. The session that proposed the plan (the item's proposeroref)
 *  wins while it is open, an engine worker included. Else "the session on this initiative" is openAgentFor's rule: a
 *  run's agents and plain terminals are not it, and among the rest the one that needs you, then the busy one, then
 *  the most recently idle wins, so with several open the newest is the one that opens. */
export function planReviewAgent(item: AttentionItem, roster: ReadonlyArray<AgentVM>): AgentVM | undefined {
    if (item?.kind !== "plan-review" || !item.effortoid) {
        return undefined;
    }
    const proposer = item.proposeroref?.startsWith("agent:") ? item.proposeroref.slice("agent:".length) : "";
    const byProposer = proposer ? roster.find((a) => a.id === proposer && a.kind !== "terminal") : undefined;
    return byProposer ?? openAgentFor(item.effortoid, [...roster]);
}

/** Pure: how many chunks wait for a decision on each live agent's plan, by agent id, for the agent tree's "N to review"
 *  chip. Each plan-review item goes to the agent planReviewAgent names, so one row carries it, the row the Needs you
 *  strip opens; an agent on two initiatives with plans adds them up. The count is the item's own ("3 proposed"); an
 *  item whose text names none counts 1, so the chip still shows. */
export function planReviewsByAgent(
    items: ReadonlyArray<AttentionItem>,
    roster: ReadonlyArray<AgentVM>
): Map<string, number> {
    const out = new Map<string, number>();
    for (const item of items ?? []) {
        const agent = planReviewAgent(item, roster);
        if (agent == null) {
            continue;
        }
        const n = Number(/^(\d+) proposed/.exec(item.text ?? "")?.[1] ?? 1) || 1;
        out.set(agent.id, (out.get(agent.id) ?? 0) + n);
    }
    return out;
}

/** Pure: the oref a plan-review item opens: `agent:<id>` when its agent is still open, else the item's own (the
 *  initiative). */
export function planReviewORef(item: AttentionItem, roster: ReadonlyArray<AgentVM>): string {
    const agent = planReviewAgent(item, roster);
    return agent != null ? `agent:${agent.id}` : (item.oref ?? "");
}
