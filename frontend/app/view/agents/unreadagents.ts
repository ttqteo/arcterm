// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure: how many turns each agent finished while you were not looking, for the Agent surface's nav badge and the
// count on a sidebar row. Each move from working to idle out of view adds one, so an agent that goes back to work
// unseen keeps its count and the next finish adds to it. It is read once it asks, which the Cockpit's attention badge
// already counts, or as you look: an agent showing its terminal at once when it comes into view (viewingIds,
// seenAtSight), one showing Chat turn by turn as its Chat reads them (unreadturns.ts, chatunread.ts). An agent that left the roster is dropped. A run's workers and
// stage sessions never count: they report to their lead, so their turns are the lead's business, not yours. Nor does a
// pair's judge, whose answers go to the working agent (pairJudgeIds). Nor does
// a lead once its plan is running: the engine wakes it, and those turns are the engine's business. Nor does an agent
// whose launch died: a controller that refused to start (startError) or a process that ended before it reported a
// session (exitedBeforeSession, the roster overlay's mark, chatempty.ts withExitedBeforeSession). Either folds from
// booting to idle without ever finishing a turn. Nor does a compaction ending (compactingIds): it is no turn and leaves
// no reply to read, and a compaction in the middle of a turn has that turn's finish count instead. Turns a background
// task woke the agent for (`woken`: a Monitor event, a background shell or subagent ending) count as one while they
// follow each other unread: a Monitor reporting a long job every minute made one agent 16 turns unread, most of them
// "still running", and Chat opened 15 turns up. Chat folds such a run into one turn the same way (unreadturns.ts).
// Nor does a turn Arc's notice of a brainstorm's run started (`notice`: `brainstorm: run <id>`, `brainstorm: queued
// <id>`) or of its Save for later (`brainstorm: saved <initiative>`): the agent only writes the id down, or stops, and the
// run's card (or the saved row) already says it. Chat folds that turn into the one before it (unreadturns.ts). No React,
// no store.

import type { CenterMode } from "./agentcenter";
import type { GridState } from "./agentgrid";
import type { AgentState } from "./agentsviewmodel";
import { compactingNow } from "./chatmodel";
import type { Lineage } from "./runlineage";

export interface UnreadAgent {
    id: string;
    state: AgentState;
    startError?: string;
    exitedBeforeSession?: true;
    woken?: boolean; // idle: a background task's <task-notification> started its last turn (agentsviewmodel.ts AgentVM)
    notice?: boolean; // idle: Arc's notice of a brainstorm's run started its last turn (agentsviewmodel.ts AgentVM)
}

/** Pure: the agents whose turns never count: a run's workers and stage sessions, and a lead once its run has a dag.
 *  From then on the engine wakes the lead for each task, merge and question, and what it needs from you arrives as an
 *  ask; before it, a lead from a goal is still talking its spec and plan through with you. Nor do a brainstorm's
 *  builder check and judge sessions (the runs another agent's `builderCheck` / `brainstormJudge` record names): Arc
 *  hands their answer to the brainstorming agent, and the tree draws them as its stage rows, which carry no count. */
export function nestedIds(lineage: Lineage, agents: readonly NestedAgent[] = []): Set<string> {
    const out = new Set<string>();
    for (const [id, role] of Object.entries(lineage.roles)) {
        if (role.kind === "worker" || role.kind === "stage" || lineage.runs[role.runId]?.dag != null) {
            out.add(id);
        }
    }
    const checkRuns = new Set<string>();
    for (const a of agents) {
        for (const record of [a.builderCheck, a.brainstormJudge]) {
            if (record?.runId) {
                checkRuns.add(record.runId);
            }
        }
    }
    for (const a of agents) {
        if (a.runId != null && checkRuns.has(a.runId)) {
            out.add(a.id);
        }
    }
    return out;
}

