// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The effort store: an on-demand full-effort cache, and the mutate helpers that write through and
// refresh the briefing's summary leg.

import { pushToast } from "@/app/cockpit/notificationstore";
import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { loadConductorSummaries } from "@/app/view/agents/conductorsummarystore";
import { atom, type Atom, type PrimitiveAtom } from "jotai";
import {
    briefingStateAtom,
    fetchedArchivedAtom,
    fetchedBriefingStateAtom,
    loadBriefingAsync,
    stateRpcTimeoutMs,
} from "./briefingstore";
import { chunkTone, type ChunkTone } from "./effortmodel";
import {
    dropOverlay,
    effortOverlaysAtom,
    overlaidEfforts,
    pressOverlay,
    settleOverlay,
    type EffortOverlay,
} from "./effortoverlay";
import { acceptOps, attachAgentOp, dropOps, linkOp, restoreOps, unacceptOps } from "./proposedmodel";
import { chunkRef, type EditChunk } from "./trackeredit";

export const effortDetailAtom = atom<Map<string, Effort>>(new Map()) as PrimitiveAtom<Map<string, Effort>>;

export type ChunkRowModel = {
    label: string;
    status: string;
    stage: string;
    tone: ChunkTone;
    latestNote?: string;
    trail: EffortNote[];
    owner?: string;
    due?: string; // YYYY-MM-DD, `wsh effort chunk due`
    later?: boolean; // saved for later (`wsh effort chunk later`): kept on Jarvis, not part of the initiative's plan
    priority?: string; // critical | high | medium | low | information; unset ranks as medium (chunkorder.ts)
    workrefs: ChunkWorkRef[];
    design?: SavedDesign; // the approved design the chunk keeps (Save for later): New run starts from it
};

// notes are append-only; the latest entry is the newest
export function effortChunkRows(effort: Effort): ChunkRowModel[] {
    return (effort.chunks ?? []).map((c) => {
        const trail = [...(c.notes ?? [])].sort((a, b) => a.ts - b.ts);
        return {
            label: c.label,
            status: c.status,
            stage: c.stage ?? "",
            tone: chunkTone(c.status),
            latestNote: trail.length > 0 ? trail[trail.length - 1].text : undefined,
            trail,
            owner: c.owner,
            due: c.due,
            later: c.later,
            priority: c.priority,
            workrefs: c.workrefs ?? [],
            design: c.design,
        };
    });
}

const effortOid = (oref: string) => oref.replace(/^effort:/, "");

// `onAnswer` runs with the effort the server answered, before the lists are read again
async function mutateEffort(oref: string, ops: EffortOp[], onAnswer?: (effort: Effort) => void): Promise<void> {
    const rtn = await RpcApi.EffortMutateCommand(
        TabRpcClient,
        { effortoid: effortOid(oref), ops, author: "you" },
        { timeout: stateRpcTimeoutMs }
    );
    const cache = new Map(globalStore.get(effortDetailAtom));
    cache.set(oref, rtn.effort);
    globalStore.set(effortDetailAtom, cache);
    onAnswer?.(rtn.effort);
    void loadBriefingAsync(); // summary leg refresh; failure degrades to the next load
    // the Agent tree's conductor row reads its count and mark from the summaries store, and an idle conductor starts no
    // turn on a person's edit, so nothing else would move it
    void loadConductorSummaries();
    // archive and unarchive move a row between the Brief's two initiative lists
    void loadArchivedEfforts().catch(() => {});
}

// One batch of ops written and the cache refreshed, for a caller that builds its own ops (the initiative band's chunk
// switch sends two batches: the server validates a batch against the state before any of its ops).
export const mutateEffortOps = mutateEffort;

