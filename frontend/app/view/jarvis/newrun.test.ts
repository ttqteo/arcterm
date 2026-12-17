// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { Attachment } from "../agents/composerattachments";
import type { RunConfig } from "./newrun";
import { launchGoal, launchOptsFromConfig, prefillToLaunch, rankProjects, resolveChannelTarget } from "./newrun";

const ch = (oid: string, projectpath: string): Channel => ({ oid, projectpath }) as Channel;

describe("resolveChannelTarget", () => {
    it("reuses the channel already bound to the project's path", () => {
        const channels = [ch("c1", "/repo/a"), ch("c2", "/repo/b")];
        expect(resolveChannelTarget(channels, "b", "/repo/b")).toEqual({ kind: "existing", oid: "c2" });
    });

    it("matches across separator styles, so a Windows path does not mint a duplicate", () => {
        const channels = [ch("c1", "C:\\Users\\k\\waveterm")];
        expect(resolveChannelTarget(channels, "waveterm", "C:/Users/k/waveterm")).toEqual({
            kind: "existing",
            oid: "c1",
        });
    });

    it("creates one named after the project when the project has none", () => {
        expect(resolveChannelTarget([ch("c1", "/repo/a")], "b", "/repo/b")).toEqual({
            kind: "create",
            name: "b",
            path: "/repo/b",
        });
    });

    it("creates one when there are no channels at all", () => {
        expect(resolveChannelTarget([], "b", "/repo/b")).toEqual({ kind: "create", name: "b", path: "/repo/b" });
    });

    it("refuses to decide while the channel list is still unread", () => {
        expect(resolveChannelTarget(null, "b", "/repo/b")).toBeNull();
    });
});

describe("launchOptsFromConfig", () => {
    const base: RunConfig = {
        shape: "quick",
        parallelism: 3,
        workerRoute: null,
        start: "goal",
        planPath: "",
        reviewerPicks: false,
        reviewerRoute: null,
        lightReviewerRoute: null,
        autonomous: false,
    };
    const workerRoute: RoutePin = { runtime: "claude" };

    it("names the mode rather than leaving the server to default it to quick", () => {
        expect(launchOptsFromConfig(base)).toEqual({ mode: "quick" });
    });

    it("drops every orchestrator dial from quick", () => {
        expect(
            launchOptsFromConfig({ ...base, parallelism: 6, workerRoute, start: "plan", planPath: "/p.md" })
        ).toEqual({
            mode: "quick",
        });
    });

    // spec §1: + Run has two shapes, and its orchestrator is the engine
    it("always launches an orchestrator on the engine, with its width and worker route", () => {
        expect(launchOptsFromConfig({ ...base, shape: "orchestrator", parallelism: 4, workerRoute })).toEqual({
            mode: "orchestrator",
            reviewerPicks: false,
            autonomous: false,
            parallelism: 4,
            workerRoute,
        });
    });

    it("omits a worker route the launcher left inheriting the lead", () => {
        expect(launchOptsFromConfig({ ...base, shape: "orchestrator", parallelism: 2 })).toEqual({
            mode: "orchestrator",
            reviewerPicks: false,
            autonomous: false,
            parallelism: 2,
        });
    });

    it("sends the trimmed plan path for a plan start", () => {
        expect(
            launchOptsFromConfig({ ...base, shape: "orchestrator", start: "plan", planPath: "  /repo/plan.md " })
        ).toEqual({
            mode: "orchestrator",
            reviewerPicks: false,
            autonomous: false,
            parallelism: 3,
            planPath: "/repo/plan.md",
        });
    });

    it("sends no plan path for a goal start, even with one typed", () => {
        expect(launchOptsFromConfig({ ...base, shape: "orchestrator", planPath: "/repo/plan.md" })).not.toHaveProperty(
            "planPath"
        );
    });

    it("carries a canvas prototype on an orchestrator run", () => {
        const prototype = "C:/p/x/project/Main.dc.html";
        expect(launchOptsFromConfig({ ...base, shape: "orchestrator", prototype })).toEqual({
            mode: "orchestrator",
            reviewerPicks: false,
            autonomous: false,
            parallelism: 3,
            prototype,
        });
    });

    // the server rejects a prototype on a quick run
    it("drops the prototype from quick", () => {
        expect(launchOptsFromConfig({ ...base, prototype: "C:/p/x/project/Main.dc.html" })).toEqual({ mode: "quick" });
    });

    it.each([true, false])("carries autonomous %s on an orchestrator run", (autonomous) => {
        expect(launchOptsFromConfig({ ...base, shape: "orchestrator", autonomous })).toEqual({
            mode: "orchestrator",
            reviewerPicks: false,
            autonomous,
            parallelism: 3,
        });
    });

    // the server refuses an explicit autonomous on a quick run
    it("drops autonomous from quick", () => {
        expect(launchOptsFromConfig({ ...base, autonomous: true })).toEqual({ mode: "quick" });
    });

    it("sends no prototype when none is set", () => {
        expect(launchOptsFromConfig({ ...base, shape: "orchestrator", prototype: "" })).not.toHaveProperty("prototype");
    });
});

