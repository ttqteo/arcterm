// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure view-model logic for the Agent surface's left tree. No React, no Wave runtime imports.
// Produces group headers, agent rows, each orchestrator run's workers nested under its lead, a brainstorm's
// builder-check reviewer and judge nested under the brainstorming agent, each quick run nested under the agent
// that started it, and the orchestrator runs a conductor (or a worker of it) started nested under the conductor's row;
// subagent
// children are read from per-block atoms in the component (they're ephemeral and keyed by block ORef), so
// they stay out of this pure helper.

import { displayAgeMs, formatAgeShort, projectOf, type AgentVM } from "./agentsviewmodel";
import type { BuilderCheckRecord } from "./brainstormmodel";
import { isAgentSeat, type SeatableAgent } from "./councilmodel";
import { seatableAgents } from "./councilsetupmodel";
import { matchLauncherTask, serverName, type DevServerRow } from "./devserversmodel";
import { finalRowFocusId, finalStageView, type FinalStageView } from "./finalstage";
import {
    backgroundTaskKind,
    backgroundTaskSubline,
    isWaitShell,
    monitorExpiresAt,
    monitorTimeLeft,
    type BackgroundTaskKind,
} from "./monitortasks";
import { canPair, pairOf, sleepingRestingJudges, type StartingJudge } from "./pairmodel";
import {
    BRAINSTORM_JUDGE_ROLE,
    BUILDER_CHECK_ROLE,
    endedPlanReviewers,
    endedReviewerVM,
    endedWorkerId,
    holdsTask,
    isCurrentLead,
    isEndedWorkerId,
    mergeGateLine,
    NO_LINEAGE,
    PLAN_REVIEWER_ROLE,
    planReviewerOf,
    roleRunId,
    runSessionsOf,
    workerAsk,
    type Lineage,
    type RunInfo,
} from "./runlineage";
import { runComplete } from "./runmodel";
import { runningBackgroundTasks, type BackgroundTask } from "./transcriptprojection";

export const UNGROUPED_PROJECT = "ungrouped";

/** Where an agent row's list item lives, for the No grouping list's second line: its project, and the board when the agent is a
 *  bubble of one the list does not show as a row (flatlist.ts sets it; the tree builders never do). `home`: the project is
 *  No folder, which the row draws a step fainter than a project. */
export type RowWhere = { project: string; home?: true; board?: { project: string; boardId: string; name: string } };

export type AgentTreeRow =
    | { kind: "group"; project: string; count: number; attn: number; running: number }
    // a plain agent. `nested`: it waits on a plain agent of its folder above it, and sits under it; `waitsFor`:
    // the name of the agent it waits on where it cannot nest (another folder, a lead, one that nests itself); `checks`:
    // the builder check and judge sessions it started, which its row folds (their `check` rows follow it while `open`);
    // `depth`: how many levels in a nested row sits (rowDepth), for a quick run's agent under the agent that started it and
    // a waiter further down a chain of waits (left out at one level); `pair`: it works
    // in an active pair (pkg/agentpair), whose judges have no row of their own: its row draws the ⚖ line for them;
    // `bubbleOf`: the board it is a bubble of (agentsidebarmodel.ts markBubbles), drawn ` › <board>` beside its name;
    // `where`: flatlist.ts's, the No grouping list's line naming the project and that board; `conductor`: a conductor's
    // fold of the orchestrator runs nested under its row (ConductorFold), left out on any other agent; `brainstormRun`: the
    // run its brainstorm's Approve started, whose rows follow its row, so its brainstorm line need not say where it stands
    | {
          kind: "parent";
          agent: AgentVM;
          project: string;
          nested?: boolean;
          depth?: number;
          waitsFor?: string;
          checks?: ChecksFold;
          conductor?: ConductorFold;
          brainstormRun?: string;
          pair?: TreePair;
          bubbleOf?: { project: string; boardId: string; name: string };
          where?: RowWhere;
      }
    // a builder check's reviewer or a judge under the brainstorming agent that started it; `stageRole` is which, and
    // `state` is that agent's record of it; `depth`: how many levels in (1 when left out)
    | {
          kind: "check";
          agent: AgentVM;
          project: string;
          stageRole: string;
          state: BuilderCheckRecord["state"];
          depth?: number;
      }
    // an orchestrator lead; `live` counts its workers that are not done. Every row of a run (this one, `run`, `worker`,
    // `stage`, `final`, `done` and `queued`) may carry `depth`: the row's own level, set only while the run nests under
    // a conductor's row (ConductorFold) and left out at the top level, where the row's fixed level holds
    | {
          kind: "lead";
          agent: AgentVM;
          project: string;
          run: RunInfo;
          open: boolean;
          live: number;
          where?: RowWhere;
          depth?: number;
      }
    // a run whose workers are in the roster but whose lead is not: a plan-path run before its first lead
    | { kind: "run"; project: string; run: RunInfo; open: boolean; live: number; depth?: number }
    // a task's worker; a done task whose session is gone has no agent. `extras` counts the task's other tabs (its
    // reviewer, an earlier attempt), listed as `nested` rows beneath it while `extrasOpen`. `gate` is a done lane
    // tip's merge gate line (mergeGateLine) while it waits to merge
    | {
          kind: "worker";
          agent?: AgentVM;
          project: string;
          run: RunInfo;
          task: TaskNode;
          gate?: string;
          nested?: boolean;
          extras?: number;
          extrasOpen?: boolean;
          depth?: number;
      }
    // a session the engine started to judge the whole run: its plan reviewer, its final verifier. `outcome` is its
    // verdict once it has one; `lens` is a current-round plan reviewer's
    | {
          kind: "stage";
          agent: AgentVM;
          project: string;
          run: RunInfo;
          stageRole: string;
          outcome?: StageOutcome;
          lens?: string;
          depth?: number;
      }
    // the run's final stage, one per run: `agent` is the current round's verifier session while it is in the roster
    | { kind: "final"; project: string; run: RunInfo; agent?: AgentVM; depth?: number }
    // the fold of what finished: `count` done tasks and `stages` stages with a verdict, the passed final stage included
    | {
          kind: "done";
          project: string;
          run: RunInfo;
          count: number;
          stages: number;
          failed: number;
          open: boolean;
          depth?: number;
      }
    | { kind: "queued"; project: string; run: RunInfo; count: number; open: boolean; depth?: number };

/** Pure: how many tree levels in an agent's row sits: a row that says so (`depth`: a nested run, a waiter down a chain),
 *  else a nested row is one level in, the rest are at the top. */
export function rowDepth(row: { nested?: boolean; depth?: number }): number {
    return row.depth ?? (row.nested ? 1 : 0);
}

// TreeFolds is what the human folded: runs whose workers are hidden, runs whose done or queued tasks are listed,
// and tasks (by taskFoldKey) whose other tabs are listed. A done fold is keyed to how many tasks were done when it
// opened, so the next landing closes it: left open, every landing would push the run's live workers further down.
// `checksOpen` is a brainstorming agent's fold of its check and judge rows, by its id, keyed to the checks it held
// (checksKey): a new check starting lapses it.
export interface TreeFolds {
    collapsed: ReadonlySet<string>;
    doneOpen: ReadonlyMap<string, number>;
    queuedOpen: ReadonlySet<string>;
    extrasOpen: ReadonlySet<string>;
    checksOpen?: ReadonlyMap<string, { open: boolean; key: string }>;
    // an agent's fold of its running background-task rows, by its id (tasksShown)
    tasksOpen?: ReadonlyMap<string, boolean>;
}

// A working agent's pair as its row carries it: the pair's id and the judges of it that are in the roster, which have no
// rows of their own while the row draws the line. A pair still being made (a judge arcterm launches for an agent in no
// pair) has pairId "", and the line says the judge is starting.
export interface TreePair {
    pairId: string;
    judges: AgentVM[];
}

