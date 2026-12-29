// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    peerChangesAtom,
    peerFileAtom,
    peerFileOf,
    peerTreeAtom,
    readPeerChanges,
    readPeerFile,
    readPeerTree,
} from "./peerrailstore";

vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));

const agent = (tabid: string, state = "idle") => ({ tabid, state, sleptat: 0 }) as AgentInfo;
const PATCH = "diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-old\n+new\n";

afterEach(() => vi.restoreAllMocks());

describe("readPeerChanges", () => {
    it("reads once for a state of the agent, and again once it moved on or the person asks", async () => {
        const ask = vi.spyOn(RpcApi, "PeerAgentsFilesCommand").mockResolvedValue({
            cwd: "/w",
            changes: { branch: "main", statusz: "M  a.ts\0", numstat: "1\t1\ta.ts\n", isrepo: true },
            patch: { patch: PATCH, isrepo: true },
        } as CommandPeerAgentsFilesRtnData);
        await readPeerChanges("mac", agent("c1"));
        await readPeerChanges("mac", agent("c1"));
        expect(ask).toHaveBeenCalledTimes(1);
        const got = globalStore.get(peerChangesAtom("mac:c1"));
        expect(got.data?.files).toMatchObject([{ path: "a.ts", adds: 1, dels: 1 }]);
        expect(got.data?.patch.map((f) => f.path)).toEqual(["a.ts"]);
        await readPeerChanges("mac", agent("c1", "working"));
        await readPeerChanges("mac", agent("c1", "working"), true);
        expect(ask).toHaveBeenCalledTimes(3);
    });

    it("keeps the last changes when a later read fails, and tries again the next time", async () => {
        const ask = vi.spyOn(RpcApi, "PeerAgentsFilesCommand");
        ask.mockResolvedValueOnce({
            cwd: "/w",
            changes: { branch: "main", statusz: "M  a.ts\0", numstat: "1\t1\ta.ts\n", isrepo: true },
        } as CommandPeerAgentsFilesRtnData);
        await readPeerChanges("mac", agent("c2"));
        ask.mockRejectedValueOnce(new Error("mac could not be reached"));
        await readPeerChanges("mac", agent("c2"), true);
        const got = globalStore.get(peerChangesAtom("mac:c2"));
        expect(got.err).toBe("mac could not be reached");
        expect(got.data?.files).toHaveLength(1);
        ask.mockResolvedValueOnce({ cwd: "/w" } as CommandPeerAgentsFilesRtnData);
        await readPeerChanges("mac", agent("c2"));
        expect(globalStore.get(peerChangesAtom("mac:c2")).err).toBe("");
    });
});

describe("readPeerFile", () => {
    it("drops a slow file's text once another file was opened", async () => {
        let slow: (v: CommandPeerAgentsFilesRtnData) => void = () => {};
        vi.spyOn(RpcApi, "PeerAgentsFilesCommand").mockImplementation((_c, d) =>
            d.path === "slow.ts"
                ? new Promise((r) => (slow = r))
                : Promise.resolve({ cwd: "/w", file: { content: "fast", isrepo: true } })
        );
        const first = readPeerFile("mac", agent("f1"), "slow.ts");
        await readPeerFile("mac", agent("f1"), "fast.ts");
        slow({ cwd: "/w", file: { content: "slow", isrepo: true } });
        await first;
        expect(globalStore.get(peerFileAtom("mac:f1")).data).toEqual({ kind: "text", text: "fast" });
    });
});

describe("peerFileOf", () => {
    it("tells an empty file from one that is gone, binary or too large", () => {
        expect(peerFileOf({ content: "", isrepo: true })).toEqual({ kind: "text", text: "" });
        expect(peerFileOf({ content: "", isrepo: true, missing: true }).kind).toBe("missing");
        expect(peerFileOf({ content: "", isrepo: true, binary: true, size: 9 })).toEqual({ kind: "binary", size: 9 });
        expect(peerFileOf({ content: "", isrepo: true, toolarge: true, size: 9 }).kind).toBe("toolarge");
        expect(peerFileOf(undefined).kind).toBe("missing");
    });
});

describe("readPeerTree", () => {
    it("draws the folder's last tree at once for a second agent in it, and reads its own", async () => {
        const list = (files: string[]) =>
            ({ cwd: "/w", list: { files, isrepo: true } }) as CommandPeerAgentsFilesRtnData;
        const ask = vi.spyOn(RpcApi, "PeerAgentsFilesCommand").mockResolvedValue(list(["a.ts"]));
        await readPeerTree("mac", { ...agent("t1"), cwd: "/w" });
        ask.mockResolvedValue(list(["a.ts", "b.ts"]));
        const second = readPeerTree("mac", { ...agent("t2"), cwd: "/w" });
        expect(globalStore.get(peerTreeAtom("mac:t2"))).toMatchObject({ reading: true, data: { count: 1 } });
        await second;
        expect(globalStore.get(peerTreeAtom("mac:t2")).data?.count).toBe(2);
        void readPeerTree("mac", { ...agent("t3"), cwd: "/other" });
        expect(globalStore.get(peerTreeAtom("mac:t3")).data).toBeNull();
    });
});
