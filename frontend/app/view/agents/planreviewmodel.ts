// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The rail's Plan to review, as rows: the chunks an agent proposed, and the ones just decided, which keep their place
// and an Undo until the rail re-reads (agent state changes, or a new mount). Pure: no jotai, no RPC.
// planreviewstore.ts holds the decisions, planreviewsection.tsx draws the rows.

import { CHUNK_PRIORITIES, type ChunkPriority } from "@/app/view/jarvis/chunkorder";
import { proposedRows } from "@/app/view/jarvis/proposedmodel";
import type { EditChunk } from "@/app/view/jarvis/trackeredit";

type PlanChunk = {
    label: string;
    status: string;
    stage?: string;
    priority?: string;
    notes?: { ts: number; text: string }[];
};

export type PlanRowState = "proposed" | "accepted" | "dropped";

// `priority`: the chunk's level when it has one the scale knows (chunkorder.ts), so a row can show it and a proposal
// can be given one before it is accepted
export type PlanRow = { label: string; meta: string; state: PlanRowState; priority?: ChunkPriority };

// A decision the person made on one chunk, with what Undo needs. `before` is the labels ahead of the chunk in the
// whole plan when it was decided: a dropped chunk is gone from the plan, so this is all that says where it went.
export type PlanDecision = {
    label: string;
    kind: "accepted" | "dropped";
    stage: string;
    before: string[];
};

// The 1-based place a dropped chunk goes back to: right after the nearest chunk ahead of it that is still in the plan,
// else first. Always within 1..length+1, which is all the server takes for an addChunk position, and it restores a
// whole dropped plan in order whichever row's Undo comes first.
export function restoreAt(before: string[], current: string[]): number {
    for (let i = before.length - 1; i >= 0; i--) {
        const at = current.indexOf(before[i]);
        if (at >= 0) {
            return at + 2;
        }
    }
    return 1;
}

// the plan's rows in its order: proposed ones, then decided ones still held. An accepted chunk is held while it is
// pending (Undo sets it back to proposed, which would be wrong for one that has since started); a dropped one while it
// is out of the plan, at the place it left.
export function planRows(chunks: PlanChunk[], decisions: PlanDecision[]): PlanRow[] {
    const proposed = new Map(proposedRows(chunks).map((r) => [r.label, r]));
    const live = new Map(chunks.map((c) => [c.label, c]));
    const held = decisions.filter((d) =>
        proposed.has(d.label)
            ? false
            : d.kind === "dropped"
              ? !live.has(d.label)
              : live.get(d.label)?.status === "pending"
    );
    const order = chunks.map((c) => c.label);
    // fewest chunks ahead first: a dropped chunk's predecessor is then in `order` before it is placed
    for (const d of held.filter((d) => d.kind === "dropped").sort((a, b) => a.before.length - b.before.length)) {
        order.splice(restoreAt(d.before, order) - 1, 0, d.label);
    }
    const decided = new Map(held.map((d) => [d.label, d]));
    const withLevel = (row: PlanRow): PlanRow => {
        const level = live.get(row.label)?.priority;
        return CHUNK_PRIORITIES.includes(level as ChunkPriority) ? { ...row, priority: level as ChunkPriority } : row;
    };
    return order.flatMap((label): PlanRow[] => {
        const p = proposed.get(label);
        if (p != null) {
            return [withLevel({ ...p, state: "proposed" })];
        }
        const d = decided.get(label);
        if (d == null) {
            return [];
        }
        return [
            withLevel({ label, meta: d.kind === "accepted" ? "accepted · now pending" : "dropped", state: d.kind }),
        ];
    });
}

/** The Priority menu of a proposed row: the scale, then No priority, the level it holds ticked. */
export function priorityMenuItems(
    current: string | undefined,
    pick: (priority: string) => void
): { label: string; value: string; checked: boolean; pick: () => void }[] {
    return [...CHUNK_PRIORITIES, ""].map((value) => ({
        label: value === "" ? "No priority" : value,
        value,
        checked: (current ?? "") === value,
        pick: () => pick(value),
    }));
}

// The rail's one opened row: the one the person opened while it is still proposed, else the first proposed, so a lone
// proposal reads whole at once and an Accept moves on to the next. `pick` null: the person folded the open row, so none.
export function openPlanRow(rows: PlanRow[], pick: string | null | undefined): string | null {
    if (pick === null) {
        return null;
    }
    const waiting = rows.filter((r) => r.state === "proposed").map((r) => r.label);
    return pick !== undefined && waiting.includes(pick) ? pick : (waiting[0] ?? null);
}

// The footer under the rows. One proposal has its Drop on the row, so the footer offers no "all" and no Drop; `hint`
// says what Continue does without the title, which the row above already shows.
export function planFoot(waiting: number): { cont: string; accept: string; drop: string | null; hint: string } {
    return waiting === 1
        ? {
              cont: "Accept and continue",
              accept: "Accept",
              drop: null,
              hint: "Continue tells the agent to start on it.",
          }
        : {
              cont: "Accept all and continue",
              accept: "Accept all",
              drop: "Drop all",
              hint: "Continue tells the agent to start on the first one.",
          };
}

export function proposedCount(rows: PlanRow[]): number {
    return rows.filter((r) => r.state === "proposed").length;
}

// Whether Chat draws its Plan to review card: the agent has an initiative and a row to show, one still proposed or one
// just decided and held for Undo. The card stays while the decided rows are held, so the last Accept does not take its
// Undo away; the next re-read ends them and the card goes.
export function chatPlanShown(hasEffort: boolean, rows: PlanRow[]): boolean {
    return hasEffort && rows.length > 0;
}

// the decisions for these labels, read off the plan as it is before the change is sent
export function decisionsFor(chunks: PlanChunk[], labels: string[], kind: PlanDecision["kind"]): PlanDecision[] {
    return labels.flatMap((label): PlanDecision[] => {
        const at = chunks.findIndex((c) => c.label === label);
        if (at < 0) {
            return [];
        }
        return [{ label, kind, stage: chunks[at].stage ?? "", before: chunks.slice(0, at).map((c) => c.label) }];
    });
}

export function addDecisions(prev: PlanDecision[], add: PlanDecision[]): PlanDecision[] {
    const labels = new Set(add.map((d) => d.label));
    return [...prev.filter((d) => !labels.has(d.label)), ...add];
}

export function removeDecision(prev: PlanDecision[], label: string): PlanDecision[] {
    return prev.filter((d) => d.label !== label);
}

// the whole plan in the shape the store's position-aware calls take
export function planEditChunks(chunks: PlanChunk[]): EditChunk[] {
    return chunks.map((c) => ({ label: c.label, stage: c.stage ?? "" }));
}
