// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Where the agent at the other end of a SendMessage is, for the tag its card carries (agentmessagecard.tsx). The record
// names it only by its session's name, so it is looked up among the open agents by that name. Pure.

import type { AgentVM, PeerMessage } from "./agentsviewmodel";

export type PeerPlace =
    // an agent open in arcterm: its tab
    | { kind: "open"; id: string }
    // no open agent has the name: a session outside arcterm, a closed tab, or one whose title changed since
    | { kind: "missing" }
    // a subagent of the agent that wrote the message
    | { kind: "subagent" };

const plain = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** Pure: where the agent `peer` names is, or null when that is not known: no name, a name two open agents share, or a
 *  send that was refused. `selfId` is the tab whose Chat draws the message, which never wrote to itself. */
export function peerPlace(
    peer: PeerMessage,
    agents: readonly Pick<AgentVM, "id" | "name" | "task" | "kind">[],
    selfId?: string | null
): PeerPlace | null {
    if (peer.failed) {
        return null;
    }
    if (peer.subagent) {
        return { kind: "subagent" };
    }
    const name = plain(peer.name);
    if (name === "") {
        return null;
    }
    // a tab with a label of its own keeps the session's title as its task
    const hits = agents.filter(
        (a) => a.kind !== "terminal" && a.id !== selfId && (plain(a.name) === name || plain(a.task) === name)
    );
    if (hits.length === 0) {
        return { kind: "missing" };
    }
    return hits.length === 1 ? { kind: "open", id: hits[0].id } : null;
}
