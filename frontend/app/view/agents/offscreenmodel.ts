// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The model the Agent surface is given. That surface stays mounted under display:none while another one shows, and
// everything in it that reads the roster or the clock rendered again at every status or usage event of any agent and at
// every second, for nothing drawn: about 200 component renders an event on every other surface (2026-11-30). This model
// is the cockpit's own with the roster, the terminals, the lineage and the clocks held while the Agent surface is off
// screen:
//
// - the roster and the terminals move on only when their shape does (rosterShape: an agent or terminal that came, left,
//   changed state, project, run, session or fell asleep), which is what the surface's own bookkeeping reads off screen
//   (the focus that follows a closed agent, the grids, which panes are mounted). Ages, activity lines and usage wait.
// - the clocks stand still.
//
// The moment the Agent surface shows, every one of them is the live value again, in the same render as the switch.
// Everything else on the model (the focus, the surface, each action) is the cockpit's own: the copy delegates to it.

import { atom, type Atom } from "jotai";
import type { AgentsViewModel } from "./agents";
import type { AgentVM } from "./agentsviewmodel";
import { endedWorkerAtomFor, finalStageAtomFor, lineageAtomFor } from "./runlineagestore";

/** What of a roster the Agent surface acts on while it is off screen: one line an agent or terminal. */
export function rosterShape(list: readonly AgentVM[]): string {
    return list
        .map((a) =>
            [
                a.id,
                a.blockId ?? "",
                a.kind ?? "",
                a.state,
                a.project ?? "",
                a.runId ?? "",
                a.transcriptPath ?? "",
                a.sleeping != null ? "z" : "",
                a.toolId ?? "",
            ].join("\u0001")
        )
        .join("\n");
}

/**
 * `source` while `live` holds; while it does not, the value last handed out, until `moved` says the source's new
 * value differs from it in a way that counts (never, when left out). The first read is always the source's.
 */
export function heldAtom<T>(source: Atom<T>, live: Atom<boolean>, moved?: (held: T, next: T) => boolean): Atom<T> {
    let held: { value: T } | null = null;
    return atom((get) => {
        if (held == null || get(live)) {
            held = { value: get(source) };
            return held.value;
        }
        if (moved != null) {
            const next = get(source);
            if (moved(held.value, next)) {
                held = { value: next };
            }
        }
        return held.value;
    });
}

const shapeMoved = (held: AgentVM[], next: AgentVM[]) => held !== next && rosterShape(held) !== rosterShape(next);

/** The cockpit's model as the Agent surface reads it (see the header). */
export function agentSurfaceModel(model: AgentsViewModel): AgentsViewModel {
    const live = atom((get) => get(model.surfaceAtom) === "agent");
    const agentsAtom = heldAtom(model.agentsAtom, live, shapeMoved);
    const lineageAtom = lineageAtomFor(agentsAtom);
    const held: Partial<AgentsViewModel> = {
        agentsAtom,
        terminalsAtom: heldAtom(model.terminalsAtom, live, shapeMoved),
        lineageAtom,
        endedWorkerAtom: endedWorkerAtomFor(model.focusIdAtom, lineageAtom),
        finalStageAtom: finalStageAtomFor(model.focusIdAtom, lineageAtom),
        // read-only here: the one writer is NowTicker, which holds the cockpit's own model
        nowAtom: heldAtom(model.nowAtom, live) as unknown as AgentsViewModel["nowAtom"],
        structuralNowAtom: heldAtom(model.structuralNowAtom, live) as unknown as AgentsViewModel["structuralNowAtom"],
    };
    return Object.assign(Object.create(model) as AgentsViewModel, held);
}
