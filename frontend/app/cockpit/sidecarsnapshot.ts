// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The roster → SidecarSnapshot rule (spec 2026-11-13-sidecar-design.md, sections 2 and 3). Pure: the bridge passes in
// what it read from the stores. The tile order, the counts, a tile's state and what it asks, which agents the list holds
// and in what order, are decided here; how the dashboard draws them is sidecarorbitmodel.ts's.

import {
    askSentKey,
    filterAgents,
    isRecentlyIdle,
    sortAgents,
    terminalAskNote,
    type AgentAsk,
    type AgentVM,
} from "@/app/view/agents/agentsviewmodel";
import { keptLeadIds } from "@/app/view/agents/cardgridlayout";
import { providerLabel } from "@/app/view/agents/cockpitrailmodel";
import { dismissKey } from "@/app/view/agents/cockpitsurfacemodel";
import type { Lineage } from "@/app/view/agents/runlineage";
import type { SidecarAsk, SidecarSnapshot, SidecarTile, SidecarTileState } from "./sidecartypes";

/** An ask with more options than this has no 1-9 key for each: it is answered in the main window. */
const MAX_ANSWER_OPTIONS = 9;

// the tile's state for an agent that is not asking or working: asleep wins over review, because its process is gone
function restingState(a: AgentVM): SidecarTileState {
    if (a.sleeping != null) {
        return "asleep";
    }
    return a.edited || a.committed ? "review" : "idle";
}

/** The tile state of an agent. */
function tileState(a: AgentVM): SidecarTileState {
    return a.state === "asking" || a.state === "working" ? a.state : restingState(a);
}

/** When the agent's tile state began, UnixMilli, if it says. */
function since(a: AgentVM, state: SidecarTileState, now: number): number | undefined {
    switch (state) {
        case "asking":
            return a.stateSince ?? (a.blockedMs != null ? now - a.blockedMs : undefined);
        case "working":
            return a.stateSince ?? (a.activeMs != null ? now - a.activeMs : undefined);
        case "asleep":
            return a.sleeping?.since;
        default:
            return a.idleSince;
    }
}

// "Claude · opus 5.5", "Pi", "Codex": the runtime, then the model when the agent reported one
function runtimeLabel(a: AgentVM): string {
    const name = a.agent ? providerLabel(a.agent) : "Agent";
    const model = a.model?.trim();
    return model ? `${name} · ${model}` : name;
}

// What a tile asks. One question, not multi-select, with 1 to 9 options is answered from the tile; anything else shows
// its first question and is answered in the main window. An asking agent with no structured ask at all (a permission
// prompt, a question asked in its terminal) says what it waits on.
function askOf(a: AgentVM): SidecarAsk {
    const ask: AgentAsk | undefined = a.ask;
    const first = ask?.questions?.[0];
    if (first == null) {
        return { question: terminalAskNote(a) ?? "Waiting on you.", options: [], answerable: false };
    }
    const options = (first.options ?? []).map((o) => o.label);
    // an answer names the ask it answers, so one with no key is answered in the main window
    const key = askSentKey(a);
    const out: SidecarAsk = {
        question: first.question || first.header || "",
        options,
        answerable:
            key != null &&
            ask!.questions.length === 1 &&
            first.multiSelect !== true &&
            options.length >= 1 &&
            options.length <= MAX_ANSWER_OPTIONS,
    };
    if (key != null) {
        out.key = key;
    }
    return out;
}

function tileOf(a: AgentVM, state: SidecarTileState, sentIds: ReadonlySet<string>, now: number): SidecarTile {
    const tile: SidecarTile = {
        id: a.id,
        name: a.name,
        runtime: runtimeLabel(a),
        state,
    };
    if (a.project) {
        tile.project = a.project;
    }
    const at = since(a, state, now);
    if (at != null) {
        tile.since = at;
    }
    const pct = a.usage?.contextpct;
    if (pct != null && Number.isFinite(pct)) {
        tile.ctxPct = Math.round(pct);
    }
    if (state === "asking") {
        tile.ask = askOf(a);
        // an ask with no id cannot have been answered: it has nothing to be marked by
        const key = askSentKey(a);
        if (key != null && sentIds.has(key)) {
            tile.sent = true;
        }
    }
    return tile;
}

const STATE_ORDER: SidecarTileState[] = ["asking", "working", "review", "idle", "asleep"];

/**
 * The snapshot of the whole roster: tiles in order (asking, working, review, idle, asleep) and the counts. Plain
 * terminals and tools are left out. Within asking the longest-blocked agent is first, within working the
 * longest-running; the rest keep roster order.
 */
export function sidecarSnapshot(agents: AgentVM[], sentIds: ReadonlySet<string>, now: number): SidecarSnapshot {
    // sortAgents orders asking (longest blocked first) and working (longest running first) and keeps idle in roster order
    const tiles = sortAgents(agents.filter((a) => a.kind !== "terminal")).map((a) =>
        tileOf(a, tileState(a), sentIds, now)
    );
    // a stable sort: review, idle and asleep are all idle agents in roster order, so ranking them keeps that order
    tiles.sort((x, y) => STATE_ORDER.indexOf(x.state) - STATE_ORDER.indexOf(y.state));
    const count = (s: SidecarTileState) => tiles.filter((t) => t.state === s).length;
    return {
        now,
        counts: {
            asking: count("asking"),
            working: count("working"),
            idle: count("review") + count("idle") + count("asleep"),
        },
        tiles,
    };
}

