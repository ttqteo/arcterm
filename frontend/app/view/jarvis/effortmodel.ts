import { openPriorityCounts, orderOfWork, type PriorityCount } from "./chunkorder";
import { planChunks } from "./laterchunk";

export type ChunkTone = "done" | "active" | "blocked" | "deferred" | "skipped" | "pending";

const TONES: Record<string, ChunkTone> = {
    done: "done", active: "active", blocked: "blocked",
    deferred: "deferred", skipped: "skipped", pending: "pending",
};

export function chunkTone(status: string): ChunkTone {
    return TONES[status] ?? "pending";
}

export const CHIP_CAP = 12;

export type ChunkChip = { label: string; tone: ChunkTone };

// What the waiting queue says about a blocked chunk (EffortChunkBlocked): since is null when no note recorded the block,
// needs is the note given with the status, and latest the newest note when one came after it.
export type BlockedChunk = { since: number | null; needs: string; latest?: EffortLastNote };

export type EffortCardModel = {
    oref: string;
    title: string;
    project?: string;
    ticket?: string;
    status: string;
    parentoid?: string;
    // the other machine it runs on ("Windows"), absent for this machine's
    elsewhere?: string;
    done: number;
    remaining: number;
    skipped: number;
    progressPct: number;
    countLine: string;
    activeChunk?: string;
    // the next chunk's tone, so a row can say the only work left is deferred
    activeTone?: ChunkTone;
    chips: ChunkChip[];
    chipOverflow: number;
    // every chunk's tone in plan order, the skipped ones left out as the count's denominator leaves them out
    segments: ChunkTone[];
    blockedChunks: string[];
    // the open chunks per level, highest first (openPriorityCounts): the badges on the card and the list row
    priorities?: PriorityCount[];
    // each blocked chunk's trail by label, beside the labels (which other models read as strings)
    blockedDetail: Record<string, BlockedChunk>;
    // the chunks an agent proposed and nobody accepted yet, in plan order: out of the bar, the chips and every count
    proposed: string[];
    shortId: string;
    // each chunk's stage by label, for rows that name a chunk without its effort detail loaded
    chunkStages: Record<string, string>;
    // carried so the card can tell the detail cache how fresh the summary it is drawing from is
    updatedts: number;
    // when it was pinned to the Brief's cards; 0 when it is not pinned
    pinnedTs: number;
    // the newest note: where the initiative was left, which Work on picks up from
    lastnote?: EffortLastNote;
    // a topic: other initiatives are linked under it (buildEffortCards). It gathers them rather than holding a plan of
    // its own, so it is never an idea, however few chunks it has. Absent on a card built alone.
    topic?: boolean;
    // what the initiative's conductor is doing, copied from the summary; absent when it has none. phase is
    // conductor.Phase's word (kickoff, driving, paused, checkin, stopping, finished); chunkTotal is the check-in's count
    // (not the card's total, which counts skipped chunks); note is the conductor's newest chunk note. On the branch landing
    // it also carries the initiative's branch (set once the hand-off opened it, cleared when its Merge lands), the branch
    // it was cut from and merges into, when main was last merged into it (unix ms, absent before the first sync) and why
    // the last Merge was held (absent when it was not).
    conductor?: {
        phase: string;
        landing?: string;
        tab?: string;
        note?: string;
        chunkTotal: number;
        baseline: number;
        branch?: string;
        baseBranch?: string;
        syncedTs?: number;
        mergeHold?: string;
    };
};

// Every summary's card, each topic marked: an initiative that another one in `summaries` names as its parent. One
// summary cannot tell it is a topic, so a list of cards the Brief splits into trackers and ideas is built here.
export function buildEffortCards(summaries: EffortSummary[]): EffortCardModel[] {
    const oidOf = (oref: string) => oref.replace(/^effort:/, "");
    const parents = new Set(
        summaries
            .filter((s) => s.status !== "archived" && s.parentoid != null && s.parentoid !== oidOf(s.oref))
            .map((s) => s.parentoid)
    );
    return summaries.map((s) => {
        const card = buildEffortCard(s);
        return parents.has(oidOf(s.oref)) ? { ...card, topic: true } : card;
    });
}