// the archived initiatives the Brief can reveal (design L251, "Show N archived"); the briefing leg drops
// archived efforts server-side, so these come from the effort list with includearchived.
export const archivedEffortsAtom: Atom<EffortSummary[]> = atom((get) => {
    const { efforts, askedAt } = get(fetchedArchivedAtom);
    const live = get(fetchedBriefingStateAtom).snapshot?.state.efforts ?? [];
    return overlaidEfforts(efforts, askedAt, live, get(effortOverlaysAtom), false);
});
export async function loadArchivedEfforts(): Promise<void> {
    const askedAt = Date.now();
    const rtn = await RpcApi.EffortListCommand(TabRpcClient, { includearchived: true }, { timeout: stateRpcTimeoutMs });
    // two loads can answer out of order: an older list never replaces a newer one
    if (askedAt >= globalStore.get(fetchedArchivedAtom).askedAt) {
        globalStore.set(fetchedArchivedAtom, {
            efforts: (rtn.efforts ?? []).filter((e) => e.status === "archived"),
            askedAt,
        });
    }
}

// The cache was fetch-once, and only a mutate made THROUGH this store replaced an entry. An effort
// ticked out of band — `wsh effort` in a terminal, or an agent advancing its own chunk — therefore left
// every rendered row frozen at whatever the app read first, while the header's count came off the
// briefing that reloads on each Brief entry. A count disagreeing with the rows beneath it is exactly the
// defect invariant 5 names. The briefing already carries each effort's updatedts, so the load that keeps
// the count honest is also what proves the detail stale: pass it, and the cache can tell.
export function effortDetailIsFresh(cached: Effort | undefined, freshTs?: number): boolean {
    return cached != null && (freshTs == null || cached.updatedts >= freshTs);
}

// Cache fill for the sheet and the composer; a successful mutate has already replaced the cache entry, so
// callers may skip this. Failures throw to the caller, which owns the error state. The stale entry is left
// in place across a refetch on purpose — dropping it first would blank an open sheet's rows.
export async function loadEffortDetail(oref: string, freshTs?: number): Promise<void> {
    if (effortDetailIsFresh(globalStore.get(effortDetailAtom).get(oref), freshTs)) {
        return;
    }
    const rtn = await RpcApi.EffortGetCommand(
        TabRpcClient,
        { effortoid: effortOid(oref) },
        { timeout: stateRpcTimeoutMs }
    );
    const cache = new Map(globalStore.get(effortDetailAtom));
    cache.set(oref, rtn.effort);
    globalStore.set(effortDetailAtom, cache);
}

export async function advanceChunk(oref: string, note?: string): Promise<void> {
    await mutateEffort(oref, note != null ? [{ op: "advance", note }] : [{ op: "advance" }]);
}
export async function setChunkStatus(oref: string, chunk: string, status: string, note?: string): Promise<void> {
    await mutateEffort(oref, [{ op: "setChunkStatus", chunk, status, note }]);
}
// Turn a chunk's later mark on or off (EffortOp setChunkLater). `chunk` is a ref as chunkRef gives it; with the mark off the
// chunk joins the plan where it stands in the chunk order.
export async function setChunkLater(oref: string, chunk: string, on: boolean): Promise<void> {
    await mutateEffort(oref, [{ op: "setChunkLater", chunk, later: on }]);
}
// Set a chunk's priority (a level of chunkorder.ts's CHUNK_PRIORITIES; "" clears it). `chunk` is a chunk ref, as
// the other helpers take. The server refuses any other level and writes the trail note.
export async function setChunkPriority(oref: string, chunk: string, priority: string): Promise<void> {
    await mutateEffort(oref, [{ op: "setChunkPriority", chunk, priority }]);
}
export async function reopenChunk(oref: string, chunk: string): Promise<void> {
    await mutateEffort(oref, [{ op: "reopen", chunk }]);
}
// Mark a chunk still right for today's code: its base moves to the project's HEAD (EffortOp recheckChunk).
export async function recheckChunk(oref: string, chunk: string): Promise<void> {
    await mutateEffort(oref, [{ op: "recheckChunk", chunk }]);
}
// How far the project's code has moved since the chunk was written; read on demand by the chunk view.
export async function loadChunkDrift(oref: string, chunk: string): Promise<CommandEffortChunkDriftRtnData> {
    return RpcApi.EffortChunkDriftCommand(
        TabRpcClient,
        { effortoid: effortOid(oref), chunk },
        { timeout: stateRpcTimeoutMs }
    );
}
// The open chunks of one initiative whose named files changed or went away since they were written (the stale scan;
// wavesrv keeps each project's history warm, so this is an in-memory read once HEAD has not moved).
export async function loadStaleChunks(oref: string): Promise<EffortStaleEntry[]> {
    const rtn = await RpcApi.EffortStaleCommand(
        TabRpcClient,
        { effortoid: effortOid(oref) },
        { timeout: stateRpcTimeoutMs }
    );
    return rtn?.efforts ?? [];
}
export async function addChunkOp(oref: string, label: string): Promise<void> {
    await mutateEffort(oref, [{ op: "addChunk", label }]);
}

