// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { AgentVM } from "@/app/view/agents/agentsviewmodel";
import { taskStripLabel } from "@/app/view/agents/runstrip";
import { describe, expect, it } from "vitest";
import { attentionQueue } from "../orchestrate/attentionqueue";
import type { DigestState } from "../orchestrate/dagdigest";
import type { TaskWorkerView } from "../orchestrate/taskcorrelate";
import type { RunSettingsDraft } from "./runsettings";
import {
    autonomousResolvedNote,
    configLine,
    configNote,
    dockNext,
    dockShowsResult,
    doneBody,
    doneBodyHasDiff,
    fastTrackWord,
    finalStageEndable,
    finalStageRerunnable,
    landDock,
    launcherReading,
    orderedTasks,
    runGraphRef,
    sheetLandPlace,
    sheetLead,
    sheetStatus,
    taskRow,
    taskSectionMeta,
    withAheadTitle,
    type SheetRead,
    type SheetRowInput,
} from "./runsheetmodel";

import { PAUSED_BY_YOU_LABEL, PAUSED_LABEL } from "../agents/runstage";

const NOW = 10_000_000;
const MIN = 60_000;

function run(over: Partial<Run> = {}): Run {
    return {
        oid: "r1",
        version: 1,
        id: "3457abcd",
        goal: "fix every finding",
        runtime: "pi",
        model: "deepseek-v4-flash",
        mode: "orchestrator",
        orchestration: "engine",
        status: "executing",
        phases: [],
        workspaceid: "ws",
        projectpath: "/repo",
        createdts: NOW - 18 * MIN,
        dagoref: "d1",
        meta: {},
        ...over,
    } as Run;
}

function group(states: string[], over: Partial<TaskGroup> = {}): TaskGroup {
    return {
        oid: "d1",
        version: 3,
        id: "d1",
        runid: "3457abcd",
        channelid: "c1",
        parallelism: 2,
        tasks: states.map((state, i) => ({ id: `t-${i + 1}`, label: `task ${i + 1}`, state })),
        status: "running",
        failures: 0,
        createdts: 1,
        updatedts: 1,
        ...over,
    } as TaskGroup;
}

function digest(over: Partial<DagStatusDigest> = {}, counts: Partial<DagStatusCounts> = {}): DagStatusDigest {
    return {
        dagversion: 3,
        health: "healthy",
        counts: {
            total: 4,
            done: 2,
            running: 2,
            stalled: 0,
            dependencywaiting: 1,
            attention: 0,
            recoveredretry: 0,
            mergeready: 0,
            ...counts,
        },
        next: { kind: "parallelism-wait", blockingtaskids: ["t-1", "t-2"] },
        tasks: [],
        durations: { elapsedms: 18 * MIN },
        report: { workerms: 31 * MIN, answered: 0, forwarded: 0 },
        shape: { tasks: 4, lanes: 4, longestchain: 1 },
        ...over,
    };
}

function fresh(d: DagStatusDigest, over: Partial<DigestState> = {}): DigestState {
    return { digest: d, loading: false, stale: false, lastUpdatedTs: NOW - 3_000, ...over };
}

function read(over: Partial<SheetRead> = {}): SheetRead {
    return {
        run: run(),
        nowMs: NOW,
        dag: {
            digest: fresh(digest()),
            group: group(["running", "running", "done", "done"]),
            groupRead: "ready",
        },
        userAsks: [],
        workerAsking: false,
        survivors: 0,
        ...over,
    };
}

function ask(over: Partial<DagAskItem> = {}): DagAskItem {
    return {
        taskid: "t-1",
        askid: "a1",
        owner: "user",
        questions: [],
        blockoref: "block:x",
        ts: NOW - 40_000,
        ...over,
    };
}

describe("runGraphRef", () => {
    it("reads the graph only from the orchestrator that owns it", () => {
        expect(runGraphRef(run())).toBe("d1");
        expect(runGraphRef(run({ dagoref: "" }))).toBeNull();
        // a task's worker run carries its parent's dagoref
        expect(runGraphRef(run({ mode: "quick" }))).toBeNull();
    });
});