// done/(total-skipped): skips shrink the denominator so a finished-by-skipping effort still reads 100%.
// the count line shows "x of y · n skipped" only when something was skipped; all-skipped is a corner.
export function buildEffortCard(e: EffortSummary): EffortCardModel {
    const skipped = e.chunks?.filter((c) => c.status === "skipped").length ?? 0;
    const denominator = Math.max(1, e.total - skipped);
    let countLine: string;
    if (e.total > 0 && skipped === e.total) {
        countLine = "all skipped";
    } else {
        countLine = `${e.done} of ${e.total - skipped}`;
        if (skipped > 0) countLine += ` · ${skipped} skipped`;
        if (e.activechunk) countLine += ` · active: ${e.activechunk}`;
    }
    const pct = skipped === e.total && e.total > 0 ? 100 : Math.round((e.done / denominator) * 100);
    const all = e.chunks ?? [];
    // the summary's total already leaves a proposed chunk out; the bar and the chips follow it
    const chunks = all.filter((c) => c.status !== "proposed");
    const chips = chunks.slice(0, CHIP_CAP).map((c) => ({ label: c.label, tone: chunkTone(c.status) }));
    return {
        oref: e.oref,
        updatedts: e.updatedts,
        pinnedTs: e.pinnedts ?? 0,
        title: e.title,
        project: e.project,
        ticket: e.ticket,
        status: e.status,
        parentoid: e.parentoid,
        ...(e.elsewhere ? { elsewhere: e.elsewhere } : {}),
        done: e.done,
        remaining: Math.max(0, e.total - e.done - skipped),
        skipped,
        progressPct: Math.min(100, pct),
        countLine,
        activeChunk: e.activechunk,
        activeTone:
            e.activechunk != null ? chunkTone(chunks.find((c) => c.label === e.activechunk)?.status ?? "") : undefined,
        chips,
        chipOverflow: Math.max(0, chunks.length - CHIP_CAP),
        // each chunk by its stored status: the active chunk is often still pending, and an accent segment would
        // claim someone is on it when it is only next in line
        segments: chunks.filter((c) => c.status !== "skipped").map((c) => chunkTone(c.status)),
        blockedChunks: chunks.filter((c) => c.status === "blocked").map((c) => c.label),
        priorities: openPriorityCounts(chunks),
        blockedDetail: Object.fromEntries(
            chunks
                .filter((c) => c.status === "blocked")
                .map((c) => [
                    c.label,
                    { since: c.blocked?.since || null, needs: c.blocked?.needs ?? "", latest: c.blocked?.latest },
                ])
        ),
        proposed: all.filter((c) => c.status === "proposed").map((c) => c.label),
        shortId: e.oref.replace(/^effort:/, "").slice(0, 8),
        chunkStages: Object.fromEntries(all.map((c) => [c.label, c.stage ?? ""])),
        lastnote: e.lastnote,
        conductor: e.conductor && {
            phase: e.conductor.phase,
            landing: e.conductor.landing,
            tab: e.conductor.tab,
            note: e.conductor.note,
            chunkTotal: e.conductor.chunktotal,
            baseline: e.conductor.baseline,
            branch: e.conductor.branch,
            baseBranch: e.conductor.basebranch,
            syncedTs: e.conductor.syncedts,
            mergeHold: e.conductor.mergehold,
        },
    };
}

// A stage is a label on chunks, not a container: grouping is by CONSECUTIVE run, never a global
// group-by. Chunk order is the plan's order, so gathering scattered same-stage chunks would silently
// reorder the plan; a stage that reappears later simply prints its header again. Chunks with no
// stage form their own unlabelled runs and render without a header.
export type StageGroup<T> = { stage: string; rows: T[]; fraction: string; done: number; total: number };

// the card's rule, kept: skipped chunks shrink the denominator, so a stage finished by skipping
// reads as finished rather than stuck. A proposed chunk is not part of the work until accepted, so it is out of
// the total as it is out of the initiative's own.
function stageCounts(rows: { status: string }[]): { done: number; total: number } {
    const counted = rows.filter((r) => r.status !== "skipped" && r.status !== "proposed").length;
    return { done: rows.filter((r) => r.status === "done").length, total: counted };
}

export function groupChunksByStage<T extends { stage: string; status: string }>(rows: T[]): StageGroup<T>[] {
    const groups: StageGroup<T>[] = [];
    for (const row of rows) {
        const last = groups[groups.length - 1];
        if (last != null && last.stage === row.stage) {
            last.rows.push(row);
            continue;
        }
        groups.push({ stage: row.stage, rows: [row], fraction: "", done: 0, total: 0 });
    }
    return groups.map((g) => {
        const { done, total } = stageCounts(g.rows);
        return { ...g, done, total, fraction: `${done}/${total}` };
    });
}

// The datalist behind every stage editor: the stages already on this effort, in first-seen order.
// Assigning a chunk to an existing stage is then a pick rather than a retype — which matters because
// a typo does not error, it silently starts a second run under a near-identical name.
export function stageOptions(rows: { stage: string }[]): string[] {
    const seen: string[] = [];
    for (const row of rows) {
        if (row.stage !== "" && !seen.includes(row.stage)) {
            seen.push(row.stage);
        }
    }
    return seen;
}

