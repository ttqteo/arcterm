// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Briefing's pure projection: WorkState + the live agent roster -> render-ready rows. All
// ordering, exact worker suppression, window filtering, wording and navigation normalization happens
// here; React components do not reinterpret wire kinds inline.

import { formatAge, type AgentVM } from "@/app/view/agents/agentsviewmodel";
import { CLEAN_SLATE_REF, SESSION_IDEAS_REF } from "./address";
import {
    attentionAct,
    attentionSecondAct,
    INITIATIVE_KINDS,
    initiativeOidOf,
    orphanTabOf,
    type AttentionAct,
} from "./attentionact";
import { buildEffortCards, type EffortCardModel } from "./effortmodel";
import { openAgentFor } from "./initiativework";
import { planReviewORef } from "./planreviewtarget";

export const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

// The window a region opens at. This projection produces every row it knows about; the caps are what
// the Brief shows before its regions are expanded, so the hidden rows stay addressable rather than
// being discarded here. capRegion applies them.
// the ideas column caps on its own, so a pile of ideas never hides a live tracker
export const IDEA_CAP = 6;
export const ACTIVE_CAP = 8;
export const SHIPPED_CAP = 3;

export interface CappedRows<T> {
    rows: T[];
    more: number;
}

// The overflow count is what the cap actually hid, not what it was expected to hide: derived from the
// rows either side of the slice so the "+N more" on a region can never disagree with the rows above it.
export function capRegion<T>(rows: T[], cap: number, expanded: boolean): CappedRows<T> {
    const shown = expanded ? rows : rows.slice(0, cap);
    return { rows: shown, more: rows.length - shown.length };
}

// The Waiting strip (spec 2026-11-05-jarvis-revamp-design.md decision 2): the most urgent item inline, and with
// Show all open, every item as a row under it in the queue's order. With nothing waiting there is no strip: head null.
export function waitingStrip<T>(lines: T[], open: boolean): { head: T | null; rows: T[] } {
    return { head: lines[0] ?? null, rows: open ? lines : [] };
}

// The queue by whose machine the work is on, each part in the queue's order. The vault carries initiatives between your
// machines, so the Brief holds rows you can only act on at the other one: they sit under a fold of their own and count in
// no "waiting" number (the strip's, the header's, the nav rail's, the Dock's).
export function splitByMachine(queue: QueueRow[]): { here: QueueRow[]; away: QueueRow[] } {
    return { here: queue.filter((q) => !q.machine), away: queue.filter((q) => q.machine) };
}

export interface BriefingModelInput {
    state: WorkState;
    agents: AgentVM[];
    actualCursor: number;
    queryStartedAt: number;
    sevenDaysAgo: number;
    // the runs started from the queue, as the app holds them now (startedRunRows): Activity draws each before the next
    // snapshot lists it
    startedRuns?: readonly Run[];
}

export interface RunRow {
    oref: string;
    oid: string;
    goal: string;
    project: string;
    status: string;
    workerOrefs: string[];
    mode: string;
    ts: number;
    // when the run entered its status (the time Jarvis shows it in it); ts for a run stored before the field.
    // Optional so a RunRow built outside projectBriefing still compiles.
    statusTs?: number;
}
export interface BlockerRow {
    oref: string;
    objective: string;
    blockers: string;
    project: string | null;
    ts: number;
}
export interface AgentRow {
    oref: string;
    id: string;
    name: string;
    task: string;
    runtime: string;
    project: string | null;
    state: "working" | "asking";
    startedTs: number;
}
export interface DeltaRow {
    key: string;
    ts: number;
    kind: string;
    title: string;
    wording: string;
    detail: string | null;
    oref: string | null;
    // the project path, and a run event's initiative: Behind you names the one and folds into the other
    project?: string;
    effortOid?: string;
}
export interface ShippedRow {
    oref: string;
    goal: string;
    project: string;
    summary: string;
    completedTs: number;
    fresh: boolean;
    hasReport: boolean;
    effortOid: string;
    chunkLabel: string;
    mode: string;
}
// a run that ended without shipping (cancelled), which Activity files under Earlier
export interface EndedRow {
    oref: string;
    oid: string;
    goal: string;
    project: string;
    status: string;
    mode: string;
    endedTs: number;
}
// one recency-sorted list across runs, blockers and direct agents; the kind badge tells the
// story the old per-leg sub-headers told, so the section reads as one triage queue.
export type ActiveWorkKind = "run" | "blocker" | "agent";
export interface ActiveWorkRow {
    key: string;
    kind: ActiveWorkKind;
    oref: string;
    name: string;
    meta: string;
    chip: { label: string; tone: "blocked" | "asking" | "running" | "muted" } | null;
    // what the order and the week-quiet fold read: a run's creation time
    ts: number;
    // when the row entered its state, the time it shows: a run's status time, an agent's state time
    stateTs: number;
}