describe("sheetStatus", () => {
    // a lead the app restart stopped before it submitted a plan (run 8b822a9b): it sat Blocked with an
    // elapsed time that kept counting, a "writes the plan first" box, and no way forward but Cancel
    const stoppedLead = (over: Partial<Run> = {}) =>
        run({
            status: "blocked",
            dagoref: "",
            runtime: "claude",
            sessionid: "s-1",
            phases: [{ kind: "orchestrate", state: "failed", donets: NOW - 10 * MIN, workerorefs: ["tab:t1"] }],
            ...over,
        } as Partial<Run>);

    it("dates a blocked run by when it stopped, and offers to resume a lead that can be", () => {
        const s = sheetStatus(read({ run: stoppedLead(), dag: null }));
        expect(s.verb).toBe("Blocked");
        expect(s.sub).toBe("the lead stopped before it submitted a plan");
        expect(s.meta.map((m) => m.text)).toEqual(["ran 8m", "stopped 10m ago"]);
        expect(s.next).toBe("resume the lead in its own session to pick up where it stopped, or cancel the run");
    });

    it("says only cancel is left when a blocked run cannot be resumed", () => {
        const s = sheetStatus(read({ run: stoppedLead({ sessionid: "" }), dag: null }));
        expect(s.next).toBe("cancel the run and start a new one: this one cannot be resumed");
    });

    describe("a paused run", () => {
        const paused = (by: string, over: Partial<Run> = {}) =>
            run({ status: "paused", pause: { pausedts: NOW - 5 * MIN, by }, ...over });

        it("says the tree's words as its verb, still, with the plan's strip under it", () => {
            const s = sheetStatus(read({ run: paused("auto") }));
            expect(s).toMatchObject({
                verb: "Paused · resumes when memory frees",
                tone: "muted",
                pulse: false,
                meter: { kind: "strip" },
                retry: false,
            });
            expect(s.verb).toBe(PAUSED_LABEL);
            expect(s.meta.map((m) => m.text)).toEqual(["paused 5m ago"]);
        });

        it("tells an automatic pause from the person's own", () => {
            expect(sheetStatus(read({ run: paused("auto") })).sub).toBe(
                "Arc paused it to free memory: its agents are suspended and keep their sessions"
            );
            expect(sheetStatus(read({ run: paused("boot") })).sub).toBe(
                "Arc paused it to free memory: its agents are suspended and keep their sessions"
            );
            expect(sheetStatus(read({ run: paused("manual") })).sub).toBe(
                "you paused it: its agents are suspended and keep their sessions"
            );
        });

        it("reads a paused quick run with no graph, and one whose record is gone, the same way", () => {
            const quick = sheetStatus(read({ run: paused("manual", { mode: "quick", dagoref: "" }), dag: null }));
            // the person paused it, so it waits for them rather than for memory
            expect(quick).toMatchObject({ verb: PAUSED_BY_YOU_LABEL, meter: null, meta: [{ text: "paused 5m ago" }] });
            expect(sheetStatus(read({ run: run({ status: "paused" }) })).meta).toEqual([]);
        });

        it("lets a stale or missing graph read leave the status as paused", () => {
            expect(sheetStatus(read({ run: paused("auto"), dag: null })).verb).toBe(PAUSED_LABEL);
        });

        it("asks nothing of the person even when a worker's question is still held", () => {
            const s = sheetStatus(read({ run: paused("auto"), workerAsking: true, userAsks: [ask()] }));
            expect(s.verb).toBe(PAUSED_LABEL);
        });
    });

    it("says no plan was submitted for a blocked lead with no graph", () => {
        expect(taskSectionMeta(stoppedLead(), undefined)).toBe("none — no plan was submitted");
    });

    it("reads a healthy run as working, with the meter and next line from the same read", () => {
        const s = sheetStatus(read());
        expect(s.verb).toBe("Working");
        expect(s.sub).toBe("2 of 4 tasks done, 2 workers live");
        expect(s.meter).toEqual({ kind: "strip" });
        expect(s.next).toBe("waiting for a slot — task 1, task 2 still running");
        expect(s.meta.map((m) => m.text)).toEqual(["18m elapsed", "workers 31m", "updated 3s ago"]);
    });

    // the contradiction that started the redesign: every task finished, the run not yet
    it("says Wrapping up when the graph is done and the run is still executing", () => {
        const s = sheetStatus(
            read({
                dag: {
                    digest: fresh(
                        digest(
                            { health: "done", next: { kind: "terminal", terminalstatus: "done" } },
                            { done: 4, running: 0 }
                        )
                    ),
                    group: group(["done", "done", "done", "done"], { status: "done" }),
                    groupRead: "ready",
                },
            })
        );
        expect(s.verb).toBe("Wrapping up");
        expect(s.sub).toBe("all 4 tasks done · the lead is writing the report");
        expect(s.meter).toEqual({ kind: "strip" });
        expect(s.next).not.toMatch(/finished/);
    });

    it("says Final check with the final step while the final stage runs, not Working", () => {
        const s = sheetStatus(
            read({
                dag: {
                    digest: fresh(digest({ next: { kind: "final-wait" } }, { done: 4, running: 0 })),
                    group: group(["done", "done", "done", "done"], {
                        status: "finalizing",
                        final: { state: "checking", round: 1, step: "check", stepts: NOW - 2 * 60_000 },
                    }),
                    groupRead: "ready",
                },
            })
        );
        expect(s.verb).toBe("Final check");
        expect(s.sub).toBe("all 4 tasks done · final: running Check (2m)");
        expect(s.next).toMatch(/lands/);
    });

    it("counts a skipped task as finished, so Wrapping up never sits over a strip one short", () => {
        const g = group(["done", "skipped", "done", "done"], { status: "done" });
        const s = sheetStatus(
            read({
                dag: {
                    digest: fresh(
                        digest({ next: { kind: "terminal", terminalstatus: "done" } }, { done: 3, running: 0 })
                    ),
                    group: g,
                    groupRead: "ready",
                },
            })
        );
        expect(s.verb).toBe("Wrapping up");
        expect(s.meter).toEqual({ kind: "strip" });
        expect(taskStripLabel(g, undefined)).toBe("4 of 4 tasks done");
    });

    it("draws the strip for a finished or cancelled run with a graph, and no bar without one", () => {
        const dag = { digest: fresh(digest()), group: group(["done", "cancelled"]), groupRead: "ready" as const };
        expect(sheetStatus(read({ run: run({ status: "done" }), dag })).meter).toEqual({ kind: "strip" });
        expect(sheetStatus(read({ run: run({ status: "cancelled" }), dag })).meter).toEqual({ kind: "strip" });
        expect(sheetStatus(read({ run: run({ status: "cancelled" }), dag: null })).meter).toBeNull();
    });

    it("waits on you for a question that is yours, naming the task that asked", () => {
        const s = sheetStatus(read({ userAsks: [ask()] }));
        expect(s.verb).toBe("Waiting on you");
        expect(s.sub).toBe("task 1's worker asked a question 40s ago");
        expect(s.tone).toBe("warning");
    });

    // a lead-held question never reaches userAsks; the digest's lead-action next line is what reports it
    it("does not wait on you while the lead holds the question", () => {
        const s = sheetStatus(
            read({
                dag: {
                    digest: fresh(digest({ next: { kind: "lead-action", taskids: ["t-1"], actions: ["answer"] } })),
                    group: group(["running", "running", "done", "done"]),
                    groupRead: "ready",
                },
            })
        );
        expect(s.verb).toBe("Working");
        expect(s.next).toMatch(/waiting on the lead/);
    });

    it("keeps working while other work runs, and names how many tasks need you", () => {
        const s = sheetStatus(
            read({
                dag: {
                    digest: fresh(
                        digest(
                            {
                                health: "needs-you",
                                next: { kind: "human-action", taskids: ["t-1", "t-2"], actions: ["retry", "skip"] },
                            },
                            { attention: 2, mergeready: 1, running: 1 }
                        )
                    ),
                    group: group(["stalled", "blocked-merge", "done", "running"]),
                    groupRead: "ready",
                },
            })
        );
        expect(s.verb).toBe("Working");
        expect(s.sub).toBe("1 of 4 done · 2 tasks need you");
        expect(s.meta.map((m) => m.text)).toContain("2 need you");
        expect(s.meta.map((m) => m.text)).toContain("merge 1");
    });

    it("waits on you when a decision is all that is left", () => {
        const s = sheetStatus(
            read({
                dag: {
                    digest: fresh(
                        digest({ next: { kind: "human-action", taskids: ["t-1"] } }, { attention: 1, running: 0 })
                    ),
                    group: group(["failed", "done", "done", "done"]),
                    groupRead: "ready",
                },
            })
        );
        expect(s.verb).toBe("Waiting on you");
        expect(s.sub).toBe("1 task needs you; nothing else is running");
    });

    it("says cleanup failed, not waiting on you, when only worktrees are left", () => {
        const s = sheetStatus(
            read({
                dag: {
                    digest: fresh(
                        digest(
                            {
                                health: "needs-you",
                                next: { kind: "human-action", taskids: ["t-2"], actions: ["retry-cleanup"] },
                                tasks: [{ taskid: "t-2", humanactions: ["retry-cleanup"] } as DagTaskDigest],
                            },
                            { attention: 1, running: 0 }
                        )
                    ),
                    group: group(["done", "done", "done", "done"]),
                    groupRead: "ready",
                },
            })
        );
        expect(s.verb).toBe("Cleanup failed");
        expect(s.sub).toBe("1 worktree could not be removed");
    });

    it("says the read failed, dates the held figures, and offers the retry", () => {
        const s = sheetStatus(
            read({
                dag: {
                    digest: fresh(digest(), { stale: true, error: "boom", lastUpdatedTs: NOW - 2 * MIN }),
                    group: group(["done", "done", "done", "running"]),
                    groupRead: "ready",
                },
            })
        );
        expect(s.verb).toBe("Status is stale");
        expect(s.sub).toBe("the last status read failed; these figures are 2m old");
        // the digest's own count, not the live group's three, and no per-task colours: the figures are old
        expect(s.meter).toEqual({ kind: "stale", done: 2, total: 4 });
        expect(s.retry).toBe(true);
        expect(s.next).toMatch(/^unknown/);
    });

    it("says refreshing rather than a fresh update while the next digest loads", () => {
        const s = sheetStatus(
            read({
                dag: {
                    digest: fresh(digest(), { stale: true, loading: true }),
                    group: group(["running"]),
                    groupRead: "ready",
                },
            })
        );
        expect(s.verb).toBe("Working");
        expect(s.meta.map((m) => m.text)).toContain("refreshing");
    });

    it("refuses to guess when the task graph cannot be read", () => {
        for (const groupRead of ["error", "missing"] as const) {
            const s = sheetStatus(read({ dag: { digest: { loading: false, stale: false }, group: null, groupRead } }));
            expect(s.sub).toBe("the run is live, but its task graph could not be read");
            expect(s.meter).toBeNull();
            expect(s.retry).toBe(false);
        }
        const failedDigest = sheetStatus(
            read({
                dag: {
                    digest: { loading: false, stale: false, error: "boom" },
                    group: group(["running"]),
                    groupRead: "ready",
                },
            })
        );
        expect(failedDigest.meta.map((m) => m.text)).toContain("dag unavailable");
        expect(failedDigest.retry).toBe(true);
    });

    it("reads the graph without claiming health while the first digest loads", () => {
        const s = sheetStatus(
            read({ dag: { digest: { loading: true, stale: false }, group: null, groupRead: "loading" } })
        );
        expect(s.sub).toBe("reading the task graph…");
        expect(s.meter).toBeNull();
        expect(s.next).toBeNull();
    });

    it("plans until the lead submits, and names the lead when it asks", () => {
        const planning = sheetStatus(read({ run: run({ status: "planning", dagoref: "" }), dag: null }));
        expect(planning.verb).toBe("Planning");
        expect(planning.meta.map((m) => m.text)).toEqual(["18m elapsed", "no plan yet"]);
        const asking = sheetStatus(
            read({ run: run({ status: "planning", dagoref: "" }), dag: null, workerAsking: true })
        );
        expect(asking.verb).toBe("Waiting on you");
        expect(asking.sub).toBe("the lead asked you a question");
    });

    it("reads a quick run as one worker with no next line", () => {
        const s = sheetStatus(read({ run: run({ mode: "quick", dagoref: "", createdts: NOW - 6 * MIN }), dag: null }));
        expect(s.verb).toBe("Working");
        expect(s.sub).toBe("one worker, no plan");
        expect(s.next).toBeNull();
        expect(s.meta.map((m) => m.text)).toEqual(["6m elapsed", "1 worker"]);
    });

    it("says what a done run delivered", () => {
        const s = sheetStatus(
            read({
                run: run({
                    status: "done",
                    completedts: NOW - 11 * MIN,
                    evidence: { durationms: 39 * MIN } as RunEvidence,
                }),
                dag: {
                    digest: fresh(
                        digest({
                            report: {
                                workerms: 77 * MIN,
                                commits: [
                                    { taskid: "t-1", commit: "a91c4f2" },
                                    { taskid: "t-2", commit: "7d0b18e" },
                                ],
                                answered: 0,
                                forwarded: 0,
                            },
                        })
                    ),
                    group: group(["done", "done", "done", "done"], { status: "done" }),
                    groupRead: "ready",
                },
            })
        );
        expect(s.verb).toBe("Done");
        expect(s.sub).toBe("4 tasks, 2 commits landed, 39m");
        expect(s.pulse).toBe(false);
        expect(s.meta.map((m) => m.text)).toEqual(["finished 11m ago", "workers 1h17m", "evidence sealed"]);
    });

    // a done run on its own branch is not in its base until the branch lands
    it("says Landing for a done run whose land is pending, before it says Done", () => {
        const s = sheetStatus(
            read({
                run: run({ status: "done", land: { state: "pending" }, basebranch: "main" }),
                dag: {
                    digest: fresh(digest()),
                    group: group(["done", "done"], { status: "done" }),
                    groupRead: "ready",
                },
            })
        );
        expect(s.verb).toBe("Landing");
        expect(s.sub).toBe("merging wave/3457abcd into main");
        expect(s.pulse).toBe(true);
        expect(s.meter).toEqual({ kind: "strip" });
    });

    // a land in line or being resolved is not Done either: the run is not in its base yet, and nobody has to act
    it("says Landing for a land in line, with its place when the project's runs are known", () => {
        const queued = (landPlace?: SheetRead["landPlace"]) =>
            sheetStatus(
                read({
                    run: run({ status: "done", land: { state: "queued", queuedts: 20 }, basebranch: "main" }),
                    landPlace,
                })
            );
        const s = queued({ place: 2, aheadTitle: "ship the thing" });
        expect(s).toMatchObject({ verb: "Landing", tone: "success", pulse: true, meter: { kind: "strip" } });
        expect(s.sub).toBe("#2 in line to merge wave/3457abcd into main");
        expect(s.next).toMatch(/by itself/);
        expect(queued().sub).toBe("in line to merge wave/3457abcd into main");
    });

    it("says Landing for a land being resolved, who is merging what, and that nobody has to act", () => {
        const s = sheetStatus(
            read({
                run: run({
                    status: "done",
                    land: { state: "resolving", conflicts: ["CHANGELOG.md"] },
                    basebranch: "main",
                }),
            })
        );
        expect(s).toMatchObject({ verb: "Landing", tone: "success", pulse: true, meter: { kind: "strip" } });
        expect(s.sub).toBe("a resolver is merging main into wave/3457abcd");
        expect(s.next).toMatch(/by itself/);
    });

    it("waits on you for a done run whose land is held, with the reason, until it is dismissed", () => {
        const held = (land: RunLand) => sheetStatus(read({ run: run({ status: "done", land }) }));
        const s = held({ state: "held", reason: "staged changes" });
        expect(s.verb).toBe("Waiting on you");
        expect(s.sub).toContain("staged changes");
        expect(s.tone).toBe("warning");
        expect(held({ state: "held", reason: "staged changes", dismissed: true }).verb).toBe("Done");
        expect(held({ state: "landed" }).verb).toBe("Done");
        expect(s.next).toBe("Land again once the reason is cleared");
        // a failed final stage is a reason no fix clears, so the line points at the forced land instead
        expect(held({ state: "held", reason: "the final stage failed" }).next).toMatch(/^Land anyway/);
        expect(held({ state: "held", reason: "the final stage failed" }).next).toBe(
            "Land anyway lands it as it is, or Open shows what failed"
        );
    });

    // a hold made only by another agent's unsaved edits to the run's files: Land anyway lands it now and keeps them, and
    // the engine lands it by itself once they are committed
    it("says what Land anyway does on a hold made by unsaved edits to the run's files", () => {
        const held = (land: RunLand) => sheetStatus(read({ run: run({ status: "done", land }) }));
        const s = held({
            state: "held",
            dirty: true,
            reason: "the checkout has unstaged edits to files the run changes: src/app.ts",
            overlap: ["src/app.ts"],
        });
        expect(s.verb).toBe("Waiting on you");
        expect(s.sub).toBe("Not merged back: the checkout has unstaged edits to files the run changes: src/app.ts");
        expect(s.next).toBe(
            "Land anyway lands it now and keeps those edits on top; it also lands by itself once they are committed"
        );
        // staged changes, any other hold and an empty overlap keep the line they had
        expect(held({ state: "held", reason: "the checkout has staged changes: src/app.ts" }).next).toBe(
            "Land again once the reason is cleared"
        );
        expect(held({ state: "held", reason: "x", dirty: true, overlap: [] }).next).toBe(
            "Land again once the reason is cleared"
        );
    });

    it("counts a cancelled run's survivors in the subtitle, so the count and the card cannot drift", () => {
        const s = sheetStatus(read({ run: run({ status: "cancelled", completedts: NOW - 30_000 }), survivors: 2 }));
        expect(s.verb).toBe("Cancelled");
        expect(s.sub).toBe("2 workers still running");
        expect(s.meta.map((m) => m.text)).toEqual(["cancelled 30s ago", "2 survivors"]);
        const clean = sheetStatus(read({ run: run({ status: "cancelled" }) }));
        expect(clean.sub).toBe("stopped after 2 of 4 tasks");
    });
});