// The chunk an initiative picks up next: the first of its order of work (chunkorder.ts), which is the active chunk, else
// the highest-ranked pending chunk, else, with nothing pending, the highest-ranked blocked or deferred one, equal ranks
// in plan order. A chunk with no priority ranks as medium; a proposed, done or skipped chunk is never next, and neither is
// a chunk saved for later, whatever its level (the later ones are filtered out before the rank). It is the rule `advance`
// and the backend's summary apply (pkg/waveobj/chunkorder.go), so every surface that names "next" names the same chunk.
export function nextChunk<T extends { status: string; priority?: string; later?: boolean }>(
    chunks: T[]
): T | undefined {
    return orderOfWork(planChunks(chunks))[0];
}

// the bar's order: settled work first, then what is moving, then what is waiting
const BAR_TONES: ChunkTone[] = ["done", "active", "blocked", "pending", "deferred"];

// an initiative's own status, read in the chunk icon set: a paused initiative is parked like a deferred chunk
const EFFORT_TONES: Record<string, ChunkTone> = { active: "active", paused: "deferred", completed: "done" };

function effortTone(status: string): ChunkTone {
    return EFFORT_TONES[status] ?? "pending";
}

export type EffortChild = { oref: string; title: string; status: string; tone: ChunkTone; done: number; total: number };

export type EffortFacts = {
    // the quiet line under the title; the updated age is left to the caller, which owns the clock
    meta: [string, string][];
    done: number;
    // skips shrink the total, as on the Brief's row and the stage headers
    counted: number;
    skipped: number;
    // the statuses present, in bar order
    segments: { tone: ChunkTone; n: number }[];
    next: { label: string; stage: string; tone: ChunkTone } | null;
    // what the Next card says when there is no chunk to name
    idle: string;
    children: EffortChild[];
};

// The sheet's header block: the facts, the progress, the chunk picked up next, and the children still in
// play. Parent and children come off the briefing's summaries because that is the one list holding every effort.
export function effortFacts(effort: Effort, all: EffortSummary[]): EffortFacts {
    // a proposed chunk is a suggestion, not yet work, and a chunk saved for later is kept rather than worked: every count
    // here is over the rest, as the summary's is
    const chunks = planChunks((effort.chunks ?? []).filter((c) => c.status !== "proposed"));
    const meta: [string, string][] = [["project", effort.project ?? "none"]];
    if (effort.ticket != null && effort.ticket !== "") {
        meta.push(["ticket", effort.ticket]);
    }
    const parent = effort.parentoid ? all.find((e) => e.oref === "effort:" + effort.parentoid) : undefined;
    if (parent != null) {
        meta.push(["parent", parent.title]);
    }
    const count = (tone: ChunkTone) => chunks.filter((c) => chunkTone(c.status) === tone).length;
    const skipped = count("skipped");
    const next = nextChunk(chunks);
    return {
        meta,
        done: count("done"),
        counted: chunks.length - skipped,
        skipped,
        segments: BAR_TONES.map((tone) => ({ tone, n: count(tone) })).filter((s) => s.n > 0),
        next: next != null ? { label: next.label, stage: next.stage ?? "", tone: chunkTone(next.status) } : null,
        idle: next != null ? "" : chunks.length === 0 ? "No chunks yet." : "No open chunk.",
        children: all
            .filter((k) => k.parentoid === effort.oid && k.status !== "archived")
            .map((k) => ({
                oref: k.oref,
                title: k.title,
                status: k.status,
                tone: effortTone(k.status),
                done: k.done,
                total: k.total,
            })),
    };
}

const EFFORT_DELTA_KINDS = new Set(["effort-created", "chunk-done", "chunk-added", "chunk-status", "effort-status", "effort-note"]);

// delta rows carry Title = effort title, Detail = "<label> · <stamp>" (Task 1 fold); the param is
// structural so both wire TimelineEvents and the briefing's derived DeltaRows can feed it.
export function effortDeltaRow(ev: { kind: string; title: string; detail?: string | null }): {
    title: string;
    meta: string;
} | null {
    if (!EFFORT_DELTA_KINDS.has(ev.kind)) return null;
    return { title: ev.title, meta: ev.detail ?? "" };
}

// The efforts list splits archived rows into their own group so "show archived" is a render toggle
// rather than a second fetch shape. Wire order is already newest-updated first; both groups keep it.
export function partitionEfforts(efforts: EffortSummary[]): {
    active: EffortCardModel[];
    archived: EffortCardModel[];
} {
    const active: EffortCardModel[] = [];
    const archived: EffortCardModel[] = [];
    for (const e of efforts) {
        (e.status === "archived" ? archived : active).push(buildEffortCard(e));
    }
    return { active, archived };
}
