// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The hover that lights a run's origin agent (runoriginlit.ts): the agent each run on the roster was started by
// (runOriginsAtom), the row a run's row names (hoveredOriginAtom), and where that agent's row is (originTargetsAtom).
// useRunOriginTracking keeps the origin index loaded in the always-mounted shell, since a run can start while any
// surface shows.

import { globalStore } from "@/app/store/jotaiStore";
import * as WOS from "@/app/store/wos";
import { atom, useAtomValue, type Atom, type PrimitiveAtom } from "jotai";
import { useEffect, useMemo } from "react";
import type { AgentsViewModel } from "./agents";
import { brainstormsAtom, shownBrainstormFile } from "./brainstormstore";
import { runOriginAgents, sameTargets, type AgentRun } from "./runoriginlit";
import { originRunsAtom, watchOriginRuns } from "./runoriginstore";

const originAtoms = new WeakMap<AgentsViewModel, Atom<ReadonlyMap<string, string>>>();

/** Run id -> the agent on the roster that started it (runOriginAgents), live: the runs the origin index lists under a tab
 *  on the roster, the runs lineage knows with an origin on it, and the run each agent's brainstorm names, each read from
 *  its live object. The same value while nothing it says changes, so the tree does not redraw on every roster update. */
export function runOriginsAtom(model: AgentsViewModel): Atom<ReadonlyMap<string, string>> {
    let cached = originAtoms.get(model);
    if (cached != null) {
        return cached;
    }
    let last: ReadonlyMap<string, string> | null = null;
    cached = atom((get) => {
        const roster = get(model.agentsAtom);
        const lineage = get(model.lineageAtom);
        const index = get(originRunsAtom);
        const brainstorms = get(brainstormsAtom);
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
        const runs: AgentRun[] = [];
        for (const [id, copy] of found) {
            const live = get(WOS.getWaveObjectAtom<Run>(WOS.makeORef("run", id))) ?? copy;
            if (live != null) {
                runs.push(live);
            }
        }
        const next = runOriginAgents(runs, brainstormRuns, roster);
        if (last != null && sameTargets(last, next)) {
            return last;
        }
        last = next;
        return next;
    });
    originAtoms.set(model, cached);
    return cached;
}

const brainstormRunAtoms = new WeakMap<AgentsViewModel, Atom<ReadonlyMap<string, string>>>();

/** Run id -> the agent on the roster whose brainstorm names it (the run its Approve started), which the Agent tree nests
 *  under that agent's row (buildAgentTree). The same value while no brainstorm's run changes, so a brainstorm's other
 *  edits do not rebuild the tree. */
export function brainstormRunsAtom(model: AgentsViewModel): Atom<ReadonlyMap<string, string>> {
    let cached = brainstormRunAtoms.get(model);
    if (cached != null) {
        return cached;
    }
    let last: ReadonlyMap<string, string> | null = null;
    cached = atom((get) => {
        const brainstorms = get(brainstormsAtom);
        const next = new Map<string, string>();
        for (const a of get(model.agentsAtom)) {
            const run = shownBrainstormFile(brainstorms[a.id])?.run;
            if (run && !next.has(run)) {
                next.set(run, a.id);
            }
        }
        if (last != null && sameTargets(last, next)) {
            return last;
        }
        last = next;
        return next;
    });
    brainstormRunAtoms.set(model, cached);
    return cached;
}

/** Keeps the origin index loaded, which runOriginsAtom reads. */
export function useRunOriginTracking(): void {
    useEffect(() => watchOriginRuns(), []);
}

/** The agent whose row lights now, or null: the origin of the run whose row is under the pointer, or the agent whose
 *  bubble on a board is (useBubbleRowLight). */
export const hoveredOriginAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

/** Where each agent's row is drawn now, as the hover lights it (runoriginlit.ts originLitTargets); the tree writes it. */
export const originTargetsAtom = atom<ReadonlyMap<string, string>>(new Map()) as PrimitiveAtom<
    ReadonlyMap<string, string>
>;

const litKeyAtom = atom((get) => {
    const id = get(hoveredOriginAtom);
    return id == null ? null : (get(originTargetsAtom).get(id) ?? null);
});

/** Whether the row `key` names (`agent:<id>`, `folder:<project>`) is lit by the hovered run. Only the rows whose answer
 *  changes redraw. */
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
    const origin = () => fallback || (runId ? globalStore.get(runOriginsAtom(model)).get(runId) : undefined) || null;
    // the pointer leaves one row before it enters the next, so leaving always clears
    return {
        onPointerEnter: () => globalStore.set(hoveredOriginAtom, origin()),
        onPointerLeave: () => globalStore.set(hoveredOriginAtom, null),
    };
}

/** The pointer handlers of an agent's bubble on a board: while the pointer is on it the agent's row in the tree is lit (or
 *  the folded folder that holds it), since a bubble shows only its provider's mark. A bubble that goes from under the
 *  pointer (its board closed) fires no leave, so its unmount clears the light too. */
export function useBubbleRowLight(agentId: string): { onPointerEnter: () => void; onPointerLeave: () => void } {
    const clear = () => globalStore.set(hoveredOriginAtom, (cur) => (cur === agentId ? null : cur));
    useEffect(() => clear, [agentId]);
    return { onPointerEnter: () => globalStore.set(hoveredOriginAtom, agentId), onPointerLeave: clear };
}

/** The agent whose row is under the pointer, or null: the other way round, it lights the rows of the runs it started
 *  (useRunLit). */
export const hoveredAgentAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

/** The pointer handlers of an agent's row: entering it lights the runs that agent started, leaving clears it. */
export function agentHoverProps(agentId: string): { onPointerEnter: () => void; onPointerLeave: () => void } {
    return {
        onPointerEnter: () => globalStore.set(hoveredAgentAtom, agentId),
        onPointerLeave: () => globalStore.set(hoveredAgentAtom, null),
    };
}

/** Whether a run's row is lit by the hovered agent: that agent started the run, read as originHoverProps reads it
 *  (`fallback`, else the origin map's entry for `runId`). The origin map is only read while an agent is hovered. */
export function useRunLit(model: AgentsViewModel, runId: string | undefined, fallback?: string): boolean {
    const litAtom = useMemo(
        () =>
            atom((get) => {
                const hovered = get(hoveredAgentAtom);
                if (hovered == null || (!runId && !fallback)) {
                    return false;
                }
                return (fallback || (runId ? get(runOriginsAtom(model)).get(runId) : undefined)) === hovered;
            }),
        [model, runId, fallback]
    );
    return useAtomValue(litAtom);
}