// What the tree reads of the pairs: the active ones (not ended), whose working agent's row carries the ⚖ line, the
// resting judges (a judge arcterm launched whose newest pair has ended), which leave the tree while they sleep, and the
// judges arcterm is launching (`starting`), which have no row from the click on
export interface TreePairs {
    list: readonly PairInfo[];
    resting: readonly PairResting[];
    starting?: readonly StartingJudge[];
}

const NO_PAIRS: TreePairs = { list: [], resting: [] };

// What a brainstorming agent's row knows of the check and judge sessions under it: their states in row order, whether
// their rows show, and `key`, the set they are, which a fold the person makes is kept against.
export interface ChecksFold {
    states: BuilderCheckRecord["state"][];
    open: boolean;
    key: string;
}

// A conductor's fold of the orchestrator runs nested under its row (the agent bound to an initiative, whose runs and
// its workers' runs carry RunInfo.conductorEffort). Its runs chip toggles `open`.
export interface ConductorFold {
    // the runs nested under it, folded or not
    runs: number;
    // !folds.collapsed.has(<conductor tab id>)
    open: boolean;
    // what waits on you inside those runs: their workers that need you and their leads asking
    attn: number;
    // a run under it is not complete (runmodel.ts runComplete)
    live: boolean;
}

/** Pure: the identity of a set of check and judge sessions, which a fold of them is kept against. */
export function checksKey(runIds: readonly string[]): string {
    return runIds.join(",");
}

/** Pure: whether a brainstorming agent's check and judge rows show. One that is still reading, asks you, or holds the
 *  focus shows them whatever was folded; otherwise the person's fold of this same set, else folded once every one has
 *  its word, so a finished brainstorm leaves one row. */
export function checksShown(
    nested: readonly { agent: AgentVM; state: BuilderCheckRecord["state"] }[],
    fold: { open: boolean; key: string } | undefined,
    focusId: string | undefined
): boolean {
    if (nested.some((n) => n.agent.state === "asking" || n.agent.id === focusId)) {
        return true;
    }
    const live = nested.some((n) => n.state === "reading");
    if (fold != null && fold.key === checksKey(nested.map((n) => n.agent.runId ?? n.agent.id))) {
        return fold.open;
    }
    return live;
}

/** Pure: whether a brainstorm's check and judge sessions are behind it, so its row drops them, chip and rows: a run the
 *  agent started (`originId`) was made after the last of their records, the brainstorm approved and running. One that
 *  asks you or holds the focus still shows (checksShown), and a check started after that run is a new one. */
export function checksSuperseded(
    owner: Pick<AgentVM, "id" | "builderCheck" | "brainstormJudge">,
    nested: readonly { agent: AgentVM }[],
    runs: Record<string, Pick<RunInfo, "originId" | "createdTs">>,
    focusId: string | undefined
): boolean {
    if (nested.some((n) => n.agent.state === "asking" || n.agent.id === focusId)) {
        return false;
    }
    const last = Math.max(
        ...[owner.builderCheck, owner.brainstormJudge].map((r) => (r?.runId ? r.ts : Number.NEGATIVE_INFINITY))
    );
    return Object.values(runs).some((r) => r.originId === owner.id && r.createdTs != null && r.createdTs > last);
}

const NO_FOLDS: TreeFolds = { collapsed: new Set(), doneOpen: new Map(), queuedOpen: new Set(), extrasOpen: new Set() };

export function taskFoldKey(runId: string, taskId: string): string {
    return `${runId}:${taskId}`;
}

// splitTaskTabs picks the tab a task's row stands for, its worker, and leaves the rest to nest beneath it. With no
// worker tab left, a done task's row is its ended worker's transcript, so every tab nests; otherwise the first stands in.
function splitTaskTabs(task: TaskNode, agents: AgentVM[]): { primary?: AgentVM; extras: AgentVM[] } {
    const i = agents.findIndex((a) => a.runId != null && a.runId === task.runid);
    if (i >= 0) {
        return { primary: agents[i], extras: agents.filter((_, j) => j !== i) };
    }
    if (task.state === "done") {
        return { primary: undefined, extras: agents };
    }
    const [primary, ...extras] = agents;
    return { primary, extras };
}

type TopItem =
    | { kind: "parent"; agent: AgentVM; project: string }
    | { kind: "lead"; agent: AgentVM; project: string; run: RunInfo }
    | { kind: "run"; project: string; run: RunInfo };

// A worker waits on the human only when the human holds its question; one asking its lead does not. With
// no digest yet, asking is the only signal there is.
export function workerNeedsYou(run: RunInfo, taskId: string, agent: AgentVM | undefined): boolean {
    if (run.digest == null) {
        return agent?.state === "asking";
    }
    return workerAsk(run.digest, taskId)?.owner === "you";
}

const ERROR_STATES = new Set(["failed", "verify-failed", "blocked-merge", "review-failed"]);

/** Pure: the tone a task's worker row draws its dot and second line in: a failure is an error, a stall a warning. */
export function workerRowTone(task: TaskNode): "error" | "warning" | undefined {
    if (ERROR_STATES.has(task.state)) {
        return "error";
    }
    return task.state === "stalled" ? "warning" : undefined;
}

const QUEUED = new Set(["pending", "ready"]);
// settled without landing: nothing more happens to it, so with no tab left it has no row
const DROPPED = new Set(["skipped", "cancelled"]);

export type StageAgent = { agent: AgentVM; stageRole: string };

// amended: the lead answered a light review's findings by amending the plan, which the human never decided; every
// reviewer of that round reads as that, ahead of its own verdict
export type StageOutcome = "passed" | "accepted" | "failed" | "unverified" | "amended";

// the words a stage row's second line gives an outcome whose name is not them
const STAGE_OUTCOME_TEXT: Partial<Record<StageOutcome, string>> = { amended: "amended by the lead" };

/** Pure: the words a stage row's second line gives its outcome. */
export function stageOutcomeText(outcome: StageOutcome | undefined): string | undefined {
    return outcome == null ? undefined : (STAGE_OUTCOME_TEXT[outcome] ?? outcome);
}

const FINAL_OUTCOMES: Record<string, StageOutcome> = { passed: "passed", unverified: "unverified", failed: "failed" };
const END_REVIEWER_ROLE = "end-reviewer";
// FinalEndReview.state: lost twice reads as failed, and one a human stopped as unverified
const END_REVIEW_OUTCOMES: Record<string, StageOutcome> = {
    passed: "passed",
    failed: "failed",
    lost: "failed",
    stopped: "unverified",
};

// a land resolver gives no verdict: its land says how it went. Only the resolving land names it (`resolver` is
// cleared when the land moves on), so a finished one is read from where the land went: held for a human is failed,
// anywhere else (back in line, landing, landed) is passed. A run has one resolver, so a resolving land naming another
// session means this one was replaced.
function landResolverOutcome(land: RunLand | undefined, agentRunId: string | undefined): StageOutcome | undefined {
    if (land == null || agentRunId == null) {
        return undefined;
    }
    if (land.state === "resolving") {
        return land.resolver === agentRunId ? undefined : "failed";
    }
    return land.state === "held" && land.resolvertried ? "failed" : "passed";
}

/** Pure: a stage session's verdict, or undefined while it is still judging. A plan reviewer reads its own verdict
 *  from the round's reviewers, unless the lead amended the plan after its light review: that outranks it. A final
 *  verifier reads its stage's verdict, an end reviewer its stage's end review. The dag keeps only the current round,
 *  so a session from an earlier round reads as failed: a stage gets another round only after one fails. A session
 *  the engine replaced within a round is stopped with its tab, so it has no row to misread. */
