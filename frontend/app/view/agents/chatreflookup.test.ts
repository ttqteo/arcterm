// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it, vi } from "vitest";

const getRun = vi.hoisted(() => vi.fn());
vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: { GetRunCommand: (...a: unknown[]) => getRun(...a) } }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));

import { globalStore } from "@/app/store/jotaiStore";
import {
    badgeRuns,
    lookedUpRun,
    lookedUpRunsAtom,
    lookUpRun,
    runTokenRead,
    sameProject,
    type LookedUpRun,
} from "./chatreflookup";
import { resolveRef } from "./refbadge";

const PROJECT = "D:\\work\\Arc";
const OTHER = "D:\\work\\Other";
const ID = "deadbeef";

const answer = (oid: string, goal: string, projectpath: string) => ({
    run: { oid, id: oid, goal } as unknown as Run,
    channel: { oid: "c1", projectpath } as unknown as Channel,
});

const src = (runs: readonly LookedUpRun[]) => ({
    agents: [],
    runs,
    councils: [],
    project: PROJECT,
});

describe("runTokenRead", () => {
    it("looks a token of 8 or more characters up by its id and never reads the project's list for it", () => {
        for (const id of [ID, "deadbeef0", "deadbeef-1234-5678-9abc-def012345678"]) {
            expect(runTokenRead(id, { listUnread: true })).toBe("lookup");
            expect(runTokenRead(id, { listUnread: false })).toBe("lookup");
        }
    });

    it("reads the project's list for a shorter token while it is unread, and nothing once it is read", () => {
        expect(runTokenRead("dead", { listUnread: true })).toBe("list");
        expect(runTokenRead("deadbee", { listUnread: true })).toBe("list");
        expect(runTokenRead("dead", { listUnread: false })).toBeNull();
    });
});

describe("sameProject", () => {
    it("matches paths that differ only in case, slashes or a trailing slash", () => {
        expect(sameProject("D:\\work\\Arc", "d:/work/arc")).toBe(true);
        expect(sameProject("D:/work/Arc/", "D:\\work\\Arc")).toBe(true);
        expect(sameProject("D:\\work\\Arc", "D:\\work\\Other")).toBe(false);
        expect(sameProject("D:\\work\\Arc", "")).toBe(false);
    });
});

describe("lookedUpRun", () => {
    it("takes a run whose channel is bound to the chat's project, spelled either way", () => {
        expect(lookedUpRun(answer(ID + "0001", "Tidy the lag\nmore", "d:/work/arc/"), PROJECT)).toEqual({
            oid: ID + "0001",
            goal: "Tidy the lag\nmore",
        });
    });

    it("takes no run of another project", () => {
        expect(lookedUpRun(answer(ID + "0001", "Tidy", OTHER), PROJECT)).toBeNull();
    });

    it("takes nothing from an answer with no run, no channel or no project", () => {
        expect(lookedUpRun({}, PROJECT)).toBeNull();
        expect(lookedUpRun(undefined, PROJECT)).toBeNull();
        expect(lookedUpRun({ run: { oid: ID } as unknown as Run }, PROJECT)).toBeNull();
        expect(lookedUpRun(answer(ID, "Tidy", ""), PROJECT)).toBeNull();
        expect(lookedUpRun(answer(ID, "Tidy", PROJECT), "")).toBeNull();
    });

    it("keeps a goal's first 300 characters, as the cut run list does, so a 240 KB plan is not held", () => {
        const found = lookedUpRun(answer(ID, "x".repeat(5000), PROJECT), PROJECT);
        expect(found?.goal).toHaveLength(300);
    });

    it("cuts a goal between characters, never inside one", () => {
        const found = lookedUpRun(answer(ID, "😀".repeat(400), PROJECT), PROJECT);
        expect(Array.from(found?.goal ?? "")).toHaveLength(300);
    });
});

describe("badgeRuns", () => {
    const run = (oid: string, goal = "") => ({ oid, goal });
    it("is the looked-up runs while the project's list is unread", () => {
        expect(badgeRuns(null, [run("a")])).toEqual([run("a")]);
    });
    it("adds the looked-up runs the list does not hold, and counts a run in both once", () => {
        const out = badgeRuns([run("a", "listed"), run("b")], [run("a", "looked"), run("c")]);
        expect(out.map((r) => r.oid)).toEqual(["a", "b", "c"]);
        expect(out[0].goal).toBe("listed");
    });
    it("returns the list itself when nothing was looked up", () => {
        const list = [run("a")];
        expect(badgeRuns(list, [])).toBe(list);
    });
});

