// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The one door to an agent's brainstorm (docs/superpowers/specs/2026-12-14-brainstorm-in-right-rail-design.md P3, P4, P12).
// While the agent asks its design questions (talkInRail, brainstormmodel.ts) the brainstorm lives in the right rail's
// Brainstorm tab, beside Chat; from the design's review on it lives in the center. Every entry that shows the brainstorm
// (the `b` key, the header, the tree's chip, Chat's Open in Brainstorm, the tab's own buttons, the board dialog, Jarvis's
// addresses) goes through showBrainstorm, so no entry can bring the question back into the center. setAgentView stays the
// raw "put it in the center" step.
//
// Imports only the stores below, so any view may import it without a cycle.

import { globalStore } from "@/app/store/jotaiStore";
import { atom, type PrimitiveAtom } from "jotai";
import { atomFamily } from "jotai/utils";
import { getProcExitAtom } from "./agentcontrollerstore";
import { openRailBrainstorm } from "./agentrailstore";
import type { AgentVM } from "./agentsviewmodel";
import { setAgentView } from "./agentview";
import { firstRailOpen, procExited, talkInRail } from "./brainstormmodel";
import { getBrainstorm, openBrainstormDesign, shownBrainstormFile } from "./brainstormstore";
import { terminalFullscreenAtom } from "./railstore";

/** The part of an agent the door reads: its id, the block whose process may have exited, and whether it sleeps. */
type DoorAgent = Pick<AgentVM, "id" | "blockId" | "sleeping">;

/** Whether the agent's brainstorm is in the talk phase now, so its question is the rail's. */
export function brainstormTalks(agent: DoorAgent): boolean {
    const s = getBrainstorm(agent.id);
    if (s == null) {
        return false;
    }
    const exit = globalStore.get(getProcExitAtom(agent.blockId ?? ""));
    return talkInRail(shownBrainstormFile(s), s, procExited(exit, agent.sleeping));
}

/** Shows the agent's brainstorm. During the talk phase that is the rail's Brainstorm tab, opened and given the focus (Chat
 *  or the terminal stays in the center), with terminal fullscreen turned off: fullscreen hides the rail, and a door that
 *  shows nothing is no door (P3). Otherwise it is the center, in place of Chat or the terminal, which fullscreen leaves
 *  alone. */
export function showBrainstorm(agent: DoorAgent): void {
    if (brainstormTalks(agent)) {
        globalStore.set(terminalFullscreenAtom, false);
        openRailBrainstorm(agent.id, true);
        return;
    }
    setAgentView(agent.id, "brainstorm", Date.now());
}

/** What a link in the Brainstorm tab asks of the design in the center: the part rows to open (the first scrolled to) and
 *  the board to open large in its own dialog, if any. `nonce` rises on every ask, so the same link works twice. */
export type DesignFocus = { ids: string[]; board?: string; nonce: number };

export const designFocusAtom = atomFamily(
    (_agentId: string) => atom<DesignFocus | null>(null) as PrimitiveAtom<DesignFocus | null>
);

/** Puts the design in the center over Chat or the terminal (the talk phase's link, "Open the design", a board chip while
 *  the design is open) and asks it, through designFocusAtom, to open `ids` and the `board`. */
export function openDesignAt(agentId: string, ids: string[], board?: string): void {
    const atomOf = designFocusAtom(agentId);
    const nonce = (globalStore.get(atomOf)?.nonce ?? 0) + 1;
    globalStore.set(atomOf, board != null ? { ids, board, nonce } : { ids, nonce });
    setAgentView(agentId, "brainstorm", Date.now());
}

/** Leaves the design opened over Chat or the terminal: the center is the agent's Chat or terminal again (its chat mode
 *  decides which), and the design is no longer open over the question. An ask the tab made that the design never took
 *  (the pane was on a check, a run or the exit card then) is dropped too, so it does not replay the next time the design
 *  mounts. */
export function leaveDesign(agentId: string): void {
    setAgentView(agentId, "terminal", Date.now());
    openBrainstormDesign(agentId, false);
    globalStore.set(designFocusAtom(agentId), null);
}

/** The brainstorm files (by path) that have opened the rail on their own, in memory: also the pending flag. An unfocused
 *  agent's first question opens nothing until the person focuses that agent, and a restart may open once more. */
export const railOpenedPathsAtom = atom<ReadonlySet<string>>(new Set<string>()) as PrimitiveAtom<ReadonlySet<string>>;

/** The first question of a brainstorm opens the rail on its Brainstorm tab, once per brainstorm path. `agentSurfaceShown`:
 *  the Agent surface is on screen; the rail is the surface's, shared by every agent, so nothing opens while another
 *  surface is up. Returns whether it opened. It leaves terminal fullscreen as it is: the first open must not take the
 *  screen from the person unasked (showBrainstorm, which they ask for, turns it off). */
export function maybeOpenRailFirst(agent: DoorAgent, agentSurfaceShown: boolean): boolean {
    if (!agentSurfaceShown) {
        return false;
    }
    const s = getBrainstorm(agent.id);
    if (s == null) {
        return false;
    }
    const opened = globalStore.get(railOpenedPathsAtom);
    if (!firstRailOpen(brainstormTalks(agent), shownBrainstormFile(s), opened.has(s.path))) {
        return false;
    }
    openRailBrainstorm(agent.id);
    globalStore.set(railOpenedPathsAtom, new Set([...opened, s.path]));
    return true;
}
