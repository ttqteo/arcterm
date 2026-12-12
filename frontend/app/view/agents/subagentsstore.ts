// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Disk-backed subagent lists per parent agent, plus the "which child interior is open" selection.
// Also holds each parent's background shell tasks and its compactions, read from the same transcript tail (no extra
// RPC).
// Mirrors cardgitstore.ts: refresh on enter, scheduleSubagents (debounced) on parent-transcript
// activity, drop on leave. The source of truth is the on-disk subagents/ dir (GetSubagentsCommand);
// the parent transcript tail supplies the Task spawns that correlate type + outcome onto each file.
// While a counted parent has a child working, its listing alone is re-read every LIVE_LISTING_POLL_MS (pollListing,
// driven by subagenttracking) against the spawns of the last full refresh: a background child runs while its parent
// sits quiet, so no parent activity reads it.

import { pushToast } from "@/app/cockpit/notificationstore";
import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, type Atom, type PrimitiveAtom } from "jotai";
import { atomFamily, atomWithStorage, selectAtom } from "jotai/utils";
import { bgTaskStopNote } from "./agentrailsections";
import { lastActivityByIdAtom } from "./livetranscriptatoms";
import { outputTail } from "./monitortasks";
import { keepParentTail, parentTailAfter, parentTailAsk, type ParentTail } from "./parenttail";
import { samePlain } from "./plainequal";
import { extractCompactions, type RailCompaction } from "./railcompaction";
import { withDismissed, type SubagentVM } from "./session-models/sessionviewmodel";
import { correlateSubagents } from "./subagentcorrelate";
import {
    extractBackgroundTasks,
    extractSubagentSpawns,
    runningBackgroundTasks,
    type BackgroundTask,
    type SubagentSpawn,
} from "./transcriptprojection";

export interface FocusSubagent {
    parentId: string;
    agentId: string;
    transcriptPath: string;
    label: string;
}

// per parent-agent-id -> its correlated children
export const subagentsByIdAtom = atom<Record<string, SubagentVM[]>>({}) as PrimitiveAtom<Record<string, SubagentVM[]>>;
// per parent-agent-id -> its background shell tasks, from the same transcript tail as the subagent spawns
export const backgroundTasksByIdAtom = atom<Record<string, BackgroundTask[]>>({}) as PrimitiveAtom<
    Record<string, BackgroundTask[]>
>;
// per parent-agent-id -> the compactions in that same tail, oldest first (the rail's Compacted line)
export const compactionsByIdAtom = atom<Record<string, RailCompaction[]>>({}) as PrimitiveAtom<
    Record<string, RailCompaction[]>
>;

// One parent's slice of each map, for a reader that shows one agent: it renders again only when that agent's list
// changes, not at every other agent's refresh (a row of the tree, a Chat pane). setIn keeps an unchanged list's object,
// so selectAtom's Object.is skips it.
const subagentsFamily = atomFamily((id: string) => selectAtom(subagentsByIdAtom, (m) => m[id]));
const backgroundTasksFamily = atomFamily((id: string) => selectAtom(backgroundTasksByIdAtom, (m) => m[id]));
const compactionsFamily = atomFamily((id: string) => selectAtom(compactionsByIdAtom, (m) => m[id]));
export const subagentsAtomFor = (id: string): Atom<SubagentVM[] | undefined> => subagentsFamily(id);
export const backgroundTasksAtomFor = (id: string): Atom<BackgroundTask[] | undefined> => backgroundTasksFamily(id);
export const compactionsAtomFor = (id: string): Atom<RailCompaction[] | undefined> => compactionsFamily(id);

// the failed subagents the person dismissed from the Agent tree with their ✕, by subagent id, so a restart does not bring
// them back
export const dismissedSubagentsAtom = atomWithStorage<string[]>("agent.subagents.dismissed", [], undefined, {
    getOnInit: true,
}) as PrimitiveAtom<string[]>;

/** Hides failed subagent `id` from the Agent tree for good. */
export function dismissSubagent(id: string): void {
    globalStore.set(dismissedSubagentsAtom, withDismissed(globalStore.get(dismissedSubagentsAtom), id));
}

