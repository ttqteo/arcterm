// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What an agent whose turn ended shows while background work it started still runs: a command at work reads as
// working, one that only watches (a Monitor, a loop that sleeps between checks) as waiting, and a dev server it left
// listening as nothing, since the agent is done and the server just runs (a green server glyph, statusdot.tsx
// ServerMark, says it is still up). Only what is drawn changes: agent.state stays
// the turn's state, which unread, Close and sleep read.

import type { AgentState } from "./agentsviewmodel";
import { matchLauncherTask } from "./devserversmodel";
import { runningBackgroundTasks, type BackgroundTask } from "./transcriptprojection";

export type ShownState = AgentState | "waiting";

// a shell loop that sleeps between checks: `while …; do …; sleep 20; done`, `until [ -f x ]; do sleep 5; done`
const WAIT_LOOP = /\b(?:while|until)\b[\s\S]*\bsleep\b/;
// waiting for another agent to stop working
const AGENT_WAIT = /\bwsh\s+agents\s+wait\b/;

/** Pure: the task only watches: a Monitor, a loop that sleeps between checks, or a `wsh agents wait`. */
export function onlyWatches(task: BackgroundTask): boolean {
    const command = task.command ?? "";
    return task.monitor === true || WAIT_LOOP.test(command) || AGENT_WAIT.test(command);
}

/** Pure: the servers in `servers` (the Servers poll's listening processes) one of the agent's running background
 *  tasks launched: the dev servers it left listening. */
export function launchedServers<S extends { launchercmdline?: string }>(
    tasks: BackgroundTask[] | undefined,
    servers: S[] | null
): S[] {
    const running = runningBackgroundTasks(tasks);
    return running.length === 0
        ? []
        : (servers ?? []).filter((s) => matchLauncherTask(s.launchercmdline, running) != null);
}

/** Pure: "working" when a running background task is at work, "waiting" when every one only watches, null when none
 *  runs or each is a server one of `servers` (the Servers poll's listening processes) was launched by. */
export function backgroundActivity(
    tasks: BackgroundTask[] | undefined,
    servers: { launchercmdline?: string }[] | null
): "working" | "waiting" | null {
    const running = runningBackgroundTasks(tasks).filter(
        (t) => !(servers ?? []).some((s) => matchLauncherTask(s.launchercmdline, [t]) != null)
    );
    if (running.length === 0) {
        return null;
    }
    return running.every(onlyWatches) ? "waiting" : "working";
}

/** Pure: `activity` (backgroundActivity) lifted to "working" while one of `subagents` still works: a subagent spawned to
 *  run in the background keeps going after its parent's turn ends, as a command at work does. */
export function withSubagents(
    activity: "working" | "waiting" | null,
    subagents: readonly { state: string }[] | undefined
): "working" | "waiting" | null {
    return (subagents ?? []).some((s) => s.state === "working") ? "working" : activity;
}

/** Pure: the state to draw: an idle agent takes its background activity, a working or asking one keeps its own. */
export function shownState(state: AgentState, activity: "working" | "waiting" | null): ShownState {
    return state === "idle" && activity != null ? activity : state;
}

/** Pure: whether Chat keeps the last turn open though it ended: work it started still runs (`activity`, withSubagents),
 *  so the agent goes on when that ends, and its reply is a word on the way, not the answer. A task that only watches does
 *  not hold it (a Monitor may run for hours), and neither does an agent that is gone (`gone`: exited, or failed to start). */
export function holdsTurnOpen(activity: "working" | "waiting" | null, gone: boolean): boolean {
    return activity === "working" && !gone;
}

/** Pure: the ids of the idle agents at work in the background: a background command at work, by the row's own rule
 *  (agenttree.tsx), or a subagent still working (one spawned to run in the background keeps going after its parent's
 *  turn ends, drawn as a row under it). A paused run's agent (`paused`) and one that failed to start count no background
 *  work, and a sleeping one no subagent (its process is gone; its transcript may still read one as working). A fold
 *  keeps these drawn as it keeps a working agent (railblocks.ts agentsKept). A task that only watches does not count. */
export function busyInBackground<A extends { id: string; state: AgentState; startError?: unknown; sleeping?: unknown }>(
    agents: readonly A[],
    tasksById: Readonly<Record<string, BackgroundTask[] | undefined>>,
    servers: { launchercmdline?: string }[] | null,
    paused?: (agent: A) => boolean,
    subagentsById: Readonly<Record<string, readonly { state: string }[] | undefined>> = {}
): string[] {
    return agents
        .filter(
            (a) =>
                a.state === "idle" &&
                a.startError == null &&
                paused?.(a) !== true &&
                withSubagents(
                    tasksById[a.id] != null ? backgroundActivity(tasksById[a.id], servers) : null,
                    a.sleeping == null ? subagentsById[a.id] : undefined
                ) === "working"
        )
        .map((a) => a.id);
}