export function stageOutcome(
    run: RunInfo,
    stageRole: string,
    agentRunId: string | undefined
): StageOutcome | undefined {
    if (stageRole === "land-resolver") {
        return landResolverOutcome(run.land, agentRunId);
    }
    const cur = stageRole === "plan-reviewer" ? run.dag?.planreview : run.dag?.final;
    if (cur == null || agentRunId == null) {
        return undefined;
    }
    if (stageRole === "plan-reviewer") {
        const review = run.dag.planreview;
        const reviewer = planReviewerOf(review, agentRunId);
        if (reviewer != null) {
            return review.state === "accepted" && review.amended ? "amended" : reviewer.verdict;
        }
    } else if (stageRole === END_REVIEWER_ROLE) {
        const er = run.dag.final.endreview;
        if (er?.runid === agentRunId) {
            // a pass that could not verify everything, as its step reads
            return er.state === "passed" && er.unverified ? "unverified" : END_REVIEW_OUTCOMES[er.state];
        }
    } else if (run.dag.final.verifierrunid === agentRunId) {
        return FINAL_OUTCOMES[run.dag.final.state];
    }
    return cur.round > 1 ? "failed" : undefined;
}

// stageSubline is a stage row's second line: its verdict and age. the row's title already names the role. `verdict` is
// a stage outcome, or a builder check's or judge's own word for its state (reading, answered)
export function stageSubline(verdict: string | undefined, age: string | undefined): string {
    return [verdict, age].filter(Boolean).join(" · ");
}

// stageRowAge is a stage row's age. An ended reviewer's row has none: the tree has only the dag's record of it,
// which says when it started, not when it ended, so any age would be wrong.
export function stageRowAge(agent: AgentVM, now: number): string | undefined {
    return isEndedWorkerId(agent.id) ? undefined : formatAgeShort(displayAgeMs(agent, now));
}

// history order: a plan review came before any task, a final verification after every one, and within a stage an
// earlier round (failed) before the current one
const stageRank = (s: StageAgent & { outcome?: StageOutcome }) =>
    (s.stageRole === "plan-reviewer" ? 0 : 2) + (s.outcome === "failed" ? 0 : 1);

type JudgedStage = StageAgent & { outcome?: StageOutcome; lens?: string };

// what a run holds while it is under way, as its tree rows and its running count both read it
interface RunState {
    live: TaskNode[];
    done: TaskNode[];
    queued: TaskNode[];
    final: FinalStageView;
    // the current round's verifier session, while the final stage has a row and that session is in the roster
    verifier?: AgentVM;
    finalRunning: boolean;
    finalPassed: boolean;
    judged: JudgedStage[];
    judging: JudgedStage[];
    finished: JudgedStage[];
}

function runState(run: RunInfo, workers: Map<string, AgentVM[]>, stages: StageAgent[]): RunState {
    const tasks = run.dag?.tasks ?? [];
    // a task past its worker is still under way: verifying its merge, or failed and waiting on a judgment. Cleanup
    // reaps its worker's tab with the tree, so it keeps its row with no agent
    // a done lane tip at the merge gate has not landed: it stays a live row until it merges
    const atGate = (t: TaskNode) => t.state === "done" && mergeGateLine(run, t.id) != null;
    const live = tasks.filter(
        (t) =>
            atGate(t) || (t.state !== "done" && (workers.has(t.id) || !(QUEUED.has(t.state) || DROPPED.has(t.state))))
    );
    const done = tasks.filter((t) => t.state === "done" && !atGate(t));
    // tasks not dispatched yet have no session to open, so they fold away until asked for
    const queued = tasks.filter((t) => QUEUED.has(t.state) && !workers.has(t.id));
    // the stage's row is its current verifier's session while that is in the roster, so the session gets no
    // stage row of its own; a tab an earlier round's verifier left stays a failed stage row
    const final = finalStageView(run.dag, [], 0);
    const verifierRunId = run.dag?.final?.verifierrunid;
    const verifier = final.visible
        ? stages.find((s) => verifierRunId != null && s.agent.runId === verifierRunId)?.agent
        : undefined;
    // a plan reviewer with a verdict has no tab once the engine stops it, so the dag gives its row
    const tabbed = new Set(stages.map((s) => s.agent.runId));
    const endedReviewers: StageAgent[] = endedPlanReviewers(run)
        .filter((r) => !tabbed.has(r.runid))
        .map((r) => ({ agent: endedReviewerVM(run.runId, r), stageRole: PLAN_REVIEWER_ROLE }));
    const judged = [...stages.filter((s) => s.agent !== verifier), ...endedReviewers]
        .map((s) => ({
            ...s,
            outcome: stageOutcome(run, s.stageRole, s.agent.runId),
            lens:
                s.stageRole === "plan-reviewer" ? planReviewerOf(run.dag?.planreview, s.agent.runId)?.lens : undefined,
        }))
        .sort((a, b) => stageRank(a) - stageRank(b));
    return {
        live,
        done,
        queued,
        final,
        verifier,
        finalRunning: final.visible && final.tone === "run",
        finalPassed: final.visible && final.tone === "pass",
        judged,
        judging: judged.filter((s) => s.outcome == null),
        finished: judged.filter((s) => s.outcome != null),
    };
}

// the agents of a run the tree counts as running: the first tab of each live task, each stage still judging and the
// final stage's verifier while it runs, each only while it works. A tab on a done task, a task's other tabs and a stage
// that has its verdict are not counted, whatever they do
function runningOf(s: RunState, workers: Map<string, AgentVM[]>): AgentVM[] {
    const counted = [
        ...s.live.map((t) => workers.get(t.id)?.[0]),
        ...s.judging.map((j) => j.agent),
        ...(s.finalRunning ? [s.verifier] : []),
    ];
    return counted.filter((a): a is AgentVM => a?.state === "working");
}

/** Pure: the agents of one run that the Agent tree's folder badge counts as running (its lead aside, which the
 *  group counts itself). `workers` holds the run's task tabs by task id, the current attempt's first, and `stages`
 *  its judging sessions: both as `groupRunAgents` builds them. */
export function runningAgents(run: RunInfo, workers: Map<string, AgentVM[]>, stages: StageAgent[]): AgentVM[] {
    return runningOf(runState(run, workers, stages), workers);
}

