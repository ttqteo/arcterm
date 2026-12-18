// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { atom } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";

const requestFileLink = vi.fn();
vi.mock("./filesstore", () => ({ requestFileLink: (...a: any[]) => requestFileLink(...a) }));
// the history store hears which subject a caller names (nameSubject), before the surface mounts
const nameSubject = vi.fn();
vi.mock("./githistorystore", () => ({ nameSubject: (...a: any[]) => nameSubject(...a) }));
const listWorktrees = vi.fn();
const gitHistory = vi.fn();
vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        GitListWorktreesCommand: (...a: any[]) => listWorktrees(...a),
        GitHistoryCommand: (...a: any[]) => gitHistory(...a),
    },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
// the object store a finished row's read loads its run and dag from, by oref
const objects = vi.hoisted(() => new Map<string, unknown>());
vi.mock("@/app/store/wos", async () => {
    const { atom } = await import("jotai");
    return {
        makeORef: (otype: string, oid: string) => `${otype}:${oid}`,
        getWaveObjectAtom: (oref: string) => atom(() => objects.get(oref) ?? null),
        getWaveObjectLoadingAtom: () => atom(false),
        loadAndPinWaveObject: async (oref: string) => objects.get(oref) ?? null,
    };
});

import {
    agentDiffScope,
    diffScopeOfRun,
    finishedRowKey,
    finishedRowRange,
    landedRunTip,
    openDiff,
    openFinishedRange,
    openRunDiff,
    readFinishedRow,
    runDiffScope,
} from "./agentdiffnav";
import { rangeChoiceAtom, setRangeChoice } from "./diffrangechoice";
import { scopeKey } from "./diffscope";
import { diffScopeAtom } from "./diffscopeatom";
import { finalStageId } from "./finalstage";
import { endedReviewerId, endedVerifierId, endedWorkerId, type RunInfo } from "./runlineage";
import { runDigestsAtom } from "./runlineagestore";

const surfaceAtom = atom("cockpit");
const model = { diffScopeAtom, surfaceAtom } as any;

