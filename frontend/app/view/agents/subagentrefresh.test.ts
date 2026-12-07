// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { SubagentVM } from "./session-models/sessionviewmodel";
import {
    backgroundRunningIds,
    countedParentIds,
    statusChangedIds,
    watchedParentIds,
    workingChildIds,
} from "./subagentrefresh";
import type { BackgroundTask, BackgroundTaskStatus } from "./transcriptprojection";

describe("statusChangedIds", () => {
    it("records a first sighting without reporting it", () => {
        const prev = new Map<string, string>();
        expect(statusChangedIds(prev, [{ id: "a", state: "working", stateSince: 1 }])).toEqual([]);
        expect(prev.has("a")).toBe(true);
    });

    it("reports a parent that went idle, and only it", () => {
        const prev = new Map<string, string>();
        statusChangedIds(prev, [
            { id: "a", state: "working", stateSince: 1 },
            { id: "b", state: "idle", idleSince: 5 },
        ]);
        const changed = statusChangedIds(prev, [
            { id: "a", state: "idle", idleSince: 9 },
            { id: "b", state: "idle", idleSince: 5 },
        ]);
        expect(changed).toEqual(["a"]);
    });

    it("reports a new working turn, which restarts stateSince", () => {
        const prev = new Map<string, string>();
        statusChangedIds(prev, [{ id: "a", state: "working", stateSince: 1 }]);
        expect(statusChangedIds(prev, [{ id: "a", state: "working", stateSince: 7 }])).toEqual(["a"]);
    });

    it("forgets an agent that left, so its return counts as a first sighting", () => {
        const prev = new Map<string, string>();
        statusChangedIds(prev, [{ id: "a", state: "working", stateSince: 1 }]);
        statusChangedIds(prev, []);
        expect(statusChangedIds(prev, [{ id: "a", state: "idle", idleSince: 2 }])).toEqual([]);
    });
});

describe("workingChildIds", () => {
    const sub = (state: SubagentVM["state"]): SubagentVM => ({ id: state, type: "Explore", state });

    it("names only parents with a child still working", () => {
        const subs = { a: [sub("done"), sub("working")], b: [sub("done")], c: [sub("failure")] };
        expect(workingChildIds([{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }], subs)).toEqual(["a"]);
    });
});

// the parents whose children are read with their tool counts, and of those the ones worth a 2 s listing poll
describe("countedParentIds", () => {
    const agents = [{ id: "a" }, { id: "b" }, { id: "c" }];

    it("names the focused agent and the parent of the open subagent", () => {
        expect(countedParentIds("a", null, agents)).toEqual(["a"]);
        expect(countedParentIds("a", { parentId: "c" }, agents)).toEqual(["a", "c"]);
        expect(countedParentIds(undefined, { parentId: "b" }, agents)).toEqual(["b"]);
    });

    it("names one parent once, when the focus and the open subagent agree", () => {
        expect(countedParentIds("b", { parentId: "b" }, agents)).toEqual(["b"]);
    });

    it("names none with nothing focused, and skips an id that left the roster", () => {
        expect(countedParentIds(undefined, null, agents)).toEqual([]);
        expect(countedParentIds("gone", { parentId: "also-gone" }, agents)).toEqual([]);
    });

    it("counts a parent whether or not a child works", () => {
        // the quiet parent keeps its finished children's counts while it stays focused
        expect(countedParentIds("a", null, [{ id: "a" }])).toEqual(["a"]);
    });
});

describe("watchedParentIds", () => {
    const sub = (state: SubagentVM["state"]): SubagentVM => ({ id: state, type: "Explore", state });
    const agents = [{ id: "a" }, { id: "b" }, { id: "c" }];
    const subs = { a: [sub("working")], b: [sub("done")], c: [sub("working")] };

    it("names a counted parent with a child still working", () => {
        expect(watchedParentIds("a", null, agents, subs)).toEqual(["a"]);
        expect(watchedParentIds("b", { parentId: "c" }, agents, subs)).toEqual(["c"]);
    });

    it("leaves out a counted parent whose children all ended", () => {
        expect(watchedParentIds("b", null, agents, subs)).toEqual([]);
    });

    it("leaves out a parent that works a child but is not counted", () => {
        // the 15 s refresh reads it: counting it would read whole child files for every agent in the roster
        expect(watchedParentIds(undefined, null, agents, subs)).toEqual([]);
        // a and c work a child, but only b is focused
        expect(watchedParentIds("b", null, agents, subs)).toEqual([]);
    });
});

describe("backgroundRunningIds", () => {
    const task = (status: BackgroundTaskStatus): BackgroundTask => ({ toolUseId: status, label: "build", status });

    // a build left running while its agent sits idle: no hook says when it ends, so the poll has to
    it("names only agents with a background task still running", () => {
        const bg = {
            a: [task("completed"), task("running")],
            b: [task("completed"), task("failed"), task("stopped")],
        };
        expect(backgroundRunningIds([{ id: "a" }, { id: "b" }, { id: "c" }], bg)).toEqual(["a"]);
    });
});
