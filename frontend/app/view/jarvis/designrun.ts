// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// New run on a saved design (docs/superpowers/specs/2026-12-17-save-to-initiative-design.md, "Coming back to it"): an open
// chunk that keeps a design (EffortChunk.design, written by Save for later) opens the launcher filled in, and shows where its
// run stands until then. Pure, no jotai and no RPC: the reads and the launcher come in as dependencies, as laterchunks.ts
// takes its writes.

import { designGoal } from "@/app/view/agents/brainstormmodel";
import { sameRepoPath } from "@/util/paths";
import { isOpenChunk } from "./laterchunk";
import type { NewRunPrefill, RunHandback } from "./newrun";

/** What the New run control draws, by the `data-state` it carries: a button for `new` and `off`, text for the other two.
 *  `off` names the files that are not on disk (the spec or the plan the design names); `blocked` is a queue entry that can
 *  never start by waiting, with its reason. A chunk that gets no control is null. */
export type DesignRunState =
    | { kind: "new" }
    | { kind: "off"; missing: string[] }
    | { kind: "queued" }
    | { kind: "blocked"; reason: string };

export type DesignChunk = {
    label: string;
    status: string;
    workrefs?: readonly ChunkWorkRef[];
    design?: SavedDesign;
};

/** The queue entry whose chunks name this chunk of this initiative (`oid` is the effort's own id, without `effort:`). A
 *  start through New run, or the sheet's Start a run, puts its chunks on the entry (CommandCreateRunData.Chunks). */
export function queuedEntryFor(
    entries: readonly RunQueueEntry[],
    oid: string,
    label: string
): RunQueueEntry | undefined {
    return entries.find((e) => e.data?.chunks?.some((c) => c.effortoid === oid && c.chunklabel === label));
}

/**
 * Where an open chunk's New run stands, or null when it gets no control: it has no design, it is not open (pending, active
 * or blocked: the statuses the Later section lists), or a run holds it (a `run` workref, which the run drops when it ends:
 * a run that finished leaves New run on its chunk until the chunk is ticked).
 *
 * A waiting entry that names the chunk comes before the files: Queued, or the blocked entry's reason. `gone` is the set of
 * paths a read found missing; only the spec and the plan turn New run off, since a board that is gone opens New run without
 * it (designRunPrefill).
 */
export function designRunState(
    chunk: DesignChunk,
    oid: string,
    queue: readonly RunQueueEntry[],
    gone: ReadonlySet<string>
): DesignRunState | null {
    const design = chunk.design;
    if (design == null || !isOpenChunk(chunk.status)) {
        return null;
    }
    if ((chunk.workrefs ?? []).some((w) => w.kind === "run")) {
        return null;
    }
    const entry = queuedEntryFor(queue, oid, chunk.label);
    if (entry != null) {
        return entry.state === "blocked" ? { kind: "blocked", reason: entry.reason ?? "" } : { kind: "queued" };
    }
    const missing = [design.spec, design.plan].filter((p): p is string => !!p && gone.has(p));
    return missing.length > 0 ? { kind: "off", missing } : { kind: "new" };
}

function lastSegment(path: string): string {
    const parts = path.split(/[\\/]+/).filter(Boolean);
    return parts[parts.length - 1] ?? path;
}

/** What names the files New run is off for, beside the button: "spec.md is not on disk". */
export function goneReason(missing: readonly string[]): string {
    const names = missing.map(lastSegment);
    return `${names.join(" and ")} ${names.length === 1 ? "is" : "are"} not on disk`;
}

/** The agent tab a design was saved from, when the run's id may still be told to it: the tab must exist, and it must not
 *  have another brainstorm attached now (`attachedPath` is that brainstorm's file, null for none), since the run's id
 *  would be written into the wrong file. None for a design saved with no brainstorm. */