describe("openDiff", () => {
    it("stores the scope and switches to the Diff surface", () => {
        const scope = agentDiffScope("a1", "jarvis-recall");
        openDiff(model, scope);
        expect(globalStore.get(diffScopeAtom)).toEqual(scope);
        expect(globalStore.get(surfaceAtom)).toBe("files");
    });

    // The link and the load must name the scope with the same string, or the request is never claimed
    // and the surface opens on its first file instead of the one that was clicked.
    it("requests the file link under the same key the loader will use", () => {
        requestFileLink.mockClear();
        const scope = runDiffScope("r1", "/repo", "9f2c1de");
        openDiff(model, scope, "pkg/jarvis/evidence.go");
        expect(requestFileLink).toHaveBeenCalledWith(scopeKey(scope), "pkg/jarvis/evidence.go");
    });

    it("skips the link request when no file was named", () => {
        requestFileLink.mockClear();
        openDiff(model, agentDiffScope("a1", "jarvis-recall"));
        expect(requestFileLink).not.toHaveBeenCalled();
    });

    // The caller named what to see, so that subject opens as new (D2 of the Diff Log spec): the history store hears of
    // it before the surface mounts, or `showInLog` and the first read would settle it as the subject left behind.
    it("names the subject it opens to the history store, under the key the loader will use", () => {
        nameSubject.mockClear();
        const scope = agentDiffScope("a1", "jarvis-recall");
        openDiff(model, scope);
        expect(nameSubject).toHaveBeenCalledTimes(1);
        expect(nameSubject).toHaveBeenCalledWith(scopeKey(scope));
    });

    it("names it after the file link, so a settle at once can claim the link, and before the scope is set", () => {
        nameSubject.mockReset();
        requestFileLink.mockClear();
        const scopeWhenNamed: unknown[] = [];
        nameSubject.mockImplementation(() => scopeWhenNamed.push(globalStore.get(diffScopeAtom)));
        globalStore.set(diffScopeAtom, null);
        const scope = runDiffScope("r1", "/repo", "9f2c1de");
        openDiff(model, scope, "pkg/jarvis/evidence.go");
        expect(requestFileLink).toHaveBeenCalledTimes(1);
        expect(nameSubject).toHaveBeenCalledTimes(1);
        expect(requestFileLink.mock.invocationCallOrder[0]).toBeLessThan(nameSubject.mock.invocationCallOrder[0]);
        // the stored scope was still empty when the subject was named
        expect(scopeWhenNamed).toEqual([null]);
        expect(globalStore.get(diffScopeAtom)).toEqual(scope);
        nameSubject.mockReset();
    });

    it("opens a run on the run range", () => {
        expect(runDiffScope("r1", "/repo", "9f2c1de").range).toEqual({
            kind: "run",
            runId: "r1",
            baseCommit: "9f2c1de",
        });
    });

    it("carries the run's directory and base commit, which exist nowhere else to be re-resolved", () => {
        expect(runDiffScope("r1", "/repo", "9f2c1de").repo.origin).toEqual({
            kind: "run",
            runId: "r1",
            cwd: "/repo",
            baseCommit: "9f2c1de",
        });
    });

    // a run landing on its own branch did its work in that tree; the checkout holds the human's edits
    it("diffs a run where its lanes landed", () => {
        const run = { id: "r3", projectpath: "/repo", basecommit: "9f2c1de" } as Run;
        expect(diffScopeOfRun(run).repo.origin).toMatchObject({ cwd: "/repo" });
        const landed = { ...run, landpath: "/repo/.waveterm/worktrees/r3" } as Run;
        expect(diffScopeOfRun(landed)).toEqual(runDiffScope("r3", "/repo/.waveterm/worktrees/r3", "9f2c1de"));
    });

    it("degrades a missing base commit to the live diff rather than undefined", () => {
        expect(runDiffScope("r2", "/repo").repo.origin).toEqual({
            kind: "run",
            runId: "r2",
            cwd: "/repo",
            baseCommit: "",
        });
    });

    // an unbounded run keeps the origin and range it always had, so its review marks stay under the same key
    it("bounds a landed run at its tip, and leaves an unbounded one without the field", () => {
        const bounded = runDiffScope("r5", "/repo", "9f2c1de", "c0ffee1");
        expect(bounded.repo.origin).toEqual({
            kind: "run",
            runId: "r5",
            cwd: "/repo",
            baseCommit: "9f2c1de",
            headCommit: "c0ffee1",
        });
        expect(bounded.range).toEqual({ kind: "run", runId: "r5", baseCommit: "9f2c1de", headCommit: "c0ffee1" });
        expect(runDiffScope("r5", "/repo", "9f2c1de", "").repo.origin).not.toHaveProperty("headCommit");
        expect(runDiffScope("r5", "/repo", "9f2c1de", "").range).not.toHaveProperty("headCommit");
    });
});

// A Claude agent's Diff opens on what the agent itself edited; the person's choice of the session range outlives the
// surface (diffrangechoice.ts), and any other runtime has only the session range.
describe("agentDiffScope", () => {
    afterEach(() => globalStore.set(rangeChoiceAtom, {}));

    it("opens a Claude agent on its edits, absent runtime meaning claude", () => {
        expect(agentDiffScope("a1", "n").range).toEqual({ kind: "edits", agentId: "a1" });
        expect(agentDiffScope("a1", "n", "claude").range).toEqual({ kind: "edits", agentId: "a1" });
    });

    it("carries the runtime on the agent's origin", () => {
        expect(agentDiffScope("a1", "n", "pi").repo.origin).toEqual({ kind: "agent", id: "a1", runtime: "pi" });
    });

    it("opens a Claude agent on its session range once the person chose it", () => {
        setRangeChoice("a1", "session");
        expect(agentDiffScope("a1", "n", "claude").range).toEqual({ kind: "session", agentId: "a1" });
        // the choice is per agent
        expect(agentDiffScope("a2", "n", "claude").range).toEqual({ kind: "edits", agentId: "a2" });
        setRangeChoice("a1", "edits");
        expect(agentDiffScope("a1", "n", "claude").range).toEqual({ kind: "edits", agentId: "a1" });
    });

    it("opens a pi agent on its session range, choice or not", () => {
        expect(agentDiffScope("a1", "n", "pi").range).toEqual({ kind: "session", agentId: "a1" });
        setRangeChoice("a1", "edits");
        expect(agentDiffScope("a1", "n", "pi").range).toEqual({ kind: "session", agentId: "a1" });
    });
});

