// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Every way into the Diff surface from elsewhere in the cockpit. One helper rather than a sequence
// each caller assembles, because the file link and the change-list load have to name the scope with
// the same string: a link built from a different one is silently never claimed, and the surface opens
// on its first file instead of the one that was clicked.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { landOn } from "@/app/view/jarvis/returnsurface";
import { fireAndForget } from "@/util/util";
import type { AgentsViewModel } from "./agents";
import { selectCompareRow, setCompareRefs } from "./comparestore";
import { panelAppliedKeyAtom } from "./difflayout";
import { rangeChoiceFor } from "./diffrangechoice";
import { defaultRangeFor, scopeKey, type DiffOrigin, type DiffScope } from "./diffscope";
import { requestFileLink } from "./filesstore";
import { nameSubject } from "./githistorystore";
import { HISTORY_RPC_TIMEOUT_MS } from "./historyquery";
import { endedRowRunId, endedVerifierOf, endedWorkerId, isFinishedRowId, type RunInfo } from "./runlineage";
import { loadFinishedFacts } from "./runlineagestore";
import { runTree } from "./runmodel";

// runtime is the AgentVM's `agent` field: a Claude agent (absent = claude) opens on its own edits, or on the session
// range once the person chose it; any other runtime has only the session range.
export function agentDiffScope(agentId: string, label: string, runtime?: string): DiffScope {
    const origin: DiffOrigin = { kind: "agent", id: agentId, runtime };
    return { repo: { origin, label }, range: defaultRangeFor(origin, rangeChoiceFor(agentId)) };
}

// baseCommit is optional because a run may have none: it degrades to "" — the live HEAD diff — which
// is what the change-list loader treats as "no anchor". Defaulting here rather than at each call site
// keeps that guarantee in one tested place. headCommit bounds a landed run at its own tip; absent or "" reads up to
// HEAD, under the unbounded key its review marks were saved with.
export function runDiffScope(runId: string, cwd: string, baseCommit?: string, headCommit?: string): DiffScope {
    const origin: DiffOrigin = headCommit
        ? { kind: "run", runId, cwd, baseCommit: baseCommit ?? "", headCommit }
        : { kind: "run", runId, cwd, baseCommit: baseCommit ?? "" };
    return { repo: { origin, label: `run ${runId.slice(0, 8)}` }, range: defaultRangeFor(origin) };
}

// a run's changes live where its lanes landed: its own branch tree when it has one, else the checkout
export function diffScopeOfRun(run: Pick<Run, "id" | "projectpath" | "landpath" | "land" | "basecommit">): DiffScope {
    return runDiffScope(run.id, runTree(run), run.basecommit);
}

// The checkout's repo root, which git lists as the main worktree. A project can be a subfolder of its repo, and the
// readers diff --relative to their cwd, so reading a landed run from the project would drop what it changed elsewhere.
async function checkoutRoot(projectPath: string): Promise<string | undefined> {
    try {
        const res = await RpcApi.GitListWorktreesCommand(TabRpcClient, { cwd: projectPath });
        return res?.worktrees?.find((wt) => wt.ismain)?.path;
    } catch (e) {
        console.warn("reading the repo root of", projectPath, e);
        return undefined;
    }
}

// A land is a --no-ff merge, so its second parent is the run branch's tip; one parent means the land commit is the
// tip itself (a fast-forward, or a hand-merge mergedCommit recorded as the tip). "" = unbounded.
export function landedRunTip(
    landCommit: string | undefined,
    parents: string[] | undefined,
    endCommit: string | undefined
): string {
    if (landCommit && parents != null && parents.length >= 2) {
        return parents[1];
    }
    if (landCommit && parents?.length === 1) {
        return landCommit;
    }
    return endCommit ?? "";
}

// A commit that no longer resolves (gc'd, shallow clone) falls back rather than failing the diff.
async function commitParents(cwd: string, commit: string | undefined): Promise<string[] | undefined> {
    if (!commit) {
        return undefined;
    }
    try {
        const h = await RpcApi.GitHistoryCommand(
            TabRpcClient,
            { cwd, ref: commit, limit: 1 },
            { timeout: HISTORY_RPC_TIMEOUT_MS }
        );
        if (h.failure) {
            console.warn("reading the parents of commit", commit, h.failure);
            return undefined;
        }
        return h.commits?.[0]?.parents;
    } catch (e) {
        console.warn("reading the parents of commit", commit, e);
        return undefined;
    }
}

