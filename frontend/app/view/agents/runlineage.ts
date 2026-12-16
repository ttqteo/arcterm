// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure lineage for the Agent surface: which roster agents lead an orchestrator run and which work a task
// under one. Read from the run a tab was spawned for (jarvis:runoref) and that run's dag, with the
// engine's digest for what only it knows: lanes and who holds a question. No React, no Wave runtime.

import { modelLabel } from "@/app/view/agents/session-models/sessionviewmodel";
import { formatAgeShort, projectOf, type AgentVM } from "./agentsviewmodel";
import { finalStageId, finalStageView } from "./finalstage";
import { planReviewLensTitle } from "./runtimeline";

// a stage session judges the whole run rather than one task: its plan reviewer, its final verifier
export type RunRole =
    | { kind: "lead"; runId: string }
    | { kind: "worker"; leadRunId: string; taskId: string }
    | { kind: "stage"; leadRunId: string; stageRole: string };

// RunInfo is one orchestrator run as the tree and header show it, keyed by the lead's run id.
export interface RunInfo {
    runId: string;
    channelId: string;
    title: string;
    // the lead's project, or the run's checkout for a run with no lead in the roster
    project: string;
    // the lead's full project path, which `project` shortens to its folder: the land line is keyed on it
    projectPath?: string;
    // whether the run has ever had a lead session, so a run with none in the roster can say which it is
    leadStarted?: boolean;
    // the tabs the run names as its lead now (its phases' tab worker orefs). A relaunched lead runs in a new tab and the
    // engine drops the old one from the phases, while the old tab lives on stamped with the run: this tells them apart
    leadTabIds?: string[];
    // the tab of the session that started the run with `wsh runs start`, which the tree lists it under
    originId?: string;
    // the bare oid of the autonomous initiative whose conductor, or a worker under it, started the run (Run.conductoreffort,
    // stamped at creation): the Agent tree nests the run under that conductor's row. Left out for any other run
    conductorEffort?: string;
    // when the run was created, which orders the runs one session started
    createdTs?: number;
    // the run's own status, the only truth for a run that has no dag to measure progress against
    status?: string;
    // the run's lead phase failed (its process died, jarvis.FailPhase): the status then reads blocked, the same as a
    // run that waits on a question, so only this tells the two apart
    leadFailed?: boolean;
    // "quick" for a run whose one worker does the job: it never plans, so it never has a dag, a final or a land
    mode?: string;
    // the run's own wave/<runId> tree, when its lanes land there instead of the checkout
    landPath?: string;
    // the branch the run lands back into
    base?: string;
    // where the run's branch stands on its way back into its base, once the run is done
    land?: RunLand;
    dag?: TaskGroup;
    digest?: DagStatusDigest;
    // who paused the run, while it is paused: "manual" (the person), "auto" (the RAM regulator), "boot" or "limit"
    // (an agent at the usage limit)
    pausedBy?: string;
    // when Arc may resume it on its own (Unix ms): a limit pause's reset
    pausedUntil?: number;
}

export interface Lineage {
    roles: Record<string, RunRole>; // by agent id
    runs: Record<string, RunInfo>; // by lead run id
    // by agent id: the tab of the session that started a plain agent's run with `wsh runs start` (Run.origintabid), or
    // the tab of the agent that started a worker with `wsh agents start` (AgentVM.parentTabId), which the Agent tree
    // nests it under (buildAgentTree)
    origins?: Record<string, string>;
}

export const NO_LINEAGE: Lineage = { roles: {}, runs: {} };

export function lastPathSegment(path: string | undefined): string {
    return (path ?? "").split(/[\\/]/).filter(Boolean).pop() ?? "";
}

// runInfoOf is a run as the tree, the header and the brainstorm's Run step show it, from the lead's run, its dag and
// the engine's digest.
export function runInfoOf(
    runId: string,
    leadRun: Run | undefined,
    dag: TaskGroup | undefined,
    digest: DagStatusDigest | undefined
): RunInfo {
    return {
        runId,
        channelId: leadRun?.channeloid || "",
        title: runTitle(leadRun, dag),
        project: lastPathSegment(leadRun?.projectpath),
        projectPath: leadRun?.projectpath || undefined,
        leadStarted: (leadRun?.phases ?? []).some((p) => (p.workerorefs ?? []).length > 0),
        leadTabIds: leadTabIdsOf(leadRun),
        originId: leadRun?.origintabid || undefined,
        conductorEffort: leadRun?.conductoreffort || undefined,
        createdTs: leadRun?.createdts,
        status: leadRun?.status,
        leadFailed: leadPhaseFailed(leadRun) || undefined,
        mode: leadRun?.mode || undefined,
        landPath: leadRun?.landpath,
        base: leadRun?.basebranch || undefined,
        land: leadRun?.land,
        dag,
        digest,
        pausedBy: leadRun?.pause?.by || undefined,
        pausedUntil: leadRun?.pause?.noautoresumeuntil || undefined,
    };
}