// `depth` is the head row's level, set while the run nests under a conductor's row: the head sits at it, its worker,
// stage, final, done and queued rows one level further and a task's extra tab one further still. With none every row
// leaves `depth` out and keeps the fixed level it draws at the top.
function runRows(
    item: Extract<TopItem, { kind: "lead" | "run" }>,
    workers: Map<string, AgentVM[]>,
    stages: StageAgent[],
    folds: TreeFolds,
    focusId: string | undefined,
    depth?: number
): { rows: AgentTreeRow[]; members: number; attn: number; running: number } {
    const { run, project } = item;
    const state = runState(run, workers, stages);
    const { live, done, queued, final, verifier, finalRunning, finalPassed, judging, finished } = state;
    const open = !folds.collapsed.has(run.runId);
    // the `depth` of a row `more` levels under the head, or nothing at the top level
    const at = (more: number): { depth?: number } => (depth != null ? { depth: depth + more } : {});
    const finalRow: AgentTreeRow | undefined = final.visible
        ? { kind: "final", project, run, agent: verifier, ...at(1) }
        : undefined;
    const busy = live.length + judging.length + (finalRunning ? 1 : 0);
    const head: AgentTreeRow =
        item.kind === "lead"
            ? { kind: "lead", agent: item.agent, project, run, open, live: busy, ...at(0) }
            : { kind: "run", project, run, open, live: busy, ...at(0) };
    const rows: AgentTreeRow[] = [head];
    // a task's row is its worker's; its reviewer and any tab an earlier attempt left fold beneath it, opening on
    // their own when one of them asks
    const pushTask = (task: TaskNode) => {
        const { primary, extras } = splitTaskTabs(task, workers.get(task.id) ?? []);
        const extrasOpen =
            extras.length > 0 &&
            (folds.extrasOpen.has(taskFoldKey(run.runId, task.id)) || extras.some((a) => a.state === "asking"));
        const gate = mergeGateLine(run, task.id);
        rows.push({
            kind: "worker",
            agent: primary,
            project,
            run,
            task,
            gate,
            extras: extras.length,
            extrasOpen,
            ...at(1),
        });
        if (extrasOpen) {
            for (const agent of extras) {
                rows.push({ kind: "worker", agent, project, run, task, nested: true, ...at(2) });
            }
        }
    };
    const pushStage = ({ agent, stageRole, outcome, lens }: JudgedStage) =>
        rows.push({ kind: "stage", agent, project, run, stageRole, outcome, lens, ...at(1) });
    if (open) {
        // oldest first: what finished, what is running, what is still to come
        if (done.length > 0 || finished.length > 0 || finalPassed) {
            // the row being read keeps its fold open, or a landing or the stage passing would pull it out from
            // under the reader
            const doneOpen =
                folds.doneOpen.get(run.runId) === done.length ||
                done.some((t) => endedWorkerId(run.runId, t.id) === focusId) ||
                (finalPassed && finalRowFocusId(run, verifier ? [verifier] : []) === focusId);
            const stageCount = finished.length + (finalPassed ? 1 : 0);
            // a failed review no later round has replaced still stands, so the fold must not wear a check over it
            const failed = finished.filter(
                (s) =>
                    s.outcome === "failed" &&
                    s.stageRole === "plan-reviewer" &&
                    planReviewerOf(run.dag?.planreview, s.agent.runId) != null
            ).length;
            rows.push({
                kind: "done",
                project,
                run,
                count: done.length,
                stages: stageCount,
                failed,
                open: doneOpen,
                ...at(1),
            });
            if (doneOpen) {
                finished.filter((s) => s.stageRole === "plan-reviewer").forEach(pushStage);
                done.forEach(pushTask);
                finished.filter((s) => s.stageRole !== "plan-reviewer").forEach(pushStage);
                if (finalPassed) {
                    rows.push(finalRow);
                }
            }
        }
        live.forEach(pushTask);
        // a stage still judging is what the run is doing now, so it sits between what finished and what is to come
        judging.forEach(pushStage);
        // a failed or unverified final stage stays out of the fold: it is what the run is waiting on
        if (finalRow != null && !finalPassed) {
            rows.push(finalRow);
        }
        if (queued.length > 0) {
            const queuedOpen = folds.queuedOpen.has(run.runId);
            rows.push({ kind: "queued", project, run, count: queued.length, open: queuedOpen, ...at(1) });
            if (queuedOpen) {
                queued.forEach(pushTask);
            }
        }
    }
    const attn = live.filter((t) => workerNeedsYou(run, t.id, workers.get(t.id)?.[0])).length;
    const agents =
        live.filter((t) => workers.has(t.id)).length + judging.length + (finalRunning && verifier != null ? 1 : 0);
    return { rows, members: agents, attn, running: runningOf(state, workers).length };
}

export interface RunGroups {
    leads: Map<string, AgentVM>; // the agent leading each run, by run id
    workers: Map<string, Map<string, AgentVM[]>>; // each run's task tabs by task id, the task's current attempt first
    stages: Map<string, StageAgent[]>; // each run's judging sessions
}

/** Pure: whether `agent`, stamped as `run`'s lead, is a tab an earlier lead left: the run names another tab (`lead`)
 *  as its lead now and not this one. It gets no row of its own, unless it asks something. */
export function staleLead(run: RunInfo | undefined, lead: AgentVM | undefined, agent: AgentVM): boolean {
    return (
        run != null &&
        lead != null &&
        lead !== agent &&
        isCurrentLead(run, lead) &&
        !isCurrentLead(run, agent) &&
        agent.state !== "asking"
    );
}

/** Pure: the agents of a lineage's runs sorted into each run's lead, task tabs and stage sessions, in the order
 *  given. An agent whose run the lineage does not know is in none: it is a plain agent. */
export function groupRunAgents(agents: readonly AgentVM[], lineage: Lineage): RunGroups {
    const leads = new Map<string, AgentVM>();
    const workers = new Map<string, Map<string, AgentVM[]>>();
    const stages = new Map<string, StageAgent[]>();
    for (const a of agents) {
        const role = lineage.roles[a.id];
        if (role?.kind === "lead" && lineage.runs[role.runId]) {
            // a relaunched lead runs in a new tab while the old one lives on stamped with the run: the tab the run
            // names now leads it, whichever comes first in the roster (isCurrentLead)
            const held = leads.get(role.runId);
            if (
                held == null ||
                (!isCurrentLead(lineage.runs[role.runId], held) && isCurrentLead(lineage.runs[role.runId], a))
            ) {
                leads.set(role.runId, a);
            }
        } else if (role?.kind === "stage" && lineage.runs[role.leadRunId]) {
            stages.set(role.leadRunId, [
                ...(stages.get(role.leadRunId) ?? []),
                { agent: a, stageRole: role.stageRole },
            ]);
        } else if (role?.kind === "worker" && lineage.runs[role.leadRunId]) {
            let byTask = workers.get(role.leadRunId);
            if (!byTask) {
                byTask = new Map();
                workers.set(role.leadRunId, byTask);
            }
            byTask.set(role.taskId, [...(byTask.get(role.taskId) ?? []), a]);
        }
    }
    // the task's current run leads its agents, so a tab left from an earlier attempt never takes its row
    for (const [runId, byTask] of workers) {
        const run = lineage.runs[runId];
        for (const [taskId, list] of byTask) {
            list.sort((a, b) => Number(holdsTask(run, taskId, b)) - Number(holdsTask(run, taskId, a)));
        }
    }
    return { leads, workers, stages };
}

const NO_WAITS: ReadonlyMap<string, string> = new Map();
const NO_BRAINSTORM_RUNS: ReadonlyMap<string, string> = new Map();

/** Pure: roster + anchored order -> [group, ...rows] per project. Projects appear in the first-seen order
 *  of `order`; top-level rows within a group follow `order` (ids absent from `order` sort last). A run's
 *  workers follow its lead in plan order, and a run with no lead in the roster takes the place of its first
 *  worker. `count` is the group's visible agents, done workers aside; `attn` is how many wait on the human; `running`
 *  is how many are working now.
 *
 *  `waits` (waiter id -> the id it waits on, agentwaits.ts) nests a plain agent under the plain agent of its folder it
 *  waits on, after that agent's row, in order; a chain nests one level further per link (`depth` past the first), and a
 *  cycle, or a chain that runs into one, nests no one on it. A waiter that cannot nest keeps its place and names whom it
 *  waits on.
 *
 *  A brainstorming agent's builder check and judge sessions (its `builderCheck` and `brainstormJudge` records name their
 *  runs) are `check` rows right under its row while they show (checksShown), and count in its folder either way; with
 *  its tab gone they are plain rows.
 *
 *  An active pair whose working agent has a plain row of its own (no run, no brainstorm check) leaves that row as it is,
 *  with the pair on it (`pair`): the row draws the ⚖ line for its judges, which have no rows of their own and count in
 *  the working agent's folder. A pair whose working agent has no such row leaves its judges plain rows. A resting judge
 *  (`pairs.resting`) that sleeps has no row either, while its working agent is in the roster: it comes back as a plain
 *  row once anything wakes it, and stays one where its working agent is gone, so none is hidden and out of reach.
 *
 *  A quick run started from an agent's session (`lineage.origins`) nests under that agent's row, its run's agent one
 *  level in (`depth`), after the agent's check rows and before the agents waiting on it; a run its agent started nests
 *  one level further, with no limit. Both must have a plain row of their own (no run role, no brainstorm check, not a
 *  pair's judge or a hidden resting one); an origin gone from the roster, or a chain of origins that loops, leaves the
 *  run's agent a top-level row. A nested run sits in its origin's folder, whatever its own project, and counts there.
 *
 *  A conductor is an agent with `conductor` and `effortId` that has a plain row of its own and is the first such agent
 *  (in `order`) for its initiative. Its row carries `conductor` (ConductorFold), and the orchestrator runs that name its
 *  initiative as their `conductorEffort` (its own runs and its workers', stamped at creation) are not top-level items:
 *  their rows follow its check rows, before the agents it started and the ones waiting on it, one level deeper than its
 *  row wherever that row is drawn (under the agent that started it, under the one it waits on, or at the top): the
 *  runs not complete first, then the complete ones, each in `order`. Each run's head is at that depth (`depth`), its
 *  worker, stage, final, done and queued rows one further, a task's extra tab one further still. A nested run sits in
 *  its conductor's folder, whatever its own project, and counts there folded or not; folded (`conductor.open` false)
 *  it has no rows. A run whose conductor has no such row on the roster (a closed tab, a second tab for the same
 *  initiative) stays a top-level row, as does one with no `conductorEffort`.
 *
 *  An orchestrator run a brainstorm's Approve started (`brainstormRuns`, run id -> the agent whose brainstorm names it)
 *  nests under that agent's row the same way, with no fold: its rows follow the conductor's, one level deeper than the
 *  row, which carries `brainstormRun`. It sits in the agent's folder and counts there. A conductor's run stays under its
 *  conductor; a run whose agent has no plain row of its own stays a top-level row. */
