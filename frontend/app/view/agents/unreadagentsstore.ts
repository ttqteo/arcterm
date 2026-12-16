// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// How many turns each agent finished while you were not looking (unreadagents.ts), kept in a module-level atom so the
// nav rail's Agent badge and the sidebar's rows read one map. useUnreadTracking runs in the always-mounted shell, since
// a turn can end while any surface is showing. Kept in localStorage, so a restart or a reload after the Mac slept keeps
// the counts; nothing is counted or dropped until the roster is ready (unreadRosterAtom), before which every agent
// would look gone. A turn that ends while the window is not focused stays unread, even on the agent in view. An agent
// in view showing its terminal is read at sight; one showing Chat is read turn by turn as its Chat sees them
// (chatunread.ts), which sets its count (readTurns).

import { atoms } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { atom, useAtomValue, type Atom, type PrimitiveAtom } from "jotai";
import { useEffect, useMemo, useRef } from "react";
import { centerModeAtom } from "./agentcenter";
import type { AgentsViewModel } from "./agents";
import type { AgentState, AgentVM } from "./agentsviewmodel";
import { showsChat } from "./chatmode";
import { chatModesAtom } from "./chatmodestore";
import { devRosterReadyAtom } from "./devmock";
import { agentGridAtom } from "./gridstore";
import { sleepingRestingJudges } from "./pairmodel";
import { usePairs, useRestingJudges } from "./pairstore";
import {
    compactingIds,
    nestedIds,
    nextUnread,
    nextWokeLast,
    pairJudgeIds,
    parseUnread,
    sameCounts,
    seenAtSight,
    seenUnlessHeld,
    stillShown,
    viewingIds,
} from "./unreadagents";
import type { TurnAt } from "./unreadturns";

const UNREAD_KEY = "agent.unread";

// the browser's store, or none where the page has no localStorage (a test's node; a hardened profile throws on the read)
function unreadStore(): Storage | undefined {
    try {
        return window.localStorage;
    } catch {
        return undefined;
    }
}

function readUnread(): Map<string, number> {
    try {
        const raw = unreadStore()?.getItem(UNREAD_KEY);
        return raw == null ? new Map() : parseUnread(JSON.parse(raw));
    } catch (err) {
        // what it held was not JSON, or the read threw: nothing unread
        console.warn("reading the unread counts failed", err);
        return new Map();
    }
}

function writeUnread(unread: ReadonlyMap<string, number>): void {
    try {
        unreadStore()?.setItem(UNREAD_KEY, JSON.stringify(Object.fromEntries(unread)));
    } catch (err) {
        console.warn("remembering the unread counts failed", err);
    }
}

const unreadBaseAtom = atom<ReadonlyMap<string, number>>(readUnread()) as PrimitiveAtom<ReadonlyMap<string, number>>;

/** Each agent's count of finished turns not read; written, it is kept in localStorage. */
export const unreadAgentsAtom = atom(
    (get) => get(unreadBaseAtom),
    (_get, set, next: ReadonlyMap<string, number>) => {
        set(unreadBaseAtom, next);
        writeUnread(next);
    }
);

/** The roster the counts are kept against (`model.agentsAtom`), or null until it is ready (devmock.ts
 *  devRosterReadyAtom: the roster seeded and, in a dev build, the fixture fetch settled). Before the first read every
 *  agent looks gone, and in a dev build with a fixture the live roster stands in until the fixture lands: counting
 *  against either would drop the stored counts of agents that are there. */
export function unreadRosterAtom(model: Pick<AgentsViewModel, "agentsAtom">): Atom<AgentVM[] | null> {
    return atom((get) => (get(devRosterReadyAtom) ? get(model.agentsAtom) : null));
}

