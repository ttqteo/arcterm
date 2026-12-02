// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The runs an agent handed its work to, as the Agent tree's asleep group reads them (runoriginasleep.ts): which asleep
// agents join the group at once (a run still going) and which stay out until opened (a run ended since). The opened
// bookkeeping is kept in localStorage, so a reload or a restart keeps an agent out; nothing is added or dropped before
// the roster's first read (rosterSeededAtom), as the unread store does. useRunOriginTracking runs in the always-mounted
// shell, since a run can end, and the person open its agent, while any surface shows. Also the hover that lights a run's
// origin agent: the row a run's row names (hoveredOriginAtom), and where that agent's row is (originTargetsAtom).

import { atoms } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import * as WOS from "@/app/store/wos";
import { atom, useAtomValue, type Atom, type PrimitiveAtom } from "jotai";
import { useEffect, useMemo } from "react";
import { centerModeAtom } from "./agentcenter";
import type { AgentsViewModel } from "./agents";
import { brainstormsAtom, shownBrainstormFile } from "./brainstormstore";
import { rosterSeededAtom } from "./liveagents";
import {
    nestedRunIds,
    openedNext,
    openedPruned,
    parseRunOpened,
    runMarks,
    runOriginAgents,
    sameTargets,
    type AgentRun,
    type RunMarks,
    type RunOpened,
} from "./runoriginasleep";
import { originRunsAtom, watchOriginRuns } from "./runoriginstore";

const RUN_OPENED_KEY = "agent.runOpened";

// the browser's store, or none where the page has no localStorage (a test's node; a hardened profile throws on the read)
function openedStore(): Storage | undefined {
    try {
        return window.localStorage;
    } catch {
        return undefined;
    }
}

function readRunOpened(): RunOpened | null {
    try {
        const raw = openedStore()?.getItem(RUN_OPENED_KEY);
        return raw == null ? null : parseRunOpened(JSON.parse(raw));
    } catch (err) {
        // what it held was not JSON, or the read threw: started afresh
        console.warn("reading when agents were opened after their runs failed", err);
        return null;
    }
}

function writeRunOpened(v: RunOpened): void {
    try {
        openedStore()?.setItem(RUN_OPENED_KEY, JSON.stringify(v));
    } catch (err) {
        console.warn("remembering when agents were opened after their runs failed", err);
    }
}

const stored = readRunOpened();
// none stored: this is the first launch with the bookkeeping, and `since` is now, so no run that ended before marks
// anything. Written at the roster's first read (useRunOriginTracking).
let unwritten = stored == null;
const runOpenedBaseAtom = atom<RunOpened>(stored ?? { since: Date.now(), at: {} }) as PrimitiveAtom<RunOpened>;

/** When each agent was last opened after its run ended; written, it is kept in localStorage. */
export const runOpenedAtom = atom(
    (get) => get(runOpenedBaseAtom),
    (_get, set, next: RunOpened) => {
        set(runOpenedBaseAtom, next);
        writeRunOpened(next);
    }
);

/** The runs' marks on the roster (runMarks), and run id -> the agent that started it (runOriginAgents). */
export type RunOriginState = { origins: ReadonlyMap<string, string>; marks: RunMarks };

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
    return a.size === b.size && [...a].every((x) => b.has(x));
}

function sameState(a: RunOriginState, b: RunOriginState): boolean {
    return (
        sameTargets(a.origins, b.origins) &&
        sameSet(a.marks.running, b.marks.running) &&
        sameSet(a.marks.held, b.marks.held)
    );
}

const stateAtoms = new WeakMap<AgentsViewModel, Atom<RunOriginState>>();

/** The runs the roster's agents started, live: those the origin index lists under a tab on the roster, the runs lineage
 *  knows with an origin on it, and the run each agent's brainstorm names, each read from its live object. The same value
 *  while nothing it says changes, so the tree does not redraw on every roster update. */