export function designSourceTab<T extends { id: string }>(
    design: SavedDesign,
    agents: readonly T[],
    attachedPath: (tab: string) => string | null
): T | null {
    const b = design.brainstorm;
    if (b == null) {
        return null;
    }
    const agent = agents.find((a) => a.id === b.tab);
    if (agent == null) {
        return null;
    }
    const attached = attachedPath(agent.id);
    return attached == null || sameRepoPath(attached, b.path) ? agent : null;
}

/**
 * The prefill New run opens the launcher with. Without a plan: the goal Approve would have written (`designGoal`, from the
 * design's own title: the chunk's label may be cut, numbered or renamed), the spec, the board and the shape, which stays
 * quick only when there is no board to attach (a prototype rides only an orchestrator run). With a plan: an orchestrator
 * start from the plan's path and no goal, whatever else the design holds. This chunk rides in `chunks`, so the run takes
 * it once it has started.
 *
 * `boardGone` leaves the board out and says so in the prefill's note. `source` is what the run's start is told to the
 * brainstorm's agent through, when that tab still exists (designSourceTab).
 */
export function designRunPrefill(
    design: SavedDesign,
    ref: RunEffortRef,
    opts: { fallbackProject?: string; boardGone?: boolean; source?: { handback: RunHandback } | null } = {}
): NewRunPrefill {
    const board = opts.boardGone ? undefined : design.board;
    const fromPlan = !!design.plan;
    const out: NewRunPrefill = {
        projectName: design.project || opts.fallbackProject || "",
        goal: fromPlan ? "" : designGoal(design.title || ref.chunklabel, design.spec || undefined),
        shape: !fromPlan && design.shape === "quick" && !board ? "quick" : "orchestrator",
        chunks: [ref],
    };
    if (fromPlan) {
        out.planPath = design.plan;
    }
    if (design.spec) {
        out.specPath = design.spec;
    }
    if (board && !fromPlan) {
        out.prototype = board;
    }
    if (opts.boardGone && design.board) {
        out.note = `${lastSegment(design.board)} is not on disk, so this opens without the board.`;
    }
    if (opts.source != null && design.brainstorm != null) {
        out.brainstorm = { tab: design.brainstorm.tab, path: design.brainstorm.path };
        out.handback = opts.source.handback;
    }
    return out;
}

/** What a press needs from the app: the file read (a read that fails counts as present, so a flaky read never takes New run
 *  away), the roster and each tab's attached brainstorm, the handback of a brainstorm's run (brainstormHandback), and the
 *  launcher. */
export type DesignRunDeps<A extends { id: string }> = {
    exists: (path: string) => Promise<boolean>;
    agents: () => readonly A[];
    attachedPath: (tab: string) => string | null;
    handback: (agent: A, path: string) => RunHandback;
    open: (prefill: NewRunPrefill) => void;
};

export type DesignRunPress = { kind: "opened" } | { kind: "gone"; missing: string[] };

/**
 * The press of New run: the files are read again (they may have moved since the button was drawn). A spec or a plan that is
 * gone opens nothing and names the file; a board that is gone opens New run without it. Nothing is written: closing the
 * launcher leaves the chunk as it was.
 */
export async function pressDesignRun<A extends { id: string }>(
    deps: DesignRunDeps<A>,
    input: { design: SavedDesign; oid: string; label: string; fallbackProject?: string }
): Promise<DesignRunPress> {
    const { design } = input;
    const [spec, plan, board] = await Promise.all(
        [design.spec, design.plan, design.board].map((p) => (p ? deps.exists(p) : Promise.resolve(true)))
    );
    const missing = [!spec ? design.spec : "", !plan ? design.plan : ""].filter((p): p is string => !!p);
    if (missing.length > 0) {
        return { kind: "gone", missing };
    }
    const agent = designSourceTab(design, deps.agents(), deps.attachedPath);
    const path = design.brainstorm?.path ?? "";
    deps.open(
        designRunPrefill(
            design,
            { effortoid: input.oid, chunklabel: input.label },
            {
                fallbackProject: input.fallbackProject,
                boardGone: !board,
                source: agent != null ? { handback: deps.handback(agent, path) } : null,
            }
        )
    );
    return { kind: "opened" };
}