// leadTabIdsOf is the tabs a run's phases name as its worker (an orchestrator's lead), as their bare ids; undefined for
// a run not loaded yet, so the tree can tell "names none" from "not known"
export function leadTabIdsOf(run: Pick<Run, "phases"> | undefined): string[] | undefined {
    if (run == null) {
        return undefined;
    }
    return (run.phases ?? [])
        .flatMap((p) => p.workerorefs ?? [])
        .filter((oref) => oref.startsWith("tab:"))
        .map((oref) => oref.slice("tab:".length));
}

// leadPhaseFailed is whether the run's first open phase failed, the phase its status is derived from (jarvis
// derivePhaseStatus): a failed one stays failed until ResumePhase restarts it.
export function leadPhaseFailed(run: Pick<Run, "phases"> | undefined): boolean {
    const open = (run?.phases ?? []).find((p) => p.state !== "done" && p.state !== "skipped");
    return open?.state === "failed";
}

// runRoleOf is an agent's part in a run. A dag's owning run is its lead's, a run the engine started for a stage
// is that stage's, and any other run holding the dag is a task's child run. An orchestrator run with no dag yet,
// or whose dag has not loaded, is a lead.
// Anything else is a plain agent: a Quick run, or a child the engine no longer links that carries no task id.
export function runRoleOf(run: Run | undefined, dag: TaskGroup | undefined, stampedTaskId?: string): RunRole | null {
    if (run == null) {
        return null;
    }
    if (run.dagoref && dag != null) {
        if (dag.runid === run.oid) {
            return { kind: "lead", runId: run.oid };
        }
        if (run.stagerole) {
            return { kind: "stage", leadRunId: dag.runid, stageRole: run.stagerole };
        }
        const tasks = dag.tasks ?? [];
        // a task's reviewer works that task too, so it nests under the lead beside the worker it follows. the
        // engine unlinks a run once it is over (a verdict applied, a retry dispatched) while its tab can live on,
        // and a relaunch leaves such a tab for good; the task id stamped on it at spawn still places it
        const task =
            tasks.find((t) => t.runid === run.oid || t.reviewrunid === run.oid) ??
            (stampedTaskId ? tasks.find((t) => t.id === stampedTaskId) : undefined);
        return task ? { kind: "worker", leadRunId: dag.runid, taskId: task.id } : null;
    }
    return run.mode === "orchestrator" ? { kind: "lead", runId: run.oid } : null;
}

// LineageReads is what lineageOf reads from the object store; a read of something not loaded yet is undefined.
export interface LineageReads {
    run(id: string): Run | undefined;
    dag(id: string): TaskGroup | undefined; // by the dag's bare id, as a run's dagoref holds it
    block(id: string): Block | undefined;
    digests: Record<string, DagStatusDigest>;
}

// dagTaskRoleOf places a run from a dag already in view: a lead's dag names each task's current run and reviewer.
function dagTaskRoleOf(runId: string, runs: Record<string, RunInfo>): RunRole | null {
    for (const run of Object.values(runs)) {
        const task = run.dag?.tasks?.find((t) => t.runid === runId || t.reviewrunid === runId);
        if (task) {
            return { kind: "worker", leadRunId: run.runId, taskId: task.id };
        }
    }
    return null;
}

