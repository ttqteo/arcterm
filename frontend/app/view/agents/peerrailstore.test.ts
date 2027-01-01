// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    downloadPeerFile,
    peerChangesAtom,
    peerDirsAtom,
    peerDownloadAtom,
    peerFileAtom,
    peerFileOf,
    peerRelPath,
    peerTreeAtom,
    peerTreeOpenAtom,
    readPeerChanges,
    readPeerDirs,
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
        expect(globalStore.get(peerTreeAtom("mac:t2"))).toMatchObject({ reading: true, data: { files: ["a.ts"] } });
        await second;
        expect(globalStore.get(peerTreeAtom("mac:t2")).data?.files).toHaveLength(2);
        void readPeerTree("mac", { ...agent("t3"), cwd: "/other" });
        expect(globalStore.get(peerTreeAtom("mac:t3")).data).toBeNull();
    });
});

describe("readPeerDirs", () => {
    const DIRS: Record<string, string[]> = {
        local: ["local/deep/", "local/page.html"],
        "local/deep": ["local/deep/b.txt"],
    };
    const machine = (fail = new Set<string>()) =>
        vi.spyOn(RpcApi, "PeerAgentsFilesCommand").mockImplementation(async (_c, d) => {
            if (d.what === "list") {
                return { cwd: "/w", list: { files: ["a.ts"], ignored: ["dist/", "local/"], isrepo: true } };
            }
            if (fail.has(d.path)) {
                throw new Error("mac could not be reached");
            }
            return { cwd: "/w", dir: DIRS[d.path] };
        });
    const asked = (ask: ReturnType<typeof machine>) =>
        ask.mock.calls.map(([, d]) => (d.what === "dir" ? d.path : d.what));
    const open = (tab: string, ...dirs: string[]) => globalStore.set(peerTreeOpenAtom(`mac:${tab}`), new Set(dirs));

    it("lists an ignored folder once it is opened, one level at a time, and never one that stays closed", async () => {
        const ask = machine();
        await readPeerTree("mac", agent("d1"));
        await readPeerDirs("mac", agent("d1"));
        expect(asked(ask)).toEqual(["list"]);
        open("d1", "local");
        await Promise.all([readPeerDirs("mac", agent("d1")), readPeerDirs("mac", agent("d1"))]);
        open("d1", "local", "local/deep");
        await readPeerDirs("mac", agent("d1"));
        expect(asked(ask)).toEqual(["list", "local", "local/deep"]);
        expect(globalStore.get(peerDirsAtom("mac:d1")).get("local/deep")?.entries).toEqual(["local/deep/b.txt"]);
    });

    it("reads the open folders again with the list, so a fresh tree does not fold them", async () => {
        const ask = machine();
        await readPeerTree("mac", agent("d2"));
        open("d2", "local", "local/deep");
        await readPeerDirs("mac", agent("d2"));
        ask.mockClear();
        await readPeerTree("mac", agent("d2"), true);
        expect(asked(ask)).toEqual(["list", "local", "local/deep"]);
        expect([...globalStore.get(peerDirsAtom("mac:d2")).keys()]).toEqual(["local", "local/deep"]);
    });

    it("says why a folder could not be read, and tries it again when it is opened again", async () => {
        const fail = new Set(["local"]);
        machine(fail);
        await readPeerTree("mac", agent("d3"));
        open("d3", "local");
        await readPeerDirs("mac", agent("d3"));
        expect(globalStore.get(peerDirsAtom("mac:d3")).get("local")).toEqual({
            entries: [],
            err: "mac could not be reached",
        });
        fail.clear();
        await readPeerDirs("mac", agent("d3"));
        expect(globalStore.get(peerDirsAtom("mac:d3")).get("local")).toEqual({ entries: DIRS.local, err: "" });
    });
});

describe("peerRelPath", () => {
    it("is a path inside the agent's folder, as either system writes it", () => {
        expect(peerRelPath("D:\\work\\app", "D:\\work\\app\\local\\page.html")).toBe("local/page.html");
        expect(peerRelPath("D:\\work\\app", "d:/work/app/a.ts")).toBe("a.ts");
        expect(peerRelPath("/w/app", "src/../a.ts")).toBe("a.ts");
        expect(peerRelPath("/w/app", "/w/app/src/a.ts")).toBe("src/a.ts");
    });

    it("is null for what the machine would not read: outside the folder, from home, or with no folder known", () => {
        expect(peerRelPath("/w/app", "/w/app2/a.ts")).toBeNull();
        expect(peerRelPath("/w/app", "../a.ts")).toBeNull();
        expect(peerRelPath("/w/app", "~/a.ts")).toBeNull();
        expect(peerRelPath("/w/app", "/w/app")).toBeNull();
        expect(peerRelPath(undefined, "a.ts")).toBeNull();
    });
});

describe("downloadPeerFile", () => {
    it("says where the copy is, or why there is none", async () => {
        const save = vi
            .spyOn(RpcApi, "PeerAgentsDownloadCommand")
            .mockResolvedValueOnce({ path: "/me/Downloads/a.html" });
        const one = downloadPeerFile("mac", agent("s1"), "local/a.html");
        await downloadPeerFile("mac", agent("s1"), "local/a.html");
        expect(save).toHaveBeenCalledTimes(1);
        await one;
        expect(globalStore.get(peerDownloadAtom("mac:s1"))).toEqual({
            path: "local/a.html",
            saved: "/me/Downloads/a.html",
            err: "",
            busy: false,
        });
        save.mockRejectedValueOnce(new Error("the file is 34.0 MB"));
        await downloadPeerFile("mac", agent("s1"), "b.bin");
        expect(globalStore.get(peerDownloadAtom("mac:s1"))).toEqual({
            path: "b.bin",
            saved: "",
            err: "the file is 34.0 MB",
            busy: false,
        });
    });
});