/** The background task whose peek (Events and Output) is open: its agent, its task id, and who draws it. "tree" is
 *  the Agent tree (beside its row; the /tasks card opens it there too), "chat" the chat box's background list (above
 *  its row). Each draws only the peeks of its own origin. */
export interface MonitorPeekRef {
    agentId: string;
    taskId: string;
    origin: "tree" | "chat";
}
// an atom, not row state, so one peek is open at a time and dropSubagents can close it when its agent leaves
export const monitorPeekAtom = atom<MonitorPeekRef | null>(null) as PrimitiveAtom<MonitorPeekRef | null>;

const OUTPUT_TAIL_LINES = 1000;
/** The last lines of a background task's output file, trimmed for the peek. A missing or unreadable file reads as no
 *  output rather than an error: a task that has written nothing yet has no file. */
export async function readBackgroundTaskOutput(path: string): Promise<string[]> {
    try {
        const tr = await RpcApi.GetAgentTranscriptCommand(TabRpcClient, { path, maxlines: OUTPUT_TAIL_LINES });
        return outputTail(tr.lines ?? []);
    } catch {
        return [];
    }
}

/** Stop a background task's processes in its agent's terminal block (pkg/resmon KillShellTask). A stopped task reads
 *  stopped at once; claude then reports it, so the next transcript read agrees, and a task still running comes back. */
export async function stopBackgroundTask(agentId: string, blockId: string, task: BackgroundTask): Promise<void> {
    let r: ResMonKillRtnData;
    try {
        r = await RpcApi.ResMonKillShellTaskCommand(TabRpcClient, {
            ownerid: blockId,
            taskid: task.taskId ?? "",
            command: task.command ?? "",
            startedts: task.startMs ?? 0,
        });
    } catch (e) {
        r = { outcome: "failed", killed: 0, error: e instanceof Error ? e.message : String(e) };
    }
    if (r.outcome === "killed") {
        const list = globalStore.get(backgroundTasksByIdAtom)[agentId] ?? [];
        setIn(
            backgroundTasksByIdAtom,
            agentId,
            list.map((t) => (t.toolUseId === task.toolUseId ? { ...t, status: "stopped" as const } : t))
        );
    }
    const note = bgTaskStopNote(r, task.label);
    if (note != null) {
        pushToast({ title: "Stop background task", message: note, level: r.outcome === "gone" ? "info" : "error" });
    }
}

// the child interior currently open in the focused view (null = show the parent terminal)
export const focusSubagentAtom = atom<FocusSubagent | null>(null) as PrimitiveAtom<FocusSubagent | null>;

/** Open a subagent's interior in the center, as the child of its parent. A child with no transcript on disk has nothing
 *  to show: its callers draw it as not openable, and this opens nothing for it. */
export function openSubagent(parentId: string, sub: SubagentVM): void {
    if (sub.transcriptPath == null) {
        return;
    }
    globalStore.set(focusSubagentAtom, {
        parentId,
        agentId: sub.id,
        transcriptPath: sub.transcriptPath,
        label: sub.type || "subagent",
    });
}

/** How a parent's subagent listing is read, whoever starts the read (the tracking hook's refreshes and polls,
 *  scheduleSubagents, a card's own refreshSubagents). counts asks the server for each child's tool count, which reads
 *  whole child files: only the focused agent and the parent of the open subagent have it (countedParentIds).
 *  parentEnded says the parent's session is over (asleep, or its process gone), which loses its unfinished children
 *  as stopped; it is called after the listing returns, so it reads the state of then. */
export interface SubagentReadOpts {
    parentEnded?: () => boolean;
    counts?: boolean;
}
const readOpts = new Map<string, SubagentReadOpts>();

/** Set how the parent `id`'s listing is read from now on; dropSubagents clears it. */
export function setSubagentReadOpts(id: string, opts: SubagentReadOpts): void {
    readOpts.set(id, opts);
}

