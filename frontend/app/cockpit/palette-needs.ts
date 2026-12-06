// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pure model for the palette's Needs you scope: attention items grouped by what they ask of the user, with
// an ask resolved to its roster agent so its options can be answered inline.

import type { AgentVM } from "@/app/view/agents/agentsviewmodel";
import { parseDocReview } from "@/app/view/agents/docreview";
import { INITIATIVE_KINDS } from "@/app/view/jarvis/attentionact";
import { planReviewAgent } from "@/app/view/jarvis/planreviewtarget";

export type NeedsGroup = "stopped" | "asks" | "reviews" | "plan" | "blocked" | "due" | "bugs";

export const NEEDS_GROUP_LABELS: Record<NeedsGroup, string> = {
    stopped: "Stopped",
    asks: "Asks",
    reviews: "Reviews",
    plan: "Plan to review",
    blocked: "Blocked",
    due: "Due",
    bugs: "Báo lỗi",
};

// a plan to review waits on you before any work starts, so it reads after the asks and reviews that hold a
// running agent; a chunk that came due blocks nothing, and neither do the waiting bug reports, so they read last
// a Clean Slate in force goes first: everything it stopped waits on its one Resume
const GROUP_ORDER: NeedsGroup[] = ["stopped", "asks", "reviews", "plan", "blocked", "due", "bugs"];

// anything not named here lands in Blocked, so nothing the badge counts is missing from the scope
const KIND_GROUP: Record<string, NeedsGroup> = {
    ask: "asks",
    escalation: "asks",
    "dag-gate": "reviews",
    "plan-review": "plan",
    "learn-proposal": "reviews",
    council: "reviews",
    // the ideas a scan found in the sessions wait on a look and a Keep or Drop, like a learned rule's accept
    "session-ideas": "reviews",
    // an orphaned worker's answer waits on a read and an Acknowledge, and holds nothing up
    "worker-orphan": "reviews",
    // a conductor's check-in waits on a Keep going or a Stop, its finished report on a read and an Acknowledge, and an
    // initiative that finished on its own branch on a read and its Merge; a paused one stays stopped until its Resume, like
    // the Clean Slate's
    "initiative-checkin": "reviews",
    "initiative-done": "reviews",
    "initiative-review": "reviews",
    "initiative-paused": "stopped",
    "chunk-due": "due",
    "bug-reports": "bugs",
    "clean-slate": "stopped",
};

// pkg/jarvis/attention.go keys an ask as "ask:" + its block oref, standalone or in a channel
const ASK_BLOCK_PREFIX = "ask:block:";

export interface NeedsRow {
    item: AttentionItem;
    group: NeedsGroup;
    agent?: AgentVM; // an ask resolved to its roster agent
    planAgent?: AgentVM; // a plan to review resolved to the open agent on its initiative (planreviewtarget.ts)
    review: boolean; // the agent's ask is a doc review (parseDocReview)
    options: string[]; // inline answer labels; [] = no inline answer, Enter opens the agent at its question
}

export function askAgent(item: AttentionItem, agents: AgentVM[]): AgentVM | undefined {
    if (item.kind !== "ask" || !item.key.startsWith(ASK_BLOCK_PREFIX)) {
        return undefined;
    }
    const blockId = item.key.slice(ASK_BLOCK_PREFIX.length);
    return agents.find((a) => a.blockId === blockId);
}

// a multi-question or multi-select ask can't be answered by one digit; it opens the agent instead
function inlineOptions(agent: AgentVM | undefined): string[] {
    const qs = agent?.ask?.questions ?? [];
    if (qs.length !== 1 || qs[0].multiSelect) {
        return [];
    }
    return (qs[0].options ?? []).map((o) => o.label);
}

/** The labels one key answers an ask with: one single-select question that is not a doc review. [] otherwise, and the
 *  ask is answered in its agent. Shared with the creature's peek (petpeekmodel.ts). */
export function inlineAnswerOptions(agent: AgentVM | undefined): string[] {
    return agent != null && parseDocReview(agent.ask) != null ? [] : inlineOptions(agent);
}

export function needsRows(items: AttentionItem[], agents: AgentVM[]): NeedsRow[] {
    return items.map((item) => {
        const agent = askAgent(item, agents);
        const review = agent != null && parseDocReview(agent.ask) != null;
        const group = review ? "reviews" : (KIND_GROUP[item.kind] ?? "blocked");
        const planAgent = planReviewAgent(item, agents);
        return {
            item,
            group,
            agent,
            ...(planAgent != null ? { planAgent } : {}),
            review,
            options: inlineAnswerOptions(agent),
        };
    });
}