// The needs-you queue: one actionable row per waiting thing, replacing the single count banner that
// only ever opened the rail. Rows come from the live attention poll (attentionstore), not the
// snapshot, so an ask raised after the snapshot still appears; the snapshot's own attention items
// stay the delta-dedup key and nothing else.
export type QueueTone = "asking" | "error";
export type QueueNav =
    | { kind: "channel"; channelId: string; runId: string | null }
    | { kind: "effort"; oref: string }
    | { kind: "record"; oref: string }
    // a plan to review whose agent is still open: the agent's rail is where it is decided (planreviewtarget.ts)
    | { kind: "agent"; oref: string }
    // a council paused for the person: its Discussion is where Continue is pressed
    | { kind: "council"; oref: string }
    // the ideas a scan found in the sessions: the Brief's From your sessions region (the `sessionideas` address)
    | { kind: "ideas"; oref: string }
    // the Clean Slate in force: its report dialog (the `cleanslate` address)
    | { kind: "cleanslate"; oref: string };
export interface QueueRow {
    key: string;
    kind: string;
    title: string;
    source: string;
    detail: string;
    ts: number | null;
    action: string | null;
    nav: QueueNav | null;
    tone: QueueTone;
    // The initiative this waiting thing belongs to: the effort's title joined here from the list the
    // Brief already holds, plus the chunk the run executes. The server sends the oid and the chunk and
    // NOT the title, so the name of an initiative has one source on this surface.
    attrib: string;
    // One derived sentence of context, composed server-side from counts (pkg/jarvis/attention.go).
    why: string;
    // What the decision rests on, rendered as numbered labels. Never controls: the row itself is the
    // button, and a second control inside it is the affordance defect invariant 4 names.
    cites: string[];
    // the raw wire kind and the ids an in-place Approve or Retry acts on (queueAction)
    wireKind: string;
    channelId: string;
    runId: string | null;
    taskId: string;
    retry: boolean;
    // the queue entry a run-queue-blocked item is about, for its Start now (attentionact.ts)
    queueId?: string;
    // an agent is open on a due chunk's initiative, so its Work on reads Go to agent (attentionact.ts)
    agentOpen?: boolean;
    // why a held land is held: a failed final stage makes its button Land anyway (attentionact.ts)
    reason?: string;
    // the files whose unsaved edits hold a held land: they make its button Land anyway too, and its press carries them
    overlap?: string[];
    // the bug-reports row's three forms ride on these two (attentionact.ts): "agent:<tab>" while an agent holds the
    // reports, and the repo's path (none while no arcterm repo is known); an orphaned worker's row carries its tab here,
    // "tab:<id>", for its Acknowledge
    oref?: string;
    projectPath?: string;
    // a blocked initiative chunk: what Unblock and Done write to, and the open that lands on it
    chunk?: QueueChunk;
    // the other machine the initiative runs on ("Windows"), absent for this machine's (AttentionItem.elsewhere, and
    // EffortSummary.elsewhere for a blocked chunk)
    machine?: string;
}
export type QueueChunk = { effortOref: string; label: string; needs: string; latest?: EffortLastNote };

// dag-gate/dag-blocked are absent from the rail's map and fell through to the raw wire kind, which
// already reads as a label; spelled out here so every kind the server can emit has a written form.
// A queue row is the one region whose destination is not implied by what it is, and without this it has
// none: the decision a row waits on (a plan gate, an escalation, a released task) is resolved by the run
// body, so a row that cannot open its run cannot be acted on at all. A run is addressed through its channel
// because that is what a subject is — the run id rides along so the sheet lands on THAT run rather than on
// whatever the channel last showed. A blocked chunk, a due chunk and a council name no channel, and each already has
// a surface of its own, so they route by oref through the same router everything else uses.
export type QueueOpenTarget =
    | { kind: "channel"; channelId: string; runId: string | null }
    | { kind: "oref"; oref: string };

export function queueOpenTarget(nav: QueueNav | null): QueueOpenTarget | null {
    if (nav == null) {
        return null;
    }
    if (nav.kind === "channel") {
        return { kind: "channel", channelId: nav.channelId, runId: nav.runId };
    }
    return nav.oref === "" ? null : { kind: "oref", oref: nav.oref };
}

const QUEUE_KIND_LABEL: Record<string, string> = {
    escalation: "escalation",
    ask: "ask",
    "dag-gate": "dag gate",
    "dag-blocked": "dag blocked",
    "run-land-held": "land held",
    "run-queue-blocked": "not started",
    "run-unverified": "unverified",
    "chunk-due": "due",
    "plan-review": "plan",
    "learn-proposal": "Learned rule",
    council: "Council",
    "bug-reports": "Báo lỗi",
    "session-ideas": "ideas",
    "clean-slate": "stopped",
    "worker-orphan": "Worker's parent ended",
    "initiative-checkin": "Check-in",
    "initiative-paused": "Initiative paused",
    "initiative-done": "Initiative done",
    "initiative-review": "Initiative to review",
};