describe("launchGoal", () => {
    it("sends the trimmed goal", () => {
        expect(launchGoal({ shape: "quick", start: "plan" }, "  fix the flake ")).toBe("fix the flake");
        expect(launchGoal({ shape: "orchestrator", start: "goal" }, " ship it ")).toBe("ship it");
    });

    // the goal field is hidden for a plan start, so a goal typed before switching must not name the run
    it("sends none for a plan start, which the run's plan names", () => {
        expect(launchGoal({ shape: "orchestrator", start: "plan" }, "an old goal")).toBe("");
    });

    const shot: Attachment = { id: "1", name: "shot.png", kind: "image", status: "ready", path: "/tmp/a/shot.png" };

    it("appends the goal's ready attachments as paths to read", () => {
        expect(launchGoal({ shape: "quick", start: "goal" }, " fix the flake ", [shot])).toBe(
            "fix the flake\n\nAttachments (read these files):\n- /tmp/a/shot.png"
        );
    });

    it("sends no attachments on a plan start, where the goal box and its chips are hidden", () => {
        expect(launchGoal({ shape: "orchestrator", start: "plan" }, "an old goal", [shot])).toBe("");
    });
});

describe("rankProjects", () => {
    const names = ["git-compare-parity", "waveterm", "wave-docs", "waveterm-b6"];

    it("keeps the registry's own order when nothing is typed", () => {
        expect(rankProjects(names, "")).toEqual(names);
        expect(rankProjects(names, "   ")).toEqual(names);
    });

    it("drops projects the query cannot match", () => {
        expect(rankProjects(names, "wave")).not.toContain("git-compare-parity");
    });

    it("ranks the tightest match first", () => {
        expect(rankProjects(names, "waveterm")[0]).toBe("waveterm");
    });

    it("matches on subsequences, not just prefixes", () => {
        expect(rankProjects(names, "wdocs")).toContain("wave-docs");
    });

    it("returns nothing when the query matches no project", () => {
        expect(rankProjects(names, "zzzz")).toEqual([]);
    });

    it("has nothing to rank in an empty registry", () => {
        expect(rankProjects([], "wave")).toEqual([]);
    });
});