// a first counted read may take whole child files (they reach 65 MB), past the 5 s rpc default; a call with no timeout
// that ran out would clear the list and start the same slow read again
const COUNTED_LISTING_TIMEOUT_MS = 30_000;

function readListing(id: string, path: string): Promise<CommandGetSubagentsRtnData> {
    if (readOpts.get(id)?.counts === true) {
        return RpcApi.GetSubagentsCommand(
            TabRpcClient,
            { path, counts: true },
            { timeout: COUNTED_LISTING_TIMEOUT_MS }
        );
    }
    return RpcApi.GetSubagentsCommand(TabRpcClient, { path });
}

// the children of a listing, correlated against the parent's spawns; an empty list is none at all
function childrenOf(id: string, files: SubagentFileInfo[], spawns: SubagentSpawn[]): SubagentVM[] | null {
    if (files.length === 0) {
        return null;
    }
    return correlateSubagents(spawns, files, { parentEnded: readOpts.get(id)?.parentEnded?.() === true });
}

// the parent transcript tail read for its Task spawns and background tasks: a chatty Monitor writes a line per event, and
// 1000 lines dropped the spawn (so the task left the Agent tree) while it still ran; the fork reads 2000
export const PARENT_TAIL_LINES = 2000;
const DEBOUNCE_MS = 4000; // same cadence as cardgitstore
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const loadSeq = new Map<string, number>();
// each parent's transcript window: the first refresh reads the tail, later ones only what was written after it
const parentTails = new Map<string, ParentTail>();
// each parent's spawns from its last full read, which a poll of the listing alone correlates against
const spawnsById = new Map<string, SubagentSpawn[]>();

/** How many parents hold a transcript window here, and the lines they hold (the launch census, launchcensus.ts). */
export function parentTailCounts(): { parents: number; lines: number } {
    let lines = 0;
    for (const t of parentTails.values()) {
        lines += t.win.lines.length;
    }
    return { parents: parentTails.size, lines };
}

// the parent's window of its last PARENT_TAIL_LINES lines, and its tasks dir, grown from the held window when there is
// one; the caller keeps it only while its load is still the current one, so a dropped parent holds nothing
async function readParentTail(
    id: string,
    path: string
): Promise<{ tail: ParentTail; lines: string[]; tasksdir?: string }> {
    let held = parentTails.get(id);
    // an append that cannot join the window reads the tail again: at most two reads
    for (;;) {
        const asked = parentTailAsk(path, held, PARENT_TAIL_LINES);
        const answer = await RpcApi.GetAgentTranscriptCommand(TabRpcClient, asked);
        const win = parentTailAfter(held, asked, answer, PARENT_TAIL_LINES);
        if (win === "reread") {
            held = undefined;
            continue;
        }
        return { tail: { path, win }, lines: win.lines, tasksdir: answer.tasksdir };
    }
}

function setIn<T>(a: PrimitiveAtom<Record<string, T[]>>, id: string, list: T[] | null): void {
    const cur = globalStore.get(a);
    if (list == null || list.length === 0) {
        if (!(id in cur)) {
            return;
        }
        const { [id]: _, ...rest } = cur;
        globalStore.set(a, rest);
        return;
    }
    // a re-read that found the same list keeps the stored one: a new object would render every reader of the map
    if (id in cur && samePlain(cur[id], list)) {
        return;
    }
    globalStore.set(a, { ...cur, [id]: list });
}

/** Load the parent's subagent files + tail its transcript, correlate, and store. Guarded so a
 *  superseding load (or a drop) discards a slower older result. */
