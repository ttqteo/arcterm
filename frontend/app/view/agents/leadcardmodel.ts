// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A run's lead card as rows: each task of its dag with what it is doing, whose turn it is, and what you can do
// from the row. A worker's question and a failed review are answered inside the row, so a run needs one card,
// not one per worker. Pure: no React, no Wave runtime.

import { formatElapsed } from "../orchestrate/dagdigest";
import { relaunchLeadAction } from "../orchestrate/relaunchlead";
import { formatTokens, type AgentVM, type DiffStats } from "./agentsviewmodel";
import { workerNeedsYou } from "./agenttreemodel";
import { kindLabel } from "./needsyoustripmodel";
import {
    endedWorkerId,
    formatLeft,
    laneLabel,
    leadStandingBy,
    mergeGateLine,
    runEngineBusy,
    runFinished,
    runProgress,
    taskAgentOf,
    taskStateLabel,
    unmetDeps,
    workerAsk,
    type Lineage,
    type RunInfo,
} from "./runlineage";
import { finishedRunLabel, runComplete } from "./runmodel";
import { runStage } from "./runstage";
import { taskStrip, taskStripLabel, type TaskStrip } from "./runstrip";
import { detailOf } from "./runtimeline";
import type { WaitOwner } from "./runwaits";
import { modelLabel } from "./session-models/sessionviewmodel";

export type RowTone = "run" | "ask" | "soft" | "warn" | "err" | "ok" | "muted" | "wait";
export type RowAction = "retry" | "skip" | "takeover" | "tell" | "resolve";

// a failed review's choices, numbered 1–4 on the card and on the keyboard
export const REVIEW_ACTIONS = [
    ["approve", "Approve"],
    ["sendback", "Send back"],
    ["retry", "Retry"],
    ["skip", "Skip"],
] as const;

// what a task row's action buttons say (the card's buttons and the Office's dialog box)
export const ROW_ACTION_LABEL: Record<RowAction, string> = {
    retry: "Retry",
    skip: "Skip",
    takeover: "Take over",
    tell: "Tell",
    resolve: "Continue",
};

/** Pure: the actions a focused row's number keys run, in the order the card numbers them. */
export function rowKeyActions(row: Pick<TaskRowVM, "inline" | "actions">): string[] {
    return row.inline === "review" ? REVIEW_ACTIONS.map(([a]) => a) : row.actions;
}

export interface TaskRowVM {
    key: string;
    taskId: string;
    label: string;
    sub: string;
    tone: RowTone;
    tag?: string;
    // how long it has run, or ran; the row shows its tag instead when it has one
    age?: string;
    kind: "live" | "wait" | "done";
    // a worker's question the lead holds; the row draws "→ lead" before its tag
    toLead?: boolean;
    inline?: "ask" | "review";
    waitOn?: "deps" | "slot";
    needsYou: boolean;
    worker?: AgentVM;
    openId?: string;
    actions: RowAction[];
}

// The run card's chip for whose turn a wait of the run is: "Review task · your turn", or "Review task · <origin> has it"
// while the session that started the run still holds it (runwaits.ts).
export interface RunTurnChip {
    // the oldest wait's word, and whose turn it is
    text: string;
    tone: "warning" | "muted";
    title: string;
    // the run's other waits behind the oldest, drawn as "+N"
    more: number;
    // the oldest wait is yours (the tone's warning)
    yours: boolean;
}

export interface LeadCardVM {
    rows: TaskRowVM[];
    waiting: TaskRowVM[];
    done: TaskRowVM[];
    askCount: number;
    // a worker's question or a failed review you judge, the lead asking, or a wait of the run that is yours (turn)
    needsYou: boolean;
    // whose turn the run's oldest wait is; absent when the run waits on nobody (or on no one known yet)
    turn?: RunTurnChip;
    planning: boolean;
    finished: boolean;
    complete: boolean;
    // the run's task strip and its words for a screen reader; none before a plan exists
    bar?: { strip: TaskStrip; label: string };
    progress: { done: number; total: number };
    elapsed: string;
    // what the lead is doing, and what the run has cost so far
    activity: string;
    cost: string;
    settings: string;
    // the landing branch's full name, which the settings line shortens
    settingsTitle?: string;
}

export interface LeadCardInput {
    cardId: string;
    run: RunInfo;
    lead?: AgentVM;
    roster: AgentVM[];
    lineage: Lineage;
    // the lead cannot take wakes (isLeadDown); its judgment falls to you
    leadDown: boolean;
    now: number;
    // every session of the run summed (runtokenstore); absent until loaded
    tokens?: number;
    // the run's waits (the attention items with its runid that pass isRunWait) and who owns each by item key
    // (runWaitAtomsFor(model).owners); absent for a card that draws no turn
    waits?: readonly AttentionItem[];
    waitOwners?: ReadonlyMap<string, WaitOwner>;
}