export function buildAttentionQueue(input: {
    attention: AttentionItem[];
    efforts: EffortCardModel[];
    blockers?: BlockerRow[];
    // the live agents, so a plan to review opens the one that proposed it; without them it opens the initiative
    roster?: ReadonlyArray<AgentVM>;
}): QueueRow[] {
    // an effort the Brief is not holding (archived, or another project's) resolves to no title; the
    // chunk label still names the work, so the row keeps it rather than dropping the attribution.
    const effortTitles = new Map(input.efforts.map((e) => [e.oref.replace(/^effort:/, ""), e.title]));
    // wire order is the priority claim (gates, then escalations, then asks; oldest first inside a
    // kind — pkg/jarvis/attention.go), so this preserves it rather than re-sorting on age.
    const rows: QueueRow[] = (input.attention ?? []).map((a) => {
        const channelId = a.channelid ?? "";
        // a chunk that came due names its initiative by its oref, and opens it on the chunk's row. If the kind
        // arrived without one it falls through to the channel rule below and ends up static — inventing a
        // target would be worse than saying nothing, which is the same rule the no-channel case has always followed.
        const dueORef = a.kind === "chunk-due" && a.oref != null && a.oref !== "" ? a.oref : null;
        // a plan to review opens the agent that proposed it while one is open, else its initiative
        // a waiting council opens on its Discussion, addressed by the oref the server sent
        const councilORef = a.kind === "council" && a.oref != null && a.oref !== "" ? a.oref : null;
        const planORef = a.kind === "plan-review" ? planReviewORef(a, input.roster ?? []) : "";
        const planNav: QueueNav | null = planORef.startsWith("agent:")
            ? { kind: "agent", oref: planORef }
            : planORef.startsWith("effort:")
              ? { kind: "effort", oref: planORef }
              : null;
        // the waiting bug reports are one row that draws its button in all three forms (Xử lý, Chọn thư mục…, Mở agent) and
        // names no channel; while an agent holds them the row and its Mở agent open that agent, as a plan's row does
        const bugs = a.kind === "bug-reports";
        const bugNav: QueueNav | null =
            bugs && (a.oref ?? "").startsWith("agent:") ? { kind: "agent", oref: a.oref! } : null;
        // the ideas a scan found in the sessions name no channel or oref: the kind is the address
        const ideasNav: QueueNav | null =
            a.kind === "session-ideas"
                ? { kind: "ideas", oref: SESSION_IDEAS_REF }
                : a.kind === "clean-slate"
                  ? { kind: "cleanslate", oref: CLEAN_SLATE_REF }
                  : null;
        // an orphaned worker's answer names no channel: its oref is the worker's tab ("tab:<id>"), which the row opens and
        // whose Acknowledge clears the item (attentionact.ts)
        const orphan = a.kind === "worker-orphan";
        const orphanNav: QueueNav | null =
            orphan && orphanTabOf(a.oref) !== "" ? { kind: "agent", oref: a.oref! } : null;
        // a conductor's check-in, pause or finished report names no channel: its oref is the initiative ("effort:<oid>"), which
        // the row opens (its band shows the report) and whose buttons call the conductor on it (attentionact.ts)
        const initiative = INITIATIVE_KINDS.has(a.kind);
        const initiativeNav: QueueNav | null =
            initiative && initiativeOidOf(a.oref) !== "" ? { kind: "effort", oref: a.oref! } : null;
        return {
            key: a.key,
            kind: QUEUE_KIND_LABEL[a.kind] ?? a.kind,
            title: a.text,
            source: a.source,
            detail: [a.source, channelId !== "" && a.channelname ? "#" + a.channelname : null]
                .filter((s) => s != null && s !== "")
                .join(" · "),
            ts: a.waitingsince > 0 ? a.waitingsince : null,
            // a standalone item names no channel, so there is no run body to land on; it renders as
            // static info rather than a button that would navigate nowhere (NeedsRow's rule, kept).
            action:
                channelId !== "" ||
                dueORef != null ||
                planNav != null ||
                councilORef != null ||
                ideasNav != null ||
                orphanNav != null ||
                initiativeNav != null ||
                bugs
                    ? a.action
                    : null,
            nav:
                dueORef != null
                    ? { kind: "effort", oref: dueORef }
                    : planNav != null
                      ? planNav
                      : councilORef != null
                        ? { kind: "council", oref: councilORef }
                        : ideasNav != null
                          ? ideasNav
                          : bugNav != null
                            ? bugNav
                            : orphanNav != null
                              ? orphanNav
                              : initiativeNav != null
                                ? initiativeNav
                                : channelId !== ""
                                  ? {
                                        kind: "channel",
                                        channelId,
                                        runId: a.runid != null && a.runid !== "" ? a.runid : null,
                                    }
                                  : null,
            tone: a.kind === "dag-blocked" ? "error" : "asking",
            // a due chunk IS the initiative's row (detail carries the title), as a blocked chunk is below; so is
            // a plan to review, whose source is the initiative's title, and so is a conductor's item
            attrib:
                dueORef == null && a.kind !== "plan-review" && !initiative && a.effortoid != null && a.effortoid !== ""
                    ? [effortTitles.get(a.effortoid) ?? "", a.chunklabel ?? ""].filter((s) => s !== "").join(" · ")
                    : "",
            why: a.why ?? "",
            cites: a.cites ?? [],
            wireKind: a.kind,
            channelId,
            runId: a.runid || null,
            taskId: a.taskid ?? "",
            retry: a.retry === true,
            queueId: a.queueid,
            // a held land whose final stage failed, or that unsaved edits to the run's files hold, offers Land anyway
            // (attentionact.ts)
            reason: a.kind === "run-land-held" ? a.reason : undefined,
            overlap: a.kind === "run-land-held" ? a.overlap : undefined,
            // Work on links the agent it starts to the initiative; while that agent is open the button goes to it
            agentOpen: dueORef != null && !!a.effortoid && openAgentFor(a.effortoid, input.roster ?? []) != null,
            ...(bugs ? { oref: a.oref ?? "", projectPath: a.projectpath ?? "" } : {}),
            // the worker's tab, for Acknowledge, and a conductor item's initiative, for its acts (attentionrun.ts)
            ...(orphan || initiative ? { oref: a.oref ?? "" } : {}),
            ...(a.elsewhere ? { machine: a.elsewhere } : {}),
        };
    });
    // Blocked chunks and blocked records are attention the server's attention leg never sees. They follow the wire
    // rows rather than compete with them for priority, oldest first among themselves: the longest wait is the likeliest
    // to be stale. One with no recorded age sorts last.
    // a chunk both blocked and due is one waiting thing: its due row already stands for it
    const due = new Set(
        rows.flatMap((r) =>
            r.wireKind === "chunk-due" && r.nav?.kind === "effort" ? [r.nav.oref + ":" + r.title] : []
        )
    );
    const blocked: QueueRow[] = [];
    for (const e of input.efforts) {
        for (const label of e.blockedChunks) {
            if (due.has(e.oref + ":" + label)) {
                continue;
            }
            const trail = e.blockedDetail?.[label];
            const needs = trail?.needs ?? "";
            blocked.push({
                key: "chunk:" + e.oref + ":" + label,
                kind: "chunk blocked",
                title: label,
                source: e.title,
                detail: e.title,
                ts: trail?.since ?? null,
                action: "Open",
                nav: { kind: "effort", oref: e.oref },
                tone: "asking",
                // a blocked chunk IS the initiative's row, so naming the initiative again beside the
                // chunk would say the same thing twice; detail already carries the title.
                attrib: "",
                why: needs,
                cites: [],
                wireKind: "chunk-blocked",
                channelId: "",
                runId: null,
                taskId: "",
                retry: false,
                chunk: { effortOref: e.oref, label, needs, latest: trail?.latest },
                ...(e.elsewhere ? { machine: e.elsewhere } : {}),
            });
        }
    }
    // a record with blockers waits on you as much as a gate does (design L1010: everything that needs you
    // is in this one queue), so it leaves Runs and joins here, opening its record.
    for (const b of input.blockers ?? []) {
        blocked.push({
            key: "blocker:" + b.oref,
            kind: "blocked",
            wireKind: "blocker",
            title: b.objective,
            source: b.project ?? "",
            detail: b.project ?? "",
            ts: b.ts,
            action: "Open",
            nav: b.oref !== "" ? { kind: "record", oref: b.oref } : null,
            tone: "asking",
            attrib: "",
            why: b.blockers,
            cites: [],
            channelId: "",
            runId: null,
            taskId: "",
            retry: false,
        });
    }
    const age = (r: QueueRow) => r.ts ?? Number.POSITIVE_INFINITY;
    rows.push(...blocked.sort((a, b) => age(a) - age(b)));
    return rows;
}