describe("landDock and sheetLandPlace", () => {
    const withLand = (land: RunLand, over: Partial<Run> = {}) =>
        run({ status: "done", land, basebranch: "main", ...over });

    it("says where a land in line stands, and behind what", () => {
        const queued = withLand({ state: "queued", queuedts: 20 });
        expect(landDock(queued, { place: 2, aheadTitle: "ship the thing" })).toEqual({
            kind: "queued",
            text: "In line to land: #2, behind ship the thing",
        });
        expect(landDock(queued, { place: 1 })).toEqual({ kind: "queued", text: "In line to land: #1" });
        expect(landDock(queued)).toEqual({ kind: "queued", text: "In line to land" });
    });

    it("says who is merging what into the branch, and in which files", () => {
        expect(landDock(withLand({ state: "resolving", conflicts: ["CHANGELOG.md", "docs/open-issues.md"] }))).toEqual({
            kind: "resolving",
            text: "A resolver is merging main into wave/3457abcd: CHANGELOG.md, docs/open-issues.md",
        });
        expect(landDock(withLand({ state: "resolving" }, { basebranch: "" }))).toEqual({
            kind: "resolving",
            text: "A resolver is merging its base into wave/3457abcd",
        });
    });

    it("lists a held land's conflicts under its reason", () => {
        expect(
            landDock(withLand({ state: "held", reason: "merging main conflicts", conflicts: ["docs/open-issues.md"] }))
        ).toEqual({ kind: "held", reason: "merging main conflicts", conflicts: "docs/open-issues.md" });
        expect(landDock(withLand({ state: "held" }))).toEqual({
            kind: "held",
            reason: "the engine gave no reason",
            conflicts: null,
        });
    });

    it("has no line for a land that is pending, landed or absent", () => {
        expect(landDock(withLand({ state: "pending" }))).toBeNull();
        expect(landDock(withLand({ state: "landed" }))).toBeNull();
        expect(landDock(run({ status: "done" }))).toBeNull();
    });

    it("reads a run's place among its project's runs, naming the land just ahead", () => {
        const a = withLand({ state: "pending" }, { id: "a", goal: "first goal\nmore" });
        const b = withLand({ state: "queued", queuedts: 10 }, { id: "b" });
        const elsewhere = withLand({ state: "pending" }, { id: "c", projectpath: "/other" });
        expect(sheetLandPlace(b, [a, b, elsewhere])).toEqual({ place: 2, aheadId: "a", aheadTitle: "first goal" });
        expect(sheetLandPlace(a, [a, b])).toBeUndefined();
    });

    it("names the run ahead but not its title when that row's first line may be cut", () => {
        const head = "x".repeat(300); // a list row holds 300 code points of a goal: this one's first line may run on
        const a = withLand({ state: "pending" }, { id: "a", goal: head });
        const b = withLand({ state: "queued", queuedts: 10 }, { id: "b" });
        const read = sheetLandPlace(b, [a, b]);
        expect(read).toEqual({ place: 2, aheadId: "a" });
        expect(read?.aheadTitle).toBeUndefined();
        // a first line that ends inside the row is whole, however long the goal behind it is
        const whole = withLand({ state: "pending" }, { id: "a", goal: `${"y".repeat(100)}\n${head}` });
        expect(sheetLandPlace(b, [whole, b])).toEqual({ place: 2, aheadId: "a", aheadTitle: "y".repeat(100) });
    });

    it("names the run ahead from its own object once it lands, whole, and reads no title before", () => {
        const long = "x".repeat(400);
        const a = withLand({ state: "pending" }, { id: "a", goal: "x".repeat(300) });
        const b = withLand({ state: "queued", queuedts: 10 }, { id: "b" });
        const read = sheetLandPlace(b, [a, b]);
        // unloaded: the place alone, so the line reads "In line to land: #2" with no behind
        expect(landDock(b, withAheadTitle(read, undefined))).toEqual({ kind: "queued", text: "In line to land: #2" });
        expect(landDock(b, withAheadTitle(read, null))).toEqual({ kind: "queued", text: "In line to land: #2" });
        // loaded: the whole first line, never the cut one
        const loaded = withLand({ state: "pending" }, { id: "a", goal: `${long}\nsecond line` });
        expect(landDock(b, withAheadTitle(read, loaded))).toEqual({
            kind: "queued",
            text: `In line to land: #2, behind ${long}`,
        });
    });

    it("leaves a place that already holds its title, has no run ahead, or names another run, as it was", () => {
        const titled = { place: 2, aheadId: "a", aheadTitle: "first goal" };
        expect(withAheadTitle(titled, run({ id: "a", goal: "other" }))).toBe(titled);
        expect(withAheadTitle(undefined, run({ id: "a", goal: "g" }))).toBeUndefined();
        const first = { place: 1 };
        expect(withAheadTitle(first, run({ id: "a", goal: "g" }))).toBe(first);
        const untitled = { place: 2, aheadId: "a" };
        expect(withAheadTitle(untitled, run({ id: "elsewhere", goal: "g" }))).toBe(untitled);
    });

    it("has no run ahead for the first in line", () => {
        const first = withLand({ state: "queued", queuedts: 5 }, { id: "a", goal: "x".repeat(300) });
        const second = withLand({ state: "queued", queuedts: 10 }, { id: "b" });
        expect(sheetLandPlace(first, [first, second])).toEqual({ place: 1 });
    });
});