const ROW_KEY_PREFIX = "row:";

export function rowKey(cardId: string, taskId: string): string {
    return `${ROW_KEY_PREFIX}${cardId}:${taskId}`;
}

export function isRowKey(id: string | undefined): boolean {
    return id?.startsWith(ROW_KEY_PREFIX) ?? false;
}

// the card a row key belongs to; a card id is its own card. Task ids hold no ":", a leadless card's id does.
export function rowCardId(id: string): string {
    return isRowKey(id) ? id.slice(ROW_KEY_PREFIX.length, id.lastIndexOf(":")) : id;
}

// the element a cursor stop renders as: a task row by its key, a card by its id
export function stopSelector(id: string): string {
    return isRowKey(id) ? `[data-row-key="${id}"]` : `[data-agent-id="${id}"]`;
}

// the keyboard walks folded rows too, so a fold opens while the cursor is on one of its rows
export function foldOpen(open: boolean, rows: Pick<TaskRowVM, "key">[], cursorKey: string | undefined): boolean {
    return open || (cursorKey != null && rows.some((r) => r.key === cursorKey));
}

function taskRow(input: LeadCardInput, task: TaskNode): TaskRowVM {
    const { run, lineage, roster, now } = input;
    const judge = input.lead != null && !input.leadDown;
    const lane = laneLabel(run.digest, task.id);
    const laneText = lane ? `lane ${lane}` : "";
    const join = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(" · ");
    const worker = taskAgentOf(lineage, roster, run.runId, task.id);
    const base: TaskRowVM = {
        key: rowKey(input.cardId, task.id),
        taskId: task.id,
        label: task.label || task.id,
        sub: join(task.id, laneText),
        tone: "run",
        kind: "live",
        age: task.firstactivity ? formatElapsed(now - task.firstactivity) : undefined,
        needsYou: false,
        worker,
        openId: worker?.id,
        actions: [],
    };
    switch (task.state) {
        case "done": {
            // the lane tip waiting to land is the merge gate: live, not landed, and the engine's to merge
            // held is the same gate behind another task's Verify or conflict: read as "ready" only, it showed as landed
            const td = run.digest?.tasks?.find((t) => t.taskid === task.id);
            if (td?.mergestate === "ready" || td?.mergestate === "held") {
                return {
                    ...base,
                    tone: "wait",
                    tag: mergeWaitTag(td.mergegatets, now),
                    sub: join(task.id, laneText, mergeGateLine(run, task.id) ?? "merge ready"),
                    openId: endedWorkerId(run.runId, task.id),
                };
            }
            const ranMs = run.digest?.durations?.tasks?.find((t) => t.taskid === task.id)?.runms;
            return {
                ...base,
                kind: "done",
                tone: "ok",
                age: ranMs ? formatElapsed(ranMs) : undefined,
                sub: join(task.id, laneText, "landed"),
                openId: endedWorkerId(run.runId, task.id),
            };
        }
        case "skipped":
        case "cancelled":
            return {
                ...base,
                kind: "done",
                tone: "muted",
                sub: join(task.id, laneText, task.state),
                age: undefined,
                openId: undefined,
            };
        case "review-failed":
            return {
                ...base,
                tone: "err",
                inline: "review",
                needsYou: !judge,
                tag: judge ? "lead judging" : "needs you",
                sub: join(task.id, "failed review"),
            };
        case "reviewing":
            return {
                ...base,
                tone: "soft",
                tag: "reviewing",
                sub: join(task.id, `reviewer · round ${(task.reviewround ?? 0) + 1}`),
            };
        case "stalled":
        case "failed":
            return {
                ...base,
                tone: task.state === "stalled" ? "warn" : "err",
                sub: join(
                    task.id,
                    laneText,
                    task.state === "stalled" ? "no output · process alive" : task.lastfailurekind || "failed"
                ),
                tag: judge ? "lead judging" : undefined,
                actions: judge ? [] : ["retry", "skip"],
            };
        case "blocked-merge":
        case "verify-failed":
            return {
                ...base,
                tone: "err",
                sub: join(task.id, laneText, task.state === "verify-failed" ? "Verify failed" : "merge conflict"),
                tag: judge ? "lead fixing" : "needs you",
                needsYou: !judge,
                // fixed in the project tree first; Continue then lands it or re-runs Verify
                actions: judge ? [] : ["resolve"],
            };
        case "verifying":
            return { ...base, sub: join(task.id, laneText, taskStateLabel(task, now)) };
        case "pending":
        case "ready": {
            // not running, even when a tab from an earlier attempt (a send-back) is still open on it
            const waits = unmetDeps(run.dag, task) ?? [];
            const slot = run.digest?.tasks?.find((t) => t.taskid === task.id)?.waitreason === "parallelism";
            return {
                ...base,
                kind: "wait",
                tone: "wait",
                waitOn: waits.length > 0 ? "deps" : slot ? "slot" : undefined,
                tag: waitTag(waits, slot),
                sub: join(
                    task.id,
                    waits.length > 0 ? `waits on ${waits.join(", ")}` : slot ? "waiting for a slot" : "queued"
                ),
            };
        }
    }
    if (worker == null) {
        return { ...base, sub: join(task.id, laneText, "running") };
    }
    const ask = workerAsk(run.digest, task.id);
    if (ask?.owner === "lead") {
        const left = ask.deadline ? formatLeft(ask.deadline - now) : "";
        return {
            ...base,
            toLead: true,
            sub: join(task.id, "asked the lead"),
            tag: left || undefined,
            actions: ["takeover"],
        };
    }
    if (workerNeedsYou(run, task.id, worker) && worker.ask != null) {
        return { ...base, tone: "ask", tag: "asking", inline: "ask", needsYou: true, sub: join(task.id, "asks you") };
    }
    return { ...base, sub: join(task.id, laneText, worker.activity), actions: ["tell"] };
}

