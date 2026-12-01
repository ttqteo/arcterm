// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pinned agents: an agent the person pinned from its row's menu sits at the top of its folder in the Agent tree, under
// the folder's pinned councils, and is never gathered into the folder's asleep group: it still sleeps, its row stays.
// The pins live on the workspace (`session:pins`, session id -> when it was pinned), keyed by the session's id as the
// marks for later are (latermodel.ts), so closing an agent and resuming its session keeps the pin. Pure, no React or
// jotai: pinstore.ts reads and writes the meta.

import type { AgentTreeRow } from "./agenttreemodel";
import { rowDepth } from "./agenttreemodel";
import { laterSince, type LaterMarks } from "./latermodel";

export type PinMarks = LaterMarks;

/** Pure: the ids of the agents whose session is pinned. An agent with no transcript yet has no session id: never. */
export function pinnedAgentIds(
    marks: PinMarks,
    agents: readonly { id: string; transcriptPath?: string }[]
): Set<string> {
    const ids = new Set<string>();
    for (const a of agents) {
        if (laterSince(marks, a.transcriptPath) != null) {
            ids.add(a.id);
        }
    }
    return ids;
}

type BodyRow = Exclude<AgentTreeRow, { kind: "group" }>;

/** Pure: a folder's agent rows with the pinned ones (`ids`) moved to the top, each with what nests under it (its
 *  waiters, the runs it started, its check rows), in the order they had. Only a plain agent at the top level moves: a
 *  pinned agent nested under another stays under it, and a run's rows never move. */
export function pinAgentRows<T extends BodyRow>(rows: readonly T[], ids: ReadonlySet<string>): T[] {
    if (ids.size === 0) {
        return [...rows];
    }
    const top: T[] = [];
    const rest: T[] = [];
    let into = rest;
    for (const r of rows) {
        const nestedUnder = (r.kind === "parent" && rowDepth(r) > 0) || r.kind === "check";
        if (!nestedUnder) {
            into = r.kind === "parent" && ids.has(r.agent.id) ? top : rest;
        }
        into.push(r);
    }
    return [...top, ...rest];
}