/** Pure: a pair's judges, whose turns never count either: Arc relays each answer to the working agent, and the tree draws
 *  them as the ⚖ line on its row, not rows of their own. Every judge of a pair not ended, and the resting judges the tree
 *  hides (`hiddenResting`, pairmodel.ts sleepingRestingJudges). A resting judge something woke is a plain row again, and
 *  counts. */
export function pairJudgeIds(
    pairs: readonly { state: string; judges?: readonly { tab: string }[] | null }[],
    hiddenResting: Iterable<string>
): Set<string> {
    const out = new Set(hiddenResting);
    for (const p of pairs) {
        if (p.state !== "ended") {
            (p.judges ?? []).forEach((j) => out.add(j.tab));
        }
    }
    return out;
}

export interface NestedAgent {
    id: string;
    runId?: string;
    builderCheck?: { runId?: string };
    brainstormJudge?: { runId?: string };
}

/** Pure: the agents of a roster snapshot working on a compaction (chatmodel.ts compactingNow): their next move to idle
 *  is the compaction ending, not a turn. */
export function compactingIds(agents: readonly { id: string; state: AgentState; activity?: string }[]): Set<string> {
    return new Set(agents.filter((a) => compactingNow(a.state, a.activity)).map((a) => a.id));
}

/** Pure: the unread counts after one roster snapshot, `prevStates` being each agent's state in the snapshot before and
 *  `prevCompacting` the agents compacting in it (compactingIds), whose move to idle adds nothing. A woken turn adds
 *  nothing to an agent whose last unread turn was woken too (`wokeLast`, nextWokeLast): the run counts as one. A turn
 *  Arc's notice started (`notice`) adds nothing. `nested` (nestedIds) and agents whose launch died (startError, exitedBeforeSession) are skipped, so a count one got
 *  before the reading landed is dropped with it. Only agents with a count are in the map. */
export function nextUnread(
    prev: ReadonlyMap<string, number>,
    prevStates: ReadonlyMap<string, AgentState>,
    agents: readonly UnreadAgent[],
    viewing: ReadonlySet<string>,
    nested: ReadonlySet<string> = new Set(),
    prevCompacting: ReadonlySet<string> = new Set(),
    wokeLast: ReadonlySet<string> = new Set()
): Map<string, number> {
    const out = new Map<string, number>();
    for (const a of agents) {
        if (viewing.has(a.id) || a.state === "asking" || nested.has(a.id) || a.startError || a.exitedBeforeSession) {
            continue;
        }
        const had = prev.get(a.id) ?? 0;
        const ended = a.state === "idle" && prevStates.get(a.id) === "working" && !prevCompacting.has(a.id);
        const finished = ended && !a.notice && !(a.woken && had > 0 && wokeLast.has(a.id)) ? 1 : 0;
        const n = had + finished;
        if (n > 0) {
            out.set(a.id, n);
        }
    }
    return out;
}

/** Pure: the agents whose last finished turn was woken (nextUnread's `wokeLast`), after one roster snapshot: an agent
 *  finishing a turn now is in it when that turn was woken, any other keeps what it had. A notice's turn counted nothing,
 *  so it leaves the set as it was. */
export function nextWokeLast(
    prev: ReadonlySet<string>,
    prevStates: ReadonlyMap<string, AgentState>,
    agents: readonly UnreadAgent[]
): ReadonlySet<string> {
    const out = new Set<string>();
    for (const a of agents) {
        const ended = a.state === "idle" && prevStates.get(a.id) === "working" && !a.notice;
        if (ended ? a.woken === true : prev.has(a.id)) {
            out.add(a.id);
        }
    }
    return out;
}

/** Pure: the unread agent the Agent badge jumps to, the one that finished last (latest `idleSince`; one without it
 *  ranks oldest, and a tie keeps roster order). Undefined when no agent in the roster is unread. */
export function latestUnreadId(
    unread: ReadonlyMap<string, number>,
    agents: readonly { id: string; idleSince?: number }[]
): string | undefined {
    let best: { id: string; idleSince?: number } | undefined;
    for (const a of agents) {
        if (!unread.has(a.id)) {
            continue;
        }
        if (best == null || (a.idleSince ?? 0) > (best.idleSince ?? 0)) {
            best = a;
        }
    }
    return best?.id;
}

