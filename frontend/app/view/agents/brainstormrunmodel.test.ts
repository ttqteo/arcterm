// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { closesRun, closeTarget, runClose, runCloseText, runStepView, runTreeText } from "./brainstormrunmodel";
import type { RunInfo } from "./runlineage";

const BLOCKED_ID = "9c6eb723-1111-4222-8333-444455556666";
const LANDED_ID = "95585dce-1111-4222-8333-444455556666";

function tasks(done: number, total: number): TaskNode[] {
    return Array.from(
        { length: total },
        (_, i) => ({ id: `t-${i + 1}`, state: i < done ? "done" : "running" }) as TaskNode
    );
}

function runOf(
    runId: string,
    opts: { done: number; total: number; final?: FinalStage; land?: RunLand; status?: string }
): RunInfo {
    return {
        runId,
        channelId: "ch",
        title: "Detector engine",
        project: "siem",
        status: opts.status ?? "executing",
        landPath: `C:\\land\\${runId}`,
        base: "main",
        land: opts.land,
        dag: {
            oid: "dag",
            runid: runId,
            status: "executing",
            tasks: tasks(opts.done, opts.total),
            final: opts.final,
        } as TaskGroup,
    };
}

describe("runStepView", () => {
    it("reads 9c6eb723 as built but held by its failed final, with the board's copy", () => {
        const run = runOf(BLOCKED_ID, { done: 10, total: 10, final: { state: "failed", round: 2 } });
        const v = runStepView(BLOCKED_ID, run, true);
        expect(v.state).toBe("final-failed");
        expect(v.headline).toBe("The run built every task, but its final check failed");
        expect(v.detail).toBe(
            "All 10 tasks landed on wave/9c6eb723. The final check failed in round 2, so nothing has merged into main yet. The run shows what failed and reruns the check."
        );
        expect(v.tree).toBe("final failed");
        expect(v.merged).toBe(false);
        expect(v.canClose).toBe(false);
        expect(v.round).toBe(2);
        expect({ done: v.done, total: v.total }).toEqual({ done: 10, total: 10 });
    });

    it("says how many tasks landed when a failed final came before all of them did", () => {
        const run = runOf(BLOCKED_ID, { done: 9, total: 10, final: { state: "failed", round: 1 } });
        const v = runStepView(BLOCKED_ID, run, true);
        expect(v.headline).toBe("The run’s final check failed");
        expect(v.detail.startsWith("9 of 10 tasks landed on wave/9c6eb723.")).toBe(true);
    });

    it("reads the final from the digest when the dag carries none", () => {
        const run = runOf(BLOCKED_ID, { done: 10, total: 10 });
        run.digest = { final: { state: "failed", round: 3 } } as DagStatusDigest;
        expect(runStepView(BLOCKED_ID, run, true)).toMatchObject({ state: "final-failed", round: 3 });
    });

    it("reads 95585dce, landed at a sha with its final passed, as merged and closable", () => {
        const run = runOf(LANDED_ID, {
            done: 11,
            total: 11,
            status: "done",
            final: { state: "passed", round: 1 },
            land: { state: "landed", commit: "7867142f00d" },
        });
        const v = runStepView(LANDED_ID, run, true);
        expect(v.state).toBe("merged");
        expect(v.headline).toBe("Built and merged into main at 7867142");
        expect(v.sha).toBe("7867142");
        expect(v.merged).toBe(true);
        expect(v.canClose).toBe(true);
        expect(v.closeWarn).toBeNull();
        expect(v.tree).toBe("merged");
    });

    it("lets a merged run with an unverified final close, after a warning", () => {
        const run = runOf(LANDED_ID, {
            done: 11,
            total: 11,
            status: "done",
            final: { state: "unverified", round: 1 },
            land: { state: "landed", commit: "7867142f00d" },
        });
        const v = runStepView(LANDED_ID, run, true);
        expect(v.state).toBe("merged");
        expect(v.merged).toBe(true);
        expect(v.canClose).toBe(true);
        expect(v.closeWarn).toMatch(/could not verify everything/);
    });

    it("warns too when a merged run's final failed", () => {
        const run = runOf(LANDED_ID, {
            done: 11,
            total: 11,
            status: "done",
            final: { state: "failed", round: 2 },
            land: { state: "landed", commit: "7867142f00d" },
        });
        const v = runStepView(LANDED_ID, run, true);
        expect(v.canClose).toBe(true);
        expect(v.closeWarn).toMatch(/did not pass/);
    });

    it("never reads merged from a passed final alone: the land decides", () => {
        const run = runOf(LANDED_ID, { done: 11, total: 11, status: "done", final: { state: "passed", round: 1 } });
        const v = runStepView(LANDED_ID, run, true);
        expect(v.merged).toBe(false);
        expect(v.canClose).toBe(false);
    });

    it("falls back to its base when the run names no base branch", () => {
        const run = {
            ...runOf(LANDED_ID, {
                done: 1,
                total: 1,
                land: { state: "landed", commit: "abcdef123" },
                final: { state: "passed", round: 1 },
            }),
            base: undefined,
        };
        expect(runStepView(LANDED_ID, run, true).headline).toBe("Built and merged into its base at abcdef1");
    });

    it("reads a run Arc has loaded and cannot find as missing", () => {
        const v = runStepView(BLOCKED_ID, undefined, true);
        expect(v.state).toBe("missing");
        expect(v.headline).toBe("Arc can’t find run 9c6eb723");
        expect(v.tree).toBe("not found");
        expect(v.canClose).toBe(false);
    });

    it("reads a run still loading as loading, with no tree text", () => {
        const v = runStepView(BLOCKED_ID, undefined, false);
        expect(v.state).toBe("loading");
        expect(v.tree).toBe("");
        expect(v.canClose).toBe(false);
    });

    it("names the other states in the tree", () => {
        const at = (opts: Parameters<typeof runOf>[1]) => runStepView(BLOCKED_ID, runOf(BLOCKED_ID, opts), true);
        expect(at({ done: 3, total: 10 }).tree).toBe("building 3/10");
        expect(at({ done: 10, total: 10, final: { state: "checking", round: 1 } }).tree).toBe("final check");
        expect(at({ done: 10, total: 10, land: { state: "held", reason: "the checkout is dirty" } }).tree).toBe(
            "land held"
        );
        expect(at({ done: 10, total: 10, land: { state: "pending" } }).tree).toBe("landing");
        expect(at({ done: 3, total: 10, status: "cancelled" }).tree).toBe("cancelled");
        expect(at({ done: 0, total: 0, status: "planning" }).tree).toBe("planning");
    });

    it("reads a paused run as paused, not building, and says who resumes it", () => {
        const run = { ...runOf(BLOCKED_ID, { done: 0, total: 7, status: "paused" }), pausedBy: "manual" };
        const v = runStepView(BLOCKED_ID, run, true);
        expect(v.state).toBe("paused");
        expect(v.tree).toBe("paused 0/7");
        expect(v.headline).toBe("The run is paused: 0 of 7 tasks landed");
        expect(v.detail).toContain("until you resume it");
        expect(v.canClose).toBe(false);
        const auto = { ...runOf(BLOCKED_ID, { done: 0, total: 0, status: "paused" }), pausedBy: "auto" };
        expect(runStepView(BLOCKED_ID, auto, true)).toMatchObject({ state: "paused", tree: "paused" });
    });

    it("reads a landed run whose leftover dag the engine closed as merged, not cancelled", () => {
        const run = runOf(BLOCKED_ID, { done: 9, total: 10, status: "done", land: { state: "landed" } });
        run.dag = { ...run.dag, status: "cancelled" } as TaskGroup;
        expect(runStepView(BLOCKED_ID, run, true).state).toBe("merged");
        const cancelled = runOf(BLOCKED_ID, { done: 3, total: 10 });
        cancelled.dag = { ...cancelled.dag, status: "cancelled" } as TaskGroup;
        expect(runStepView(BLOCKED_ID, cancelled, true).state).toBe("cancelled");
    });
});