// One batch, so re-staging a whole run is atomic: the server validates every op before applying any,
// and a run half-renamed would split into two groups on screen. Passing "" clears the stage.
export async function setChunkStage(oref: string, chunks: string[], stage: string): Promise<void> {
    await mutateEffort(
        oref,
        chunks.map((chunk) => ({ op: "setChunkStage", chunk, stage }))
    );
}
export async function appendChunkNote(oref: string, chunk: string | null, text: string): Promise<void> {
    await mutateEffort(oref, [{ op: "appendNote", chunk: chunk ?? undefined, note: text }]);
}

let overlaySeq = 0;

// lays a press over the lists; the id is what its answer settles or drops
function press(change: Omit<EffortOverlay, "id" | "settledAt">): number {
    const id = ++overlaySeq;
    globalStore.set(effortOverlaysAtom, (list) => pressOverlay(list, { ...change, id }));
    return id;
}

// the cached detail with some fields as the person just set them; returns the way back, which leaves an entry that
// has been replaced since (a write's answer, a read) alone
function patchDetail(oref: string, patch: Partial<Pick<Effort, "status" | "pinnedts">>): () => void {
    const put = (effort: Effort) =>
        globalStore.set(effortDetailAtom, new Map(globalStore.get(effortDetailAtom)).set(oref, effort));
    const was = globalStore.get(effortDetailAtom).get(oref);
    if (was == null) {
        return () => {};
    }
    const now = { ...was, ...patch };
    put(now);
    return () => {
        if (globalStore.get(effortDetailAtom).get(oref) === now) {
            put(was);
        }
    };
}

// A status the person sets shows at the press: the lists move the row now, the write and the briefing's reload (a
// second or more) follow. A refusal puts the row back and throws to the caller, which says why. Writes to one
// initiative go out in order, so an Undo pressed while its Pause is still on its way lands after it.
function pressStatus(oref: string, status: string, op: EffortOp): Promise<void> {
    // archiving unpins, and an unarchived initiative comes back unpinned
    const change = op.op === "unarchive" || status === "archived" ? { status, pinnedts: 0 } : { status };
    const id = press({ oref, ...change });
    const revertDetail = patchDetail(oref, change);
    return serialWrite(oref, async () => {
        try {
            await mutateEffort(oref, [op], (effort) =>
                globalStore.set(effortOverlaysAtom, (list) =>
                    settleOverlay(list, id, Date.now(), { status: effort.status, updatedts: effort.updatedts })
                )
            );
        } catch (e) {
            globalStore.set(effortOverlaysAtom, (list) => dropOverlay(list, id));
            revertDetail();
            throw e;
        }
    });
}

export function setEffortStatus(oref: string, status: string): Promise<void> {
    if (status === "archived") {
        const was = statusNow(oref);
        if (was != null && was !== "archived") {
            archivedFrom.set(oref, was);
        }
    }
    return pressStatus(oref, status, { op: "setStatus", status });
}

function statusNow(oref: string): string | undefined {
    return (
        globalStore.get(briefingStateAtom).snapshot?.state.efforts?.find((e) => e.oref === oref)?.status ??
        globalStore.get(effortDetailAtom).get(oref)?.status
    );
}