export function buildAgentTree(
    agents: AgentVM[],
    order: string[],
    lineage: Lineage = NO_LINEAGE,
    folds: TreeFolds = NO_FOLDS,
    focusId?: string,
    waits: ReadonlyMap<string, string> = NO_WAITS,
    pairs: TreePairs = NO_PAIRS,
    brainstormRuns: ReadonlyMap<string, string> = NO_BRAINSTORM_RUNS
): AgentTreeRow[] {
    const rank = new Map(order.map((id, i) => [id, i] as const));
    const sorted = [...agents].sort(
        (a, b) => (rank.get(a.id) ?? Number.POSITIVE_INFINITY) - (rank.get(b.id) ?? Number.POSITIVE_INFINITY)
    );
    const { leads, workers, stages } = groupRunAgents(sorted, lineage);

    // A builder check's reviewer and a judge are runs of their own with no lead, so only the brainstorming agent's
    // record of one links it to that agent. It nests there while the agent has a plain row, and is a plain row once
    // that tab is gone. A session another agent's record names owns nothing, so a chain or a cycle of records nests no one.
    type Owned = { owner: AgentVM; stageRole: string; state: BuilderCheckRecord["state"] };
    const recordedRuns = new Set<string>();
    for (const a of sorted) {
        if (lineage.roles[a.id] == null) {
            for (const record of [a.builderCheck, a.brainstormJudge]) {
                if (record?.runId) {
                    recordedRuns.add(record.runId);
                }
            }
        }
    }
    const checkOwners = new Map<string, Owned>(); // by the record's run id
    for (const a of sorted) {
        if (lineage.roles[a.id] != null || (a.runId != null && recordedRuns.has(a.runId))) {
            continue;
        }
        for (const [stageRole, record] of [
            [BUILDER_CHECK_ROLE, a.builderCheck],
            [BRAINSTORM_JUDGE_ROLE, a.brainstormJudge],
        ] as const) {
            if (record?.runId && !checkOwners.has(record.runId)) {
                checkOwners.set(record.runId, { owner: a, stageRole, state: record.state });
            }
        }
    }
    // the pairs whose working agent's row carries the line: by the working agent's id, the pair and its judges in the roster
    // (each a plain agent, in no other pair, no check of a brainstorm's). An agent is in at most one pair, so the first
    // pair to claim one keeps it. The judges have no rows of their own, and a pair whose working agent has no plain row
    // claims none, so its judges keep theirs
    const byTab = new Map(sorted.map((a) => [a.id, a] as const));
    const plainAgent = (a: AgentVM | undefined): a is AgentVM =>
        a != null && lineage.roles[a.id] == null && !(a.runId != null && checkOwners.has(a.runId));
    const pairOfWorker = new Map<string, TreePair>();
    const pairedJudges = new Set<string>();
    for (const p of pairs.list) {
        const worker = byTab.get(p.worker.tab);
        if (p.state === "ended" || !plainAgent(worker) || pairOfWorker.has(worker.id) || pairedJudges.has(worker.id)) {
            continue;
        }
        const judges = (p.judges ?? []).flatMap((j) => {
            const a = byTab.get(j.tab);
            return plainAgent(a) && a.id !== worker.id && !pairedJudges.has(a.id) && !pairOfWorker.has(a.id) ? [a] : [];
        });
        judges.forEach((j) => pairedJudges.add(j.id));
        pairOfWorker.set(worker.id, { pairId: p.id, judges });
    }
    // a judge arcterm is launching for a working agent with a plain row: it has no row from the click on. It joins the
    // worker's pair when there is one (a + beside the Pair button), else the worker's row carries a pair still being made
    // (pairId ""), whose line says the judge is starting, and which the real pair takes over in place once it is made
    for (const s of pairs.starting ?? []) {
        const worker = byTab.get(s.worker);
        if (!plainAgent(worker) || pairedJudges.has(worker.id)) {
            continue;
        }
        const judge = byTab.get(s.judge ?? "");
        const joins =
            plainAgent(judge) && judge.id !== worker.id && !pairedJudges.has(judge.id) && !pairOfWorker.has(judge.id);
        if (joins) {
            pairedJudges.add(judge.id);
        }
        const pair = pairOfWorker.get(worker.id) ?? { pairId: "", judges: [] };
        pairOfWorker.set(worker.id, { ...pair, judges: joins ? [...pair.judges, judge] : pair.judges });
    }
    // a resting judge asleep, whose working agent is still in the roster (by its tab, or resumed in a new tab with the same
    // session): nothing of it shows or counts until it wakes
    const hidden = new Set<string>();
    for (const id of sleepingRestingJudges(pairs.resting, [...byTab.values()])) {
        if (plainAgent(byTab.get(id)) && !pairedJudges.has(id)) {
            hidden.add(id);
        }
    }
    // a quick run's agent nests under the agent whose session started it, while both have a row of their own; a chain
    // of origins that comes back to itself nests no one on it
    const ownRow = (a: AgentVM | undefined): a is AgentVM =>
        plainAgent(a) && !pairedJudges.has(a.id) && !hidden.has(a.id);
    const originOf = (a: AgentVM): AgentVM | undefined => {
        const origin = byTab.get(lineage.origins?.[a.id] ?? "");
        return ownRow(origin) && origin.id !== a.id ? origin : undefined;
    };
    const startedUnder = new Set<string>();
    const startedBy = new Map<string, AgentVM[]>(); // by the origin's id, in roster order
    for (const a of sorted) {
        const origin = ownRow(a) ? originOf(a) : undefined;
        if (origin == null) {
            continue;
        }
        const seen = new Set([a.id]);
        let up: AgentVM | undefined = origin;
        while (up != null && !seen.has(up.id)) {
            seen.add(up.id);
            up = originOf(up);
        }
        if (up == null) {
            startedUnder.add(a.id);
            startedBy.set(origin.id, [...(startedBy.get(origin.id) ?? []), a]);
        }
    }

    // the agents that hold the orchestrator runs their initiative's conductor (or a worker of it) started, by the
    // initiative's bare oid: the first agent in the tree's order that is bound to it as a conductor and has a plain row
    // (the runs go where its row is drawn, so with none they stay top-level rows)
    const conductorOf = new Map<string, AgentVM>();
    for (const a of sorted) {
        if (a.conductor && a.effortId && ownRow(a) && !conductorOf.has(a.effortId)) {
            conductorOf.set(a.effortId, a);
        }
    }
    type RunItem = Extract<TopItem, { kind: "lead" | "run" }>;
    const conductorRuns = new Map<string, RunItem[]>(); // by the conductor's id, in the tree's order
    // the run each brainstorming agent's Approve started, by that agent's id, while the agent has a plain row
    const brainstormHeld = new Map<string, RunItem>();

    type Nested = { agent: AgentVM; stageRole: string; state: BuilderCheckRecord["state"] };
    const checks = new Map<string, Nested[]>(); // by the brainstorming agent's id
    // the agents whose checks a run they started has left behind: nothing of them shows or counts (checksSuperseded)
    const superseded = new Set<string>();

    const groups: { project: string; items: TopItem[] }[] = [];
    const byProject = new Map<string, TopItem[]>();
    const push = (item: TopItem) => {
        let items = byProject.get(item.project);
        if (!items) {
            items = [];
            byProject.set(item.project, items);
            groups.push({ project: item.project, items });
        }
        items.push(item);
    };
    // an orchestrator run is a top-level item, unless a conductor holds it, or the brainstorm that started it: then it is
    // laid out under that agent's row (conductorRuns, brainstormHeld), not in a folder of its own
    const pushRun = (item: RunItem) => {
        const conductor = item.run.conductorEffort ? conductorOf.get(item.run.conductorEffort) : undefined;
        if (conductor != null) {
            conductorRuns.set(conductor.id, [...(conductorRuns.get(conductor.id) ?? []), item]);
            return;
        }
        const owner = byTab.get(brainstormRuns.get(item.run.runId) ?? "");
        if (ownRow(owner) && !brainstormHeld.has(owner.id)) {
            brainstormHeld.set(owner.id, item);
            return;
        }
        push(item);
    };
    const placedRuns = new Set<string>();
    for (const a of sorted) {
        const role = lineage.roles[a.id];
        if (role?.kind === "lead" && leads.get(role.runId) === a) {
            placedRuns.add(role.runId);
            pushRun({
                kind: "lead",
                agent: a,
                project: projectOf(a) || UNGROUPED_PROJECT,
                run: lineage.runs[role.runId],
            });
        } else if (role?.kind === "lead" && staleLead(lineage.runs[role.runId], leads.get(role.runId), a)) {
            // the tab a relaunch left behind: its run's row already holds the lead that replaced it
            continue;
        } else if ((role?.kind === "worker" || role?.kind === "stage") && lineage.runs[role.leadRunId]) {
            if (leads.has(role.leadRunId) || placedRuns.has(role.leadRunId)) {
                continue;
            }
            placedRuns.add(role.leadRunId);
            const run = lineage.runs[role.leadRunId];
            pushRun({ kind: "run", project: run.project || UNGROUPED_PROJECT, run });
        } else if (pairedJudges.has(a.id) || hidden.has(a.id)) {
            // a pair's judge is the line on its working agent's row, a resting one's is out of the tree till it wakes
            continue;
        } else if (a.runId != null && checkOwners.has(a.runId)) {
            const { owner, stageRole, state } = checkOwners.get(a.runId);
            checks.set(owner.id, [...(checks.get(owner.id) ?? []), { agent: a, stageRole, state }]);
        } else if (!startedUnder.has(a.id)) {
            // a run started from an agent's session is placed under that agent's row (startedBy)
            push({ kind: "parent", agent: a, project: projectOf(a) || UNGROUPED_PROJECT });
        }
    }
    for (const [ownerId, nested] of checks) {
        const owner = sorted.find((a) => a.id === ownerId);
        if (owner != null && checksSuperseded(owner, nested, lineage.runs, focusId)) {
            superseded.add(ownerId);
        }
    }

    const byId = new Map(agents.map((a) => [a.id, a] as const));
    const rows: AgentTreeRow[] = [];
    for (const g of groups) {
        const body: AgentTreeRow[] = [];
        let count = 0;
        let attn = 0;
        let running = 0;
        const plain = new Set(g.items.flatMap((i) => (i.kind === "parent" ? [i.agent.id] : [])));
        // the agent `id` nests under: the one it waits on, while the chain of waits up from it ends at an agent that
        // waits on none of this folder; a chain that loops (or runs into a loop) nests no one on it
        const nestsUnder = (id: string): string | undefined => {
            const target = waits.get(id);
            if (target == null || !plain.has(target)) {
                return undefined;
            }
            const seen = new Set([id]);
            for (let up: string | undefined = target; up != null && plain.has(up); up = waits.get(up)) {
                if (seen.has(up)) {
                    return undefined;
                }
                seen.add(up);
            }
            return target;
        };
        const waiters = new Map<string, AgentVM[]>();
        for (const item of g.items) {
            const target = item.kind === "parent" ? nestsUnder(item.agent.id) : undefined;
            if (item.kind === "parent" && target != null) {
                waiters.set(target, [...(waiters.get(target) ?? []), item.agent]);
            }
        }
        // a plain agent's row, with its pair if it works in one, then the check and judge rows under it while they show
        // (counted with the agent in its own folder either way)
        const withChecks = (row: Extract<AgentTreeRow, { kind: "parent" }>): AgentTreeRow[] => {
            const nested = checks.get(row.agent.id);
            if (nested == null || nested.length === 0 || superseded.has(row.agent.id)) {
                return [row];
            }
            const key = checksKey(nested.map((n) => n.agent.runId ?? n.agent.id));
            const open = checksShown(nested, folds.checksOpen?.get(row.agent.id), focusId);
            return [
                { ...row, checks: { states: nested.map((n) => n.state), open, key } },
                ...(open ? nested.map((n): AgentTreeRow => ({ kind: "check", project: g.project, ...n })) : []),
            ];
        };
        const tally = (members: readonly AgentVM[]) => {
            count += members.length;
            attn += members.filter((a) => a.state === "asking").length;
            running += members.filter((a) => a.state === "working").length;
        };
        const checksOf = (id: string) => (superseded.has(id) ? [] : (checks.get(id) ?? [])).map((n) => n.agent);
        // the judges of the pair an agent works in, which count in its folder and have no rows of their own
        const judgesOf = (id: string) => pairOfWorker.get(id)?.judges ?? [];
        const pairOn = (id: string) => {
            const pair = pairOfWorker.get(id);
            return pair != null ? { pair } : {};
        };
        // a run's rows count in this folder: its workers, stages and verifier that are agents, and its lead
        const tallyRun = (item: RunItem, r: ReturnType<typeof runRows>) => {
            count += r.members + (item.kind === "lead" ? 1 : 0);
            attn += r.attn + (item.kind === "lead" && item.agent.state === "asking" ? 1 : 0);
            running += r.running + (item.kind === "lead" && item.agent.state === "working" ? 1 : 0);
        };
        // a conductor's side of its row, wherever the row is drawn (`depth` is the row's own level): its fold of the
        // runs nested under it, and their rows, one level deeper, the runs not complete first. The rows are the ones a
        // top-level run draws, in this folder whatever the run's own project, and none while the fold is shut; each
        // run counts here either way. An agent that is no conductor in the tree has neither
        const conductorBlock = (
            agent: AgentVM,
            depth: number
        ): { on: { conductor?: ConductorFold }; rows: AgentTreeRow[] } => {
            if (!agent.effortId || conductorOf.get(agent.effortId) !== agent) {
                return { on: {}, rows: [] };
            }
            const held = conductorRuns.get(agent.id) ?? [];
            const ordered = [...held.filter((i) => !runComplete(i.run)), ...held.filter((i) => runComplete(i.run))];
            const open = !folds.collapsed.has(agent.id);
            const rows: AgentTreeRow[] = [];
            let waiting = 0;
            for (const nested of ordered) {
                const item: RunItem = { ...nested, project: g.project };
                const r = runRows(
                    item,
                    workers.get(item.run.runId) ?? new Map(),
                    stages.get(item.run.runId) ?? [],
                    folds,
                    focusId,
                    depth + 1
                );
                tallyRun(item, r);
                waiting += r.attn + (item.kind === "lead" && item.agent.state === "asking" ? 1 : 0);
                if (open) {
                    rows.push(...r.rows);
                }
            }
            const live = ordered.some((i) => !runComplete(i.run));
            return { on: { conductor: { runs: ordered.length, open, attn: waiting, live } }, rows };
        };
        // what an agent's row holds at `depth`: a conductor's runs (conductorBlock), then the run its brainstorm's Approve
        // started, one level deeper, in this folder and counted here
        const heldBlock = (
            agent: AgentVM,
            depth: number
        ): { on: { conductor?: ConductorFold; brainstormRun?: string }; rows: AgentTreeRow[] } => {
            const cond = conductorBlock(agent, depth);
            const held = brainstormHeld.get(agent.id);
            if (held == null) {
                return cond;
            }
            const item: RunItem = { ...held, project: g.project };
            const r = runRows(
                item,
                workers.get(item.run.runId) ?? new Map(),
                stages.get(item.run.runId) ?? [],
                folds,
                focusId,
                depth + 1
            );
            tallyRun(item, r);
            return { on: { ...cond.on, brainstormRun: item.run.runId }, rows: [...cond.rows, ...r.rows] };
        };
        // the runs an agent's session started, under its row at `depth`, each followed by the runs its own agent
        // started; each counts in this folder with its checks and its pair's judges
        const pushStarted = (originId: string, depth: number) => {
            for (const agent of startedBy.get(originId) ?? []) {
                tally([agent, ...checksOf(agent.id), ...judgesOf(agent.id)]);
                const target = waits.get(agent.id);
                const waitsFor = target != null ? byId.get(target)?.name : undefined;
                const cond = heldBlock(agent, depth);
                body.push(
                    ...withChecks({
                        kind: "parent",
                        agent,
                        project: g.project,
                        nested: true,
                        depth,
                        ...(waitsFor != null ? { waitsFor } : {}),
                        ...cond.on,
                        ...pairOn(agent.id),
                    }),
                    ...cond.rows
                );
                pushStarted(agent.id, depth + 1);
            }
        };
        // the agents waiting on an agent, under its row at `depth`, each followed by the runs it started and the agents
        // waiting on it in turn, one level further per link of the chain
        const pushWaiters = (targetId: string, depth: number) => {
            for (const agent of waiters.get(targetId) ?? []) {
                const cond = heldBlock(agent, depth);
                body.push(
                    ...withChecks({
                        kind: "parent",
                        agent,
                        project: g.project,
                        nested: true,
                        ...(depth > 1 ? { depth } : {}),
                        ...cond.on,
                        ...pairOn(agent.id),
                    }),
                    ...cond.rows
                );
                pushStarted(agent.id, depth + 1);
                pushWaiters(agent.id, depth + 1);
            }
        };
        for (const item of g.items) {
            if (item.kind === "parent") {
                tally([item.agent, ...checksOf(item.agent.id), ...judgesOf(item.agent.id)]);
                if (nestsUnder(item.agent.id) != null) {
                    continue;
                }
                const target = waits.get(item.agent.id);
                const waitsFor = target != null ? byId.get(target)?.name : undefined;
                const cond = heldBlock(item.agent, 0);
                body.push(
                    ...withChecks({
                        ...item,
                        ...(waitsFor != null ? { waitsFor } : {}),
                        ...cond.on,
                        ...pairOn(item.agent.id),
                    }),
                    ...cond.rows
                );
                pushStarted(item.agent.id, 1);
                pushWaiters(item.agent.id, 1);
                continue;
            }
            const r = runRows(
                item,
                workers.get(item.run.runId) ?? new Map(),
                stages.get(item.run.runId) ?? [],
                folds,
                focusId
            );
            body.push(...r.rows);
            tallyRun(item, r);
        }
        rows.push({ kind: "group", project: g.project, count, attn, running }, ...body);
    }
    return rows;
}

