// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Another machine's agents as a tree, drawn as this machine's is: a folder per project, and under each agent the ones
// that belong to it (its run's workers, a conductor's runs, what it started). The machine says who belongs under whom
// (AgentInfo.under). Pure: the rows, and how many turns each agent finished that the person has not read.

import { ASLEEP_FIRST, peerProjectOf } from "./peerblock";

const SLEEPING = "sleeping";
const STATE_ORDER: Record<string, number> = { asking: 0, working: 1, idle: 2 };
// deeper than this a row keeps the last level's indent: the rail is narrow
export const PEER_MAX_DEPTH = 3;
const NONE: ReadonlySet<string> = new Set();

export type PeerTreeRow =
    | { kind: "folder"; project: string; count: number }
    | { kind: "agent"; agent: AgentInfo; depth: number }
    // a folder's asleep agents past the first ASLEEP_FIRST: a press shows or hides them
    | { kind: "more"; project: string; count: number; open: boolean };

type Node = { agent: AgentInfo; under: Node[]; rank: number; sleptAt: number };

/** The rows of a machine's block: folders with an agent asking first, then working, then idle, then by name; in each its agents
 *  the same way, those asleep last (newest first). An agent with others under it stands where the most pressing of
 *  them would, so a lead asleep over a worker that asks is not among the asleep. The pinned agents come first in their
 *  folder, asleep or not, and never go under its "more"; a pin moves no folder, and no agent from under another. Nor does
 *  an asleep agent of `kept` (railblocks.ts agentsKept: the unread ones and the one open) go under it: the machine's
 *  divider counts its unread turns, so a row has to show whose they are. */
export function peerTreeRows(
    agents: readonly AgentInfo[],
    showAll: ReadonlySet<string>,
    kept: ReadonlySet<string> = NONE
): PeerTreeRow[] {
    const nodes = new Map<string, Node>();
    for (const agent of agents) {
        nodes.set(agent.tabid, { agent, under: [], rank: 0, sleptAt: 0 });
    }
    const roots: Node[] = [];
    for (const n of nodes.values()) {
        const owner = ownerOf(n, nodes);
        (owner?.under ?? roots).push(n);
    }
    roots.forEach(settle);
    const folders = new Map<string, Node[]>();
    for (const n of roots.sort(byNeed)) {
        const project = peerProjectOf(n.agent);
        folders.set(project, [...(folders.get(project) ?? []), n]);
    }
    const sorted = [...folders].sort(([a, x], [b, y]) => x[0].rank - y[0].rank || a.localeCompare(b));
    const rows: PeerTreeRow[] = [];
    for (const [project, tops] of sorted) {
        rows.push({ kind: "folder", project, count: tops.reduce((sum, n) => sum + size(n), 0) });
        const pinned = tops.filter((n) => n.agent.pinnedts);
        const rest = tops.filter((n) => !n.agent.pinnedts);
        const awake = rest.filter((n) => n.rank < 3);
        const asleep = rest.filter((n) => n.rank === 3);
        const open = showAll.has(project);
        const first = asleep.filter((n, i) => i < ASLEEP_FIRST || holds(n, kept));
        const more = asleep.length - first.length;
        [...pinned, ...awake, ...(open ? asleep : first)].forEach((n) => push(rows, n, 0));
        if (more > 0) {
            rows.push({ kind: "more", project, count: more, open });
        }
    }
    return rows;
}

/** Whether an agent's row stays drawn while its folder is folded, as this machine's do: one asking or working, one of
 *  `kept` (the unread ones and the one open), or one pinned at the folder's top. */
export function peerFoldKeeps(row: Extract<PeerTreeRow, { kind: "agent" }>, kept: ReadonlySet<string> = NONE): boolean {
    const { state, tabid, pinnedts } = row.agent;
    return state === "asking" || state === "working" || kept.has(tabid) || (row.depth === 0 && !!pinnedts);
}

// whether the agent, or one under it, is in `ids`
function holds(n: Node, ids: ReadonlySet<string>): boolean {
    return ids.has(n.agent.tabid) || n.under.some((u) => holds(u, ids));
}

// the agent a row nests under; none when it is not listed, or when following the owners up comes back to the row
function ownerOf(n: Node, nodes: ReadonlyMap<string, Node>): Node | undefined {
    const owner = nodes.get(n.agent.under ?? "");
    const seen = new Set<string>();
    for (let up = owner; up != null; up = nodes.get(up.agent.under ?? "")) {
        if (up === n) {
            return undefined;
        }
        if (seen.has(up.agent.tabid)) {
            break;
        }
        seen.add(up.agent.tabid);
    }
    return owner;
}

function settle(n: Node): void {
    n.under.forEach(settle);
    n.under.sort(byNeed);
    const own = n.agent.state === SLEEPING ? 3 : (STATE_ORDER[n.agent.state] ?? 2);
    n.rank = Math.min(own, ...n.under.map((u) => u.rank));
    n.sleptAt = n.agent.sleptat ?? 0;
}

function byNeed(x: Node, y: Node): number {
    return x.rank - y.rank || (x.rank === 3 ? y.sleptAt - x.sleptAt : 0);
}

function size(n: Node): number {
    return n.under.reduce((sum, u) => sum + size(u), 1);
}

function push(rows: PeerTreeRow[], n: Node, depth: number): void {
    rows.push({ kind: "agent", agent: n.agent, depth: Math.min(depth, PEER_MAX_DEPTH) });
    n.under.forEach((u) => push(rows, u, depth + 1));
}

/** The unread turns of a machine's agents after a new list, `prev` being the list before it: a move from working to idle
 *  adds one, as on this machine (unreadagents.ts nextUnread). An agent asking, being read (`viewing`), or whose turns are
 *  its lead's business (`quiet`) has none, and turns a background task woke it for count once. Going to sleep unread
 *  keeps the count. */
export function peerNextUnread(
    unread: ReadonlyMap<string, number>,
    prev: readonly AgentInfo[],
    agents: readonly AgentInfo[],
    viewing: string | null
): Map<string, number> {
    const was = new Map(prev.map((a) => [a.tabid, a.state] as const));
    const out = new Map<string, number>();
    for (const a of agents) {
        if (a.tabid === viewing || a.state === "asking" || (a.quiet && a.runid !== "")) {
            continue;
        }
        const had = unread.get(a.tabid) ?? 0;
        const ended = a.state === "idle" && was.get(a.tabid) === "working";
        const n = had + (ended && !a.quiet && !(a.woken && had > 0) ? 1 : 0);
        if (n > 0) {
            out.set(a.tabid, n);
        }
    }
    return out;
}

/** The older messages read before, kept in front of a fresh read of the last ones: what is before the first message
 *  both have. Null when they share none (more was said than one page holds), so the fresh page stands alone. */
export function keepOlder(
    had: readonly SessionPeekMessage[],
    fresh: readonly SessionPeekMessage[]
): SessionPeekMessage[] | null {
    const first = fresh[0];
    if (first == null) {
        return null;
    }
    const at = had.findIndex((m) => m.ts === first.ts && m.role === first.role);
    return at < 0 ? null : [...had.slice(0, at), ...fresh];
}