/** Pure: a count as a badge shows it, capped so the badge stays one small circle. */
/** Pure: the unread turns of the agents `ids` added up (a folded asleep group's badge). */
export function unreadTotal(unread: ReadonlyMap<string, number>, ids: readonly string[]): number {
    return ids.reduce((sum, id) => sum + (unread.get(id) ?? 0), 0);
}

export function unreadLabel(n: number): string {
    return n > 9 ? "9+" : String(n);
}

/** Pure: the agents whose terminal is on screen. Nothing while the window is not focused (arcterm behind another app
 *  shows you nothing); otherwise only on the Agent surface with its terminal centre: the focused agent, and every cell
 *  of the grid when the focused agent is one of them (the grid then shows them all). */
export function viewingIds(
    windowFocused: boolean,
    onAgentSurface: boolean,
    center: CenterMode,
    focusId: string | undefined,
    grid: GridState
): Set<string> {
    if (!windowFocused || !onAgentSurface || center !== "terminal" || focusId == null) {
        return new Set();
    }
    return grid.ids.includes(focusId) ? new Set(grid.ids) : new Set([focusId]);
}

/** Pure: the agents of `ids` still on screen (`shown`, viewingIds whatever the window's focus): what is kept only while
 *  its agent stays on screen (unreadagentsstore.ts unreadOpenTakenAtom). The same set when none left. */
export function stillShown(ids: ReadonlySet<string>, shown: ReadonlySet<string>): ReadonlySet<string> {
    const kept = [...ids].filter((id) => shown.has(id));
    return kept.length === ids.size ? ids : new Set(kept);
}

/** Pure: the agents in view whose count goes to 0 at sight, those showing their terminal. One showing Chat is left out
 *  of it (`chatShown`): its Chat counts its turns down as it reads them, and a turn that ends while you read further up
 *  still adds one. */
/** Pure: what a row menu offers for the agent's unread count. "read" once it has a count; "unread" for one whose turns
 *  count (nextUnread's rules: not asking, not nested, its launch did not die); null where a count would be dropped at
 *  once, so the item would do nothing. */
export function unreadMenuChoice(
    count: number,
    agent: UnreadAgent,
    nested: ReadonlySet<string>
): "read" | "unread" | null {
    if (count > 0) {
        return "read";
    }
    if (agent.state === "asking" || nested.has(agent.id) || agent.startError || agent.exitedBeforeSession) {
        return null;
    }
    return "unread";
}

/** Pure: the agents read at sight (seenAtSight) less those the person marked unread while on screen (unreadHoldAtom):
 *  a mark on an agent in view showing its terminal stays until the agent leaves the screen. */
export function seenUnlessHeld(seen: ReadonlySet<string>, held: ReadonlySet<string>): Set<string> {
    return new Set([...seen].filter((id) => !held.has(id)));
}

export function seenAtSight(viewing: ReadonlySet<string>, chatShown: ReadonlySet<string>): Set<string> {
    return new Set([...viewing].filter((id) => !chatShown.has(id)));
}

/** Pure: what localStorage held for the unread counts (parsed JSON): each agent's count where it is a whole number above 0,
 *  anything else dropped. */
export function parseUnread(value: unknown): Map<string, number> {
    const out = new Map<string, number>();
    if (value == null || typeof value !== "object" || Array.isArray(value)) {
        return out;
    }
    for (const [id, n] of Object.entries(value)) {
        if (Number.isInteger(n) && (n as number) > 0) {
            out.set(id, n as number);
        }
    }
    return out;
}

/** Pure: two unread maps hold the same ids with the same counts. */
export function sameCounts(a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): boolean {
    if (a.size !== b.size) {
        return false;
    }
    for (const [id, n] of a) {
        if (b.get(id) !== n) {
            return false;
        }
    }
    return true;
}