// A done run draws its report or evidence where Tasks would draw the next line, so the dock draws it, under the land line
describe("dockNext", () => {
    const withLand = (land: RunLand, over: Partial<Run> = {}) =>
        run({ status: "done", land, basebranch: "main", ...over });
    const dockOf = (r: Run, landPlace?: SheetRead["landPlace"]) => {
        const status = sheetStatus(read({ run: r, landPlace }));
        return dockNext(r, landDock(r, landPlace), status.next);
    };

    it("says a land in line or with a resolver lands by itself, on a run with a report and on one without", () => {
        const queued = withLand({ state: "queued", queuedts: 20 });
        expect(dockOf(queued, { place: 2 })).toBe("lands by itself when its turn comes");
        expect(dockOf({ ...queued, report: "## Report" } as Run)).toBe("lands by itself when its turn comes");
        expect(dockOf(withLand({ state: "resolving", conflicts: ["CHANGELOG.md"] }))).toBe(
            "lands by itself once the resolver has merged"
        );
    });

    it("keeps a held land's line under its reason", () => {
        expect(dockOf(withLand({ state: "held", reason: "merging main conflicts" }))).toBe(
            "Land again once the reason is cleared"
        );
    });

    it("draws nothing for a land with no dock line, or a dismissed hold, whose sheet has no next move", () => {
        expect(dockOf(withLand({ state: "pending" }))).toBeNull();
        expect(dockOf(withLand({ state: "landed" }))).toBeNull();
        expect(dockOf(run({ status: "done" }))).toBeNull();
        expect(dockOf(withLand({ state: "held", reason: "x", dismissed: true }))).toBeNull();
    });

    it("leaves a run that is not done to its Tasks, so its next line is drawn once", () => {
        const working = run({ status: "executing", land: { state: "queued", queuedts: 20 } });
        expect(dockNext(working, landDock(working), "the engine dispatches t-3")).toBeNull();
        expect(dockNext(run({ status: "cancelled" }), null, "nothing — the scheduler stopped dispatching")).toBeNull();
    });
});