// the kind chip's word: the design's four (design L1010-1013), then one for each wire kind that was falling through
// to "blocked"
export type KindWord =
    | "gate"
    | "ask"
    | "failed"
    | "blocked"
    | "due"
    | "plan"
    | "unverified"
    | "held"
    | "not started"
    | "rule"
    | "council"
    | "ideas"
    | "stopped"
    | "orphan"
    | "check-in"
    | "paused"
    | "done"
    | "review"
    | "báo lỗi";

// the same word from a wire kind alone, for a surface that holds no QueueRow (the tray popover's waits)
export function kindWord(wireKind: string, retry = false): KindWord {
    switch (wireKind) {
        case "dag-gate":
            return "gate";
        case "ask":
        case "escalation":
            return "ask";
        case "dag-blocked":
            return retry ? "failed" : "blocked";
        case "chunk-due":
            return "due";
        case "plan-review":
            return "plan";
        case "run-unverified":
            return "unverified";
        case "run-land-held":
            return "held";
        case "run-queue-blocked":
            return "not started";
        case "learn-proposal":
            return "rule";
        case "council":
            return "council";
        case "session-ideas":
            return "ideas";
        case "clean-slate":
            return "stopped";
        case "worker-orphan":
            return "orphan";
        case "initiative-checkin":
            return "check-in";
        case "initiative-paused":
            return "paused";
        case "initiative-done":
            return "done";
        case "initiative-review":
            return "review";
        case "bug-reports":
            return "báo lỗi";
        default:
            return "blocked";
    }
}