// lineageOf is the lineage of the roster's agents. A worker tab joins the roster before its own run object loads;
// the lead's dag already names that run, so the tab is placed in its task's row from its first frame instead of
// rendering as a row of its own that moves once the run arrives.
// An agent with no run whose tab names the agent that started it (a worker, `wsh agents start`: parentTabId) nests under
// that agent the way a quick run does: one more origin, and the tree's loop and gone-origin rules apply as they are.
export function lineageOf(
    agents: Pick<AgentVM, "id" | "runId" | "blockId" | "parentTabId">[],
    reads: LineageReads
): Lineage {
    const roles: Record<string, RunRole> = {};
    const runs: Record<string, RunInfo> = {};
    const unplaced: { id: string; runId: string }[] = [];
    const origins: Record<string, string> = {};
    for (const a of agents) {
        if (!a.runId) {
            if (a.parentTabId) {
                origins[a.id] = a.parentTabId;
            }
            continue;
        }
        const run = reads.run(a.runId);
        // dagoref holds the dag's bare id, whatever its name says
        const dag = run?.dagoref ? reads.dag(run.dagoref) : undefined;
        const block = a.blockId ? reads.block(a.blockId) : undefined;
        const role = runRoleOf(run, dag, block?.meta?.["agent:taskid"]);
        if (role == null) {
            unplaced.push({ id: a.id, runId: a.runId });
            continue;
        }
        roles[a.id] = role;
        const leadRunId = roleRunId(role);
        if (runs[leadRunId]) {
            continue;
        }
        const leadRun = role.kind === "lead" ? run : reads.run(leadRunId);
        const info = runInfoOf(leadRunId, leadRun, dag, reads.digests[leadRunId]);
        runs[leadRunId] = { ...info, channelId: info.channelId || run.channeloid || "" };
    }
    // after the loop, so a tab is placed whichever side of its lead it sits in the roster
    for (const a of unplaced) {
        const role = dagTaskRoleOf(a.runId, runs);
        if (role != null) {
            roles[a.id] = role;
            continue;
        }
        // a plain agent's run (a quick run) started from an agent's session: the tree nests it under that agent
        const origin = reads.run(a.runId)?.origintabid;
        if (origin) {
            origins[a.id] = origin;
        }
    }
    return { roles: { ...roles, ...endedRoles(runs), ...finalStageRoles(runs) }, runs, origins };
}

// holdsTask reports whether agent's run is the one taskId currently points at, its worker or its reviewer, rather
// than a tab left from an earlier attempt or a finished review.
export function holdsTask(run: RunInfo, taskId: string, agent: Pick<AgentVM, "runId">): boolean {
    const task = run.dag?.tasks?.find((t) => t.id === taskId);
    return task != null && agent.runId != null && (task.runid === agent.runId || task.reviewrunid === agent.runId);
}

// isCurrentLead is whether agent is the tab run names as its lead now. A run whose phases are not known names no one,
// and then no tab is told apart from another.
export function isCurrentLead(run: Pick<RunInfo, "leadTabIds"> | undefined, agent: { id: string }): boolean {
    return run?.leadTabIds?.includes(agent.id) ?? false;
}

// leadAgentOf finds the roster agent leading runId, if it is in the roster: the tab the run names now before one a
// relaunch left behind, which is stamped with the run too.
export function leadAgentOf<T extends { id: string }>(lineage: Lineage, agents: T[], runId: string): T | undefined {
    const leads = agents.filter((a) => {
        const role = lineage.roles[a.id];
        return role?.kind === "lead" && role.runId === runId;
    });
    return leads.find((a) => isCurrentLead(lineage.runs[runId], a)) ?? leads[0];
}

// agentProject is the project an agent is shown under. A worker's or stage session's own is an engine tree, so
// it reads its lead's, else its run's checkout.
export function agentProject(lineage: Lineage, agents: AgentVM[], agent: AgentVM): string {
    const role = lineage.roles[agent.id];
    if (role == null || role.kind === "lead") {
        return projectOf(agent);
    }
    const lead = leadAgentOf(lineage, agents, role.leadRunId);
    return lead ? projectOf(lead) : (lineage.runs[role.leadRunId]?.project ?? "");
}

// taskAgentOf finds the roster agent working taskId of runId, if it is in the roster: the task's current one
// before a tab an earlier run left on it.
export function taskAgentOf<T extends { id: string; runId?: string }>(
    lineage: Lineage,
    agents: T[],
    runId: string,
    taskId: string
): T | undefined {
    const onTask = agents.filter((a) => {
        const role = lineage.roles[a.id];
        return role?.kind === "worker" && role.leadRunId === runId && role.taskId === taskId;
    });
    const run = lineage.runs[runId];
    return (run && onTask.find((a) => holdsTask(run, taskId, a))) ?? onTask[0];
}

// roleRunId is the run an agent's role belongs to, keyed by its lead's run id.
export function roleRunId(role: RunRole): string {
    return role.kind === "lead" ? role.runId : role.leadRunId;
}