/** What the Cockpit's grid is showing, read from the main window's stores for the list's filter. */
export type CockpitScope = {
    now: number;
    /** agents whose just-finished row was dismissed, by idle episode (cockpitsurfacemodel dismissKey) */
    dismissed: ReadonlySet<string>;
    /** agents sent to the Background lane */
    backgrounded: ReadonlySet<string>;
    projectFilter: string;
    liveOnly: boolean;
    /** agents with nothing to show yet (cockpitsurfacemodel hiddenAgentIds) */
    hidden: ReadonlySet<string>;
    /** the runs and who works for them: a run's lead stays in the list, a run's other agents do not */
    lineage: Lineage;
    /** agents that need you without asking: those with a question row, and those that failed */
    needsYou: ReadonlySet<string>;
};

// An agent that works for a run without leading it: a task's worker, its reviewer, a stage session (plan reviewer,
// verifier). An agent another agent started outside a run (`wsh agents start`) has no role, so it is not one.
function isRunWorker(lineage: Lineage, a: AgentVM): boolean {
    const role = lineage.roles[a.id];
    return role != null && role.kind !== "lead";
}

/**
 * The agents the list shows: the ones the Cockpit's grid shows, so the second screen is the Cockpit at a glance and not
 * the whole roster. That is the asking and working agents and those that went idle within the grace window (5 min) and
 * were not dismissed, minus the Background lane, under the Cockpit's project filter and Live only, minus the agents
 * with nothing to show yet. The idle list the Cockpit folds away stays off the list; the title bar still counts it.
 * Three groups differ from that:
 *  - An asking agent shows whatever its lane or the filter, because the number counts it as needing you: a filter that
 *    hid it would leave "1 needs you" with nothing to answer.
 *  - The lead of an active run stays past the grace, a dismissal and Live only (a lead idles between wakes), by the
 *    rule the Cockpit's grid keeps its card by (`keptLeadIds`: one lead a run). The project filter and the Background
 *    lane still apply to it; its run is then the `1 run` count.
 *  - A run's worker has no line of its own while all is well, working or finished: its lead's line carries the run, and
 *    the worker still counts in `working`. It gets a line the way an asking agent does, past the filter, the lane and
 *    the grace, while it asks or is in `scope.needsYou` (a question row, or failed), and loses it when that is settled.
 */
export function wallAgentIds(agents: AgentVM[], scope: CockpitScope): Set<string> {
    const lead = new Set(keptLeadIds(scope.lineage, agents));
    const joined: AgentVM[] = [];
    const leads: AgentVM[] = [];
    const shown: AgentVM[] = [];
    for (const a of agents) {
        if (a.kind === "terminal" || scope.hidden.has(a.id)) {
            continue;
        }
        const worker = isRunWorker(scope.lineage, a);
        if (a.state === "asking" || (worker && scope.needsYou.has(a.id))) {
            joined.push(a);
            continue;
        }
        if (worker || scope.backgrounded.has(a.id)) {
            continue;
        }
        if (lead.has(a.id)) {
            leads.push(a);
            continue;
        }
        if (a.state === "idle" && (!isRecentlyIdle(a, scope.now) || scope.dismissed.has(dismissKey(a)))) {
            continue;
        }
        shown.push(a);
    }
    const ids = new Set(filterAgents(shown, scope.projectFilter, scope.liveOnly).map((a) => a.id));
    for (const a of filterAgents(leads, scope.projectFilter, false)) {
        ids.add(a.id);
    }
    for (const a of joined) {
        ids.add(a.id);
    }
    return ids;
}

// 0: waits on you or failed; 1: working, or leads an active run (a lead idles between wakes, and is at work); 2: the rest
function listRank(t: SidecarTile, waiting: ReadonlySet<string>, runLeads: ReadonlySet<string>): number {
    if (t.state === "asking" || t.failed === true || waiting.has(t.id)) {
        return 0;
    }
    return t.state === "working" || runLeads.has(t.id) ? 1 : 2;
}

/**
 * The agents the list draws, with no limit: every one that is not asleep, those that wait on you or failed first
 * (`waiting` holds the agents with a question row), then the working ones and the leads of active runs (`runLeads`: the
 * leads of the snapshot's run boxes), then review and idle, each group in the snapshot's order. Asleep agents are never
 * drawn. The counts stay the whole roster's (`scopeTiles`).
 */
export function listTiles(
    tiles: SidecarTile[],
    waiting: ReadonlySet<string>,
    runLeads: ReadonlySet<string>
): SidecarTile[] {
    return tiles
        .filter((t) => t.state !== "asleep")
        .map((t, i) => ({ t, i, r: listRank(t, waiting, runLeads) }))
        .sort((x, y) => x.r - y.r || x.i - y.i)
        .map((x) => x.t);
}

/** The snapshot with only the tiles `ids` names, in its order; the counts stay the whole roster's. */
export function scopeTiles(snap: SidecarSnapshot, ids: ReadonlySet<string>): SidecarSnapshot {
    return { ...snap, tiles: snap.tiles.filter((t) => ids.has(t.id)) };
}