// what each initiative archived since launch was before, so its Undo draws it as it was without asking
const archivedFrom = new Map<string, string>();

// not setStatus("active"): the server restores whatever the archive replaced, which is the only
// place that knows — an initiative archived while paused or done comes back as it went in. Until it answers the row
// reads as archivedFrom has it, else active, the status the server falls back to.
export function unarchiveEffort(oref: string): Promise<void> {
    return pressStatus(oref, archivedFrom.get(oref) ?? "active", { op: "unarchive" });
}

// hard delete: the record and its whole note trail go. Callers gate this behind an archived status
// and a confirm, mirroring the CLI's own EC-NOT-ARCHIVED refusal.
export async function deleteEffort(oref: string): Promise<void> {
    await RpcApi.EffortDeleteCommand(TabRpcClient, { effortoid: effortOid(oref) }, { timeout: stateRpcTimeoutMs });
    const cache = new Map(globalStore.get(effortDetailAtom));
    cache.delete(oref);
    globalStore.set(effortDetailAtom, cache);
    void loadBriefingAsync();
}

export type EffortDetails = { title: string; project: string; ticket: string; parent: string };

const bareOid = (s: string) => s.trim().replace(/^effort:/, "");

// only what changed, so saving details that were never touched writes nothing to the trail
export function detailOps(cur: EffortDetails, next: EffortDetails): EffortOp[] {
    const ops: EffortOp[] = [];
    if (next.title.trim() !== cur.title.trim()) {
        ops.push({ op: "rename", title: next.title.trim() });
    }
    if (next.project.trim() !== cur.project.trim()) {
        ops.push({ op: "setProject", project: next.project.trim() });
    }
    if (next.ticket.trim() !== cur.ticket.trim()) {
        ops.push({ op: "setTicket", ticket: next.ticket.trim() });
    }
    if (bareOid(next.parent) !== bareOid(cur.parent)) {
        ops.push({ op: "link", parentoid: bareOid(next.parent) });
    }
    return ops;
}

export async function setEffortProject(oref: string, project: string): Promise<void> {
    await mutateEffort(oref, [{ op: "setProject", project: project.trim() }]);
}
export async function renameEffort(oref: string, title: string): Promise<void> {
    await mutateEffort(oref, [{ op: "rename", title: title.trim() }]);
}
export async function setEffortDetails(oref: string, cur: EffortDetails, next: EffortDetails): Promise<void> {
    const ops = detailOps(cur, next);
    if (ops.length > 0) {
        await mutateEffort(oref, ops);
    }
}
// The writes below take labels and run one at a time per initiative: an undoable delete commits seconds later,
// leaving the Brief flushes several at once, and the Undo of a move runs after other writes. Each sends its chunk by
// label (chunkRef: an all-digit label goes as "=<label>", which the server never reads as a position), so a chunk
// removed meanwhile, by this client or out of band (wsh effort chunk remove), is refused as unknown instead of the
// write landing on the chunk now at its old position. `chunks` is only the fallback for a client that has no plan
// cached and cannot read one, for the order a batch removes in.
const effortWrites = new Map<string, Promise<unknown>>();

function serialWrite<T>(oref: string, write: () => Promise<T>): Promise<T> {
    const run = (effortWrites.get(oref) ?? Promise.resolve()).then(write);
    effortWrites.set(
        oref,
        run.catch(() => {})
    );
    return run;
}

// the effort's chunks as this client last read them, read once if it never has; `fallback` when even that fails
async function liveChunks(oref: string, fallback: EditChunk[]): Promise<EditChunk[]> {
    if (globalStore.get(effortDetailAtom).get(oref) == null) {
        await loadEffortDetail(oref).catch(() => {});
    }
    const chunks = globalStore.get(effortDetailAtom).get(oref)?.chunks;
    return chunks != null ? chunks.map((c) => ({ label: c.label, stage: c.stage ?? "" })) : fallback;
}

// a chunk's ref names its label alone, so it needs no read of the plan
function liveRef(label: string): string {
    return chunkRef([], label);
}