// a land is a --no-ff merge, so the run branch's tip is its second parent; the tip is what bounds the run's diff
describe("landedRunTip", () => {
    it("takes the second parent of a merge land", () => {
        expect(landedRunTip("land1", ["main1", "tip1"], "end1")).toBe("tip1");
    });
    it("takes the land commit itself when it has one parent (a fast-forward)", () => {
        expect(landedRunTip("land1", ["main1"], "end1")).toBe("land1");
    });
    it("falls back to the run's end commit, then to unbounded", () => {
        expect(landedRunTip("land1", undefined, "end1")).toBe("end1");
        expect(landedRunTip(undefined, undefined, "end1")).toBe("end1");
        expect(landedRunTip(undefined, undefined, undefined)).toBe("");
        expect(landedRunTip("land1", [], undefined)).toBe("");
    });
});

// landing removes the run's tree; its commits are then in the checkout, and the tree was a worktree of the whole
// repository even when the project is a subfolder of it
describe("openRunDiff", () => {
    const run = { id: "r4", projectpath: "C:/SIEM/webapp", landpath: "C:/arc-wt/r4", basecommit: "9f2c1de" } as Run;
    const landed = { ...run, endcommit: "end9", land: { state: "landed", commit: "land1" } } as Run;
    const repoRoot = {
        worktrees: [
            { path: "C:/arc-wt/other", branch: "wave/x" },
            { path: "C:/SIEM", branch: "main", ismain: true },
        ],
    };

    it("opens a landed run on the checkout's repo root, bounded at its tip", async () => {
        listWorktrees.mockResolvedValueOnce(repoRoot);
        gitHistory.mockResolvedValueOnce({ commits: [{ hash: "land1", parents: ["main1", "tip1"] }] });
        await openRunDiff(model, landed);
        expect(listWorktrees).toHaveBeenLastCalledWith({}, { cwd: "C:/SIEM/webapp" });
        expect(gitHistory).toHaveBeenLastCalledWith(
            {},
            { cwd: "C:/SIEM", ref: "land1", limit: 1 },
            { timeout: 15_000 }
        );
        expect(globalStore.get(diffScopeAtom)).toEqual(runDiffScope("r4", "C:/SIEM", "9f2c1de", "tip1"));
    });

    it("falls back to the project when the repo root cannot be read", async () => {
        listWorktrees.mockRejectedValueOnce(new Error("boom"));
        gitHistory.mockResolvedValueOnce({ commits: [{ hash: "land1", parents: ["main1", "tip1"] }] });
        await openRunDiff(model, landed);
        expect(globalStore.get(diffScopeAtom)).toEqual(runDiffScope("r4", "C:/SIEM/webapp", "9f2c1de", "tip1"));
    });

    it("falls back to the run's end commit when the land commit's parents cannot be read", async () => {
        listWorktrees.mockResolvedValueOnce(repoRoot);
        gitHistory.mockResolvedValueOnce({ commits: [], failure: { command: "git log", exitcode: 128, stderr: "" } });
        await openRunDiff(model, landed);
        expect(globalStore.get(diffScopeAtom)).toEqual(runDiffScope("r4", "C:/SIEM", "9f2c1de", "end9"));
    });

    it("opens a landed run with no land commit and no end commit unbounded", async () => {
        listWorktrees.mockResolvedValueOnce(repoRoot);
        gitHistory.mockClear();
        await openRunDiff(model, { ...run, land: { state: "landed" } } as Run);
        expect(gitHistory).not.toHaveBeenCalled();
        expect(globalStore.get(diffScopeAtom)).toEqual(runDiffScope("r4", "C:/SIEM", "9f2c1de"));
    });

    it("opens a run not yet landed on its landing tree, without asking git", async () => {
        listWorktrees.mockClear();
        gitHistory.mockClear();
        await openRunDiff(model, run);
        expect(listWorktrees).not.toHaveBeenCalled();
        expect(gitHistory).not.toHaveBeenCalled();
        expect(globalStore.get(diffScopeAtom)).toEqual(runDiffScope("r4", "C:/arc-wt/r4", "9f2c1de"));
    });
});

