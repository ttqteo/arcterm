// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    backgroundActivity,
    busyInBackground,
    holdsTurnOpen,
    launchedServers,
    shownState,
    withSubagents,
} from "./bgactivity";
import type { BackgroundTask } from "./transcriptprojection";

describe("backgroundActivity", () => {
    const task = (id: string, command: string, extra: Partial<BackgroundTask> = {}): BackgroundTask => ({
        toolUseId: id,
        label: command,
        command,
        status: "running",
        ...extra,
    });
    const build = task("b", "docker run --rm fit.py");
    const monitor = task("m", "tail -f fit.log | grep epoch", { monitor: true });
    const waitLoop = task("w", 'while true; do s=$(wsh agents list); [ "$s" = idle ] && break; sleep 20; done');

    it("is nothing when no background task runs", () => {
        expect(backgroundActivity(undefined, null)).toBeNull();
        expect(backgroundActivity([{ ...build, status: "completed" }], null)).toBeNull();
    });

    it("a command at work is working", () => {
        expect(backgroundActivity([build], null)).toBe("working");
    });

    it("a Monitor or a loop that sleeps between checks only waits", () => {
        expect(backgroundActivity([monitor], null)).toBe("waiting");
        expect(backgroundActivity([waitLoop], null)).toBe("waiting");
        expect(backgroundActivity([task("u", "until [ -f done.flag ]; do sleep 5; done")], null)).toBe("waiting");
        expect(backgroundActivity([task("a", "~/.arc/bin/wsh agents wait acaf10f7")], null)).toBe("waiting");
    });

    it("a loop that does not sleep is work", () => {
        expect(backgroundActivity([task("r", "while read f; do gzip $f; done < list")], null)).toBe("working");
    });

    it("work beside a watch is working", () => {
        expect(backgroundActivity([monitor, build], null)).toBe("working");
    });

    it("a dev server it left listening is neither: the agent is done and the server just runs", () => {
        const dev = task("d", "pnpm run dev", { outputFile: "/tmp/d.output" });
        const servers = [{ launchercmdline: "node /usr/local/bin/pnpm run dev" }];
        expect(backgroundActivity([dev], servers)).toBeNull();
        expect(backgroundActivity([dev, monitor], servers)).toBe("waiting");
        // before the server listens (or the first poll) it reads as work
        expect(backgroundActivity([dev], null)).toBe("working");
    });
});

describe("launchedServers", () => {
    const dev: BackgroundTask = {
        toolUseId: "d",
        label: "",
        command: "pnpm dev --host 2>&1",
        status: "running",
        outputFile: "/tmp/d.output",
    };
    const mine = { pid: 1, launchercmdline: "sh /c/nvm4w/nodejs/pnpm dev --host" };
    const other = { pid: 2, launchercmdline: "node vite --port 5174" };

    it("lists the servers its running tasks launched", () => {
        expect(launchedServers([dev], [mine, other])).toEqual([mine]);
        expect(backgroundActivity([dev], [mine, other])).toBeNull();
    });

    it("is empty with no running task or no reading", () => {
        expect(launchedServers([{ ...dev, status: "completed" }], [mine])).toEqual([]);
        expect(launchedServers(undefined, [mine])).toEqual([]);
        expect(launchedServers([dev], null)).toEqual([]);
    });
});

describe("shownState", () => {
    it("an idle agent takes its background activity; a working or asking one keeps its state", () => {
        expect(shownState("idle", null)).toBe("idle");
        expect(shownState("idle", "working")).toBe("working");
        expect(shownState("idle", "waiting")).toBe("waiting");
        expect(shownState("working", "waiting")).toBe("working");
        expect(shownState("asking", "working")).toBe("asking");
    });
});

describe("busyInBackground", () => {
    const task = (command: string, extra: Partial<BackgroundTask> = {}): BackgroundTask => ({
        toolUseId: command,
        label: command,
        command,
        status: "running",
        ...extra,
    });
    const build = task("docker ps -a; docker rm x");
    const monitor = task("tail -f x.log", { monitor: true });
    const idle = (id: string, extra: { startError?: string; runId?: string } = {}) => ({
        id,
        state: "idle" as const,
        ...extra,
    });

    it("names the idle agents whose row reads working from a background command", () => {
        const agents = [idle("build"), idle("watch"), idle("none"), { id: "turn", state: "working" as const }];
        const tasks = { build: [build], watch: [monitor], turn: [build] };
        expect(busyInBackground(agents, tasks, null)).toEqual(["build"]);
    });
    it("names an idle agent with a subagent still working, not a sleeping one or one whose subagents ended", () => {
        const agents = [idle("sub"), { ...idle("slept"), sleeping: {} }, idle("ended"), idle("paused", { runId: "r" })];
        const subs = {
            sub: [{ state: "done" }, { state: "working" }],
            slept: [{ state: "working" }],
            ended: [{ state: "done" }, { state: "failure" }],
            paused: [{ state: "working" }],
        };
        expect(busyInBackground(agents, {}, null, (a) => a.runId === "r", subs)).toEqual(["sub"]);
    });
    it("leaves out a paused run's agent, one that failed to start, and a task done", () => {
        const agents = [idle("paused", { runId: "r" }), idle("failed", { startError: "no key" }), idle("done")];
        const tasks = { paused: [build], failed: [build], done: [{ ...build, status: "completed" as const }] };
        expect(busyInBackground(agents, tasks, null, (a) => a.runId === "r")).toEqual([]);
    });
});

describe("withSubagents", () => {
    it("reads working while a subagent works, else keeps the commands' activity", () => {
        expect(withSubagents(null, [{ state: "done" }, { state: "working" }])).toBe("working");
        expect(withSubagents("waiting", [{ state: "working" }])).toBe("working");
        expect(withSubagents("waiting", [{ state: "done" }])).toBe("waiting");
        expect(withSubagents(null, undefined)).toBeNull();
    });
});

describe("holdsTurnOpen", () => {
    it("holds the ended turn open while work it started runs, not while a task only watches or none runs", () => {
        expect(holdsTurnOpen("working", false)).toBe(true);
        expect(holdsTurnOpen("waiting", false)).toBe(false);
        expect(holdsTurnOpen(null, false)).toBe(false);
    });
    it("holds nothing for an agent that is gone", () => {
        expect(holdsTurnOpen("working", true)).toBe(false);
    });
});