// ---- multi-select ----

/** What the tree has multi-selected: the agent rows picked with a row's checkbox, Ctrl/Cmd+click or a Shift+click range,
 *  in the order they were picked (the first is the council's project in Discuss together), and the row the next
 *  Shift+click extends from. `focusIdAtom` stays the one selected agent: with no `ids` the focused agent is the selection.
 *  `mode` is select mode, on from the first pick until Done, Escape or a plain pick (selectOnly): the tree shows its
 *  select bar and every row's checkbox, and a plain click on a row picks it instead of focusing it. It stays on with
 *  every row unticked, so the bar does not leave under the pointer. */
export interface RowSelection {
    ids: readonly string[];
    anchor: string | null;
    mode?: boolean;
}

export const NO_ROW_SELECTION: RowSelection = { ids: [], anchor: null };

/** Pure: a plain click: that row alone (focus moves to it; `ids` empties) and the anchor for the next Shift+click. */
export function selectOnly(id: string): RowSelection {
    return { ids: [], anchor: id };
}

// the rows a selection ranges over: any row that names a plain agent or a lead (ProjectTreeRow's agent rows fit)
type AgentRowLike = { kind: string; agent?: { id: string } };

/** Pure: the ids of the tree's agent rows (a plain agent's, a lead's) in the order they are drawn: the rows Ctrl/Cmd+click
 *  toggles and Shift+click ranges over. A worker, a stage, a terminal and a folded project's rows are not among them. */