export async function refreshSubagents(id: string, transcriptPath: string | undefined): Promise<void> {
    const seq = (loadSeq.get(id) ?? 0) + 1;
    loadSeq.set(id, seq);
    if (!transcriptPath) {
        parentTails.delete(id);
        spawnsById.delete(id);
        setIn(subagentsByIdAtom, id, null);
        setIn(backgroundTasksByIdAtom, id, null);
        setIn(compactionsByIdAtom, id, null);
        return;
    }
    try {
        const [subs, tr] = await Promise.all([
            readListing(id, transcriptPath),
            // tasksdir: where a running Monitor writes its output, which its start result does not say
            readParentTail(id, transcriptPath),
        ]);
        if (loadSeq.get(id) !== seq) {
            return;
        }
        // now on every read, so a Monitor past its timeout reads stopped at the next poll
        const tasks = extractBackgroundTasks(tr.lines ?? [], { now: Date.now(), tasksDir: tr.tasksdir });
        setIn(backgroundTasksByIdAtom, id, tasks);
        setIn(compactionsByIdAtom, id, extractCompactions(tr.lines ?? []));
        const spawns = extractSubagentSpawns(tr.lines ?? []);
        spawnsById.set(id, spawns);
        const children = childrenOf(id, subs.subagents ?? [], spawns);
        setIn(subagentsByIdAtom, id, children);
        // the window stays only for an agent that will be read again soon; a quiet one reads its tail afresh
        const busy = runningBackgroundTasks(tasks).length > 0 || (children ?? []).some((s) => s.state === "working");
        if (keepParentTail(globalStore.get(lastActivityByIdAtom)[id], Date.now(), busy)) {
            parentTails.set(id, tr.tail);
        } else {
            parentTails.delete(id);
        }
    } catch {
        parentTails.delete(id); // a failed read starts again from the tail
        if (loadSeq.get(id) === seq) {
            spawnsById.delete(id);
            setIn(subagentsByIdAtom, id, null);
            setIn(backgroundTasksByIdAtom, id, null);
            setIn(compactionsByIdAtom, id, null);
        }
    }
}

/** Re-read the parent's subagent listing alone, and correlate it against the spawns of its last full read: a background
 *  child runs while its parent sits quiet, so the live poll (subagenttracking) reads only what the child's files say.
 *  It never supersedes a full refresh; a refresh (or a drop) that began while it read discards it. A failed read clears
 *  the list, as a failed full read does, and the next read starts afresh. */
export async function pollListing(id: string, transcriptPath: string): Promise<void> {
    const seq = loadSeq.get(id) ?? 0;
    try {
        const subs = await readListing(id, transcriptPath);
        if (loadSeq.get(id) !== seq) {
            return;
        }
        setIn(subagentsByIdAtom, id, childrenOf(id, subs.subagents ?? [], spawnsById.get(id) ?? []));
    } catch {
        if (loadSeq.get(id) === seq) {
            setIn(subagentsByIdAtom, id, null);
        }
    }
}

/** Debounced refresh, coalescing a burst of parent activity into one load. */
export function scheduleSubagents(id: string, transcriptPath: string | undefined): void {
    const existing = timers.get(id);
    if (existing) {
        clearTimeout(existing);
    }
    timers.set(
        id,
        setTimeout(() => {
            timers.delete(id);
            void refreshSubagents(id, transcriptPath);
        }, DEBOUNCE_MS)
    );
}

/** Stop tracking a parent that left the rendered set: cancel pending work, invalidate in-flight loads,
 *  drop its list, its spawns and its read options, and close the interior and the task peek if they belonged to this
 *  parent. */
export function dropSubagents(id: string): void {
    const existing = timers.get(id);
    if (existing) {
        clearTimeout(existing);
        timers.delete(id);
    }
    loadSeq.set(id, (loadSeq.get(id) ?? 0) + 1);
    parentTails.delete(id);
    spawnsById.delete(id);
    readOpts.delete(id);
    setIn(subagentsByIdAtom, id, null);
    setIn(backgroundTasksByIdAtom, id, null);
    setIn(compactionsByIdAtom, id, null);
    subagentsFamily.remove(id);
    backgroundTasksFamily.remove(id);
    compactionsFamily.remove(id);
    const fs = globalStore.get(focusSubagentAtom);
    if (fs && fs.parentId === id) {
        globalStore.set(focusSubagentAtom, null);
    }
    if (globalStore.get(monitorPeekAtom)?.agentId === id) {
        globalStore.set(monitorPeekAtom, null);
    }
}