/** Pure: what a waiting row waits for, short enough for the row's end. */
export function waitTag(deps: string[], slot: boolean): string {
    if (deps.length > 1) {
        return `after ${deps.length} tasks`;
    }
    if (deps.length === 1) {
        return `after ${deps[0]}`;
    }
    return slot ? "for a slot" : "queued";
}

/** Pure: how long a finished lane has waited to land. A gate with no clock (its done event was pruned), or one
 *  stamped ahead of this clock, shows no age rather than one from the epoch or a negative one; nor does one under a
 *  second old, which formatElapsed would floor to "0s". */
export function mergeWaitTag(mergeGateTs: number | undefined, now: number): string {
    const ms = mergeGateTs ? now - mergeGateTs : 0;
    return ms >= 1000 ? `merge waiting ${formatElapsed(ms)}` : "merge waiting";
}

/** Pure: how many live rows a cancel would stop. The merge gate is the one live row toned wait; its worker has
 *  finished and the engine lands it. */
export function runningCount(rows: Pick<TaskRowVM, "tone">[]): number {
    return rows.filter((r) => r.tone !== "wait").length;
}

/** Pure: the diff stat a task row draws at its end, the worker's own entry in the per-agent diff stats
 *  (diffStatsByIdAtom). Only a `live` row has one, and only while it has a worker in the roster: a done row's
 *  worker has finished and its changes are sealed as evidence, and a waiting row has not started (a tab left from
 *  an earlier attempt is not what the row does). A lane waiting to merge is still a live row, so its row shows the
 *  stat while its worker's tab is open. The same `+a −d` the lead's chip carries, for that worker's tab. */
export function rowDiffStat(
    row: Pick<TaskRowVM, "kind" | "worker">,
    diffs: Readonly<Record<string, DiffStats>>
): DiffStats | undefined {
    return row.kind === "live" && row.worker != null ? diffs[row.worker.id] : undefined;
}

/** Pure: whose turn a run's oldest wait is, as the card's chip. `waits` are the run's waits (attention items with its
 *  runid that pass isRunWait) and `owners` is runWaitAtomsFor(model).owners. The oldest wait decides the chip and the
 *  rest are counted in `more`. Its word is the strip's own for the kind (kindLabel), the item's action for a kind the
 *  strip has no label for.
 *  - yours: "<word> · your turn", warning;
 *  - held by the origin: "<word> · <origin> has it", muted, with when it comes to you in the title: when the origin ends
 *    its turn, or in N minutes (rounded up, at least 1: the clock is coarse) if it only watches background work;
 *  - no owner (the roster is not read yet): no chip. */
