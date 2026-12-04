// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pure: an agent that handed its work to a run, as the Agent tree's asleep group reads it
// (docs/superpowers/specs/2026-12-02-run-origin-asleep-design.md). A run is an agent's when its origintabid is the
// agent's tab (`wsh runs start`), or it is the run the agent's brainstorm.json names (Approve). While one of its runs is
// running, an asleep agent joins its folder's asleep group at once; once one ended after the person last opened the
// agent, it stays out of the group until they open it. A run that nests under the agent's row (a quick run from
// `wsh runs start`) is the row's own and counts for neither. Hovering a run's row lights its origin's row, or the row
// that holds it. No React, no Wave runtime.

import { treeFolder, type ProjectTreeRow } from "./agentsidebarmodel";
import type { AgentVM } from "./agentsviewmodel";
import type { AgentTreeRow } from "./agenttreemodel";
import { isTerminal } from "./runmodel";

/** The fields of a run read here. */
export type AgentRun = Pick<
    Run,
    "oid" | "status" | "mode" | "origintabid" | "origintranscript" | "completedts" | "cancelledts" | "phases"
>;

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

/** Pure: the runs that nest under their origin's row, so the row speaks for them: each quick run's, as lineage places it
 *  (`origins`, agent id -> origin tab, lineageOf), by the run id of the agent it nests. */
export function nestedRunIds(
    roster: readonly Pick<AgentVM, "id" | "runId">[],
    origins: Readonly<Record<string, string>> | undefined
): Set<string> {
    const out = new Set<string>();
    for (const a of roster) {
        if (a.runId && origins?.[a.id]) {
            out.add(a.runId);
        }
    }
    return out;
}

/** Pure: whether a run is one its origin's row stands for: nested under it now (`nested`), or a quick run started with
 *  `wsh runs start` (origin tab, mode quick), which nests under its starter whenever its own tab is on the roster, so it
 *  never flips the starter in and out of the group while that tab opens or closes. A quick run from Approve has no
 *  origin tab, never nests, and counts. */
export function nestsUnderOrigin(run: Pick<AgentRun, "oid" | "mode" | "origintabid">, nested: ReadonlySet<string>) {
    return nested.has(run.oid) || (!!run.origintabid && run.mode === "quick");
}

/** Pure: when a run ended, from what wavesrv records: completedts (a done run, once sealed), cancelledts, else the latest
 *  phase's donets. Undefined while it runs, and for an ended run that records none, which then marks nothing. */
export function runEndedAt(
    run: Pick<AgentRun, "status" | "completedts" | "cancelledts" | "phases">
): number | undefined {
    if (!isTerminal(run.status)) {
        return undefined;
    }
    if (run.completedts) {
        return run.completedts;
    }
    if (run.cancelledts) {
        return run.cancelledts;
    }
    const last = Math.max(0, ...(run.phases ?? []).map((p) => p.donets ?? 0));
    return last > 0 ? last : undefined;
}

/** When each agent was last opened after one of its runs ended (agent id -> Unix ms), and `since`, the moment this
 *  bookkeeping first ran: a run that ended before it marks nothing, so the first launch with it lifts no old sleeper. */
export type RunOpened = { since: number; at: Readonly<Record<string, number>> };

/** Pure: the stored bookkeeping, or null for none or a broken one (the store then starts it afresh). */
export function parseRunOpened(raw: unknown): RunOpened | null {
    if (raw == null || typeof raw !== "object") {
        return null;
    }
    const r = raw as { since?: unknown; at?: unknown };
    if (typeof r.since !== "number" || !Number.isFinite(r.since)) {
        return null;
    }
    const at: Record<string, number> = {};
    if (r.at != null && typeof r.at === "object") {
        for (const [id, ts] of Object.entries(r.at as Record<string, unknown>)) {
            if (typeof ts === "number" && Number.isFinite(ts)) {
                at[id] = ts;
            }
        }
    }
    return { since: r.since, at };
}

/** The agents the asleep group reads: `running`, an asleep one joins the group at once; `held`, one stays out of it until
 *  the person opens it. An agent in both is held: the finished result wins over the work still running. */
export type RunMarks = { running: ReadonlySet<string>; held: ReadonlySet<string> };

export const NO_RUN_MARKS: RunMarks = { running: new Set(), held: new Set() };

/** Pure: each agent's marks from its runs (`origins`, runOriginAgents), the runs nesting under their origin's row left
 *  out (nestsUnderOrigin). A run is running while it is not terminal; one held its agent while it ended after the agent
 *  was last opened, and after `opened.since`. */
export function runMarks(
    runs: readonly AgentRun[],
    origins: ReadonlyMap<string, string>,
    nested: ReadonlySet<string>,
    opened: RunOpened
): RunMarks {
    const running = new Set<string>();
    const held = new Set<string>();
    for (const run of runs) {
        const agentId = origins.get(run.oid);
        if (agentId == null || nestsUnderOrigin(run, nested)) {
            continue;
        }
        if (!isTerminal(run.status)) {
            running.add(agentId);
            continue;
        }
        const ended = runEndedAt(run);
        if (ended != null && ended > Math.max(opened.since, opened.at[agentId] ?? 0)) {
            held.add(agentId);
        }
    }
    for (const id of held) {
        running.delete(id);
    }
    return { running, held };
}

/** Pure: the bookkeeping once the person has the agent `openId` open (null for none, or while the window lacks the
 *  focus), at `now`: a held agent open counts as opened, which lifts its hold. Only a held one is written, so opening an
 *  agent before its run ends records nothing that could outlast the end. The same object when nothing changes. */
export function openedNext(
    prev: RunOpened,
    held: ReadonlySet<string>,
    openId: string | null | undefined,
    now: number
): RunOpened {
    if (openId == null || !held.has(openId)) {
        return prev;
    }
    return { since: prev.since, at: { ...prev.at, [openId]: now } };
}

/** Pure: the bookkeeping with the agents gone from the roster dropped. The same object when none is. */
export function openedPruned(prev: RunOpened, rosterIds: ReadonlySet<string>): RunOpened {
    const gone = Object.keys(prev.at).filter((id) => !rosterIds.has(id));
    if (gone.length === 0) {
        return prev;
    }
    const at = { ...prev.at };
    for (const id of gone) {
        delete at[id];
    }
    return { since: prev.since, at };
}

/** Pure: the row a hovered run's origin agent lights, by agent id: `agent:<id>` for its own row, `asleep:<project>` for
 *  the folded asleep group that holds it, `folder:<project>` for the folded folder that does. `rows` is projectTree's
 *  output, `tree` the buildAgentTree rows it was built from (which say an agent's folder while a fold hides its row),
 *  `roots` the folders' roots. An agent with none of these is not in the map, and lights nothing. */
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
    for (const r of rows) {
        // an open asleep row shows its sleepers as rows of their own (a Flat `*` row open over folded lines aside: its lines
        // hold them, not it)
        const ids =
            r.kind === "asleep"
                ? r.open
                    ? undefined
                    : r.ids
                : r.kind === "group" && !r.open
                  ? r.sleepers?.ids
                  : undefined;
        const key = r.kind === "asleep" ? `asleep:${r.project}` : `folder:${r.project}`;
        for (const id of ids ?? []) {
            if (!out.has(id)) {
                out.set(id, key);
            }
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
