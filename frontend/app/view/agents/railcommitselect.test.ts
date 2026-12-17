// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => ({ GitChangesCommand: vi.fn() }));
vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: rpc }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
const fault = vi.hoisted(() => ({ devCommitFault: vi.fn(async () => {}) }));
vi.mock("./changesstatus", () => fault);

import { globalStore } from "@/app/store/jotaiStore";
import type { HistoryRow } from "./historyrows";
import { EMPTY_TREE } from "./railchangesview";
import {
    clearRailCommit,
    commitShas,
    keepRailCommit,
    loadRailCommitFiles,
    railCommitFilesAtom,
    railCommitSelectionAtom,
    toggleRailCommit,
    warmRailCommitFiles,
    type RailCommitSelection,
} from "./railcommitselect";

const NUL = "\0";
const sel = (over: Partial<RailCommitSelection> = {}): RailCommitSelection => ({
    sha: "c1",
    parent: "p1",
    range: "branch",
    ...over,
});
const changes = (statusz: string, numstat: string) => ({ branch: "", statusz, numstat, isrepo: true });
const stored = (id = "a1") => globalStore.get(railCommitSelectionAtom)[id];
const files = (id = "a1") => globalStore.get(railCommitFilesAtom)[id];

beforeEach(() => {
    rpc.GitChangesCommand.mockReset();
    fault.devCommitFault.mockReset();
    fault.devCommitFault.mockResolvedValue(undefined);
    globalStore.set(railCommitSelectionAtom, {});
    globalStore.set(railCommitFilesAtom, {});
});

describe("keepRailCommit", () => {
    it("keeps a selection made under the choice that is on, while its sha is listed", () => {
        expect(keepRailCommit(sel(), "branch", ["c0", "c1"])).toEqual(sel());
    });

    it("keeps it while the commits are still loading", () => {
        expect(keepRailCommit(sel(), "branch", null)).toEqual(sel());
    });

    it("clears it when Session / Branch is not the choice it was made under", () => {
        expect(keepRailCommit(sel({ range: "session" }), "branch", ["c1"])).toBeUndefined();
        expect(keepRailCommit(sel({ range: "session" }), "branch", null)).toBeUndefined();
    });

    it("clears it when its sha is no longer among the listed commits (a rebase, an amend, past the cap)", () => {
        expect(keepRailCommit(sel(), "branch", ["c0", "c2"])).toBeUndefined();
        expect(keepRailCommit(sel(), "branch", [])).toBeUndefined();
    });

    it("has nothing to keep without a selection", () => {
        expect(keepRailCommit(undefined, "branch", ["c1"])).toBeUndefined();
    });
});

describe("commitShas", () => {
    const row = (over: Partial<HistoryRow>): HistoryRow =>
        ({
            hash: "x",
            parents: [],
            subject: "",
            author: "",
            email: "",
            ts: 0,
            when: "",
            refs: [],
            ...over,
        }) as HistoryRow;

    it("lists the commit rows, without the uncommitted and root rows", () => {
        const rows = [
            row({ hash: "work", workingTree: true }),
            row({ hash: "c2" }),
            row({ hash: "c1" }),
            row({ hash: "root", boundary: true }),
        ];
        expect(commitShas({ rows, count: 2, more: false })).toEqual(["c2", "c1"]);
    });
});

describe("selection atom", () => {
    const commit = { hash: "c1", parents: ["p1", "p2"] };

    it("holds the sha, its first parent and the choice, per agent", () => {
        toggleRailCommit("a1", commit, "branch");
        expect(stored()).toEqual(sel());
        expect(stored("a2")).toBeUndefined();
    });

    it("reads a root commit against the empty tree", () => {
        toggleRailCommit("a1", { hash: "r0", parents: [] }, "session");
        expect(stored()).toEqual(sel({ sha: "r0", parent: EMPTY_TREE, range: "session" }));
    });

    it("a second click on the selected row deselects it; another row replaces it", () => {
        toggleRailCommit("a1", commit, "branch");
        toggleRailCommit("a1", { hash: "c2", parents: ["c1"] }, "branch");
        expect(stored()).toEqual(sel({ sha: "c2", parent: "c1" }));
        toggleRailCommit("a1", { hash: "c2", parents: ["c1"] }, "branch");
        expect(stored()).toBeUndefined();
    });

    it("clears one agent's selection alone", () => {
        toggleRailCommit("a1", commit, "branch");
        toggleRailCommit("a2", commit, "branch");
        clearRailCommit("a1");
        expect(stored("a1")).toBeUndefined();
        expect(stored("a2")).toEqual(sel());
    });
});

describe("warmRailCommitFiles", () => {
    it("asks for what the click will ask, once per commit, and draws nothing", async () => {
        rpc.GitChangesCommand.mockResolvedValue(changes("", ""));
        warmRailCommitFiles("/warm", { hash: "c1", parents: ["p1", "p2"] });
        warmRailCommitFiles("/warm", { hash: "c1", parents: ["p1", "p2"] });
        expect(rpc.GitChangesCommand).toHaveBeenCalledTimes(1);
        expect(files()).toBeUndefined();
        await loadRailCommitFiles("a1", "/warm", sel());
        const [warm, click] = rpc.GitChangesCommand.mock.calls;
        expect(click).toEqual(warm);
    });

    it("asks again after a failed read", async () => {
        rpc.GitChangesCommand.mockRejectedValueOnce(new Error("busy")).mockResolvedValue(changes("", ""));
        warmRailCommitFiles("/warm", { hash: "c2", parents: ["c1"] });
        await vi.waitFor(() => {
            warmRailCommitFiles("/warm", { hash: "c2", parents: ["c1"] });
            expect(rpc.GitChangesCommand).toHaveBeenCalledTimes(2);
        });
    });
});