export function queueKindLabel(row: QueueRow): KindWord {
    return kindWord(row.wireKind, row.retry);
}

// A blocked chunk's row settles it in place: Unblock returns it to pending, Done finishes it. The Brief writes the chunk's
// status itself (briefqueueactions.ts), so these two are not among the acts the Cockpit and the peek share.
export type ChunkAct = { label: "Unblock"; kind: "unblock-chunk" } | { label: "Done"; kind: "done-chunk" };
// `waiting`: the engine has not answered an action on this row's task, and `says` is what the button reads meanwhile
// (attentionrun.ts attentionActFace)
export type QueueAct = (AttentionAct | ChunkAct) & { waiting?: boolean; says?: string };

// What the row's button does in place (design L1598-1609); the creature's peek offers the same one (attentionact.ts).
export function queueAction(row: QueueRow): AttentionAct {
    return attentionAct(row);
}

// a blocked chunk is often stale (its last note says the blocker cleared), so it settles in the row; the row's own click
// still opens it
const CHUNK_ACTS: ChunkAct[] = [
    { label: "Unblock", kind: "unblock-chunk" },
    { label: "Done", kind: "done-chunk" },
];

// every button a row carries, in order
export function queueActions(row: QueueRow): QueueAct[] {
    if (row.chunk != null) {
        return CHUNK_ACTS;
    }
    // the ideas' line draws Next week beside Review: the way to put it off without deciding any idea. A conductor's
    // check-in draws Stop beside Keep going, its finished report Report beside Acknowledge, and an initiative to review
    // Report beside Merge; a blocked queue entry's Remove stays the Needs you strip's
    const next =
        row.wireKind === "session-ideas" ||
        row.wireKind === "initiative-checkin" ||
        row.wireKind === "initiative-done" ||
        row.wireKind === "initiative-review"
            ? attentionSecondAct(row)
            : null;
    return next != null ? [queueAction(row), next] : [queueAction(row)];
}

export type ChunkActDeps = {
    setChunkStatus: (oref: string, chunk: string, status: string, note?: string) => Promise<void>;
    undo: { notify: (text: string, undo?: () => void) => void; error: (text: string) => void };
};

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

// Unblock writes the chunk back to pending and Done finishes it; either says so in the toast, and the toast's Undo blocks
// the chunk again with the note it was blocked on, so the row comes back saying what it waits on (its age restarts). A
// write the server refuses shows its own words in place of a success toast.
export async function actOnChunk(deps: ChunkActDeps, row: QueueRow, kind: ChunkAct["kind"]): Promise<void> {
    const chunk = row.chunk;
    if (chunk == null) {
        return;
    }
    const done = kind === "done-chunk";
    try {
        await deps.setChunkStatus(chunk.effortOref, chunk.label, done ? "done" : "pending");
    } catch (e) {
        deps.undo.error(messageOf(e));
        return;
    }
    deps.undo.notify(`${done ? "Done" : "Unblocked"} · ${chunk.label}`, () => {
        deps.setChunkStatus(chunk.effortOref, chunk.label, "blocked", chunk.needs || undefined).catch((e) =>
            deps.undo.error(messageOf(e))
        );
    });
}

// the rows Acknowledge all settles: exactly the ones whose own button is Acknowledge
export function ackableRuns(rows: QueueRow[]): { channelId: string; runId: string }[] {
    return rows
        .filter((r) => queueAction(r).kind === "ack-run")
        .map((r) => ({ channelId: r.channelId, runId: r.runId! }));
}

// the Waiting head's "oldest 23h": the longest anything has waited, or null when no row knows its wait
export function oldestWaitingTs(rows: QueueRow[]): number | null {
    return rows.reduce<number | null>((o, r) => (r.ts == null ? o : o == null ? r.ts : Math.min(o, r.ts)), null);
}

