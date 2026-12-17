// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => ({ GitBranchCountsCommand: vi.fn() }));
vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: rpc }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));

import { globalStore } from "@/app/store/jotaiStore";
import { countChanges, parseGitChanges } from "./gitstatus";
import { branchCountsAtom, loadBranchCounts, uncountedOf } from "./railbranchcounts";

const counts = () => globalStore.get(branchCountsAtom);

beforeEach(() => {
    rpc.GitBranchCountsCommand.mockReset();
    globalStore.set(branchCountsAtom, null);
});

describe("loadBranchCounts", () => {
    it("waits longer than the server's own budget, and says it is reading until the counts land", async () => {
        let answer: (r: { numstat: string }) => void = () => {};
        rpc.GitBranchCountsCommand.mockReturnValue(new Promise((r) => (answer = r)));
        const read = loadBranchCounts("/repo", "m1");
        await vi.waitFor(() => expect(rpc.GitBranchCountsCommand).toHaveBeenCalled());
        const [, data, opts] = rpc.GitBranchCountsCommand.mock.calls[0];
        expect(data).toEqual({ cwd: "/repo", ref: "m1" });
        expect(opts.timeout).toBeGreaterThan(120_000);
        expect(uncountedOf(counts())).toEqual({ kind: "reading" });
        answer({ numstat: "3\t1\ta.ts\n" });
        await read;
        expect(uncountedOf(counts())).toBeUndefined();
    });

    it("keeps the counts on screen while the same branch is counted again, and drops them for another", async () => {
        rpc.GitBranchCountsCommand.mockResolvedValueOnce({ numstat: "1\t0\ta.ts\n" });
        await loadBranchCounts("/repo", "m1");
        rpc.GitBranchCountsCommand.mockReturnValue(new Promise(() => {}));
        void loadBranchCounts("/repo", "m1");
        expect(counts()).toMatchObject({ status: "ready" });
        void loadBranchCounts("/repo", "m2");
        expect(counts()).toEqual({ key: "/repo|m2", status: "reading" });
    });

    it("says why a count failed, and a retry reads again", async () => {
        rpc.GitBranchCountsCommand.mockRejectedValueOnce(new Error("git: deadline"));
        await loadBranchCounts("/repo", "m1");
        expect(uncountedOf(counts())).toEqual({ kind: "failed", message: "git: deadline" });
        rpc.GitBranchCountsCommand.mockResolvedValueOnce({ numstat: "" });
        await loadBranchCounts("/repo", "m1");
        expect(uncountedOf(counts())).toBeUndefined();
    });

    it("drops an older read that lands after a newer one", async () => {
        let late: (r: { numstat: string }) => void = () => {};
        rpc.GitBranchCountsCommand.mockReturnValueOnce(new Promise((r) => (late = r)));
        const first = loadBranchCounts("/repo", "m1");
        rpc.GitBranchCountsCommand.mockResolvedValueOnce({ numstat: "new" });
        await loadBranchCounts("/repo", "m1");
        late({ numstat: "old" });
        await first;
        expect(counts()).toMatchObject({ numstat: "new" });
    });
});

describe("countChanges", () => {
    it("puts the counts on a list read without them, the later of two rows standing", () => {
        const listed = parseGitChanges("M  a.ts\0A  b.ts\0R  new.ts\0old.ts\0", "");
        const numstat = "1\t0\ta.ts\n5\t0\tb.ts\n2\t1\told.ts => new.ts\n9\t3\ta.ts\n";
        const { files, adds, dels } = countChanges(listed.files, numstat);
        expect(files).toEqual([
            { path: "a.ts", status: "M", adds: 9, dels: 3 },
            { path: "b.ts", status: "A", adds: 5, dels: 0 },
            { path: "new.ts", status: "R", adds: 2, dels: 1, from: "old.ts" },
        ]);
        expect([adds, dels]).toEqual([16, 4]);
    });
});