describe("runStepView of a quick run", () => {
    const quick = (status: string): RunInfo => ({
        runId: LANDED_ID,
        channelId: "ch",
        title: "Council regions",
        project: "arcterm",
        status,
        mode: "quick",
        base: "main",
    });

    it("reads a done quick run, which never has a dag, as done and closable instead of planning", () => {
        const v = runStepView(LANDED_ID, quick("done"), true);
        expect(v.state).toBe("done");
        expect(v.tree).toBe("done");
        expect(v.canClose).toBe(true);
        expect(v.merged).toBe(false);
    });

    it("reads a quick run at work as working, and one waiting on the person as blocked", () => {
        expect(runStepView(LANDED_ID, quick("executing"), true).tree).toBe("working");
        expect(runStepView(LANDED_ID, quick("blocked"), true).tree).toBe("blocked");
        expect(runStepView(LANDED_ID, quick("cancelled"), true).tree).toBe("cancelled");
        expect(runStepView(LANDED_ID, quick("paused"), true).tree).toBe("paused");
    });
});

describe("runClose", () => {
    const landed = (tasks: Partial<DagTaskDigest>[]) => {
        const run = runOf(LANDED_ID, {
            done: 2,
            total: 2,
            status: "done",
            final: { state: "unverified", round: 1 },
            land: { state: "landed", commit: "7867142f00d" },
        });
        run.digest = { tasks } as DagStatusDigest;
        return run;
    };

    it("accepts a done run, names its left-behind trees and its open sessions", () => {
        const run = landed([{ taskid: "t-1" }, { taskid: "t-2", humanactions: ["retry-cleanup"] }]);
        const c = runClose(run, ["tab-a", "tab-b"]);
        expect(c).toEqual({ ack: true, cleanup: ["t-2"], tabIds: ["tab-a", "tab-b"] });
        expect(closesRun(c)).toBe(true);
        expect(runCloseText(c)).toBe(
            " It also ends the run’s 2 open sessions and removes the 1 worktree its cleanup left."
        );
    });

    it("leaves the run alone, and the button's old name, when nothing of it is left open", () => {
        const c = runClose(landed([{ taskid: "t-1" }]), []);
        expect(c.ack).toBe(true);
        expect(closesRun(c)).toBe(false);
        expect(runCloseText(c)).toBe("");
    });

    it("never accepts a run that is not done, nor one it cannot read", () => {
        expect(runClose(runOf(LANDED_ID, { done: 1, total: 2 }), []).ack).toBe(false);
        expect(runClose(undefined, ["tab-a"])).toEqual({ ack: false, cleanup: [], tabIds: ["tab-a"] });
    });
});

describe("runTreeText", () => {
    it("puts the run's state ahead of the short run id", () => {
        expect(runTreeText(BLOCKED_ID, { tree: "final failed" })).toBe("final failed · run 9c6eb723");
    });

    it("reads the run id alone while the run loads", () => {
        expect(runTreeText(BLOCKED_ID, { tree: "" })).toBe("run 9c6eb723");
    });
});

describe("closeTarget", () => {
    it("deletes the brainstorm folder, never the canvas", () => {
        expect(closeTarget("C:\\code\\siem", "engine-rule-severity")).toEqual({
            ok: true,
            path: "C:\\code\\siem\\.superpowers\\brainstorm\\engine-rule-severity",
        });
        expect(closeTarget("/home/k/siem", "topic")).toEqual({
            ok: true,
            path: "/home/k/siem/.superpowers/brainstorm/topic",
        });
    });

    for (const bad of ["..", "a/b", "a\\b", "", "."]) {
        it(`refuses the topic ${JSON.stringify(bad)}`, () => {
            const r = closeTarget("C:\\code\\siem", bad);
            expect("reason" in r && r.reason).toContain(`“${bad}”`);
        });
    }
});