// runPausedFor reports whether the run an agent works for is paused: its lineage role's run (a lead, a task's tab, a
// stage session), else the run its tab is stamped with (a Quick run's agent has no role). A pause ends the run's
// processes and keeps the tabs, so such an agent's transcript can still name background commands as running that are gone.
export function runPausedFor(lineage: Lineage, agent: { id: string; runId?: string }): boolean {
    const role = lineage.roles[agent.id];
    const runId = role != null ? roleRunId(role) : agent.runId;
    return runId != null && lineage.runs[runId]?.status === "paused";
}

// runAgentsOf is every roster tab a run still holds: its lead, its tasks' tabs and its stage sessions.
export function runAgentsOf<T extends { id: string }>(lineage: Lineage, agents: T[], runId: string): T[] {
    return agents.filter((a) => {
        const role = lineage.roles[a.id];
        return role != null && roleRunId(role) === runId;
    });
}

// runSessionsOf is every roster tab a run still holds, a Quick run's agent included: runAgentsOf (its lead, its tasks'
// tabs, its stage sessions) and the tabs stamped with the run, since a Quick run's agent has no lineage role. Roster
// order, each once. The runs a Quick run's agent started in turn are runs of their own, not in it.
export function runSessionsOf<T extends { id: string; runId?: string }>(
    lineage: Pick<Lineage, "roles">,
    agents: readonly T[],
    runId: string
): T[] {
    return agents.filter((a) => {
        const role = lineage.roles[a.id];
        return (role != null && roleRunId(role) === runId) || a.runId === runId;
    });
}

// runFocusAgent is the tab a lead-less run's row opens, standing in for the lead's terminal it lacks: the one asking,
// else the first at work (a plan reviewer, a worker, the verifier). Only tabs with a terminal; undefined when none is
// asking or working.
export function runFocusAgent<T extends { id: string; state: string; blockId?: string }>(
    lineage: Lineage,
    agents: T[],
    runId: string
): T | undefined {
    const tabs = runAgentsOf(lineage, agents, runId).filter((a) => a.blockId != null);
    return tabs.find((a) => a.state === "asking") ?? tabs.find((a) => a.state !== "idle");
}

// runTreeAgent is the tab a link to a run selects in the Agent tree, where the run shows under that tab's row: its
// lead's, else the tab its lead-less row opens (runFocusAgent). Only tabs with a terminal; undefined when the run has
// none in the tree, and the link opens the run in Jarvis instead.
export function runTreeAgent<T extends { id: string; state: string; blockId?: string }>(
    lineage: Lineage,
    agents: T[],
    runId: string
): T | undefined {
    const lead = agents.find((a) => {
        const role = lineage.roles[a.id];
        return a.blockId != null && role?.kind === "lead" && role.runId === runId;
    });
    return lead ?? runFocusAgent(lineage, agents, runId);
}

// leadRunTabIds is every tab of the run agentId leads, its own included, when the run holds any besides the lead:
// closing the lead alone would leave those nested under a lead-less run row. Undefined for anything else.
export function leadRunTabIds<T extends { id: string }>(
    lineage: Lineage,
    agents: T[],
    agentId: string
): string[] | undefined {
    const role = lineage.roles[agentId];
    if (role?.kind !== "lead") {
        return undefined;
    }
    const ids = runAgentsOf(lineage, agents, role.runId).map((a) => a.id);
    return ids.length > 1 ? ids : undefined;
}

const ENDED_WORKER_PREFIX = "ended:";

// endedWorkerId is what a done task's worker is focused by. Its session has ended, so the surface reads it back
// from its transcript, whether or not its tab is still in the roster.
export function endedWorkerId(runId: string, taskId: string): string {
    return `${ENDED_WORKER_PREFIX}${runId}:${taskId}`;
}

export function isEndedWorkerId(id: string): boolean {
    return id.startsWith(ENDED_WORKER_PREFIX);
}

// endedRowRunId is the lead run an ended row's id names: every ended id is ended:<run>:<rest>
export function endedRowRunId(id: string): string | undefined {
    if (!isEndedWorkerId(id)) {
        return undefined;
    }
    const rest = id.slice(ENDED_WORKER_PREFIX.length);
    const at = rest.indexOf(":");
    return at > 0 ? rest.slice(0, at) : undefined;
}