// a Land again press that put the land in line or handed it to a resolver says what the dock's land line and next line say
describe("dockShowsResult", () => {
    const pending = { failed: false, pending: true, text: "In line to land. It lands by itself when its turn comes." };

    it("shows a pending press only until the run reads the land it made, and never once it has landed", () => {
        expect(dockShowsResult(pending, { state: "held", reason: "x" })).toBe(true);
        expect(dockShowsResult(pending, { state: "queued", queuedts: 20 })).toBe(false);
        expect(dockShowsResult(pending, { state: "resolving" })).toBe(false);
        expect(dockShowsResult(pending, { state: "landed", commit: "abc" })).toBe(false);
    });

    it("keeps every other result: a failure, a landed press, a resume error, the end form's text", () => {
        expect(dockShowsResult({ failed: true, text: "Still held: x" }, { state: "held", reason: "x" })).toBe(true);
        expect(dockShowsResult({ failed: false, text: "Landed as abc." }, { state: "landed" })).toBe(true);
        expect(dockShowsResult({ failed: true, text: "Resuming failed: x" }, undefined)).toBe(true);
        expect(dockShowsResult(null, { state: "queued", queuedts: 20 })).toBe(false);
    });
});

describe("orderedTasks", () => {
    it("lifts exceptions above running work and keeps graph order within a bucket", () => {
        const g = group(["done", "running", "stalled", "pending", "running"]);
        const d = digest({ tasks: [{ taskid: "t-4", waitreason: "ask", mergestate: "", cleanupstate: "" }] });
        expect(orderedTasks(g, d).map((r) => r.task.id)).toEqual(["t-3", "t-4", "t-2", "t-5", "t-1"]);
    });
});

