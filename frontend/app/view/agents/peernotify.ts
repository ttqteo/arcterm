// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What is worth telling the person about another machine's agents, from the changes that machine sends (peerblockstore.ts
// onPeerNews): one starts to wait on them, or finishes a turn. notifyevents.ts has the rules for this machine's agents, and
// these are routed and shown as those are (notifysync.tsx). Pure.

import type { NotifyEvent } from "./notifyevents";
import { machineShort, peerAgentName } from "./peerblock";
import { permissionRowLabel } from "./permissionmodel";

/** Pure: the events between two lists of a machine's agents. An agent not listed before is no news (the first list, one
 *  that woke), nor is a turn that is another agent's business (`quiet`: a run's worker, a lead whose plan runs). */
export function peerEvents(machine: string, before: readonly AgentInfo[], agents: readonly AgentInfo[]): NotifyEvent[] {
    const was = new Map(before.map((a) => [a.tabid, a.state] as const));
    const out: NotifyEvent[] = [];
    for (const a of agents) {
        const prev = was.get(a.tabid);
        if (prev == null || prev === a.state) {
            continue;
        }
        const from = {
            target: { kind: "peer", machine, tab: a.tabid } as const,
            title: peerAgentName(a),
            meta: [a.project, machineShort(machine)].filter(Boolean).join(" · "),
            runtime: a.harness,
        };
        if (a.state === "asking" && (!a.quiet || a.ask != null || a.perm != null)) {
            const question = a.ask?.questions?.[0]?.question?.split("\n")[0];
            out.push({
                ...from,
                kind: "request",
                label: "Needs you",
                tone: "asking",
                body: question || (a.perm != null ? permissionRowLabel(a.perm).text : "Waiting for your input"),
                loud: true,
            });
        } else if (a.state === "idle" && prev === "working" && !a.quiet && !a.runid) {
            out.push({ ...from, kind: "reply", label: "Finished", tone: "done", body: "", loud: false });
        }
    }
    return out;
}
