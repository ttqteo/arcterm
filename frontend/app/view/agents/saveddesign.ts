// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A design saved on a chunk (EffortChunk.design), the pure side of Save for later on the Approve card and the plan
// Handoff card (docs/superpowers/specs/2026-12-17-save-to-initiative-design.md): the chunks that keep one, found among
// the initiatives' summaries; which of them a new save updates instead of adding a second (plan decision 3); the label
// a design takes; and the op batches of an update and of undoing a save. No jotai and no RPC: saveddesignstore.ts reads
// and writes.

import { isOpenChunk } from "@/app/view/jarvis/laterchunk";
import { chunkRef } from "@/app/view/jarvis/trackeredit";
import { runPrefill, type BrainstormFile } from "./brainstormmodel";

/** One chunk that keeps a saved design, with the initiative it is in. `later` is the chunk's own mark (a later chunk is in
 *  the Later section; a plan chunk keeps its design after a cancelled run); `running` is true while it carries a run's
 *  workref. */
export type SavedDesignRef = {
    oref: string;
    title: string;
    label: string;
    status: string;
    later: boolean;
    running: boolean;
    design: SavedDesign;
};

const carriesRun = (refs: readonly ChunkWorkRef[] | undefined) =>
    (refs ?? []).some((r) => r.kind === "run" || r.oref.startsWith("run:"));

/** Pure: every chunk that keeps a design among the initiatives' summaries, plan chunks first in each initiative and then
 *  its open later items (a summary's `later` list holds the open ones only). */
export function savedDesignRefs(efforts: readonly EffortSummary[]): SavedDesignRef[] {
    const refs: SavedDesignRef[] = [];
    for (const e of efforts) {
        for (const c of e.chunks ?? []) {
            if (c.design != null) {
                refs.push({
                    oref: e.oref,
                    title: e.title,
                    label: c.label,
                    status: c.status,
                    later: false,
                    running: carriesRun(c.workrefs),
                    design: c.design,
                });
            }
        }
        for (const l of e.later ?? []) {
            if (l.design != null) {
                refs.push({
                    oref: e.oref,
                    title: e.title,
                    label: l.label,
                    status: l.status,
                    later: true,
                    running: carriesRun(l.workrefs),
                    design: l.design,
                });
            }
        }
    }
    return refs;
}

// a path as two spellings of one file compare: forward slashes, and the drive letter and the rest of a Windows path in
// one case (Windows paths do not tell the cases apart)
function samePath(a: string, b: string): boolean {
    const norm = (p: string) => {
        const s = p.trim().replace(/\\/g, "/");
        return /^[A-Za-z]:\//.test(s) ? s.toLowerCase() : s;
    };
    return a.trim() !== "" && norm(a) === norm(b);
}

/** Pure: the chunk a save of `d` updates rather than adds beside (plan decision 3): an open chunk with no run attached,
 *  whose design names the same `brainstorm.json`; a plan with no brainstorm matches on the same plan path. A later chunk
 *  comes before one in the plan, then the newest save. Null when there is none, so the save adds a chunk. */
export function designFor(
    refs: readonly SavedDesignRef[],
    d: Pick<SavedDesign, "brainstorm" | "plan">
): SavedDesignRef | null {
    const same = (r: SavedDesignRef): boolean => {
        if (!isOpenChunk(r.status) || r.running) {
            return false;
        }
        if (d.brainstorm != null) {
            return r.design.brainstorm != null && samePath(r.design.brainstorm.path, d.brainstorm.path);
        }
        return d.plan != null && r.design.plan != null && samePath(r.design.plan, d.plan);
    };
    const found = refs.filter(same);
    found.sort((a, b) => Number(b.later) - Number(a.later) || b.design.savedts - a.design.savedts);
    return found[0] ?? null;
}

/** Pure: the initiative's title a save of this design goes to, as the card names it: the title of the initiative the chunk
 *  to update is in; else the one the agent is linked to (`linkedTitle`, "its initiative" while that title has not loaded);
 *  null when the picker will open. */
export function saveTargetTitle(
    found: Pick<SavedDesignRef, "title"> | null,
    linked: boolean,
    linkedTitle: string | undefined
): string | null {
    if (found != null) {
        return found.title;
    }
    if (!linked) {
        return null;
    }
    return linkedTitle?.trim() ? linkedTitle.trim() : "its initiative";
}

const base = (path: string | undefined) =>
    (path ?? "")
        .trim()
        .replace(/[\\/]+$/, "")
        .split(/[\\/]/)
        .pop() ?? "";

/** Pure: the chunk's label for a design: its own title, else the plan's file name, else the spec's; the save makes it fit
 *  and unique against the initiative's labels (laterBatch). */
export function designLabel(d: Pick<SavedDesign, "title" | "plan" | "spec">): string {
    const title = (d.title ?? "").replace(/\s+/g, " ").trim();
    return title !== "" ? title : base(d.plan) || base(d.spec) || "Saved design";
}