export function selectableRowIds(rows: readonly AgentRowLike[]): string[] {
    return rows.flatMap((r) => ((r.kind === "parent" || r.kind === "lead") && r.agent ? [r.agent.id] : []));
}

/** Pure: Ctrl/Cmd+click on `id`: toggles it in the selection and turns select mode on. The first time it starts from the
 *  focused agent's row (the one already highlighted) so adding a second row makes two; a row's checkbox and a click in
 *  select mode pass no `focusId`, so they pick that row alone. The row becomes the anchor. A row that is no agent row
 *  changes nothing. `rows` is selectableRowIds. */
export function toggleRow(
    sel: RowSelection,
    id: string,
    focusId: string | null | undefined,
    rows: readonly string[]
): RowSelection {
    if (!rows.includes(id)) {
        return sel;
    }
    const live = sel.ids.filter((x) => rows.includes(x));
    const base = live.length === 0 && focusId != null && focusId !== id && rows.includes(focusId) ? [focusId] : live;
    return { ids: base.includes(id) ? base.filter((x) => x !== id) : [...base, id], anchor: id, mode: true };
}

/** Pure: Shift+click on `id`: the agent rows from the anchor (else the focused agent, else the row itself) through `id`,
 *  in the order drawn, with select mode on. The anchor stays, so the next Shift+click ranges from the same row. */
export function extendRow(
    sel: RowSelection,
    id: string,
    focusId: string | null | undefined,
    rows: readonly string[]
): RowSelection {
    const to = rows.indexOf(id);
    if (to < 0) {
        return sel;
    }
    const start = [sel.anchor, focusId].find((x) => x != null && rows.includes(x)) ?? id;
    const from = rows.indexOf(start);
    return { ids: rows.slice(Math.min(from, to), Math.max(from, to) + 1), anchor: start, mode: true };
}

/** Pure: Done or Escape in select mode: no row picked and the mode off. The anchor stays for the next Shift+click. */
export function exitSelect(sel: RowSelection): RowSelection {
    return { ids: [], anchor: sel.anchor };
}

/** Pure: what the select bar says: how many rows are picked, or what to do while none is. */
export function selectBarLabel(picked: number): string {
    return picked === 0 ? "Pick agents" : `${picked} selected`;
}

/** Pure: the agent rows that count as selected: the multi-selection's rows still in the tree, else the focused agent's
 *  alone, else none. */
export function pickedRowIds(sel: RowSelection, focusId: string | null | undefined, rows: readonly string[]): string[] {
    const live = sel.ids.filter((x) => rows.includes(x));
    if (live.length > 0) {
        return live;
    }
    return focusId != null && rows.includes(focusId) ? [focusId] : [];
}