describe("launcherReading", () => {
    it("says nothing is running only when no run in the project is live", () => {
        expect(launcherReading([], NOW)).toEqual({ verb: "Nothing running", sub: "no run in this project yet" });
        expect(launcherReading([run({ status: "done", completedts: NOW - 120 * MIN })], NOW).sub).toBe(
            "last run ended 2h0m ago"
        );
        expect(launcherReading([run({ status: "done", completedts: NOW - MIN }), run()], NOW)).toEqual({
            verb: "New run",
            sub: "1 run still live in this project",
        });
    });
});

describe("taskSectionMeta", () => {
    it("prints the plan's shape, or why there is none", () => {
        expect(taskSectionMeta(run(), digest())).toBe("4 tasks · 4 lanes · longest chain 1");
        expect(taskSectionMeta(run({ dagoref: "" }), undefined)).toBe("not decided yet");
        expect(taskSectionMeta(run({ mode: "quick" }), undefined)).toBe("none — a quick run has no graph");
    });
});

function rowInput(task: Partial<TaskNode>, over: Partial<SheetRowInput> = {}): SheetRowInput {
    return {
        task: { id: "t-1", label: "fix the store layer", state: "running", ...task } as TaskNode,
        td: undefined,
        worker: { state: "pending" },
        briefs: new Map([
            ["t-1", { label: "fix the store layer", state: "running" }],
            ["t-2", { label: "fix the backend", state: "running" }],
        ]),
        lanes: [["t-1"], ["t-2"], ["t-3"]],
        durations: undefined,
        recovery: null,
        askOwner: null,
        nowMs: NOW,
        asOf: null,
        ...over,
    };
}

const dispatched = (activity: string): TaskWorkerView => ({
    state: "dispatched",
    tabId: "tab1",
    runId: "8a41ffff",
    agent: { id: "tab1", name: "w", task: "", state: "working", activity } as TaskWorkerView["agent"],
});

describe("taskRow", () => {
    it("spends a live row's second line on what the worker is doing now", () => {
        const r = taskRow(rowInput({ runid: "8a41ffff" }, { worker: dispatched("editing briefsheet.tsx") }));
        expect(r).toMatchObject({
            meta: "editing briefsheet.tsx",
            state: "running",
            stateTone: "success",
            action: "open-agent",
        });
    });

    // was two lines above the task ("Worker session unavailable", "Activity unavailable")
    it("puts a gone session in the state column and keeps the action that still works", () => {
        const r = taskRow(rowInput({ runid: "8a41ffff" }, { worker: { state: "unavailable", runId: "8a41ffff" } }));
        expect(r).toMatchObject({
            meta: "child run 8a41 · session closed, work continues",
            state: "no session",
            action: "open-child-run",
        });
    });

    it("prints a done task's lane, time and child run", () => {
        const r = taskRow(
            rowInput(
                { id: "t-3", state: "done", runid: "8a43ffff" },
                { worker: { state: "unavailable", runId: "8a43ffff" }, durations: [{ taskid: "t-3", runms: 14 * MIN }] }
            )
        );
        expect(r).toMatchObject({ meta: "lane 3 · 14m · child run 8a43", state: "done", action: "open-child-run" });
    });

    it("names what a queued task waits on", () => {
        const r = taskRow(
            rowInput(
                { id: "t-4", state: "pending" },
                {
                    td: {
                        taskid: "t-4",
                        waitreason: "dependency",
                        blockingtaskids: ["t-1", "t-2"],
                        mergestate: "",
                        cleanupstate: "",
                    },
                }
            )
        );
        expect(r).toMatchObject({
            meta: "waiting on fix the store layer, fix the backend",
            state: "queued",
            action: null,
        });
    });

    it("says who holds a task's question", () => {
        const td: DagTaskDigest = {
            taskid: "t-1",
            waitreason: "ask",
            askts: NOW - 40_000,
            mergestate: "",
            cleanupstate: "",
        };
        expect(taskRow(rowInput({}, { td, askOwner: "user" })).meta).toBe("asked you · idle 40s");
        expect(taskRow(rowInput({}, { td, askOwner: "lead" })).meta).toBe("asked the lead · idle 40s");
    });

    it("gives a failure one meta line from its recovery history", () => {
        const r = taskRow(
            rowInput({ state: "stalled", runid: "8a42ffff" }, { recovery: "Retried twice · test · now stalled" })
        );
        expect(r).toMatchObject({
            meta: "Retried twice · test · now stalled",
            stateTone: "error",
            action: "open-child-run",
        });
    });

    it("sends a blocked merge to the task in the graph, with the first line of git's refusal", () => {
        const r = taskRow(rowInput({ state: "blocked-merge", mergeerror: "CONFLICT in store.ts\nmore detail" }));
        expect(r).toMatchObject({ meta: "CONFLICT in store.ts", action: "open-dag-task" });
    });

    it("dates every figure and drops the tones on a stale row", () => {
        const r = taskRow(
            rowInput({ runid: "8a41ffff" }, { worker: dispatched("running tests"), asOf: "as of 2m ago" })
        );
        expect(r).toMatchObject({
            meta: "as of 2m ago · running tests",
            state: "running?",
            stateTone: "muted",
            metaTone: "muted",
        });
    });

    // the engine reaps the lane's worker before Verify starts, so a verifying task has no session by design
    it("reads a verifying task as running Verify once its worker is reaped", () => {
        const r = taskRow(
            rowInput({ state: "verifying", runid: "8a41ffff" }, { worker: { state: "unavailable", runId: "8a41ffff" } })
        );
        expect(r).toMatchObject({
            meta: "running Verify",
            state: "verifying",
            stateTone: "success",
            action: "open-dag-task",
        });
    });

    it("reads a question the lead holds as asked the lead", () => {
        const td: DagTaskDigest = {
            taskid: "t-1",
            waitreason: "lead-ask",
            askts: NOW - 40_000,
            mergestate: "",
            cleanupstate: "",
        };
        expect(taskRow(rowInput({}, { td, askOwner: null })).meta).toBe("asked the lead · idle 40s");
    });
});