export function renameChunk(oref: string, chunks: EditChunk[], label: string, next: string): Promise<void> {
    return serialWrite(oref, async () => {
        const ref = liveRef(label);
        await mutateEffort(oref, [{ op: "renameChunk", chunk: ref, label: next.trim() }]);
    });
}
export function moveChunk(oref: string, chunks: EditChunk[], label: string, at: number): Promise<void> {
    return serialWrite(oref, async () => {
        await mutateEffort(oref, [{ op: "moveChunk", chunk: liveRef(label), at }]);
    });
}
// one batch: a chunk restaged but not yet moved would render as a one-chunk run of its new stage
export function moveChunkToStage(
    oref: string,
    chunks: EditChunk[],
    label: string,
    stage: string,
    at: number
): Promise<void> {
    return serialWrite(oref, async () => {
        const ref = liveRef(label);
        await mutateEffort(oref, [
            { op: "setChunkStage", chunk: ref, stage },
            { op: "moveChunk", chunk: ref, at },
        ]);
    });
}
// highest position first, so an index ref (see chunkRef) is never shifted by an earlier removal
export function removeChunks(oref: string, chunks: EditChunk[], labels: string[]): Promise<void> {
    return serialWrite(oref, async () => {
        await mutateEffort(oref, dropOps(await liveChunks(oref, chunks), labels));
    });
}
export async function addChunkAt(oref: string, label: string, stage: string, at?: number): Promise<void> {
    await mutateEffort(oref, [{ op: "addChunk", label: label.trim(), stage: stage || undefined, at }]);
}
export async function editNote(oref: string, chunk: string, at: number, ts: number, text: string): Promise<void> {
    await mutateEffort(oref, [{ op: "editNote", chunk, at, notets: ts, note: text.trim() }]);
}
export async function removeNote(oref: string, chunk: string, at: number, ts: number): Promise<void> {
    await mutateEffort(oref, [{ op: "removeNote", chunk, at, notets: ts }]);
}

// the plan an agent proposed: accepting makes the chunks pending (and so counted), dropping removes them.
// restoreProposed and unacceptProposed are the Undo of a drop and of an accept.
export async function acceptProposed(oref: string, labels: string[]): Promise<void> {
    await mutateEffort(oref, acceptOps(labels));
}
export async function unacceptProposed(oref: string, label: string): Promise<void> {
    await mutateEffort(oref, unacceptOps(label));
}
export function dropProposed(oref: string, chunks: EditChunk[], labels: string[]): Promise<void> {
    return serialWrite(oref, async () => {
        await mutateEffort(oref, dropOps(await liveChunks(oref, chunks), labels));
    });
}
export async function restoreProposed(oref: string, label: string, stage: string, at: number): Promise<void> {
    await mutateEffort(oref, restoreOps(label, stage, at));
}

// tie an agent's terminal tab to a chunk, so the chunk reads as that agent's work
export async function attachAgent(oref: string, chunk: string, tabId: string): Promise<void> {
    await mutateEffort(oref, [attachAgentOp(chunk, tabId)]);
}

// "" unlinks
export async function linkEffort(oref: string, parentOref: string): Promise<void> {
    await mutateEffort(oref, [linkOp(parentOref)]);
}

// The pin as the app shows it: the briefing's summary with the presses over it, else the cached detail.
function pinnedNow(oref: string): { pinned: boolean; title: string } {
    const summary = globalStore.get(briefingStateAtom).snapshot?.state.efforts?.find((e) => e.oref === oref);
    const detail = globalStore.get(effortDetailAtom).get(oref);
    return {
        pinned: (summary != null ? (summary.pinnedts ?? 0) : (detail?.pinnedts ?? 0)) > 0,
        title: summary?.title ?? detail?.title ?? "",
    };
}

// Whether the server would refuse this pin for the cap, as far as the last briefing knows: then nothing is drawn at the
// press, since the answer is a question and not a pin.
function atPinCap(): boolean {
    const efforts = globalStore.get(briefingStateAtom).snapshot?.state.efforts ?? [];
    return efforts.filter((e) => (e.pinnedts ?? 0) > 0).length >= MAX_PINNED_EFFORTS;
}

