// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure: when a parent's subagent list needs a fresh read besides its own transcript activity. The shell (cockpitshell
// AgentStreams) streams the transcripts of the focused agent and the active ones, whose activity stamps a re-read; an
// agent it does not stream (idle past its grace, not focused) stamps none, so a parent's state change (a hook) and a
// slow poll while a child or a background task still reads as working are what keep its list current.

import type { SubagentVM } from "./session-models/sessionviewmodel";
import { runningBackgroundTasks, type BackgroundTask } from "./transcriptprojection";

export type StatusTrackable = { id: string; state?: string; stateSince?: number; idleSince?: number };

// how often a parent with a working child or a running background task re-reads its subagents dir and transcript: a
// background child or command runs on while its parent sits idle, so no hook of the parent's says when it ends
export const WORKING_CHILD_POLL_MS = 15_000;

// how often a watched parent (counted, with a working child) re-reads its listing alone: a background child runs on while
// its parent sits quiet, and the person is looking at its step, its line or its interior
export const LIVE_LISTING_POLL_MS = 2000;

function statusKey(a: StatusTrackable): string {
    return `${a.state ?? ""}:${a.stateSince ?? a.idleSince ?? ""}`;
}

/** The ids whose state changed since prev, which is updated in place. A first sighting only records its key:
 *  the enter-time refresh already read that state. Ids gone from agents are forgotten. */
export function statusChangedIds(prev: Map<string, string>, agents: StatusTrackable[]): string[] {
    const changed: string[] = [];
    const seen = new Set<string>();
    for (const a of agents) {
        seen.add(a.id);
        const key = statusKey(a);
        const old = prev.get(a.id);
        if (old != null && old !== key) {
            changed.push(a.id);
        }
        prev.set(a.id, key);
    }
    for (const id of [...prev.keys()]) {
        if (!seen.has(id)) {
            prev.delete(id);
        }
    }
    return changed;
}

/** The ids among agents with a child that still reads as working. */
export function workingChildIds(agents: { id: string }[], subs: Record<string, SubagentVM[]>): string[] {
    return agents.filter((a) => (subs[a.id] ?? []).some((s) => s.state === "working")).map((a) => a.id);
}

/** The ids among agents whose children are read with their tool counts: the focused agent and the parent of the open
 *  subagent, whether or not a child works, so its finished children keep their "N tools" while it stays focused. Counts
 *  need whole-file reads on the server, so no other agent in the roster has them. */
export function countedParentIds(
    focusId: string | undefined,
    focusSub: { parentId: string } | null,
    agents: { id: string }[]
): string[] {
    return agents.filter((a) => a.id === focusId || a.id === focusSub?.parentId).map((a) => a.id);
}

/** The counted parents with a child still working: the ones whose listing is re-read every LIVE_LISTING_POLL_MS. */
export function watchedParentIds(
    focusId: string | undefined,
    focusSub: { parentId: string } | null,
    agents: { id: string }[],
    subs: Record<string, SubagentVM[]>
): string[] {
    const working = new Set(workingChildIds(agents, subs));
    return countedParentIds(focusId, focusSub, agents).filter((id) => working.has(id));
}

/** The ids among agents with a background task that still reads as running. */
export function backgroundRunningIds(agents: { id: string }[], bg: Record<string, BackgroundTask[]>): string[] {
    return agents.filter((a) => runningBackgroundTasks(bg[a.id]).length > 0).map((a) => a.id);
}