describe("prefillToLaunch", () => {
    const prefill = {
        projectName: "waveterm",
        goal: "Build the design in C:/p/.superpowers/design/t/project (boards: Main)",
        shape: "orchestrator" as const,
        prototype: "C:/p/.superpowers/design/t/project/Main.dc.html",
    };

    it("opens an orchestrator goal start on the canvas's project, goal and prototype", () => {
        expect(prefillToLaunch(prefill, ["waveterm", "other"])).toEqual({
            picked: "waveterm",
            shape: "orchestrator",
            start: "goal",
            goal: prefill.goal,
            prototype: prefill.prototype,
        });
    });

    it("picks no project when the canvas's project is not registered", () => {
        expect(prefillToLaunch(prefill, ["other"])).toEqual({
            picked: null,
            shape: "orchestrator",
            start: "goal",
            goal: prefill.goal,
            prototype: prefill.prototype,
        });
    });

    it("picks no project when the agent has none", () => {
        expect(prefillToLaunch({ ...prefill, projectName: "" }, ["waveterm", ""]).picked).toBeNull();
    });

    it("takes the shape from the prefill", () => {
        expect(prefillToLaunch({ projectName: "p", goal: "g", shape: "quick" }, ["p"])).toMatchObject({
            shape: "quick",
            prototype: "",
            picked: "p",
        });
    });

    it("a prototype keeps the run an orchestrator run", () => {
        expect(
            prefillToLaunch({ projectName: "p", goal: "g", shape: "quick", prototype: "/x.html" }, ["p"]).shape
        ).toBe("orchestrator");
    });

    it("an unregistered project is not picked", () => {
        expect(prefillToLaunch({ projectName: "gone", goal: "g", shape: "orchestrator" }, ["p"]).picked).toBeNull();
    });

    it("carries the spec and the brainstorm a Approve opens it with", () => {
        const brainstorm = { tab: "tab-1", path: "C:/p/.superpowers/brainstorm/x/brainstorm.json" };
        expect(
            prefillToLaunch(
                { projectName: "p", goal: "g", shape: "orchestrator", specPath: "C:/p/spec.md", brainstorm },
                ["p"]
            )
        ).toMatchObject({ specPath: "C:/p/spec.md", brainstorm });
    });

    it("carries neither for a prefill that has none", () => {
        const out = prefillToLaunch({ projectName: "p", goal: "g", shape: "quick" }, ["p"]);
        expect(out.specPath).toBeUndefined();
        expect(out.brainstorm).toBeUndefined();
    });

    it("carries the To review chunks the start works", () => {
        const chunks = [
            { effortoid: "eff-1", chunklabel: "Fix the lag" },
            { effortoid: "eff-2", chunklabel: "Hand-check the sheet" },
        ];
        expect(prefillToLaunch({ projectName: "p", goal: "g", shape: "orchestrator", chunks }, ["p"]).chunks).toEqual(
            chunks
        );
    });

    it("carries no chunks for a prefill that has none", () => {
        expect(prefillToLaunch({ projectName: "p", goal: "g", shape: "quick" }, ["p"]).chunks).toBeUndefined();
    });

    describe("a plan path", () => {
        const fromPlan = { projectName: "p", goal: "", shape: "quick" as const, planPath: "C:/p/plan.md" };
        it("opens an orchestrator start from the plan, with its path and no goal", () => {
            expect(prefillToLaunch(fromPlan, ["p"])).toMatchObject({
                picked: "p",
                shape: "orchestrator",
                start: "plan",
                planPath: "C:/p/plan.md",
                goal: "",
            });
        });
        it("keeps the start a goal start without one", () => {
            const out = prefillToLaunch({ projectName: "p", goal: "g", shape: "quick" }, ["p"]);
            expect(out.start).toBe("goal");
            expect(out.planPath).toBeUndefined();
        });
        it("an empty path is no plan", () => {
            expect(prefillToLaunch({ ...fromPlan, goal: "g", planPath: "" }, ["p"])).toMatchObject({
                start: "goal",
                shape: "quick",
            });
        });
    });

    it("carries the line the launcher shows about what it left out", () => {
        const note = "The board is gone, so this opens without it.";
        expect(prefillToLaunch({ projectName: "p", goal: "g", shape: "quick", note }, ["p"]).note).toBe(note);
        expect(prefillToLaunch({ projectName: "p", goal: "g", shape: "quick" }, ["p"]).note).toBeUndefined();
    });
});