// the pin drawn now, over the lists and the cached detail (a pin moves no updatedts, so effortDetailIsFresh would never
// refetch the detail for it)
function pressPin(oref: string, pin: boolean): { settle: () => void; revert: () => void } {
    const pinnedts = pin ? Date.now() : 0;
    const id = press({ oref, pinnedts });
    const revertDetail = patchDetail(oref, { pinnedts });
    return {
        settle: () => globalStore.set(effortOverlaysAtom, (list) => settleOverlay(list, id, Date.now())),
        revert: () => {
            globalStore.set(effortOverlaysAtom, (list) => dropOverlay(list, id));
            revertDetail();
        },
    };
}

// `oldest` is the pin this one takes the place of, named by the cap toast that offered it
async function requestPin(oref: string, pin: boolean, title: string, oldest?: EffortPinRef): Promise<void> {
    const pressed = oldest != null ? [pressPin("effort:" + oldest.oid, false)] : [];
    if (!pin || oldest != null || !atPinCap()) {
        pressed.push(pressPin(oref, pin));
    }
    const revert = () => pressed.forEach((p) => p.revert());
    let rtn: CommandEffortPinRtnData;
    try {
        rtn = await serialWrite(oref, () =>
            RpcApi.EffortPinCommand(
                TabRpcClient,
                oldest != null
                    ? { effortoid: effortOid(oref), pin, replaceoldest: true }
                    : { effortoid: effortOid(oref), pin },
                { timeout: stateRpcTimeoutMs }
            )
        );
    } catch (err) {
        revert();
        pushToast({
            title: `Couldn't ${pin ? "pin" : "unpin"} ${title ? `“${title}”` : "the initiative"}`,
            message: err instanceof Error ? err.message : String(err),
            level: "error",
        });
        return;
    }
    if (rtn.capreached) {
        revert();
        const name = rtn.oldest?.title || "the oldest pin";
        pushToast({
            title: `${MAX_PINNED_EFFORTS} initiatives are pinned`,
            message: `Unpin “${name}” to pin ${title ? `“${title}”` : "this one"} in its place.`,
            level: "info",
            action: { label: `Unpin ${name}`, run: () => void requestPin(oref, pin, title, rtn.oldest) },
        });
        return;
    }
    if (pressed.length === 0) {
        pressed.push(pressPin(oref, rtn.pinned)); // the briefing had the cap wrong: a pin was free
    }
    pressed.forEach((p) => p.settle());
    void loadBriefingAsync(); // the cards and the list read the pin off the summary
}

// mirrors jarvis.MaxPinnedEfforts: only the cap toast's wording uses it, the server enforces the cap
export const MAX_PINNED_EFFORTS = 6;

// The one pin flow: every pin control (card menu, list row, sheet head, the `p` key) calls it. It pins an
// unpinned initiative and unpins a pinned one. At the cap it offers to unpin the oldest; a failure is an error
// toast, never thrown to the control.
export async function togglePin(oref: string): Promise<void> {
    const { pinned, title } = pinnedNow(oref);
    await requestPin(oref, !pinned, title);
}

// an idea is a title written down to come back to: no chunks, no form. It returns the new initiative's oref, for a
// caller that goes on to link or attach something to it. `from` is what Chat's Save as idea knows: the agent's project,
// and the passage with where it was said as the idea's first note (its objective), holding that agent's session.
export async function createIdea(
    title: string,
    from?: { project?: string; note: string; agentId: string }
): Promise<string> {
    const data: CommandEffortCreateData = { title, chunks: [] };
    if (from != null) {
        data.note = from.note;
        data.notesession = "agent:" + from.agentId;
        if (from.project) {
            data.project = from.project;
        }
    }
    const rtn = await RpcApi.EffortCreateCommand(TabRpcClient, data, { timeout: stateRpcTimeoutMs });
    void loadBriefingAsync();
    return "effort:" + rtn.effortoid;
}