// A landed run's tree is removed, and its commits are merged into the checkout. Its tree was a worktree of the whole
// repo, so the checkout is read from its repo root, bounded at the run's own tip so later commits are not counted.
export async function openRunDiff(model: AgentsViewModel, run: Run, file?: string): Promise<void> {
    let scope = diffScopeOfRun(run);
    if (run.land?.state === "landed") {
        const root = (await checkoutRoot(run.projectpath)) ?? runTree(run);
        const parents = await commitParents(root, run.land.commit);
        const tip = landedRunTip(run.land.commit, parents, run.endcommit);
        scope = runDiffScope(run.id, root, run.basecommit, tip);
    }
    openDiff(model, scope, file);
}

// A finished row is one a run's worker left behind: a done task's (`ended:<run>:<task>`) and the ended verifier's
// (`ended:<run>:verifier:<id>`). Its Changes are read from a commit, not from a worktree that is gone.
export interface LandedTask {
    id: string;
    label: string;
}

// why a done task's list is only the files its run sealed, counts and no diffs: its lane's tip has not merged yet, the
// engine recorded no commit for it, or the commit does not resolve in the checkout (gc'd, another clone)
export type SealedWhy = "unmerged" | "unrecorded" | "gone";

export type FinishedRange =
    // a done task's lane landed as one squash commit (parent..commit); landed is the lane's tasks it carried, in order
    | { kind: "commit"; runId: string; taskId: string; commit: string; landed: LandedTask[] }
    // the ended verifier's row: the run's base to the commit its Final round verified
    | { kind: "verified"; runId: string; base: string; commit: string; round: number }
    | { kind: "sealed"; runId: string; taskId: string; why: SealedWhy; commit?: string }
    // nothing to read: the verifier row before Final recorded a commit, which keeps its empty list
    | { kind: "none" };

// a lane is [first … tip] in dag order; the tip, where the engine records the squash, is its last task not skipped
function laneOfTask(info: Pick<RunInfo, "dag" | "digest">, taskId: string): TaskNode[] {
    const tasks = info.dag?.tasks ?? [];
    const lane = info.digest?.lanes?.find((l) => l.includes(taskId)) ?? [taskId];
    return lane.flatMap((id) => tasks.filter((t) => t.id === id)).filter((t) => t.state !== "skipped");
}

// the commit a done task's work landed as: its lane tip's entry in the digest's landed commits. Main records one squash
// per lane and only on the tip, so a task earlier in its lane reads the tip's; "" while the tip has not merged
function landedCommitOf(
    info: Pick<RunInfo, "dag" | "digest">,
    taskId: string
): { lane: TaskNode[]; commit: string; merged: boolean } {
    const lane = laneOfTask(info, taskId);
    const tip = lane.at(-1);
    const commit = tip ? (info.digest?.report?.commits?.find((c) => c.taskid === tip.id)?.commit ?? "") : "";
    return { lane, commit, merged: tip?.merged === true };
}

export interface FinishedFacts {
    run: Pick<Run, "basecommit" | "projectpath" | "landpath" | "land">;
    info: RunInfo;
}

// finishedRowRange is what a finished row's Changes read, and what Open on Diff opens, from the lead's run and its dag:
// pure, so the list and the button name one range. A commit's parent is the git read's (readFinishedRow); undefined for
// any other row, which is read as any agent is.
export function finishedRowRange(id: string, facts: FinishedFacts): FinishedRange | undefined {
    const { run, info } = facts;
    if (!isFinishedRowId(id) || endedRowRunId(id) !== info.runId) {
        return undefined;
    }
    if (endedVerifierOf(info, id) != null) {
        const final = info.dag?.final;
        return final?.commit && run.basecommit
            ? { kind: "verified", runId: info.runId, base: run.basecommit, commit: final.commit, round: final.round }
            : { kind: "none" };
    }
    const task = info.dag?.tasks?.find((t) => endedWorkerId(info.runId, t.id) === id);
    if (task == null) {
        return undefined;
    }
    const { lane, commit, merged } = landedCommitOf(info, task.id);
    const sealed = { kind: "sealed", runId: info.runId, taskId: task.id } as const;
    if (!merged) {
        return { ...sealed, why: "unmerged" };
    }
    if (!commit) {
        return { ...sealed, why: "unrecorded" };
    }
    return {
        kind: "commit",
        runId: info.runId,
        taskId: task.id,
        commit,
        landed: lane.map((t) => ({ id: t.id, label: t.label ?? "" })),
    };
}