describe("a looked-up run through resolveRef", () => {
    it("resolves a run of the chat's project, named by the first line of its goal", () => {
        const found = lookedUpRun(answer(ID + "0001", "Cut the answers\nand more", PROJECT), PROJECT);
        expect(found).not.toBeNull();
        expect(resolveRef("run", ID, src([found!]))).toMatchObject({
            status: "resolved",
            kind: "run",
            id: ID + "0001",
            name: "Cut the answers",
        });
    });

    it("does not resolve a run of another project: it was never added", () => {
        const found = lookedUpRun(answer(ID + "0001", "Cut the answers", OTHER), PROJECT);
        expect(found).toBeNull();
        expect(resolveRef("run", ID, src([])).status).toBe("unresolved");
    });
});

describe("lookUpRun", () => {
    beforeEach(() => {
        getRun.mockReset();
    });

    // each test names its own project: the store remembers what it asked, per project and token
    it("asks getrun once for an 8-character token, and a run of the project joins the looked-up list", async () => {
        const project = "D:\\work\\lookup-hit";
        getRun.mockResolvedValue(answer(ID + "0001", "Cut the answers", project));
        await lookUpRun(project, ID);
        expect(getRun).toHaveBeenCalledTimes(1);
        expect(getRun.mock.calls[0][1]).toStrictEqual({ runid: ID });
        expect(globalStore.get(lookedUpRunsAtom(project))).toEqual([{ oid: ID + "0001", goal: "Cut the answers" }]);
    });

    it("asks no getrun for a token under 8 characters", async () => {
        const project = "D:\\work\\lookup-short";
        await lookUpRun(project, "dead");
        await lookUpRun(project, "deadbee");
        expect(getRun).not.toHaveBeenCalled();
        expect(globalStore.get(lookedUpRunsAtom(project))).toEqual([]);
    });

    it("does not ask a token twice, a hit or a miss", async () => {
        const project = "D:\\work\\lookup-twice";
        getRun.mockResolvedValue({});
        await lookUpRun(project, ID);
        await lookUpRun(project, ID);
        expect(getRun).toHaveBeenCalledTimes(1);
        getRun.mockResolvedValue(answer("cafef00d0001", "Hit", project));
        await lookUpRun(project, "cafef00d");
        await lookUpRun(project, "cafef00d");
        expect(getRun).toHaveBeenCalledTimes(2);
    });

    it("asks once for a token read at once by several badges", async () => {
        const project = "D:\\work\\lookup-parallel";
        getRun.mockResolvedValue({});
        await Promise.all([lookUpRun(project, ID), lookUpRun(project, ID), lookUpRun(project, ID)]);
        expect(getRun).toHaveBeenCalledTimes(1);
    });

    it("remembers a run of another project as a miss for this one", async () => {
        const project = "D:\\work\\lookup-other";
        getRun.mockResolvedValue(answer(ID + "0001", "Not here", OTHER));
        await lookUpRun(project, ID);
        await lookUpRun(project, ID);
        expect(getRun).toHaveBeenCalledTimes(1);
        expect(globalStore.get(lookedUpRunsAtom(project))).toEqual([]);
    });

    it("treats a failed read (an ambiguous prefix) as a miss and does not ask again", async () => {
        const project = "D:\\work\\lookup-fail";
        getRun.mockRejectedValue(new Error("run id deadbeef is ambiguous"));
        await lookUpRun(project, ID);
        await lookUpRun(project, ID);
        expect(getRun).toHaveBeenCalledTimes(1);
        expect(globalStore.get(lookedUpRunsAtom(project))).toEqual([]);
    });

    it("keys a token by the project's spelling too: one path written two ways asks once", async () => {
        getRun.mockResolvedValue({});
        await lookUpRun("D:\\work\\lookup-spell", ID);
        await lookUpRun("d:/work/lookup-spell/", ID);
        expect(getRun).toHaveBeenCalledTimes(1);
    });

    it("adds a run once when two lookups name it", async () => {
        const project = "D:\\work\\lookup-dupe";
        getRun.mockResolvedValue(answer(ID + "0001", "Same run", project));
        await lookUpRun(project, ID);
        await lookUpRun(project, ID + "0");
        expect(globalStore.get(lookedUpRunsAtom(project))).toHaveLength(1);
    });
});