/** Pure: the batch of a second save of one brainstorm: the design replaced on the chunk it already has, and the later mark
 *  put back (setChunkLater changes nothing, and writes no note, on a chunk that has it). The design's `savedts` 0 is the
 *  server's clock; the server also stamps the chunk's base commit again. */
export function updateDesignOps(label: string, design: SavedDesign): EffortOp[] {
    const chunk = chunkRef([], label);
    return [
        { op: "setChunkDesign", chunk, design },
        { op: "setChunkLater", chunk, later: true },
    ];
}

/** Pure: the batch that puts an updated chunk back as the save found it (plan decision 4): the old design with the time it
 *  was saved, and the later mark it had. The server stamps the base commit again; that is not undone. */
export function restoreDesignOps(before: Pick<SavedDesignRef, "label" | "later" | "design">): EffortOp[] {
    const chunk = chunkRef([], before.label);
    return [
        { op: "setChunkDesign", chunk, design: before.design },
        { op: "setChunkLater", chunk, later: before.later },
    ];
}

/** Pure: the batch that takes a chunk the save made out of its initiative again. */
export function removeSavedOps(label: string): EffortOp[] {
    return [{ op: "removeChunk", chunk: chunkRef([], label) }];
}

/** Where a brainstorm's design is kept now: the initiative (its oref and title) and the label the chunk has in it. Read
 *  from the chunk, never from `brainstorm.json`, so Move to… changes it and Undo removes it. */
export type SavedMark = Pick<SavedDesignRef, "oref" | "title" | "label">;

const sameMark = (a: SavedMark | null | undefined, b: SavedMark | null | undefined): boolean =>
    a == null || b == null ? a == null && b == null : a.oref === b.oref && a.title === b.title && a.label === b.label;

/** Pure: the chunk that keeps the design of the brainstorm at `path` for the card to fold into a row: an open later chunk
 *  with no run attached whose design names that `brainstorm.json`, saved at or after the file's last write
 *  (`modifiedMs`: the agent writing again means the person talked on, and the design is not the one that was saved). The
 *  newest save when several do. Null for a chunk that is not later any more (a run took it, or it was ticked), and while
 *  Arc has no time for the file (`modifiedMs` null: nothing says the design did not change). */
export function savedForBrainstorm(
    refs: readonly SavedDesignRef[],
    s: { path: string; modifiedMs: number | null }
): SavedMark | null {
    if (s.modifiedMs == null) {
        return null;
    }
    const found = refs
        .filter(
            (r) =>
                r.later &&
                isOpenChunk(r.status) &&
                !r.running &&
                r.design.brainstorm != null &&
                samePath(r.design.brainstorm.path, s.path) &&
                r.design.savedts >= s.modifiedMs!
        )
        .sort((a, b) => b.design.savedts - a.design.savedts);
    const top = found[0];
    return top != null ? { oref: top.oref, title: top.title, label: top.label } : null;
}

/** Pure: the brainstorms whose `saved` mark is not what the chunks say (`savedForBrainstorm`), each with what it should be
 *  (null: no mark). Compared by value, so a read that finds the same chunk writes nothing. */
export function savedChanges(
    refs: readonly SavedDesignRef[],
    states: Readonly<Record<string, { path: string; modifiedMs: number | null; saved?: SavedMark | null }>>
): Record<string, SavedMark | null> {
    const out: Record<string, SavedMark | null> = {};
    for (const [tab, s] of Object.entries(states)) {
        const next = savedForBrainstorm(refs, s);
        if (!sameMark(next, s.saved)) {
            out[tab] = next;
        }
    }
    return out;
}

/** Pure: what makes the saved designs worth reading again: the attached brainstorms and the time of each one's file, so
 *  a first brainstorm, one attached later and a file written again each change it. Empty with none attached. */
export function savedLoadKey(states: Readonly<Record<string, { path: string; modifiedMs: number | null }>>): string {
    return Object.keys(states)
        .sort()
        .map((tab) => `${tab}\u0000${states[tab].path}\u0000${states[tab].modifiedMs ?? ""}`)
        .join("\u0001");
}

/** Pure: what a press of Save for later on an Approve card keeps: the design's title, the agent's project, the spec's
 *  absolute path, the first board and the run shape that Approve would open New run with (`runPrefill`), and the
 *  brainstorm (the agent's tab and the file's path). */
export function approvedDesign(
    f: BrainstormFile,
    a: { projectName: string; cwd: string; tab: string; path: string }
): Omit<SavedDesign, "savedts"> {
    const prefill = runPrefill(f, { projectName: a.projectName, cwd: a.cwd });
    return {
        title: f.title,
        ...(prefill.projectName ? { project: prefill.projectName } : {}),
        ...(prefill.specPath != null ? { spec: prefill.specPath } : {}),
        ...(prefill.prototype != null ? { board: prefill.prototype } : {}),
        shape: prefill.shape ?? "orchestrator",
        brainstorm: { tab: a.tab, path: a.path },
    };
}