// what makes a finished row's read go stale: a lane's tip merging or its commit being recorded, a new Final round's
// commit. The rail reads the row again when it changes.
export function finishedRowKey(id: string, info: RunInfo | undefined): string {
    if (info == null || !isFinishedRowId(id) || endedRowRunId(id) !== info.runId) {
        return "";
    }
    if (endedVerifierOf(info, id) != null) {
        const final = info.dag?.final;
        return `${final?.round ?? ""}|${final?.commit ?? ""}`;
    }
    const task = info.dag?.tasks?.find((t) => endedWorkerId(info.runId, t.id) === id);
    const { commit, merged } = task ? landedCommitOf(info, task.id) : { commit: "", merged: false };
    return `${merged ? "merged" : ""}|${commit}`;
}

// a finished row's range as it is read: list is the git read to make (base..end at the run's checkout root); a commit
// whose parent does not resolve is read as sealed, saying so
export interface FinishedRead {
    range: FinishedRange;
    list?: { cwd: string; base: string; end: string };
}

export async function readFinishedRow(id: string): Promise<FinishedRead | undefined> {
    const runId = isFinishedRowId(id) ? endedRowRunId(id) : undefined;
    const facts = runId ? await loadFinishedFacts(runId) : undefined;
    const range = facts ? finishedRowRange(id, facts) : undefined;
    if (facts == null || range == null) {
        return undefined;
    }
    if (range.kind === "sealed" || range.kind === "none") {
        return { range };
    }
    const root = (await checkoutRoot(facts.run.projectpath)) ?? runTree(facts.run);
    if (range.kind === "verified") {
        return { range, list: { cwd: root, base: range.base, end: range.commit } };
    }
    const parent = (await commitParents(root, range.commit))?.[0];
    if (!parent) {
        return {
            range: { kind: "sealed", runId: range.runId, taskId: range.taskId, why: "gone", commit: range.commit },
        };
    }
    return { range, list: { cwd: root, base: parent, end: range.commit } };
}

// Open on Diff for a finished row: the very range its Changes list was read at (FinishedRead.list), so the button
// opens at once, with no second read
export function openFinishedRange(
    model: AgentsViewModel,
    runId: string,
    list: { cwd: string; base: string; end: string },
    file?: string
): void {
    openDiff(model, runDiffScope(runId, list.cwd, list.base, list.end), file);
}

export function projectDiffScope(name: string, path: string): DiffScope {
    const origin: DiffOrigin = { kind: "project", name, path };
    return { repo: { origin, label: name }, range: defaultRangeFor(origin) };
}

// The file link is requested before the surface switch because the surface's mount triggers the load
// that consumes it. The history store is told which subject this names after the link (a subject already shown settles
// at once, and claims it) and before the scope is set: it opens as new, on its default row, and a commit the caller
// shows next (showInLog) is chosen after that.
export function openDiff(model: AgentsViewModel, scope: DiffScope, file?: string): void {
    if (file) {
        requestFileLink(scopeKey(scope), file);
    }
    nameSubject(scopeKey(scope));
    globalStore.set(model.diffScopeAtom, scope);
    // the caller named what to see, so the panel opens on the tab that subject calls for even if it was shown before
    globalStore.set(panelAppliedKeyAtom, "");
    landOn(model.surfaceAtom, "files");
}

// the whole branch on the Diff surface: a compare from the default branch it left (merge-base form, what the branch
// introduced), returning to the scope's own range on leaving it. `select` is a commit of that range to open on;
// setCompareRefs resets the selection to the aggregate before its reads, so the commit is chosen after it resolves.
export function openBranchDiff(
    model: AgentsViewModel,
    scope: DiffScope,
    cwd: string,
    base: string,
    head: string,
    select?: string
): void {
    openDiff(model, { ...scope, range: { kind: "compare", base, head, form: "mergebase", from: scope.range } });
    fireAndForget(async () => {
        await setCompareRefs(cwd, base, head);
        if (select) {
            await selectCompareRow(cwd, select);
        }
    });
}