export function runTurnChip(
    waits: readonly AttentionItem[],
    owners: ReadonlyMap<string, WaitOwner>,
    now: number
): RunTurnChip | null {
    // oldest first; a wait with no age sorts after those that have one, and equal ages keep the list's order
    const oldest = [...waits].sort((a, b) => Math.sign(ageKey(a) - ageKey(b) || 0))[0];
    const owner = oldest == null ? undefined : owners.get(oldest.key);
    if (oldest == null || owner == null) {
        return null;
    }
    const word = kindLabel(oldest.kind, oldest.action);
    const more = waits.length - 1;
    if (owner.kind === "you") {
        return { text: `${word} · your turn`, tone: "warning", title: "Waiting on you", more, yours: true };
    }
    const name = owner.name || "the origin";
    const title =
        owner.untilMs == null
            ? `Comes to you when ${name} ends its turn`
            : `Comes to you in ${Math.max(1, Math.ceil((owner.untilMs - now) / 60_000))} min if ${name} doesn't act`;
    return { text: `${word} · ${name} has it`, tone: "muted", title, more, yours: false };
}

function ageKey(item: AttentionItem): number {
    return item.waitingsince > 0 ? item.waitingsince : Number.POSITIVE_INFINITY;
}

/** Pure: a run's lead card. Rows keep plan order; live rows list first, then what waits, then what is done. */
export function buildLeadCard(input: LeadCardInput): LeadCardVM {
    const { run, lead } = input;
    const dag = run.dag;
    const all = (dag?.tasks ?? []).map((t) => taskRow(input, t));
    const askCount = all.filter((r) => r.needsYou).length;
    const waits = input.waits ?? [];
    const owners = input.waitOwners;
    const turn = owners ? (runTurnChip(waits, owners, input.now) ?? undefined) : undefined;
    // any wait of the run that is yours lights the card, not only the oldest the chip names
    const waitsOnYou = owners != null && waits.some((w) => owners.get(w.key)?.kind === "you");
    const workers = dag?.workerroute;
    const workerModel = modelLabel(workers?.model) || workers?.runtime || "default";
    const leadModel = lead ? `lead ${lead.model || lead.agent || ""}`.trim() : "no lead";
    const strip = taskStrip(dag, run.digest, runStage(run).paused);
    return {
        rows: all.filter((r) => r.kind === "live"),
        waiting: all.filter((r) => r.kind === "wait"),
        done: all.filter((r) => r.kind === "done"),
        askCount,
        needsYou: askCount > 0 || lead?.state === "asking" || waitsOnYou,
        turn,
        // no dag on a finished run means its lead did the goal itself, not that a plan is still coming
        planning: dag == null && !runFinished(run),
        finished: runFinished(run),
        complete: runComplete(run),
        bar: strip ? { strip, label: taskStripLabel(dag, run.digest) } : undefined,
        progress: runProgress(dag),
        elapsed: runElapsed(run, input.now),
        activity: leadActivity(run, lead, input.leadDown),
        cost: runCost(run.digest?.report?.workerms, input.tokens),
        settings: [
            `${leadModel} · workers ${workerModel}`,
            dag ? `${dag.parallelism} at a time` : "",
            run.landPath ? `lands on wave/${run.runId.slice(0, 8)}` : "",
        ]
            .filter(Boolean)
            .join(" · "),
        settingsTitle: run.landPath ? `lands on wave/${run.runId}` : undefined,
    };
}

export type LeadMarkTone = "success" | "working" | "warning" | "muted";

export const LEAD_MARK_CLASS: Record<LeadMarkTone, string> = {
    success: "text-success",
    working: "text-working",
    warning: "text-warning",
    muted: "text-muted",
};

/** Pure: a run's Workflow mark, on its lead card and its agent tree row: green and still only when the run is complete. The
 *  pulse is the lead's own work; a lead that is down or standing by while the engine works leaves the mark green
 *  and still, so the run does not read as stopped. A paused run's is muted and still: its dag keeps its tasks marked
 *  running (the run resumes them where they were), but nothing is moving. */
export function leadMark(run: RunInfo, lead: AgentVM | undefined): { tone: LeadMarkTone; pulse: boolean } {
    if (runComplete(run)) {
        return { tone: "success", pulse: false };
    }
    if (runStage(run).paused) {
        return { tone: "muted", pulse: false };
    }
    if (lead == null || leadStandingBy(lead, run)) {
        return { tone: runEngineBusy(run) ? "working" : "muted", pulse: false };
    }
    if (lead.state === "working") {
        return { tone: "working", pulse: true };
    }
    if (lead.state === "asking") {
        return { tone: "warning", pulse: true };
    }
    return { tone: "muted", pulse: false };
}

/** Pure: the flow bar under the lead card's header, a working agent card's sweep. It follows the run, not only
 *  the lead: the lead mostly stands by while the engine works, and the run is no less active for it. */
export function runFlowing(run: RunInfo, lead: AgentVM | undefined): boolean {
    if (runFinished(run) || runStage(run).paused) {
        return false;
    }
    return runEngineBusy(run) || (lead?.state === "working" && !leadStandingBy(lead, run));
}