// isFinishedRowId is a row whose Changes are read from a commit (agentdiffnav.ts finishedRowRange): a done task's
// worker and an ended verifier. A plan reviewer's ended row is its own session's, and the Final stage's has no
// ended prefix.
export function isFinishedRowId(id: string): boolean {
    const runId = endedRowRunId(id);
    return runId != null && !id.startsWith(`${ENDED_WORKER_PREFIX}${runId}:${ENDED_REVIEWER_TAG}`);
}

// workerEnded reports a task whose worker has finished for good: the task is done, or its work merged and is
// being verified, which reaps the worker's tab with its tree.
export function workerEnded(task: TaskNode): boolean {
    return task.state === "done" || task.merged === true;
}

export const PLAN_REVIEWER_ROLE = "plan-reviewer";

const ENDED_REVIEWER_TAG = "review:";

// endedReviewerId is what a plan reviewer with a verdict is focused by. The engine stops its session with its tab
// once the verdict is recorded, so, like a done task's worker, it is read back from its transcript; it shares that
// prefix so every check for an ended session takes it as one.
export function endedReviewerId(runId: string, reviewerRunId: string): string {
    return `${ENDED_WORKER_PREFIX}${runId}:${ENDED_REVIEWER_TAG}${reviewerRunId}`;
}

// endedPlanReviewers is the current round's plan reviewers that have a verdict and a run of their own, once the
// round is over. The dag keeps only the current round, and a round still reviewing leaves its rows to the roster's
// tabs, as the tree always has.
export function endedPlanReviewers(run: RunInfo): PlanReviewer[] {
    const review = run.dag?.planreview;
    if (review == null || review.state === PLAN_REVIEW_IN_FLIGHT) {
        return [];
    }
    return (review.reviewers ?? []).filter((r) => r.runid && PLAN_REVIEWER_VERDICT[r.state] != null);
}

// endedReviewerOf is the ended plan reviewer of run that id names, if it names one.
export function endedReviewerOf(run: RunInfo, id: string): PlanReviewer | undefined {
    return endedPlanReviewers(run).find((r) => endedReviewerId(run.runId, r.runid) === id);
}

const ENDED_VERIFIER_TAG = "verifier:";

// endedVerifierId is what a final stage's verifier session is focused by once its tab is gone, so its transcript
// can be read back. It shares the ended prefix so every check for an ended session takes it as one.
export function endedVerifierId(runId: string, verifierRunId: string): string {
    return `${ENDED_WORKER_PREFIX}${runId}:${ENDED_VERIFIER_TAG}${verifierRunId}`;
}

// endedVerifierOf is the current round's verifier run of run that id names, if it names it.
export function endedVerifierOf(run: RunInfo, id: string): string | undefined {
    const verifierRunId = run.dag?.final?.verifierrunid;
    return verifierRunId && endedVerifierId(run.runId, verifierRunId) === id ? verifierRunId : undefined;
}

// verifierStepTarget is what a click on the Verifier step focuses: the verifier's live agent when it is in the
// roster, else its ended transcript; none while the stage has no verifier run.
export function verifierStepTarget(
    run: Pick<RunInfo, "runId" | "dag">,
    agents: Pick<AgentVM, "id" | "runId">[]
): string | undefined {
    const verifierRunId = run.dag?.final?.verifierrunid;
    if (!verifierRunId) {
        return undefined;
    }
    return agents.find((a) => a.runId === verifierRunId)?.id ?? endedVerifierId(run.runId, verifierRunId);
}

// endedRoles gives each task of the runs in view whose worker ended a worker role under its ended id, and each
// ended plan reviewer a stage role under its own, so the header and the rail place them as they place live ones.
export function endedRoles(runs: Record<string, RunInfo>): Record<string, RunRole> {
    const roles: Record<string, RunRole> = {};
    for (const run of Object.values(runs)) {
        for (const task of run.dag?.tasks ?? []) {
            if (workerEnded(task)) {
                roles[endedWorkerId(run.runId, task.id)] = { kind: "worker", leadRunId: run.runId, taskId: task.id };
            }
        }
        for (const r of endedPlanReviewers(run)) {
            roles[endedReviewerId(run.runId, r.runid)] = {
                kind: "stage",
                leadRunId: run.runId,
                stageRole: PLAN_REVIEWER_ROLE,
            };
        }
        const verifierRunId = run.dag?.final?.verifierrunid;
        if (verifierRunId) {
            roles[endedVerifierId(run.runId, verifierRunId)] = {
                kind: "stage",
                leadRunId: run.runId,
                stageRole: VERIFIER_ROLE,
            };
        }
    }
    return roles;
}