// A finished row's Changes read the commit its lane landed as. The engine records one squash commit per lane, on the
// lane's tip only (digest.report.commits), so a task earlier in its lane reads its tip's.
describe("finishedRowRange", () => {
    const run = { id: "r1", projectpath: "C:/src/demo/app", basecommit: "BASE" } as Run;
    const task = (id: string, label: string, o: Partial<TaskNode> = {}): TaskNode =>
        ({ id, label, state: "done", merged: true, ...o }) as TaskNode;
    // lane t-1 -> t-4 squashed as M (recorded on t-4, its tip), t-2 landed apart as M2, t-3 has not merged
    const facts = (
        o: {
            tasks?: TaskNode[];
            lanes?: string[][] | null;
            commits?: { taskid: string; commit: string }[];
            final?: Partial<FinalStage>;
        } = {}
    ) => ({
        run,
        info: {
            runId: "r1",
            dag: {
                id: "d1",
                tasks: o.tasks ?? [
                    task("t-1", "stats counters"),
                    task("t-2", "importer"),
                    task("t-3", "docs", { state: "running", merged: false }),
                    task("t-4", "stats command", { deps: ["t-1"] }),
                ],
                final: { state: "passed", round: 2, ...o.final },
            },
            digest: {
                ...(o.lanes === null ? {} : { lanes: o.lanes ?? [["t-1", "t-4"], ["t-2"], ["t-3"]] }),
                report: {
                    commits: o.commits ?? [
                        { taskid: "t-4", commit: "M" },
                        { taskid: "t-2", commit: "M2" },
                    ],
                },
            },
        } as unknown as RunInfo,
    });

    it("reads a lane's tip from the commit recorded on it, and lists the tasks the commit landed", () => {
        expect(finishedRowRange(endedWorkerId("r1", "t-4"), facts())).toEqual({
            kind: "commit",
            runId: "r1",
            taskId: "t-4",
            commit: "M",
            landed: [
                { id: "t-1", label: "stats counters" },
                { id: "t-4", label: "stats command" },
            ],
        });
    });

    it("reads a task earlier in its lane from the squash its lane's tip recorded", () => {
        expect(finishedRowRange(endedWorkerId("r1", "t-1"), facts())).toMatchObject({
            kind: "commit",
            taskId: "t-1",
            commit: "M",
            landed: [
                { id: "t-1", label: "stats counters" },
                { id: "t-4", label: "stats command" },
            ],
        });
    });

    it("reads a one-task lane from its own commit, and a dag with no lanes as one-task lanes", () => {
        expect(finishedRowRange(endedWorkerId("r1", "t-2"), facts())).toMatchObject({
            commit: "M2",
            landed: [{ id: "t-2" }],
        });
        expect(finishedRowRange(endedWorkerId("r1", "t-2"), facts({ lanes: null }))).toMatchObject({ commit: "M2" });
    });

    it("takes the last task not skipped as the tip, and leaves a skipped one out of what landed", () => {
        const tasks = [
            task("t-1", "a"),
            task("t-2", "b", { deps: ["t-1"] }),
            task("t-3", "c", { deps: ["t-2"], state: "skipped", merged: false }),
        ];
        expect(
            finishedRowRange(
                endedWorkerId("r1", "t-1"),
                facts({ tasks, lanes: [["t-1", "t-2", "t-3"]], commits: [{ taskid: "t-2", commit: "MS" }] })
            )
        ).toMatchObject({ kind: "commit", commit: "MS", landed: [{ id: "t-1" }, { id: "t-2" }] });
    });

    it("falls back to the sealed files when the lane's tip has not merged yet", () => {
        const tasks = [task("t-1", "a"), task("t-4", "b", { deps: ["t-1"], state: "running", merged: false })];
        expect(
            finishedRowRange(endedWorkerId("r1", "t-1"), facts({ tasks, lanes: [["t-1", "t-4"]], commits: [] }))
        ).toEqual({ kind: "sealed", runId: "r1", taskId: "t-1", why: "unmerged" });
    });

    it("falls back to the sealed files when no commit was recorded on the tip", () => {
        expect(finishedRowRange(endedWorkerId("r1", "t-4"), facts({ commits: [] }))).toEqual({
            kind: "sealed",
            runId: "r1",
            taskId: "t-4",
            why: "unrecorded",
        });
        // a commit recorded on an earlier task of the lane is not the squash
        expect(
            finishedRowRange(endedWorkerId("r1", "t-1"), facts({ commits: [{ taskid: "t-1", commit: "W1" }] }))
        ).toMatchObject({ kind: "sealed", why: "unrecorded" });
    });

    it("reads the ended verifier's row from the run's base to the commit the round verified, with its round", () => {
        const info = facts({ final: { verifierrunid: "v1", commit: "FINAL" } });
        expect(finishedRowRange(endedVerifierId("r1", "v1"), info)).toEqual({
            kind: "verified",
            runId: "r1",
            base: "BASE",
            commit: "FINAL",
            round: 2,
        });
    });

    it("keeps the verifier row's empty list while Final has no commit, or the run no base", () => {
        expect(finishedRowRange(endedVerifierId("r1", "v1"), facts({ final: { verifierrunid: "v1" } }))).toEqual({
            kind: "none",
        });
        const noBase = facts({ final: { verifierrunid: "v1", commit: "FINAL" } });
        expect(
            finishedRowRange(endedVerifierId("r1", "v1"), { ...noBase, run: { ...run, basecommit: "" } as Run })
        ).toEqual({
            kind: "none",
        });
    });

    it("reads nothing for any other row: the Final stage's, a plan reviewer's, a task the dag lacks", () => {
        const f = facts({ final: { verifierrunid: "v1", commit: "FINAL" } });
        expect(finishedRowRange(finalStageId("r1"), f)).toBeUndefined();
        expect(finishedRowRange(endedReviewerId("r1", "p1"), f)).toBeUndefined();
        expect(finishedRowRange(endedWorkerId("r1", "t-9"), f)).toBeUndefined();
        expect(finishedRowRange("5c1e9a4e-tab", f)).toBeUndefined();
        // a verifier of an earlier round is not the current one
        expect(finishedRowRange(endedVerifierId("r1", "v0"), f)).toBeUndefined();
    });

    it("keys a row by what changes its read: a lane's recorded commit, a verifier's round and commit", () => {
        const w = endedWorkerId("r1", "t-4");
        const before = finishedRowKey(w, facts({ commits: [] }).info);
        expect(finishedRowKey(w, facts().info)).not.toBe(before);
        const v = endedVerifierId("r1", "v1");
        const round2 = finishedRowKey(v, facts({ final: { verifierrunid: "v1", commit: "F2", round: 2 } }).info);
        expect(finishedRowKey(v, facts({ final: { verifierrunid: "v1", commit: "F3", round: 3 } }).info)).not.toBe(
            round2
        );
        expect(finishedRowKey(v, facts({ final: { verifierrunid: "v1", commit: "F2", round: 2 } }).info)).toBe(round2);
        expect(finishedRowKey("5c1e9a4e-tab", undefined)).toBe("");
    });
});