// 2026-11-13 Kael sync, 9f9b2f3e9 (D4 to D6): the Runs rows read the merge gate
describe("taskRow, the merge gate", () => {
    it("reads a skipped task as skipped, naming no actor", () => {
        expect(taskRow(rowInput({ state: "skipped" })).meta).toBe("skipped");
    });

    it("shows a failed Verify's failing line from the digest, else its reason, never a passing test's line", () => {
        const failing = { verifyerror: "exit 1: ✔ adds two positive numbers\n✔ handles zero" };
        const td: DagTaskDigest = {
            taskid: "t-1",
            waitreason: "",
            mergestate: "",
            cleanupstate: "",
            verifyfailline: "--- FAIL: TestAdd",
        };
        expect(taskRow(rowInput({ state: "verify-failed", ...failing }, { td })).meta).toBe("--- FAIL: TestAdd");
        expect(taskRow(rowInput({ state: "verify-failed", ...failing })).meta).toBe("exit 1");
    });

    it("keeps a blocked merge's own first line, whatever the digest says of Verify", () => {
        const td = { taskid: "t-1", waitreason: "", mergestate: "", cleanupstate: "", verifyfailline: "FAIL x" };
        expect(taskRow(rowInput({ state: "blocked-merge", mergeerror: "CONFLICT in a.go" }, { td })).meta).toBe(
            "CONFLICT in a.go"
        );
    });

    it("reads a held tip as merge ready behind its holder's Verify", () => {
        const td: DagTaskDigest = {
            taskid: "t-2",
            waitreason: "",
            mergestate: "held",
            mergeheldby: "t-3",
            cleanupstate: "",
        };
        const gate = {
            dag: {
                tasks: [
                    { id: "t-2", state: "done" },
                    { id: "t-3", state: "verifying" },
                ],
            } as TaskGroup,
            digest: { tasks: [td] } as DagStatusDigest,
        };
        const r = taskRow(rowInput({ id: "t-2", state: "done" }, { td, gate }));
        expect(r).toMatchObject({ meta: "merge ready · waits on t-3's Verify", state: "done" });
        // a ready tip keeps its lane line: its attention row already says merge ready
        const ready = { ...td, mergestate: "ready", mergeheldby: undefined };
        const readyGate = { ...gate, digest: { tasks: [ready] } as DagStatusDigest };
        expect(taskRow(rowInput({ id: "t-2", state: "done" }, { td: ready, gate: readyGate })).meta).toBe("lane 2");
    });
});

describe("attention for a held tip", () => {
    it("lists a ready tip and leaves a held one out", () => {
        const tip = (mergestate: string): DagTaskDigest => ({
            taskid: "t-2",
            waitreason: "",
            mergestate,
            cleanupstate: "",
            humanactions: mergestate === "ready" ? ["merge"] : undefined,
        });
        const group = { tasks: [{ id: "t-2", state: "done" }] } as TaskGroup;
        const queue = (mergestate: string) =>
            attentionQueue({ tasks: [tip(mergestate)] } as DagStatusDigest, group).map((e) => e.taskId);
        expect(queue("ready")).toEqual(["t-2"]);
        expect(queue("held")).toEqual([]);
    });
});

describe("configLine", () => {
    const draft = (over: Partial<RunSettingsDraft> = {}): RunSettingsDraft => ({
        parallelism: 2,
        workerRoute: null,
        reviewerPicks: false,
        reviewerRoute: null,
        lightReviewerRoute: null,
        autonomous: false,
        ...over,
    });

    it("prints the running configuration as one line", () => {
        expect(configLine(run(), draft(), false)).toBe(
            "engine · orchestrator · lead pi/deepseek-v4-flash · parallelism 2 · workers inherit the lead · asks you"
        );
    });

    it("names a set Light reviewers route beside the reviewers, and nothing for the default", () => {
        const haiku = { runtime: "claude", model: "haiku" } as RoutePin;
        expect(configLine(run(), draft({ lightReviewerRoute: haiku }), false)).toContain(
            "light reviewers claude · haiku"
        );
        expect(configLine(run(), draft(), false)).not.toContain("light reviewers");
    });

    it("says when a run's width is left to its submit", () => {
        expect(configLine(run(), draft({ parallelism: 0 }), false)).toContain("parallelism set at submit");
    });

    it("carries a refused value with not saved", () => {
        expect(configLine(run(), draft({ parallelism: 9 }), true)).toBe(
            "engine · orchestrator · parallelism 9 — not saved"
        );
    });

    it("names the Approvals setting for an orchestrator run only", () => {
        expect(configLine(run(), draft({ autonomous: true }), false)).toMatch(/ · autonomous$/);
        expect(configLine(run(), draft(), false)).toMatch(/ · asks you$/);
        const quick = run({ mode: "quick" });
        expect(configLine(quick, draft({ autonomous: true }), false)).not.toMatch(/autonomous|asks you/);
        expect(configLine(quick, draft(), false)).not.toMatch(/autonomous|asks you/);
    });
});

describe("fastTrackWord", () => {
    it("is the dag's stored flag, never the task count", () => {
        const dag = (fasttrack: boolean | undefined, tasks: number) =>
            ({ fasttrack, tasks: Array(tasks).fill({}) }) as unknown as TaskGroup;
        expect(fastTrackWord(dag(true, 3))).toBe("fast track");
        // a dag past the fast track's size that carries the flag still says so (the flag is set once, at submit)
        expect(fastTrackWord(dag(true, 6))).toBe("fast track");
        expect(fastTrackWord(dag(false, 3))).toBeNull();
        expect(fastTrackWord(dag(undefined, 3))).toBeNull();
    });

    it("says nothing for a run with no dag read yet", () => {
        expect(fastTrackWord(null)).toBeNull();
    });
});