const KIND_PLURAL: Record<KindWord, string> = {
    gate: "gates",
    ask: "asks",
    failed: "failed",
    blocked: "blocked",
    due: "due",
    plan: "plans",
    unverified: "unverified",
    held: "held",
    "not started": "not started",
    rule: "rules",
    council: "councils",
    ideas: "ideas",
    stopped: "stopped",
    orphan: "orphans",
    "check-in": "check-ins",
    paused: "paused",
    done: "done",
    review: "reviews",
    // Vietnamese has no plural: the row is one, so the count is a count of one row anyway
    "báo lỗi": "báo lỗi",
};

// What the queue holds in one line: a count for each kind word in queue order (ten blockers read as "10 blocked", not as
// the word ten times), then how many initiatives the blocked chunks span, then the longest wait. A single one of a kind
// reads as its bare word.
export function summarizeAttentionQueue(rows: QueueRow[], now: number): string {
    const kinds = new Map<KindWord, number>();
    for (const r of rows) {
        const k = queueKindLabel(r);
        kinds.set(k, (kinds.get(k) ?? 0) + 1);
    }
    const parts = [...kinds].map(([k, c]) => (c === 1 ? k : `${c} ${KIND_PLURAL[k]}`));
    const initiatives = new Set(rows.flatMap((r) => (r.chunk != null ? [r.chunk.effortOref] : []))).size;
    if (initiatives > 0) {
        parts.push(`${initiatives} initiative${initiatives === 1 ? "" : "s"}`);
    }
    const oldest = oldestWaitingTs(rows);
    if (oldest != null) {
        parts.push(`oldest ${formatAge(now - oldest)}`);
    }
    return parts.join(" · ");
}

// needing-eyes first (blocked run / blocker / asking agent), recency within tier, identity last.
export function mergeActiveWork(input: {
    activeRuns: RunRow[];
    blockers: BlockerRow[];
    directAgents: AgentRow[];
}): ActiveWorkRow[] {
    const rows: ActiveWorkRow[] = [
        ...input.activeRuns.map((r) => ({
            key: "run:" + r.oref,
            kind: "run" as const,
            oref: r.oref,
            name: r.goal,
            meta: [r.project, r.status].filter(Boolean).join(" · "),
            chip:
                r.status === "blocked"
                    ? { label: "blocked", tone: "blocked" as const }
                    : { label: r.status || "running", tone: "running" as const },
            ts: r.ts,
            stateTs: r.statusTs ?? r.ts,
        })),
        ...input.blockers.map((b) => ({
            key: "blocker:" + b.oref,
            kind: "blocker" as const,
            oref: b.oref,
            name: b.objective,
            meta: b.blockers,
            chip: b.project == null ? { label: "Unscoped record", tone: "muted" as const } : null,
            ts: b.ts,
            stateTs: b.ts,
        })),
        ...input.directAgents.map((a) => ({
            key: "agent:" + a.id,
            kind: "agent" as const,
            oref: a.oref,
            name: agentRowName(a.name, a.task),
            meta: [a.runtime, a.project].filter(Boolean).join(" · "),
            chip: { label: a.state, tone: a.state === "asking" ? ("asking" as const) : ("running" as const) },
            ts: a.startedTs,
            stateTs: a.startedTs,
        })),
    ];
    // A row's key is its identity alone. With its position appended, one row arriving or leaving re-keyed every
    // row below it, and the animated Runs list remounted them all: the list jumped on every roster tick. A
    // duplicate identity keeps its first row, so the keys stay unique without the position.
    const seen = new Set<string>();
    return rows
        .filter((r) => {
            if (seen.has(r.key)) {
                return false;
            }
            seen.add(r.key);
            return true;
        })
        .sort((x, y) => {
            const s = (r: ActiveWorkRow) =>
                r.kind === "blocker" || (r.chip != null && (r.chip.tone === "blocked" || r.chip.tone === "asking"))
                    ? 0
                    : 1;
            const d = s(x) - s(y);
            if (d !== 0) {
                return d;
            }
            const t = y.ts - x.ts;
            if (t !== 0) {
                return t;
            }
            return x.key < y.key ? -1 : x.key > y.key ? 1 : 0;
        });
}
export interface SourceHealthSummary {
    complete: boolean;
    missingLegs: string[];
    attentionState: string;
}
export interface BriefingModel {
    activeRuns: RunRow[];
    blockers: BlockerRow[];
    directAgents: AgentRow[];
    delta: DeltaRow[];
    shipped: ShippedRow[];
    // newest first, within the seven-day window
    ended: EndedRow[];
    efforts: EffortCardModel[];
    health: SourceHealthSummary;
    counts: { runs: number; agents: number; delta: number; shipped: number };
}

// the ledger retains no dossier status-transition history; "Record updated · current status: X" is
// the honest shape of a dossier's UpdatedTs event (detail arrives as "status: X").
// an agent whose task is empty or only its own name would read "loom · loom"
function agentRowName(name: string, task: string | undefined): string {
    const t = (task ?? "").trim();
    return t === "" || t === name.trim() ? name : name + " · " + t;
}