export function useUnreadTracking(model: AgentsViewModel): void {
    const roster = useAtomValue(useMemo(() => unreadRosterAtom(model), [model]));
    const focusId = useAtomValue(model.focusIdAtom);
    const surface = useAtomValue(model.surfaceAtom);
    const center = useAtomValue(centerModeAtom);
    const grid = useAtomValue(agentGridAtom);
    const lineage = useAtomValue(model.lineageAtom);
    const focused = useAtomValue(atoms.documentHasFocus);
    const modes = useAtomValue(chatModesAtom);
    // a pair's judges have no count: their answers go to the working agent, and the tree draws no row of their own
    const pairs = usePairs();
    const resting = useRestingJudges();
    const prevStates = useRef<ReadonlyMap<string, AgentState>>(new Map());
    const prevCompacting = useRef<ReadonlySet<string>>(new Set());
    // the agents whose last finished turn a background task woke (nextWokeLast); not kept over a restart, where the
    // first woken turn after it counts again
    const wokeLast = useRef<ReadonlySet<string>>(new Set());
    useEffect(() => {
        // before the roster is ready every agent looks gone, and dropping them would lose the stored counts
        if (roster == null) {
            return;
        }
        const agents = roster;
        const prev = globalStore.get(unreadAgentsAtom);
        const chatShown = new Set(agents.filter((a) => showsChat(a, modes[a.id])).map((a) => a.id));
        const next = nextUnread(
            prev,
            prevStates.current,
            agents,
            // one marked unread from its row menu while in view keeps its mark until it leaves the screen
            seenUnlessHeld(
                seenAtSight(viewingIds(focused, surface === "agent", center, focusId, grid), chatShown),
                globalStore.get(unreadHoldAtom)
            ),
            new Set([...nestedIds(lineage, agents), ...pairJudgeIds(pairs, sleepingRestingJudges(resting, agents))]),
            prevCompacting.current,
            wokeLast.current
        );
        wokeLast.current = nextWokeLast(wokeLast.current, prevStates.current, agents);
        prevStates.current = new Map(agents.map((a) => [a.id, a.state]));
        prevCompacting.current = compactingIds(agents);
        // the open taken ends once its agent is off screen: coming back with unread turns, Chat goes to them again
        const taken = globalStore.get(unreadOpenTakenAtom);
        if (taken.size > 0) {
            const kept = stillShown(taken, viewingIds(true, surface === "agent", center, focusId, grid));
            if (kept !== taken) {
                globalStore.set(unreadOpenTakenAtom, kept);
            }
        }
        // a hold ends once its agent is off screen: coming back, Chat reads its marked turns as any unread ones
        const holds = globalStore.get(unreadHoldAtom);
        if (holds.size > 0) {
            const shown = viewingIds(true, surface === "agent", center, focusId, grid);
            const kept = [...holds].filter((id) => shown.has(id));
            if (kept.length !== holds.size) {
                globalStore.set(unreadHoldAtom, new Set(kept));
            }
        }
        if (!sameCounts(prev, next)) {
            globalStore.set(unreadAgentsAtom, next);
        }
        dropMarked((id) => next.has(id));
    }, [roster, focusId, surface, center, grid, lineage, focused, modes, pairs, resting]);
}

/** The agents whose Chat already went to their first unread turn this time they came on screen (ChatConversation's
 *  rule). A Chat that mounts again while its agent stays on screen (its transcript read again, its cell turned into a
 *  bubble's window) opens where the reader was, not at those turns again: the jump is once per coming on screen. Gone
 *  once the agent leaves the screen (useUnreadTracking). */
export const unreadOpenTakenAtom = atom<ReadonlySet<string>>(new Set<string>()) as PrimitiveAtom<ReadonlySet<string>>;

/** Chat went to the agent's first unread turn: a Chat of the agent that mounts while it stays on screen does not again. */
export function takeUnreadOpen(agentId: string): void {
    const taken = globalStore.get(unreadOpenTakenAtom);
    if (!taken.has(agentId)) {
        globalStore.set(unreadOpenTakenAtom, new Set([...taken, agentId]));
    }
}

// The first unread turn each agent's Chat last went to, named as the kept place names an entry: by its anchor, else by its
// key (transcriptplace.ts; unreadturns.ts TurnAt). Unlike the taken set it outlives the agent leaving the screen: back on
// the same turn, Chat opens at the reader's kept place (unreadturns.ts returnsToKeptPlace). Gone once the agent has
// nothing unread, or the person marks turns unread again.
const openedAt = new Map<string, TurnAt>();

export function unreadOpenedAt(agentId: string): TurnAt | undefined {
    return openedAt.get(agentId);
}

/** Chat went to the unread turn `turn`; undefined forgets it. */
export function noteUnreadOpenedAt(agentId: string, turn: TurnAt | undefined): void {
    if (turn == null) {
        openedAt.delete(agentId);
    } else {
        openedAt.set(agentId, turn);
    }
}

/** The agents the person marked unread from a turn while on screen: their Chat reads nothing (chatunread.ts) until the
 *  person scrolls it down (releaseUnreadHold) or the agent leaves the screen, so the turns they marked are not read
 *  again only because they sit in view, nor when the person scrolls up away from them. */
