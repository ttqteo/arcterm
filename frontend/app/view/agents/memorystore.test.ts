// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
    memoryBusyAtom,
    memoryErrorAtom,
    memoryProjectsAtom,
    selectMemoryChange,
    selectMemoryProject,
    undoMemoryBatch,
} from "./memorystore";

vi.mock("@/app/cockpit/cockpit-actions", () => ({ launchAgent: vi.fn() }));
vi.mock("@/app/store/wps", () => ({ waveEventSubscribeSingle: vi.fn() }));
vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: {} }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));

describe("the Memory tab's error alert", () => {
    beforeEach(() => globalStore.set(memoryErrorAtom, "Could not undo the change in demo: backup manifest missing"));

    it("clears when j/k or a click moves to another change", () => {
        selectMemoryChange("c2");
        expect(globalStore.get(memoryErrorAtom)).toBeNull();
    });

    it("clears when another project is picked", () => {
        selectMemoryProject("other");
        expect(globalStore.get(memoryErrorAtom)).toBeNull();
    });
});

describe("undoMemoryBatch", () => {
    const rpc = RpcApi as unknown as { UndoMemoryBatchCommand: ReturnType<typeof vi.fn> };
    const proj = (project: string, checkedat: number) => ({ project, checkedat }) as MemHygieneProject;

    beforeEach(() => {
        globalStore.set(memoryErrorAtom, null);
        globalStore.set(memoryProjectsAtom, [proj("demo", 1), proj("other", 1)]);
        rpc.UndoMemoryBatchCommand = vi.fn();
    });

    it("lands the returned project in place of the listed one", async () => {
        rpc.UndoMemoryBatchCommand.mockResolvedValue(proj("demo", 2));
        await undoMemoryBatch("demo", "b1");
        expect(rpc.UndoMemoryBatchCommand.mock.calls[0][1]).toEqual({ project: "demo", batchid: "b1" });
        expect(globalStore.get(memoryProjectsAtom)?.map((p) => p.checkedat)).toEqual([2, 1]);
        expect(globalStore.get(memoryBusyAtom)).toBe(false);
    });

    it("puts a refusal in the alert, naming the project", async () => {
        rpc.UndoMemoryBatchCommand.mockRejectedValue(new Error("a.md changed since it was applied (undid 1 of 3)"));
        await undoMemoryBatch("demo", "b1");
        expect(globalStore.get(memoryErrorAtom)).toBe(
            "Could not undo what Arc applied in demo: a.md changed since it was applied (undid 1 of 3)"
        );
        expect(globalStore.get(memoryProjectsAtom)?.map((p) => p.checkedat)).toEqual([1, 1]);
    });
});