export function needsGroups(rows: NeedsRow[]): { group: NeedsGroup; rows: NeedsRow[] }[] {
    return GROUP_ORDER.map((group) => ({ group, rows: rows.filter((r) => r.group === group) })).filter(
        (g) => g.rows.length > 0
    );
}

export type NeedsTarget =
    | { kind: "agent"; agentId: string } // at its question
    | { kind: "review"; agentId: string } // the agent, with its doc review open
    | { kind: "dag"; channelId: string; runId: string; dagId: string; taskId?: string }
    | { kind: "run"; channelId: string; runId: string }
    | { kind: "channel"; channelId: string }
    | { kind: "effort"; effortId: string } // a due chunk's initiative, or a plan to review whose agent is gone
    | { kind: "council"; councilId: string } // a council paused after step 1, on its Discussion
    | { kind: "sessionideas" } // the ideas a scan found in the sessions: the Brief's From your sessions region
    | { kind: "cleanslate" } // the Clean Slate in force: its report dialog, with Resume
    | { kind: "cockpit" }; // a learned rule: the Cockpit's Needs you, where it is accepted, edited or dismissed

// Where Enter on a Needs you row lands. A dag item's key names its dag ("dag-gate:<dag>[:<task>]",
// "dag-blocked:<dag>", pkg/jarvis/attention.go); an ask whose agent left the roster falls back to its
// channel, or to nothing, rather than guessing at an agent. null: the item names nowhere to go.
export function needsTarget(row: NeedsRow): NeedsTarget | null {
    if (row.agent != null) {
        return { kind: row.review ? "review" : "agent", agentId: row.agent.id };
    }
    // a plan to review opens the agent that proposed it while one is open, else its initiative like a due chunk
    if (row.planAgent != null) {
        return { kind: "agent", agentId: row.planAgent.id };
    }
    const { kind, key, channelid, runid, taskid, oref } = row.item;
    // a learned rule names no channel and no agent: it is decided on its card in the Cockpit's Needs you
    if (kind === "learn-proposal") {
        return { kind: "cockpit" };
    }
    // the waiting bug reports: the agent that holds them once one does, else the Cockpit, whose Needs-you strip has the row's
    // Xử lý / Chọn thư mục… button (there is no palette target for the Jarvis surface)
    if (kind === "bug-reports") {
        const agentId = oref?.startsWith("agent:") ? oref.slice("agent:".length) : "";
        return agentId !== "" ? { kind: "agent", agentId } : { kind: "cockpit" };
    }
    // an orphaned worker's answer: its oref is the worker's tab ("tab:<id>"), which the row opens
    if (kind === "worker-orphan") {
        const agentId = oref?.startsWith("tab:") ? oref.slice("tab:".length) : "";
        return agentId !== "" ? { kind: "agent", agentId } : null;
    }
    // the ideas from your sessions name no channel or oref: the kind is the address (`sessionideas`)
    if (kind === "session-ideas") {
        return { kind: "sessionideas" };
    }
    // the Clean Slate in force: its row opens the report (the `cleanslate` address)
    if (kind === "clean-slate") {
        return { kind: "cleanslate" };
    }
    // a conductor's check-in, pause or finished report opens its initiative, where the band is (its oref, "effort:<oid>")
    if ((kind === "chunk-due" || kind === "plan-review" || INITIATIVE_KINDS.has(kind)) && oref?.startsWith("effort:")) {
        return { kind: "effort", effortId: oref.slice("effort:".length) };
    }
    // a council item names no channel: pkg/jarvis/attention.go addresses it as "council:<id>"
    if (kind === "council") {
        const councilId = oref?.startsWith("council:") ? oref.slice("council:".length) : "";
        return councilId ? { kind: "council", councilId } : null;
    }
    if (!channelid) {
        return null;
    }
    if (!runid) {
        return { kind: "channel", channelId: channelid };
    }
    const dagId = kind.startsWith("dag-") ? key.split(":")[1] : "";
    if (dagId) {
        return { kind: "dag", channelId: channelid, runId: runid, dagId, ...(taskid ? { taskId: taskid } : {}) };
    }
    return { kind: "run", channelId: channelid, runId: runid };
}

export function inlineSelections(row: NeedsRow, optionIndex: number): Record<number, Set<number>> | null {
    if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= row.options.length) {
        return null;
    }
    return { 0: new Set([optionIndex]) };
}