// endedReviewerVM is an ended plan reviewer as the Agent surface shows it, from its own run: idle since that run
// completed, and read from the transcript its session wrote.
export function endedReviewerVM(runId: string, reviewer: PlanReviewer, child?: Run, transcriptPath?: string): AgentVM {
    return {
        id: endedReviewerId(runId, reviewer.runid),
        name: `${stageLabel(PLAN_REVIEWER_ROLE)} · ${planReviewLensTitle(reviewer.lens)}`,
        task: "",
        state: "idle",
        agent: child?.runtime || undefined,
        model: modelLabel(child?.model),
        idleSince: child?.completedts,
        transcriptPath: transcriptPath || undefined,
        runId: reviewer.runid,
    };
}

// endedVerifierVM is a final stage's ended verifier as the Agent surface shows it, from its own run.
export function endedVerifierVM(runId: string, verifierRunId: string, child?: Run, transcriptPath?: string): AgentVM {
    return {
        id: endedVerifierId(runId, verifierRunId),
        name: stageLabel(VERIFIER_ROLE),
        task: "",
        state: "idle",
        agent: child?.runtime || undefined,
        model: modelLabel(child?.model),
        idleSince: child?.completedts,
        transcriptPath: transcriptPath || undefined,
        runId: verifierRunId,
    };
}

// endedWorkerVM is a done task's worker as the Agent surface shows it, from the child run the task last ran:
// idle since that run completed, and read from the transcript its session wrote.
export function endedWorkerVM(runId: string, task: TaskNode, child: Run | undefined, transcriptPath?: string): AgentVM {
    return {
        id: endedWorkerId(runId, task.id),
        name: task.label || task.id,
        task: task.label ?? "",
        state: "idle",
        agent: child?.runtime || undefined,
        model: modelLabel(child?.model),
        idleSince: child?.completedts,
        transcriptPath: transcriptPath || undefined,
        runId: task.runid,
    };
}

const VERIFIER_ROLE = "verifier";

// finalStageRoles gives each run in view whose final stage has a row a stage role under the stage's own id, so
// the header and the rail place the stage as they place its verifier's session.
export function finalStageRoles(runs: Record<string, RunInfo>): Record<string, RunRole> {
    const roles: Record<string, RunRole> = {};
    for (const run of Object.values(runs)) {
        if (finalStageView(run.dag, [], 0).visible) {
            roles[finalStageId(run.runId)] = { kind: "stage", leadRunId: run.runId, stageRole: VERIFIER_ROLE };
        }
    }
    return roles;
}

// finalStageVM is a run's final stage as the Agent surface shows it while no verifier session stands for it:
// focusable under the stage's own id, with no terminal to mount.
export function finalStageVM(runId: string): AgentVM {
    return { id: finalStageId(runId), name: stageLabel(VERIFIER_ROLE), task: "", state: "idle" };
}

// runTitle names a run by its plan's title, else the first line of its goal.
export function runTitle(run: Run | undefined, dag: TaskGroup | undefined): string {
    const title = dag?.title?.trim();
    if (title) {
        return title;
    }
    return run?.goal?.trim().split("\n")[0] || "Orchestrator run";
}

// laneLabel is the letter a task's lane goes by, in the plan order the digest lists lanes in.
export function laneLabel(digest: DagStatusDigest | undefined, taskId: string): string | undefined {
    const i = (digest?.lanes ?? []).findIndex((lane) => lane.includes(taskId));
    if (i < 0) {
        return undefined;
    }
    return i < 26 ? String.fromCharCode(65 + i) : String(i + 1);
}

const MERGE_HOLD_REASON: Record<string, string> = {
    verifying: "Verify",
    "verify-failed": "failed Verify",
    "blocked-merge": "merge conflict",
};

// mergeGateLine is how a lane tip at the merge gate reads wherever it shows: ready, or ready but held behind the
// task whose Verify or conflict has the merge queue. Undefined for any other state.
export function mergeGateLine(run: Pick<RunInfo, "dag" | "digest">, taskId: string): string | undefined {
    const td = run.digest?.tasks?.find((t) => t.taskid === taskId);
    if (td?.mergestate === "ready") {
        return "merge ready";
    }
    if (td?.mergestate !== "held") {
        return undefined;
    }
    const holder = td.mergeheldby;
    const reason = MERGE_HOLD_REASON[run.dag?.tasks?.find((t) => t.id === holder)?.state ?? ""];
    return reason != null ? `merge ready · waits on ${holder}'s ${reason}` : "merge ready · held";
}