export const unreadHoldAtom = atom<ReadonlySet<string>>(new Set<string>()) as PrimitiveAtom<ReadonlySet<string>>;

/** The agents whose unread turns the person marked (markTurnsUnread) and has not read yet: their Chat finds them wherever
 *  they are, even above the person's last message, which turns that ended while away never are (unreadturns.ts
 *  sinceYourLast). Gone once the count is. */
export const unreadMarkedAtom = atom<ReadonlySet<string>>(new Set<string>()) as PrimitiveAtom<ReadonlySet<string>>;

function dropMarked(keep: (id: string) => boolean): void {
    const marked = globalStore.get(unreadMarkedAtom);
    const kept = [...marked].filter(keep);
    if (kept.length !== marked.size) {
        globalStore.set(unreadMarkedAtom, new Set(kept));
    }
}

/** "Mark unread from here": the agent's count becomes `count` (that turn and every later one) and holds there until the
 *  person scrolls its Chat down or it leaves the screen. */
export function markTurnsUnread(agentId: string, count: number): void {
    const next = new Map(globalStore.get(unreadAgentsAtom));
    next.set(agentId, Math.max(1, count));
    globalStore.set(unreadAgentsAtom, next);
    openedAt.delete(agentId);
    globalStore.set(unreadHoldAtom, new Set([...globalStore.get(unreadHoldAtom), agentId]));
    globalStore.set(unreadMarkedAtom, new Set([...globalStore.get(unreadMarkedAtom), agentId]));
}

/** A row menu's "Mark as unread": the agent's last finished turn counts unread again. On screen it holds as Chat's
 *  "Mark unread from here" does (markTurnsUnread); off screen there is nothing to hold, and coming back reads it as any
 *  unread turn. */
export function markLastTurnUnread(model: AgentsViewModel, agentId: string): void {
    const shown = viewingIds(
        true,
        globalStore.get(model.surfaceAtom) === "agent",
        globalStore.get(centerModeAtom),
        globalStore.get(model.focusIdAtom),
        globalStore.get(agentGridAtom)
    ).has(agentId);
    if (shown) {
        markTurnsUnread(agentId, 1);
        return;
    }
    const next = new Map(globalStore.get(unreadAgentsAtom));
    next.set(agentId, 1);
    globalStore.set(unreadAgentsAtom, next);
    openedAt.delete(agentId);
    globalStore.set(unreadMarkedAtom, new Set([...globalStore.get(unreadMarkedAtom), agentId]));
}

/** A row menu's "Mark as read": the agent's count is gone, and so is any hold a mark left on it. */
export function markAllRead(agentId: string): void {
    releaseUnreadHold(agentId);
    readTurns(agentId, 0);
}

/** The person scrolled the agent's Chat down after marking it unread: from here its Chat reads turns as they come into view. */
export function releaseUnreadHold(agentId: string): void {
    const holds = globalStore.get(unreadHoldAtom);
    if (holds.has(agentId)) {
        globalStore.set(unreadHoldAtom, new Set([...holds].filter((id) => id !== agentId)));
    }
}

/** Sets an agent's count as its Chat read some of its turns (chatunread.ts); 0 drops it from the map. */
export function readTurns(agentId: string, count: number): void {
    const prev = globalStore.get(unreadAgentsAtom);
    if ((prev.get(agentId) ?? 0) === count) {
        return;
    }
    const next = new Map(prev);
    if (count > 0) {
        next.set(agentId, count);
    } else {
        next.delete(agentId);
        dropMarked((id) => id !== agentId);
        openedAt.delete(agentId);
    }
    globalStore.set(unreadAgentsAtom, next);
}

/** Whether the agent is on screen (viewingIds, whatever the window's focus), and whether what is on screen is read now
 *  (the window has the focus). Read at render, from the atoms useUnreadTracking reads, so a cell that mounts as its
 *  agent comes into view sees itself on screen in its first render. */
export function useAgentOnScreen(model: AgentsViewModel, agentId: string): { shown: boolean; focused: boolean } {
    const focusId = useAtomValue(model.focusIdAtom);
    const surface = useAtomValue(model.surfaceAtom);
    const center = useAtomValue(centerModeAtom);
    const grid = useAtomValue(agentGridAtom);
    const focused = useAtomValue(atoms.documentHasFocus);
    return { shown: viewingIds(true, surface === "agent", center, focusId, grid).has(agentId), focused };
}