describe("loadRailCommitFiles", () => {
    it("reads the commit against its first parent, counts only, and lists its files", async () => {
        rpc.GitChangesCommand.mockResolvedValue(changes(`M  a.ts${NUL}A  b.ts${NUL}`, "3\t1\ta.ts\n5\t0\tb.ts\n"));
        await loadRailCommitFiles("a1", "/repo", sel());
        expect(rpc.GitChangesCommand).toHaveBeenCalledWith(
            {},
            { cwd: "/repo", ref: "p1", end: "c1", countsonly: true }
        );
        expect(files()).toMatchObject({ key: "/repo|c1", status: "ready" });
        const state = files();
        expect(state?.status === "ready" ? state.files.map((f) => [f.path, f.adds, f.dels]) : null).toEqual([
            ["a.ts", 3, 1],
            ["b.ts", 5, 0],
        ]);
    });

    it("reads a root commit against the empty tree", async () => {
        rpc.GitChangesCommand.mockResolvedValue(changes(`A  a.ts${NUL}`, "1\t0\ta.ts\n"));
        await loadRailCommitFiles("a1", "/repo", sel({ sha: "r0", parent: EMPTY_TREE }));
        expect(rpc.GitChangesCommand).toHaveBeenCalledWith(
            {},
            { cwd: "/repo", ref: EMPTY_TREE, end: "r0", countsonly: true }
        );
    });

    it("shows loading for a commit not read yet", async () => {
        rpc.GitChangesCommand.mockReturnValueOnce(new Promise(() => {}));
        void loadRailCommitFiles("a1", "/repo", sel());
        await Promise.resolve();
        expect(files()).toEqual({ key: "/repo|c1", status: "loading" });
    });

    it("keeps git's message when the read throws, and reads again on a retry", async () => {
        rpc.GitChangesCommand.mockRejectedValueOnce(new Error("git changes: bad object p1"));
        await loadRailCommitFiles("a1", "/repo", sel());
        expect(files()).toEqual({ key: "/repo|c1", status: "failed", message: "git changes: bad object p1" });

        rpc.GitChangesCommand.mockResolvedValueOnce(changes(`A  a.ts${NUL}`, "1\t0\ta.ts\n"));
        await loadRailCommitFiles("a1", "/repo", sel());
        expect(files()).toMatchObject({ status: "ready" });
        expect(rpc.GitChangesCommand).toHaveBeenCalledTimes(2);
    });

    it("fails with a message when the folder is not a repository", async () => {
        rpc.GitChangesCommand.mockResolvedValue({ branch: "", statusz: "", numstat: "", isrepo: false });
        await loadRailCommitFiles("a1", "/repo", sel());
        expect(files()).toMatchObject({ status: "failed" });
    });

    it("lets the dev fault hook fail or hang the read before it is made", async () => {
        fault.devCommitFault.mockRejectedValueOnce(new Error("injected by __commitChangesFault"));
        await loadRailCommitFiles("a1", "/repo", sel());
        expect(rpc.GitChangesCommand).not.toHaveBeenCalled();
        expect(files()).toEqual({
            key: "/repo|c1",
            status: "failed",
            message: "injected by __commitChangesFault",
        });
    });

    it("drops a read a newer one overtook", async () => {
        let first: (v: unknown) => void = () => {};
        rpc.GitChangesCommand.mockReturnValueOnce(new Promise((r) => (first = r)));
        const older = loadRailCommitFiles("a1", "/repo", sel({ sha: "c1" }));
        rpc.GitChangesCommand.mockResolvedValueOnce(changes(`A  new.ts${NUL}`, "1\t0\tnew.ts\n"));
        await loadRailCommitFiles("a1", "/repo", sel({ sha: "c2" }));
        first(changes(`A  old.ts${NUL}`, "1\t0\told.ts\n"));
        await older;
        expect(files()).toMatchObject({ key: "/repo|c2", status: "ready" });
    });

    it("does not read a ready commit twice, but reads the same sha in another folder", async () => {
        rpc.GitChangesCommand.mockResolvedValue(changes(`A  a.ts${NUL}`, "1\t0\ta.ts\n"));
        await loadRailCommitFiles("a1", "/repo", sel());
        await loadRailCommitFiles("a1", "/repo", sel());
        expect(rpc.GitChangesCommand).toHaveBeenCalledTimes(1);
        await loadRailCommitFiles("a1", "/other", sel());
        expect(rpc.GitChangesCommand).toHaveBeenCalledTimes(2);
    });

    it("keeps each agent's read apart", async () => {
        rpc.GitChangesCommand.mockResolvedValue(changes(`A  a.ts${NUL}`, "1\t0\ta.ts\n"));
        await loadRailCommitFiles("a1", "/repo", sel());
        await loadRailCommitFiles("a2", "/repo", sel());
        expect(rpc.GitChangesCommand).toHaveBeenCalledTimes(2);
        expect(files("a1")).toMatchObject({ status: "ready" });
        expect(files("a2")).toMatchObject({ status: "ready" });
    });
});