// verifyFailLine is the failing Verify check a verify-failed task shows: the digest's line when the engine found
// one, else the reason alone ("exit 1" from "exit 1: <excerpt>"), never an arbitrary line of the output.
export function verifyFailLine(task: TaskNode, td: DagTaskDigest | undefined): string | undefined {
    if (td?.verifyfailline) {
        return td.verifyfailline;
    }
    const first = task.verifyerror?.split("\n")[0] ?? "";
    const reason = first.split(": ")[0].trim();
    return reason !== "" ? reason : undefined;
}

export type WorkerAsk = { owner: "lead"; deadline?: number } | { owner: "you" };

// workerAsk says who holds a task's open question, if it has one.
export function workerAsk(digest: DagStatusDigest | undefined, taskId: string): WorkerAsk | undefined {
    const td = digest?.tasks?.find((t) => t.taskid === taskId);
    if (td?.waitreason === "lead-ask") {
        return { owner: "lead", deadline: td.askdeadline };
    }
    if (td?.waitreason === "ask") {
        return { owner: "you" };
    }
    return undefined;
}

export function formatLeft(ms: number): string {
    return ms < 60_000 ? "<1m left" : `${Math.floor(ms / 60_000)}m left`;
}

export interface WorkerLine {
    taskId: string;
    lane?: string;
    age: string;
    ask?: WorkerAsk;
    // a finished task's outcome ("landed" / "done")
    outcome?: string;
    // a task that has not started: the dependencies it still waits on (empty = just queued)
    waits?: string[];
    // a task past or beside its worker's turn: verifying, reviewing, failed
    state?: string;
}

// workerSubtext is the words of a worker row's second line, led by its task id since the row's title is the task's
// label: what it came to, what it waits on, whose turn its question is, what state it is in, else its lane. Its age is
// the row's age column (workerAge), not part of the words.
export function workerSubtext(w: WorkerLine): string {
    const lane = w.lane ? `lane ${w.lane}` : "";
    let tail: string[];
    if (w.outcome) {
        tail = [lane, w.outcome];
    } else if (w.waits) {
        tail = [lane, w.waits.length > 0 ? `waits on ${w.waits.join(", ")}` : "queued"];
    } else if (w.ask?.owner === "lead") {
        tail = ["asked the lead"];
    } else if (w.ask?.owner === "you") {
        tail = ["asks you"];
    } else if (w.state) {
        // the state leads: the lane is what truncation should cut
        tail = [w.state, lane];
    } else {
        tail = [lane];
    }
    return [w.taskId, ...tail].filter(Boolean).join(" · ");
}

// workerAge is what a worker row's age column says: how long its question has waited, or how long it has run, and
// nothing for a task that came to an outcome, waits to start, or names a state of its own (a Verify carries its time)
export function workerAge(w: WorkerLine): string {
    if (w.outcome || w.waits || (w.state && !w.ask)) {
        return "";
    }
    return w.age;
}

// taskElapsed is how long a task's current worker has run, "" for a task spawned before the engine stamped it.
export function taskElapsed(task: TaskNode, now: number): string {
    return task.spawnedts ? formatAgeShort(Math.max(0, now - task.spawnedts)) : "";
}

// states a worker row already says on its own: queued, running and done
const PLAIN_STATES = new Set(["pending", "ready", "running", "done"]);

// taskStateLabel names a task's state when its worker row would not show it, with how long a Verify has run.
export function taskStateLabel(task: TaskNode, now: number): string | undefined {
    if (PLAIN_STATES.has(task.state)) {
        return undefined;
    }
    const label = task.state.replace(/-/g, " ");
    return task.state === "verifying" && task.verifystartedts
        ? `${label} ${formatAgeShort(now - task.verifystartedts)}`
        : label;
}

// a brainstorm's builder check runs as a run of its own with this stage role, and no lead
export const BUILDER_CHECK_ROLE = "builder-check";

// a brainstorm's judge runs the same way: a run of its own, no lead
export const BRAINSTORM_JUDGE_ROLE = "brainstorm-judge";

const STAGE_LABELS: Record<string, string> = {
    "plan-reviewer": "Plan review",
    verifier: "Final verification",
    "end-reviewer": "End review",
    "land-resolver": "Conflict resolver",
    [BUILDER_CHECK_ROLE]: "Builder check",
    [BRAINSTORM_JUDGE_ROLE]: "Judge",
};

