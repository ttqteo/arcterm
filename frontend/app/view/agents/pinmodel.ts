// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pinned agents: an agent the person pinned from its row's menu sits at the top of its folder in the Agent tree, under
// the folder's pinned councils, and is never gathered into the folder's asleep group: it still sleeps, its row stays.
// The pins live on the workspace (`session:pins`, session id -> when it was pinned), keyed by the session's id as the
// marks for later are (latermodel.ts). Closing an agent unpins it (the server drops the pin as the block goes, with any
// pin no stored block runs: pkg/wcore/sessionpins.go), so a resumed session comes back unpinned. Pure, no React or
// jotai: pinstore.ts reads and writes the meta.

import type { AgentTreeRow } from "./agenttreemodel";
import { rowDepth } from "./agenttreemodel";
import { laterSince, markedAgentIds, type LaterMarks } from "./latermodel";

export type PinMarks = LaterMarks;

/** Pure: the ids of the agents whose session is pinned. An agent with no transcript yet has no session id: never. */
export const pinnedAgentIds = markedAgentIds;

/** At most this many agents can be pinned: a sixth pin is refused. Nothing truncates a person who was over it before
 *  the cap shipped, so `pinCount` can read higher and the header prints `8 / 5` as it is. */
export const PIN_CAP = 5;

type PinRoster = readonly { id: string; transcriptPath?: string }[];
type NamedPinRoster = readonly { id: string; name: string; transcriptPath?: string }[];

/** Pure: how many of `agents` are pinned. Counts the live pinned agents, not the stored pins: a stored pin with no row
 *  (an agent not yet on the roster, or one closed before closing unpinned) costs no slot. */
export function pinCount(marks: PinMarks, agents: PinRoster): number {
    return pinnedAgentIds(marks, agents).size;
}

/** Pure: whether pinning the session `key` (its `laterKey`) is allowed. A session already pinned always passes, so
 *  unpinning is never gated and someone over the cap can always come down. Otherwise the live pins must be under the
 *  cap. */
export function canPin(marks: PinMarks, agents: PinRoster, key: string): boolean {
    return marks[key] != null || pinCount(marks, agents) < PIN_CAP;
}

/** Pure: the live pinned agent that was pinned first (ties: the first in `agents`), as its id and its name; undefined
 *  when no live agent is pinned. A dormant older pin is skipped, so the message names a row the person can see. */
export function oldestPin(marks: PinMarks, agents: NamedPinRoster): { id: string; title: string } | undefined {
    let best: { id: string; title: string } | undefined;
    let bestAt = Infinity;
    for (const a of agents) {
        const at = laterSince(marks, a.transcriptPath);
        if (at != null && at < bestAt) {
            best = { id: a.id, title: a.name };
            bestAt = at;
        }
    }
    return best;
}

/** Pure: the one line shown when a pin is refused: the cap, and the oldest pin to drop. */
export function pinRefusedMessage(marks: PinMarks, agents: NamedPinRoster): string {
    const oldest = oldestPin(marks, agents);
    return oldest != null
        ? `Pin limit is ${PIN_CAP}: unpin "${oldest.title}", the oldest pin, before pinning another.`
        : `Pin limit is ${PIN_CAP}: unpin an agent before pinning another.`;
}

type BodyRow = Exclude<AgentTreeRow, { kind: "group" }>;

/** Pure: a folder's agent rows with the pinned ones (`ids`) moved to the top, each with what nests under it (its
 *  waiters, the runs a conductor started, its check rows), in the order they had. Only a plain agent at the top level
 *  moves: a pinned agent nested under another stays under it, and a top-level run's rows never move. Every row of a run
 *  nested under a conductor (a row's own `depth` above 0) goes with the conductor. It reads `depth` and not `rowDepth`: a
 *  top-level run's nested extra tab carries `nested` and no `depth`, and stays where it is. */
export function pinAgentRows<T extends BodyRow>(rows: readonly T[], ids: ReadonlySet<string>): T[] {
    if (ids.size === 0) {
        return [...rows];
    }
    const top: T[] = [];
    const rest: T[] = [];
    let into = rest;
    for (const r of rows) {
        const nestedUnder =
            (r.kind === "parent" && rowDepth(r) > 0) || r.kind === "check" || (r.depth != null && r.depth > 0);
        if (!nestedUnder) {
            into = r.kind === "parent" && ids.has(r.agent.id) ? top : rest;
        }
        into.push(r);
    }
    return [...top, ...rest];
}