/** One session Close takes, with the fields its label and confirm read. */
export type ClosingRow<T extends { state: string }> = { vm: T; name: string; state: T["state"]; sleeping: boolean };
/** A whole run Close takes: every session it still holds. */
export type ClosingRun<T extends { state: string }> = {
    runId: string;
    title: string;
    finished: boolean;
    sessions: ClosingRow<T>[];
};

/** Pure: a session as Close reads it. */
export function closingRow<T extends { name: string; state: string; sleeping?: unknown }>(vm: T): ClosingRow<T> {
    return { vm, name: vm.name, state: vm.state, sleeping: vm.sleeping != null };
}

/** Pure: what Close on a multi-selection takes, in the order the rows were picked. A picked agent that works for no run
 *  closes alone; one that works for a run (a lead, a Quick run's agent, a worker or stage session drawn as a row of its
 *  own) closes that whole run: every session it still holds (runSessionsOf), each run once however many of its rows are
 *  picked. `runOf` reads what the label and confirm say of a run. Empty with no row picked; the select bar closes one,
 *  while a row's menu offers it only from two on (one row's own menu has Close). */
export function closablePicked<
    T extends { id: string; name: string; state: string; runId?: string; sleeping?: unknown },
>(
    sel: RowSelection,
    agents: readonly T[],
    rows: readonly string[],
    lineage: Pick<Lineage, "roles">,
    runOf: (runId: string) => { title: string; finished: boolean }
): { agents: ClosingRow<T>[]; runs: ClosingRun<T>[] } {
    const out: { agents: ClosingRow<T>[]; runs: ClosingRun<T>[] } = { agents: [], runs: [] };
    const ids = sel.ids.filter((x) => rows.includes(x));
    if (ids.length === 0) {
        return out;
    }
    const byId = new Map(agents.map((a) => [a.id, a]));
    for (const id of ids) {
        const vm = byId.get(id);
        if (vm == null) {
            continue;
        }
        const role = lineage.roles[id];
        const runId = role != null ? roleRunId(role) : vm.runId;
        if (!runId) {
            out.agents.push(closingRow(vm));
        } else if (!out.runs.some((r) => r.runId === runId)) {
            const sessions = runSessionsOf(lineage, agents, runId).map(closingRow);
            out.runs.push({ runId, ...runOf(runId), sessions });
        }
    }
    return out;
}

/** Pure: an agent as a council seat, or null when it cannot sit in one: Setup's seat rule (`seatableAgents`: only a
 *  claude or pi agent can be messaged), and the council needs the path of the project it works in (the registered one in
 *  `roots`, project name -> root, else where it runs). No council exists yet, so an agent with no path is refused. */
export function seatableOf(a: AgentVM, roots: ReadonlyMap<string, string>): SeatableAgent | null {
    const registry = Object.fromEntries([...roots].map(([name, path]) => [name, { path }]));
    const [seat] = seatableAgents([a], registry, "");
    return seat?.project ? seat : null;
}

/** Pure: the seats Discuss together opens council Setup with: the picked agents that can sit in a council, in the order
 *  picked. Empty (so no menu item) below two: one agent is no discussion. */
export function discussTogetherSeats(
    picked: readonly string[],
    agents: readonly AgentVM[],
    roots: ReadonlyMap<string, string>
): SeatableAgent[] {
    const byId = new Map(agents.map((a) => [a.id, a] as const));
    const seats = picked.flatMap((id) => {
        const a = byId.get(id);
        const seat = a != null ? seatableOf(a, roots) : null;
        return seat != null ? [seat] : [];
    });
    return seats.length >= 2 ? seats : [];
}

/** Pure: the two agents Pair: worker + judge opens the pairing sheet with, or null (so no menu item): exactly two picked,
 *  each one a pair can take (`canPair`: a claude or pi tab, which a reply can be read from and a prompt sent to) and in
 *  no active pair. The first picked works. */
export function pairPickable(
    picked: readonly string[],
    agents: readonly AgentVM[],
    pairs: readonly PairInfo[]
): { worker: AgentVM; judge: AgentVM } | null {
    if (picked.length !== 2) {
        return null;
    }
    const byId = new Map(agents.map((a) => [a.id, a] as const));
    const [worker, judge] = picked.map((id) => byId.get(id));
    if (worker == null || judge == null) {
        return null;
    }
    const free = (a: AgentVM) => canPair(a) && pairOf(pairs, a.id) == null;
    return free(worker) && free(judge) ? { worker, judge } : null;
}

/** Pure: the tab ids of the agents seated in a council that is running or waiting on the person: the rows that read
 *  `in council`. A queued council has not started, and an ended one has let its seats go. */
export function agentsInCouncil(councils: readonly Council[] | null | undefined): Set<string> {
    const out = new Set<string>();
    for (const c of councils ?? []) {
        if (c.state === "running" || c.state === "awaiting-you") {
            for (const e of c.experts) {
                if (isAgentSeat(e)) {
                    out.add(e.agent);
                }
            }
        }
    }
    return out;
}

/** One background task under its agent in the tree: the words of its row and what a click on it does. */
export interface BackgroundTaskRow {
    key: string; // the task's tool-use id, which is unique per agent
    task: BackgroundTask;
    kind: BackgroundTaskKind;
    label: string; // the server it left listening (`portal/web · 4310`), else the agent's words for the command
    hint: string | null; // the agent's words, when the label names its server instead: the row's tooltip
    sub: string; // its second line: "running · 5m", or a Monitor's events and how long it has watched
    left: string | null; // a running Monitor with a timeout: "18m left"
    expiresAt: number | null; // the same Monitor's expiry, for the tooltip
    peekId: string | null; // the task id monitorPeekAtom names when the row is clicked; null: the row is no click target
}

/** How many running background tasks an agent holds before its rows fold behind a chip by default. */
export const TASK_FOLD_AT = 2;

/** Pure: whether an agent's `n` running background-task rows show. Fewer than TASK_FOLD_AT always show and take no
 *  chip, since each leaves the tree when its command ends; from TASK_FOLD_AT on they fold, unless the person opened
 *  them (`open`, their last toggle of this agent's chip). */
export function tasksShown(n: number, open: boolean | undefined): boolean {
    return n < TASK_FOLD_AT || open === true;
}

/** Pure: the rows an agent shows for the shell commands and Monitors it left running in the background, in the order
 *  it started them. A task that ended or was stopped leaves the tree, and an agent that is not live (asleep, or with
 *  no terminal block) lists none: its transcript still reads them as running but their process is gone with its own.
 *  A row is a click target when the peek can name it (a task id) and has something to show (a Monitor's Events, or a
 *  shell's output file). A shell that only waits on a council or another agent (isWaitShell) gets no row.
 *
 *  A shell task that left a server listening (one of `servers`, the Servers poll's listening processes, was launched
 *  by it) is named by that server and its port: what runs, not the words the agent started it with, which once it
 *  runs read wrong ("Start …") or ambiguous ("the built portal"); those words stay its hint. */
export function backgroundTaskRows(
    tasks: BackgroundTask[] | undefined,
    live: boolean,
    now: number,
    servers: DevServerRow[] | null = null
): BackgroundTaskRow[] {
    if (!live) {
        return [];
    }
    // a wait on a council or another agent gets no row: that council or agent has its own
    const shown = runningBackgroundTasks(tasks).filter((task) => !isWaitShell(task));
    return shown.map((task) => {
        const server =
            task.monitor === true
                ? undefined
                : (servers ?? []).find((s) => matchLauncherTask(s.launchercmdline, [task]) != null);
        return {
            key: task.toolUseId,
            task,
            kind: backgroundTaskKind(task),
            label: server != null ? `${serverName(server)} · ${server.ports[0]}` : task.label,
            hint: server != null ? task.label : null,
            sub: backgroundTaskSubline(task, now),
            left: monitorTimeLeft(task, now),
            expiresAt: monitorExpiresAt(task),
            peekId: task.taskId != null && (task.monitor === true || task.outputFile != null) ? task.taskId : null,
        };
    });
}