// the read resolves the commit's parent at the checkout root; Open on Diff opens the very range the list was read at
describe("readFinishedRow, openFinishedRange", () => {
    const root = { worktrees: [{ path: "C:/SIEM", branch: "main", ismain: true }] };
    const seed = (o: { commits?: { taskid: string; commit: string }[]; finalCommit?: string } = {}) => {
        objects.clear();
        objects.set("run:r7", { id: "r7", projectpath: "C:/SIEM/webapp", basecommit: "base000", dagoref: "d7" });
        objects.set("dag:d7", {
            id: "d7",
            tasks: [
                { id: "t-1", label: "a", state: "done", merged: true },
                { id: "t-4", label: "b", deps: ["t-1"], state: "done", merged: true },
            ],
            final: {
                state: "passed",
                round: 3,
                verifierrunid: "v7",
                ...(o.finalCommit ? { commit: o.finalCommit } : {}),
            },
        });
        globalStore.set(runDigestsAtom, {
            r7: { lanes: [["t-1", "t-4"]], report: { commits: o.commits ?? [{ taskid: "t-4", commit: "merge04" }] } },
        } as any);
        listWorktrees.mockResolvedValue(root);
    };

    it("reads a done worker's commit from its first parent at the checkout root", async () => {
        seed();
        gitHistory.mockResolvedValueOnce({ commits: [{ hash: "merge04", parents: ["main003"] }] });
        const read = await readFinishedRow(endedWorkerId("r7", "t-1"));
        expect(gitHistory).toHaveBeenLastCalledWith(
            {},
            { cwd: "C:/SIEM", ref: "merge04", limit: 1 },
            { timeout: 15_000 }
        );
        expect(read).toMatchObject({
            list: { cwd: "C:/SIEM", base: "main003", end: "merge04" },
            range: { kind: "commit" },
        });
    });

    it("falls back to the sealed files, saying the commit is gone, when it does not resolve", async () => {
        seed();
        gitHistory.mockResolvedValueOnce({ commits: [], failure: { command: "git log", exitcode: 128, stderr: "" } });
        expect(await readFinishedRow(endedWorkerId("r7", "t-4"))).toEqual({
            range: { kind: "sealed", runId: "r7", taskId: "t-4", why: "gone", commit: "merge04" },
        });
    });

    it("asks git nothing when the lane has no recorded commit, and reads the verifier row's range directly", async () => {
        seed({ commits: [], finalCommit: "final07" });
        gitHistory.mockClear();
        expect(await readFinishedRow(endedWorkerId("r7", "t-4"))).toEqual({
            range: { kind: "sealed", runId: "r7", taskId: "t-4", why: "unrecorded" },
        });
        expect(await readFinishedRow(endedVerifierId("r7", "v7"))).toEqual({
            range: { kind: "verified", runId: "r7", base: "base000", commit: "final07", round: 3 },
            list: { cwd: "C:/SIEM", base: "base000", end: "final07" },
        });
        expect(gitHistory).not.toHaveBeenCalled();
    });

    it("opens Open on Diff on the range the list was read at, at once", async () => {
        seed();
        gitHistory.mockResolvedValueOnce({ commits: [{ hash: "merge04", parents: ["main003"] }] });
        const read = await readFinishedRow(endedWorkerId("r7", "t-4"));
        globalStore.set(surfaceAtom, "agent");
        openFinishedRange(model, "r7", read!.list!);
        expect(globalStore.get(surfaceAtom)).toBe("files");
        expect(globalStore.get(diffScopeAtom)).toEqual(runDiffScope("r7", "C:/SIEM", "main003", "merge04"));
    });

    it("opens the verifier row on base..final, and names a file when one was clicked", async () => {
        seed({ finalCommit: "final07" });
        const read = await readFinishedRow(endedVerifierId("r7", "v7"));
        globalStore.set(surfaceAtom, "agent");
        requestFileLink.mockClear();
        openFinishedRange(model, "r7", read!.list!, "cmd/stats.go");
        const scope = runDiffScope("r7", "C:/SIEM", "base000", "final07");
        expect(globalStore.get(diffScopeAtom)).toEqual(scope);
        expect(requestFileLink).toHaveBeenCalledWith(scopeKey(scope), "cmd/stats.go");
    });
});