function dossierWording(detail: string | undefined): string {
    if (detail != null && detail.startsWith("status: ")) {
        return "Record updated · current status: " + detail.slice("status: ".length);
    }
    return "Record updated";
}

const RUN_EVENTS = new Set(["run-created", "run-done"]);

const DELTA_WORDING: Record<string, string> = {
    "run-created": "Run started",
    "run-done": "Run completed",
    decision: "Decision recorded",
};

// exact identity only: a delta attention event and the current attention item come from the same
// GatherAttention read, so the (ts, title, detail) triple is exact, never fuzzy.
function matchesAttention(ev: TimelineEvent, items: ActiveWorkItem[]): boolean {
    return items.some(
        (a) => a.kind === "attention" && a.ts === ev.ts && a.title === ev.title && a.detail === ev.detail
    );
}

function sortBy<T>(rows: T[], score: (r: T) => number, tsOf: (r: T) => number, idOf: (r: T) => string): T[] {
    return [...rows].sort((a, b) => {
        const s = score(a) - score(b);
        if (s !== 0) {
            return s;
        }
        const t = tsOf(b) - tsOf(a); // timestamp descending
        if (t !== 0) {
            return t;
        }
        return idOf(a) < idOf(b) ? -1 : idOf(a) > idOf(b) ? 1 : 0; // stable identity
    });
}

// a run in one of these has ended, and the snapshot lists it under Shipped or Ended, never among the active ones
// (runTerminalStatuses, pkg/jarvisstate/jarvisstate.go)
const RUN_ENDED = new Set(["done", "cancelled"]);

/** Pure: the started runs the snapshot does not list yet, as the rows it will give them at its next read. A run started
 *  from the queue makes no re-read of the snapshot (a ~14 s read), so without these its row waited for the next visit or
 *  Refresh. A run the snapshot lists already, or one that has ended, adds nothing; a worker tab the run has spawned
 *  rides on its row, as the server's row carries it (workerORefsFor). */
export function startedRunRows(listed: readonly RunRow[], started: readonly Run[]): RunRow[] {
    const have = new Set(listed.map((r) => r.oid));
    return started
        .filter((r) => !have.has(r.id) && !RUN_ENDED.has(r.status))
        .map((r) => ({
            oref: "run:" + r.id,
            oid: r.id,
            goal: r.goal,
            project: r.projectpath,
            status: r.status,
            workerOrefs: [...new Set((r.phases ?? []).flatMap((p) => p.workerorefs ?? []))].filter(Boolean).sort(),
            mode: r.mode ?? "",
            ts: r.createdts,
            statusTs: r.statusts || r.createdts,
        }));
}