/** Pure: the lead's line on its card. A lead at its prompt while the engine runs stands by; its own activity
 *  would read as the last thing it did. */
export function leadActivity(run: RunInfo, lead: AgentVM | undefined, leadDown: boolean): string {
    if (runFinished(run)) {
        return finishedRunLabel(run);
    }
    // its agents are suspended, so neither the engine's lanes nor a lead that is down are what to say
    const stage = runStage(run);
    if (stage.paused) {
        return stage.label;
    }
    if (leadDown) {
        return "lead down · its events come to you";
    }
    if (lead == null) {
        return "engine running · a lead starts at the first judgment event";
    }
    if (leadStandingBy(lead, run)) {
        const running =
            run.digest?.counts?.running ?? (run.dag?.tasks ?? []).filter((t) => t.state === "running").length;
        return running > 0 ? `standing by · engine running ${running} lane${running === 1 ? "" : "s"}` : "standing by";
    }
    return lead.activity || lead.state;
}

/** Pure: how long a run has gone, from its dag's creation; a finished run's from the digest, which knows when it ended. */
export function runElapsed(run: RunInfo, now: number): string {
    const ms = runFinished(run) ? run.digest?.durations?.elapsedms : run.dag?.createdts ? now - run.dag.createdts : 0;
    return ms ? formatElapsed(ms) : "";
}

/** Pure: what a run has cost so far, leaving out what is not known. */
export function runCost(workerMs: number | undefined, tokens: number | undefined): string {
    return [workerMs ? `${formatElapsed(workerMs)} worker` : "", tokens ? `${formatTokens(tokens)} tokens` : ""]
        .filter(Boolean)
        .join(" · ");
}

/** Pure: an engine run's dials (worker parallelism) can change until it finishes. */
export function runAdjustable(run: Pick<RunInfo, "dag" | "status">): boolean {
    return run.dag != null && !runFinished(run);
}

/** Pure: the run's dag waits on its lead: a resubmit after a plan review that did not pass, or a fix plan or the
 *  report after a failed final stage. A paused or finished run waits on nothing. */
export function dagWaitsOnLead(run: Pick<RunInfo, "dag" | "status" | "land" | "pausedBy">): boolean {
    const dag = run.dag;
    if (dag == null || runFinished(run) || run.pausedBy || dag.pausedts) {
        return false;
    }
    return dag.planreview?.state === "failed" || dag.final?.state === "failed";
}

/** Pure: the lead cannot take wakes. The newest wake failure stands until a lead is launched after it. A run whose dag
 *  waits on its lead is down too when the lead's process is not live (leadLive), even with no failure row: the engine
 *  writes one only when it notices, and run ca080f5c sat 3h50m with no lead and no Relaunch lead to press. */
export function isLeadDown(
    events: RunEvent[],
    run?: Pick<RunInfo, "dag" | "status" | "land" | "pausedBy">,
    leadLive = true
): boolean {
    const failed = events.filter((e) => e.kind === "lead-wake-failed").sort((a, b) => b.ts - a.ts)[0];
    if (failed != null && relaunchLeadAction(failed, events, false) != null) {
        return true;
    }
    return run != null && !leadLive && dagWaitsOnLead(run);
}

export interface ReviewFinding {
    round: number;
    note: string;
}

/** Pure: one task's review findings for its current attempt, oldest round first. A retry resets the round
 *  count without an event of its own, so the attempt is the newest run of strictly decreasing rounds. A reviewer
 *  that fails to finish (final, not counted) reports the round before its own, so it can repeat the round below. */
export function reviewFindings(events: RunEvent[], taskId: string): ReviewFinding[] {
    const mine = events
        .filter((e) => e.kind === "task-review-failed")
        .map((e) => ({ ts: e.ts, d: detailOf<{ taskid?: string; note?: string; round?: number; final?: boolean }>(e) }))
        .filter((x) => x.d?.taskid === taskId)
        .sort((a, b) => b.ts - a.ts);
    const out: ReviewFinding[] = [];
    for (const [i, { d }] of mine.entries()) {
        const round = d!.round ?? 0;
        const newer = out[out.length - 1];
        if (newer != null && round >= newer.round) {
            break;
        }
        // the newest event names the round it failed in, unless it is a reviewer failure repeating the last count
        const reused = i === 0 && d!.final && mine[1]?.d?.round === round;
        out.push({ round: Math.max(1, reused ? round + 1 : round), note: d!.note ?? "" });
    }
    return out.reverse();
}