export function runOriginStateAtom(model: AgentsViewModel): Atom<RunOriginState> {
    let cached = stateAtoms.get(model);
    if (cached != null) {
        return cached;
    }
    let last: RunOriginState | null = null;
    cached = atom((get) => {
        const roster = get(model.agentsAtom);
        const lineage = get(model.lineageAtom);
        const index = get(originRunsAtom);
        const brainstorms = get(brainstormsAtom);
        const opened = get(runOpenedAtom);
        const onRoster = new Set(roster.map((a) => a.id));
        const brainstormRuns: Record<string, string> = {};
        for (const a of roster) {
            const run = shownBrainstormFile(brainstorms[a.id])?.run;
            if (run) {
                brainstormRuns[a.id] = run;
            }
        }
        // each run id with the copy to fall back on while its live object loads
        const found = new Map<string, Run | undefined>();
        for (const r of Object.values(index)) {
            if (r.origintabid && onRoster.has(r.origintabid)) {
                found.set(r.oid, r);
            }
        }
        for (const info of Object.values(lineage.runs)) {
            if (info.originId && onRoster.has(info.originId) && !found.has(info.runId)) {
                found.set(info.runId, undefined);
            }
        }
        for (const id of Object.values(brainstormRuns)) {
            if (!found.has(id)) {
                found.set(id, undefined);
            }
        }
        const runs: AgentRun[] = [];
        for (const [id, copy] of found) {
            const live = get(WOS.getWaveObjectAtom<Run>(WOS.makeORef("run", id))) ?? copy;
            if (live != null) {
                runs.push(live);
            }
        }
        const origins = runOriginAgents(runs, brainstormRuns, roster);
        const next: RunOriginState = {
            origins,
            marks: runMarks(runs, origins, nestedRunIds(roster, lineage.origins), opened),
        };
        if (last != null && sameState(last, next)) {
            return last;
        }
        last = next;
        return next;
    });
    stateAtoms.set(model, cached);
    return cached;
}

/** Keeps the opened bookkeeping: the agent open on the Agent surface (Chat or Terminal), with the window focused, counts
 *  as opened once its run ended, which lets it back into the group; an agent gone from the roster is dropped. Also keeps
 *  the origin index loaded, which the marks read. */
export function useRunOriginTracking(model: AgentsViewModel): void {
    useEffect(() => watchOriginRuns(), []);
    const state = useAtomValue(runOriginStateAtom(model));
    const agents = useAtomValue(model.agentsAtom);
    const focusId = useAtomValue(model.focusIdAtom);
    const surface = useAtomValue(model.surfaceAtom);
    const center = useAtomValue(centerModeAtom);
    const focused = useAtomValue(atoms.documentHasFocus);
    const seeded = useAtomValue(rosterSeededAtom);
    useEffect(() => {
        // before the roster's first read every agent looks gone, and dropping them would lose what was stored
        if (!seeded) {
            return;
        }
        const prev = globalStore.get(runOpenedAtom);
        const open = focused && surface === "agent" && center === "terminal" ? focusId : null;
        const next = openedPruned(
            openedNext(prev, state.marks.held, open, Date.now()),
            new Set(agents.map((a) => a.id))
        );
        if (next !== prev || unwritten) {
            unwritten = false;
            globalStore.set(runOpenedAtom, next);
        }
    }, [state, agents, focusId, surface, center, focused, seeded]);
}

/** The origin agent of the run whose row is under the pointer, or null. */
export const hoveredOriginAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

/** Where each agent's row is drawn now, as the hover lights it (runoriginasleep.ts originLitTargets); the tree writes it. */
export const originTargetsAtom = atom<ReadonlyMap<string, string>>(new Map()) as PrimitiveAtom<
    ReadonlyMap<string, string>
>;

const litKeyAtom = atom((get) => {
    const id = get(hoveredOriginAtom);
    return id == null ? null : (get(originTargetsAtom).get(id) ?? null);
});

/** Whether the row `key` names (`agent:<id>`, `asleep:<project>`, `folder:<project>`) is lit by the hovered run. Only
 *  the rows whose answer changes redraw. */
export function useOriginLit(key: string): boolean {
    const litAtom = useMemo(() => atom((get) => get(litKeyAtom) === key), [key]);
    return useAtomValue(litAtom);
}

/** The tree's targets, written only when they change. */
export function setOriginTargets(next: ReadonlyMap<string, string>): void {
    if (!sameTargets(globalStore.get(originTargetsAtom), next)) {
        globalStore.set(originTargetsAtom, next);
    }
}

/** The pointer handlers of a run's row: entering it lights the agent that started the run, leaving clears it. The origin
 *  is read at the moment the pointer enters: `fallback` (what the row knows: the run's origin tab, the agent a quick run
 *  nests under, a queued entry's tab), else the agent the run's origin map names for `runId`. None, and the row lights
 *  nothing. */
export function originHoverProps(
    model: AgentsViewModel,
    runId: string | undefined,
    fallback?: string
): { onPointerEnter: () => void; onPointerLeave: () => void } {
    const origin = () =>
        fallback || (runId ? globalStore.get(runOriginStateAtom(model)).origins.get(runId) : undefined) || null;
    // the pointer leaves one row before it enters the next, so leaving always clears
    return {
        onPointerEnter: () => globalStore.set(hoveredOriginAtom, origin()),
        onPointerLeave: () => globalStore.set(hoveredOriginAtom, null),
    };
}
