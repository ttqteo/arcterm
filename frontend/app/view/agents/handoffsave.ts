// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Save for later on the plan Handoff card (docs/superpowers/specs/2026-12-17-save-to-initiative-design.md, board
// Handoff.dc.html), the pure model: the row's detail and whether it is off, the design a press saves, and the words that
// answer the agent's ask, with the parser that reads them back for the ✓ row. No React, no jotai, no RPC: the card
// (chathandoffcard.tsx) draws, the dock (chatpane.tsx) presses, saveddesignstore.ts writes.

import type { BrainstormFile } from "./brainstormmodel";

export const HANDOFF_SAVE_HEAD = "Not building it yet?";
export const HANDOFF_SAVE_LABEL = "Save for later";

const KEPT = "Nothing starts until you open it there.";

/** The words the agent is answered with once the plan is kept, as typed into its ask. They say the plan was saved, where,
 *  and that it is not to be built: the arc:handoff skill teaches the agent to write nothing, start nothing and stop. */
export function handoffSavedAnswer(initiative: string): string {
    return `Saved for later in “${initiative}”. ${SAVED_TAIL}`;
}

const SAVED_TAIL = "The plan is kept there and is not to be built now: write nothing, start nothing, and stop.";
const SAVED_ANSWER = new RegExp(
    `^Saved for later in “([\\s\\S]*)”\\. ${SAVED_TAIL.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`
);

/** The initiative a typed answer says the plan was saved in, or null when the answer is any other words. Reads what
 *  handoffSavedAnswer writes, the whole answer and nothing less (an answer a person typed that starts the same is theirs). */
export function savedInitiativeOf(typed: string | undefined): string | null {
    const m = typed != null ? SAVED_ANSWER.exec(typed.trim()) : null;
    const name = m?.[1].trim();
    return name ? name : null;
}

/** The ✓ row of a handoff answered by Save for later: `Saved for later · <initiative>`. */
export function handoffSavedLine(initiative: string): string {
    return `Saved for later · ${initiative}`;
}

/** The detail under the row: where the plan goes. `target` is the initiative the save goes to, null when the picker opens. */
export function handoffSaveDetail(target: string | null): string {
    return `Keeps the plan in ${target ?? "an initiative you pick"}. ${KEPT}`;
}

/** What the row says and whether it can be pressed. It is off for an agent that exited (`state` static), once the ask is
 *  answered (`sent`), while a save runs (`saving`; the four choices are off then too), and, with its reason as the detail,
 *  when the question names no plan file (`path` null) or its folder is not known (`abs` null: a relative path and no
 *  working directory to resolve it in). */
export function handoffSaveRow(i: {
    state: "waiting" | "static";
    sent: boolean;
    saving: boolean;
    path: string | null;
    abs: string | null;
    target: string | null;
}): { off: boolean; detail: string } {
    if (i.path == null) {
        return { off: true, detail: "The question names no plan file to keep." };
    }
    if (i.abs == null) {
        return { off: true, detail: "The plan's folder is not known yet, so its file cannot be kept." };
    }
    return { off: i.state !== "waiting" || i.sent || i.saving, detail: handoffSaveDetail(i.target) };
}

const base = (path: string) =>
    path
        .trim()
        .replace(/[\\/]+$/, "")
        .split(/[\\/]/)
        .pop() ?? "";

/** The brainstorm a Handoff save carries (plan decision 5): the agent's own, when it is done, has no run (none started,
 *  starting or queued) and is no kickoff. Else none: the plan is kept alone. `state` is the agent's brainstorm as the
 *  pane shows it (shownBrainstormFile) with its `brainstorm.json` path. */
export function handoffBrainstorm(
    agentId: string,
    state: { path: string; file: BrainstormFile | null } | null | undefined
): SavedDesign["brainstorm"] | undefined {
    const f = state?.file;
    if (state == null || f == null) {
        return undefined;
    }
    const open = f.done && f.run == null && f.kickoff == null && f.starting !== true && f.queued !== true;
    return open ? { tab: agentId, path: state.path } : undefined;
}

/** The design a press of Save for later keeps: the plan, by the plan's own title (its file name when it has none), its
 *  absolute path, the agent's project and the orchestrator shape (a plan is built as a run). `brainstorm` by
 *  handoffBrainstorm. */
export function handoffDesign(i: {
    planTitle?: string;
    planPath: string;
    project?: string;
    brainstorm?: SavedDesign["brainstorm"];
}): Omit<SavedDesign, "savedts"> {
    const title = i.planTitle?.replace(/\s+/g, " ").trim();
    return {
        title: title ? title : base(i.planPath),
        ...(i.project ? { project: i.project } : {}),
        plan: i.planPath,
        shape: "orchestrator",
        ...(i.brainstorm != null ? { brainstorm: i.brainstorm } : {}),
    };
}