// stageLabel is what a stage session's row is titled.
export function stageLabel(stageRole: string): string {
    return STAGE_LABELS[stageRole] ?? stageRole;
}

// a plan reviewer's own verdict: a lost one finished without passing, and one still reviewing has none
const PLAN_REVIEWER_VERDICT: Record<string, "passed" | "failed"> = {
    passed: "passed",
    failed: "failed",
    lost: "failed",
};

// planReviewerOf finds the plan review's current-round reviewer that a session is, by the session's own run id, and
// reads its verdict. A session from an earlier round is not in the list.
export function planReviewerOf(
    review: PlanReviewStage | undefined,
    runId: string | undefined
): { lens: string; verdict?: "passed" | "failed" } | undefined {
    const reviewer = runId ? review?.reviewers?.find((r) => r.runid === runId) : undefined;
    return reviewer && { lens: reviewer.lens, verdict: PLAN_REVIEWER_VERDICT[reviewer.state] };
}

const NOT_STARTED = new Set(["pending", "ready"]);

// unmetDeps is what a not-started task still waits on, or undefined once it has started.
export function unmetDeps(dag: TaskGroup | undefined, task: TaskNode): string[] | undefined {
    if (!NOT_STARTED.has(task.state)) {
        return undefined;
    }
    const byId = new Map((dag?.tasks ?? []).map((t) => [t.id, t] as const));
    return (task.deps ?? []).filter((d) => byId.get(d)?.state !== "done");
}

// the states a task ends up stuck in, in the words the task list and the run row both use
export const FAILED_TEXT: Record<string, string> = {
    failed: "failed",
    stalled: "stalled",
    "review-failed": "review failed",
    "blocked-merge": "merge blocked",
    "verify-failed": "verify failed",
};

/** Pure: the run has ended, by its dag's status or, before a dag exists, its own. A run a human landed past a
 *  failed final stage has ended too: its dag stays blocked on that failure, but the run is done and in its base. */
export function runFinished(run: Pick<RunInfo, "dag" | "status" | "land">): boolean {
    if (run.status === "done" && run.land?.state === "landed") {
        return true;
    }
    const status = run.dag?.status ?? run.status;
    return status === "done" || status === "cancelled";
}

/** Pure: a run's finished tasks, done or skipped, out of every task in the plan. Cancelling a run marks each task that
 *  had not started skipped (scheduler.go CancelGroup), so in a cancelled dag only done counts: a run cancelled before
 *  any work read 7/7. */
export function runProgress(dag: TaskGroup | undefined): { done: number; total: number } {
    const tasks = dag?.tasks ?? [];
    const cancelled = dag?.status === "cancelled";
    const finished = tasks.filter((t) => t.state === "done" || (t.state === "skipped" && !cancelled));
    return { done: finished.length, total: tasks.length };
}

// leadStandingBy reports a lead sitting at its prompt while its run's plan executes: between wakes it only waits
// for the engine, and the roster's folding of waiting into working would read that as busy.
export function leadStandingBy(agent: Pick<AgentVM, "atPrompt">, run: RunInfo): boolean {
    const status = run.dag?.status;
    return agent.atPrompt === true && run.dag != null && status !== "done" && status !== "cancelled";
}

// states in which the engine has a session or command at work: tasks.state, planreview.state, final.state.
// A preparing task is making its lane tree and running Setup (15-60 s): the lead is idle through it.
const TASK_IN_FLIGHT = new Set(["running", "reviewing", "verifying", "preparing"]);
const PLAN_REVIEW_IN_FLIGHT = "reviewing";
const FINAL_IN_FLIGHT = new Set(["checking", "final", "verifying"]);

// runEngineBusy reports the engine at work on a run while its lead may be idle: a worker or reviewer on a task, a
// merge under Verify, the plan's review, or the final stage. A task waiting on a judgment does not count.
export function runEngineBusy(run: RunInfo): boolean {
    const dag = run.dag;
    if (dag == null) {
        return false;
    }
    return (
        (dag.tasks ?? []).some((t) => TASK_IN_FLIGHT.has(t.state)) ||
        dag.planreview?.state === PLAN_REVIEW_IN_FLIGHT ||
        FINAL_IN_FLIGHT.has(dag.final?.state ?? "")
    );
}
