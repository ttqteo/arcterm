// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Chat spotlight, the pure half: a mode of the Agent surface that turns Chat's words pure white and fades what is around
// Chat to 35% (docs/superpowers/specs/2027-01-03-chat-spotlight-design.md). Here: when the mode applies, and which of
// the regions around Chat are faded now. chatspotlightstore.ts holds the switch, chatspotlightview.ts follows the pointer,
// the keyboard focus and the open menus, and the rules that fade and whiten are in tailwindsetup.css.

import type { CenterMode } from "./agentcenter";
import type { ProjectTreeRow } from "./agentsidebarmodel";
import { waitsOnYou } from "./askingjump";
import { workerAsk } from "./runlineage";

/** The regions around Chat, each lit and faded on its own. An element that stands in one carries its name in
 *  `data-spot-region` (the pointer or the focus under it lights the region), and each part of it that fades carries the
 *  name in `data-spot`. A region's own ground and borders carry no mark, so they keep their colours; so does a part that
 *  never fades (an asking agent's row). */
export const SPOT_REGIONS = ["nav", "tree", "panel", "bar", "footer"] as const;
export type SpotRegion = (typeof SPOT_REGIONS)[number];

export interface CentreFacts {
    centerMode: CenterMode;
    // a subagent's interior has the centre
    subagent: boolean;
    // a canvas, a brainstorm, a review or an app stands in the cells' place
    swapped: boolean;
    // the cells are drawn (an agent with no terminal yet shows the launch card instead)
    gridShown: boolean;
    // a board stands on the stage: Chat is its window or the column beside it, and the board is what the person looks at
    onStage: boolean;
    // the docked terminal is maximized over the cells
    dockMax: boolean;
    // the agent in focus draws its Chat, not its terminal (chatmode.ts showsChat)
    showsChat: boolean;
}

/** Whether the Agent surface's centre is the Chat of the agent in focus: on this machine, or its page on another one. */
export function chatInCentre(f: CentreFacts): boolean {
    if (f.centerMode === "peer") {
        return true;
    }
    const stackShown = f.centerMode === "terminal" && !f.subagent && !f.swapped;
    return stackShown && f.gridShown && !f.onStage && !f.dockMax && f.showsChat;
}

/** Whether the mode shows. The switch stays on where it does not apply, so coming back to Chat fades again. */
export function spotlightApplies(f: { on: boolean; surface: string; chat: boolean }): boolean {
    return f.on && f.surface === "agent" && f.chat;
}

/** The faded regions, as the root's `data-spot-dim` says them. */
export function dimRegions(lit: readonly (string | null | undefined)[]): string {
    return SPOT_REGIONS.filter((r) => !lit.includes(r)).join(" ");
}

/** The regions a menu drawn outside them keeps lit: the ones lit as it opened. A change of an open menu with the pointer
 *  already in the menu, so in no region, keeps what was held. */
export function heldRegions(f: { open: boolean; lit: readonly string[]; held: readonly string[] }): readonly string[] {
    if (!f.open) {
        return [];
    }
    return f.lit.length > 0 ? f.lit : f.held;
}

/** Whether a row of the Agent list says that an agent waits on you, so it never fades: the agent's own row, and the row
 *  that counts it where a fold can hide it (a project's folder, a folded conductor). A split's row stays too, and fades
 *  the cells that do not wait (agenttree.tsx SplitGrid). */
export function rowStaysLit(r: ProjectTreeRow): boolean {
    switch (r.kind) {
        case "group":
            return r.attn > 0;
        case "parent":
            return waitsOnYou(r.agent) || (r.conductor != null && !r.conductor.open && r.conductor.attn > 0);
        case "lead":
        case "check":
        case "stage":
            return waitsOnYou(r.agent);
        case "final":
            return r.agent != null && waitsOnYou(r.agent);
        case "worker": {
            // a question its lead holds does not wait on you
            const owner = r.nested ? undefined : workerAsk(r.run.digest, r.task.id)?.owner;
            return owner === "you" || (owner == null && r.agent != null && waitsOnYou(r.agent));
        }
        case "split":
            return r.cells.some((c) => waitsOnYou(c.vm));
        default:
            return false;
    }
}

export function parseSpotlightOn(raw: string | null): boolean {
    return raw === "true";
}