export function projectBriefing(input: BriefingModelInput): BriefingModel {
    const { state, agents, actualCursor, queryStartedAt } = input;
    const projects = state.projects ?? [];

    // the snapshot's attention items are the delta-dedup key and nothing else — the rendered queue
    // reads the live poll (buildAttentionQueue), so these are never projected into a row.
    const attentionItems = projects.flatMap((p) => p.active ?? []).filter((a) => a.kind === "attention");

    // active runs + blocked records
    const runItems = projects.flatMap((p) => p.active ?? []).filter((a) => a.kind === "run");
    const listedRuns: RunRow[] = runItems.map((a) => ({
        oref: a.navtarget ?? "run:",
        oid: (a.navtarget ?? "").replace(/^run:/, ""),
        goal: a.title,
        project: a.project,
        status:
            a.detail != null && a.detail.startsWith("status: ") ? a.detail.slice("status: ".length) : (a.detail ?? ""),
        workerOrefs: a.workerorefs ?? [],
        mode: a.mode ?? "",
        ts: a.ts,
        statusTs: a.statusts || a.ts,
    }));
    const activeRuns: RunRow[] = sortBy(
        [...listedRuns, ...startedRunRows(listedRuns, input.startedRuns ?? [])],
        (r) => (r.status === "blocked" ? 0 : 1),
        (r) => r.ts,
        (r) => r.oref
    );

    const blockerItems = projects.flatMap((p) => p.active ?? []).filter((a) => a.kind === "blocker");
    const blockers: BlockerRow[] = sortBy(
        blockerItems.map((a) => ({
            oref: a.navtarget ?? "",
            objective: a.title,
            blockers: a.detail ?? "",
            project: (a.project ?? "") === "" ? null : a.project,
            ts: a.ts,
        })),
        () => 0,
        (b) => b.ts,
        (b) => b.oref
    );

    // direct agents: only working/asking roster rows, never terminal/background/idle; a row whose
    // tab oref belongs to an active run is represented by the Run only — no fallback dedup.
    const runWorkerOrefs = new Set(activeRuns.flatMap((r) => r.workerOrefs));
    const directAgents: AgentRow[] = sortBy(
        agents
            .filter(
                (a) =>
                    (a.state === "working" || a.state === "asking") &&
                    a.kind !== "terminal" &&
                    a.kind !== "background" &&
                    !runWorkerOrefs.has("tab:" + a.id)
            )
            .map((a) => ({
                oref: "agent:" + a.id,
                id: a.id,
                name: a.name,
                task: a.task ?? a.name,
                runtime: a.agent ?? "",
                project: a.project ?? null,
                state: a.state as "working" | "asking",
                // the fixed start when the roster has one: an age grows with every roster tick, so a start derived
                // from it slid each tick and walked the row past the runs around it
                startedTs:
                    a.stateSince ?? queryStartedAt - (a.state === "asking" ? (a.blockedMs ?? 0) : (a.activeMs ?? 0)),
            })),
        (a) => (a.state === "asking" ? 0 : 1),
        (a) => a.startedTs,
        (a) => a.id
    );

    // shipped: only the rolling seven-day window (the server may return more when the cursor is
    // older than seven days); `fresh` when the matching run-done event is in the client-side delta.
    const shippedItems = projects.flatMap((p) => p.shipped ?? []);
    const windowedShipped = shippedItems.filter((s) => s.completedts >= input.sevenDaysAgo);

    // delta: client-side window back to actualCursor (the server fetched since min(cursor, 7d)),
    // minus current-attention duplicates, minus completions promoted into the shipped section.
    const rawDelta = projects
        .flatMap((p) => p.delta ?? [])
        .filter((ev) => ev.ts >= actualCursor && ev.kind !== "session" && !matchesAttention(ev, attentionItems));
    const promotedOrefs = new Set(windowedShipped.map((s) => "run:" + s.runoid));
    // a shipped run's start and its finish both repeat its Shipped row, so neither stays in the delta; a run that has
    // not shipped keeps its start
    // newest first across projects: the server sorts each project's events, and the project-less records' "(none)"
    // sorts before every path, so a plain concatenation led with every record of the window
    const delta: DeltaRow[] = rawDelta
        .filter((ev) => !RUN_EVENTS.has(ev.kind) || !promotedOrefs.has(ev.navtarget ?? ""))
        .sort((a, b) => b.ts - a.ts)
        .map((ev) => {
            const wording = ev.kind === "dossier" ? dossierWording(ev.detail) : (DELTA_WORDING[ev.kind] ?? ev.kind);
            return {
                key: ev.kind + ":" + ev.ts + ":" + ev.title,
                ts: ev.ts,
                kind: ev.kind,
                title: ev.title,
                wording,
                detail: ev.detail ?? null,
                oref: ev.navtarget || null,
                project: ev.project ?? "",
                effortOid: ev.effortoid ?? "",
            };
        });

    const shipped: ShippedRow[] = windowedShipped.map((s) => ({
        oref: "run:" + s.runoid,
        goal: s.goal,
        project: s.project,
        summary: s.summary ?? "",
        completedTs: s.completedts,
        fresh: rawDelta.some((ev) => ev.kind === "run-done" && ev.navtarget === "run:" + s.runoid),
        hasReport: s.hasreport === true,
        effortOid: s.effortoid ?? "",
        chunkLabel: s.chunklabel ?? "",
        mode: s.mode ?? "",
    }));

    // ended without shipping: the same seven-day window as shipped (the server windows by the cursor)
    const ended: EndedRow[] = projects
        .flatMap((p) => p.ended ?? [])
        .filter((e) => e.completedts >= input.sevenDaysAgo)
        .sort((a, b) => b.completedts - a.completedts)
        .map((e) => ({
            oref: "run:" + e.runoid,
            oid: e.runoid,
            goal: e.goal,
            project: e.project,
            status: e.status,
            mode: e.mode ?? "",
            endedTs: e.completedts,
        }));

    const missingLegs: string[] = [];
    if (state.sources.runs !== true) {
        missingLegs.push("Runs");
    }
    if (state.sources.dossiers !== true) {
        missingLegs.push("Records");
    }

    // efforts: non-archived only, newest-updated first (the wire already sorts; the defensive sort
    // keeps the projection total regardless of server ordering). Topics are marked, so the Brief keeps them out of Ideas.
    const effortCards = buildEffortCards(
        (state.efforts ?? []).filter((e) => e.status !== "archived").sort((a, b) => b.updatedts - a.updatedts)
    );

    return {
        activeRuns,
        blockers,
        directAgents,
        delta,
        shipped,
        ended,
        efforts: effortCards,
        health: { complete: missingLegs.length === 0, missingLegs, attentionState: state.sources.attention },
        counts: { runs: activeRuns.length, agents: directAgents.length, delta: delta.length, shipped: shipped.length },
    };
}