describe("autonomousResolvedNote", () => {
    const FROM_HERE = "It answers everything from here on; each call it makes goes in its report.";

    it("says what the lead does with the question it was handed back", () => {
        expect(autonomousResolvedNote("Spec review")).toEqual({
            title: "Spec review: the lead decided",
            body: `The lead approved its spec and is writing the plan. ${FROM_HERE}`,
        });
        expect(autonomousResolvedNote("Plan review")).toEqual({
            title: "Plan review: the lead decided",
            body: `The lead is carrying the plan review's findings into the tasks and going on. ${FROM_HERE}`,
        });
        expect(autonomousResolvedNote("Land")).toEqual({
            title: "Land: the lead decided",
            body: `The lead is deciding it as it would recommend. ${FROM_HERE}`,
        });
    });
});

describe("configNote", () => {
    it("leaves the slot to the printed line when the run is editable", () => {
        expect(configNote(run(), { kind: "editable" })).toBeNull();
    });

    it("states each fixed reason where the dials would be", () => {
        expect(configNote(run({ status: "done" }), { kind: "readonly", reason: "this run is done" })?.title).toBe(
            "Settings are fixed: this run is done."
        );
        const quick = configNote(run({ mode: "quick", runtime: "claude", model: "sonnet-4-6" }), {
            kind: "readonly",
            reason: "a quick run has no scheduler to reconfigure",
        });
        expect(quick?.body).toMatch(/fixed at launch: claude · sonnet-4-6/);
        // a finished quick run has no dock button to carry its configuration forward, so the note offers none
        const quickDone = configNote(run({ mode: "quick", status: "done" }), {
            kind: "readonly",
            reason: "this run is done",
        });
        expect(quickDone?.body).not.toMatch(/Save/);
    });

    it("says a plan that cannot be read offers no controls", () => {
        expect(configNote(run(), { kind: "unavailable", reason: "error" })?.title).toBe(
            "This run's plan could not be read."
        );
        expect(configNote(run(), { kind: "loading" })?.pulse).toBe(true);
    });
});

describe("finalStageEndable", () => {
    const group = (status: string, state?: string) =>
        ({ status, final: state == null ? undefined : { state, round: 1 } }) as unknown as TaskGroup;
    it("is true while the stage's commands or its verifier run", () => {
        for (const state of ["checking", "final", "verifying"]) {
            expect(finalStageEndable(group("finalizing", state))).toBe(true);
        }
    });
    it("is false with no stage, a stage not started, or one that ended", () => {
        expect(finalStageEndable(null)).toBe(false);
        expect(finalStageEndable(group("running"))).toBe(false);
        expect(finalStageEndable(group("finalizing", ""))).toBe(false);
        for (const state of ["passed", "unverified", "failed"]) {
            expect(finalStageEndable(group("done", state))).toBe(false);
        }
    });
    it("is false on a cancelled dag, whatever the stage last recorded", () => {
        expect(finalStageEndable(group("cancelled", "final"))).toBe(false);
    });
});

describe("finalStageRerunnable", () => {
    const group = (status: string, state?: string) =>
        ({ status, final: state == null ? undefined : { state, round: 1 } }) as unknown as TaskGroup;
    it("is true only for a failed stage", () => {
        expect(finalStageRerunnable(group("blocked", "failed"))).toBe(true);
        for (const state of ["", "checking", "final", "verifying", "passed", "unverified"]) {
            expect(finalStageRerunnable(group("finalizing", state))).toBe(false);
        }
        expect(finalStageRerunnable(group("running"))).toBe(false);
        expect(finalStageRerunnable(null)).toBe(false);
    });
    it("is false on a cancelled dag, whatever the stage last recorded", () => {
        expect(finalStageRerunnable(group("cancelled", "failed"))).toBe(false);
    });
});

describe("sheetLead", () => {
    const lead = { id: "lead", name: "lead", state: "working" } as AgentVM;
    const withLead = { phases: [{ kind: "orchestrate", state: "running", workerorefs: ["tab:lead"] }] };
    it("is a live orchestrator's lead", () => {
        expect(sheetLead(run(withLead), [lead])?.id).toBe("lead");
    });
    it("is none on a finished run or a quick run", () => {
        expect(sheetLead(run({ ...withLead, status: "done" }), [lead])).toBeUndefined();
        expect(sheetLead(run({ ...withLead, mode: "" }), [lead])).toBeUndefined();
    });
});

describe("doneBody", () => {
    it("is the filed report, else the sealed evidence, on a done run only", () => {
        expect(doneBody(run({ status: "done", report: "# Report" }))).toBe("report");
        expect(doneBody(run({ status: "done", report: "  " }))).toBe("evidence");
        expect(doneBody(run())).toBeNull();
    });
    it("reads a cut list row that says it had a report as a filed report", () => {
        expect(doneBody(run({ status: "done", reported: true }))).toBe("report");
        expect(doneBody(run({ status: "done", reported: false }))).toBe("evidence");
        expect(doneBody(run({ status: "done" }))).toBe("evidence");
    });
    it("is none before the run is done, reported or not", () => {
        expect(doneBody(run({ status: "executing", reported: true }))).toBeNull();
    });
});

describe("doneBodyHasDiff", () => {
    it("offers the diff from a sealed evidence body", () => {
        expect(doneBodyHasDiff(run({ status: "done", evidence: {} as RunEvidence }))).toBe(true);
        expect(doneBodyHasDiff(run({ status: "done" }))).toBe(false);
    });
    it("offers it from a filed report", () => {
        expect(doneBodyHasDiff(run({ status: "done", report: "the lead's summary" }))).toBe(true);
    });
    it("offers it from a cut row that had a report, with no evidence", () => {
        expect(doneBodyHasDiff(run({ status: "done", reported: true }))).toBe(true);
        expect(doneBodyHasDiff(run({ status: "done", reported: true, evidence: undefined }))).toBe(true);
        expect(doneBodyHasDiff(run({ status: "executing", reported: true }))).toBe(false);
    });
    it("offers none before the run is done", () => {
        expect(doneBodyHasDiff(run({ evidence: {} as RunEvidence }))).toBe(false);
    });
});
