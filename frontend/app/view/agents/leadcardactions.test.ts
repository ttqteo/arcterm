// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { describe, expect, it, vi } from "vitest";
import { DAG_ACTION_TIMEOUT_MS, dagPendingAtom } from "../orchestrate/dagsend";
import { dagAction, rowAction, runCardAction, runCardErrorAtom, tellingRowAtom } from "./leadcardactions";

vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: { DagActionCommand: vi.fn(), DagMergeContinueCommand: vi.fn() },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));

describe("runCardAction", () => {
    it("shows a refusal on the run's card and clears it on the next action", async () => {
        await runCardAction("R", "cancel", () => Promise.reject(new Error("boom")));
        expect(globalStore.get(runCardErrorAtom)["R"]).toBe("cancel failed: boom");
        await runCardAction("R", "cancel", () => Promise.resolve());
        expect(globalStore.get(runCardErrorAtom)["R"]).toBeUndefined();
    });
});

describe("dagAction", () => {
    it("lands a keyboard-run engine refusal on the same card as a click would", async () => {
        vi.mocked(RpcApi.DagActionCommand).mockRejectedValueOnce(new Error("ask already resolved"));
        await dagAction({ runId: "R2", channelId: "C" }, "t-1", "takeover");
        expect(RpcApi.DagActionCommand).toHaveBeenCalledWith(
            {},
            { channelid: "C", runid: "R2", taskid: "t-1", action: "takeover" },
            { timeout: DAG_ACTION_TIMEOUT_MS }
        );
        expect(globalStore.get(runCardErrorAtom)["R2"]).toBe("takeover t-1 failed: ask already resolved");
    });
});

describe("a task action on its way", () => {
    const run = { runId: "R4", channelId: "C" };
    it("holds the task until the engine answers, and frees it on a refusal", async () => {
        let refuse: (e: Error) => void = () => {};
        vi.mocked(RpcApi.DagActionCommand).mockReturnValueOnce(new Promise((_, rej) => (refuse = rej)));
        const sent = rowAction(run, { key: "row:L:t1", taskId: "t1" }, "skip");
        expect(globalStore.get(dagPendingAtom)["R4:t1"]).toBe("skip");
        refuse(new Error("task t1 is running"));
        await sent;
        expect(globalStore.get(dagPendingAtom)["R4:t1"]).toBeUndefined();
        expect(globalStore.get(runCardErrorAtom)["R4"]).toBe("skip t1 failed: task t1 is running");
    });
    it("leaves the task's buttons alone for a Tell, which changes nothing about it", () => {
        vi.mocked(RpcApi.DagActionCommand).mockReturnValueOnce(new Promise(() => {}));
        void dagAction(run, "t2", "tell", "use the other file");
        expect(globalStore.get(dagPendingAtom)["R4:t2"]).toBeUndefined();
    });
});

describe("rowAction", () => {
    const run = { runId: "R3", channelId: "C" };
    it("Tell opens the row's input instead of sending", async () => {
        await rowAction(run, { key: "row:L:t1", taskId: "t1" }, "tell");
        expect(globalStore.get(tellingRowAtom)).toBe("row:L:t1");
        expect(RpcApi.DagActionCommand).not.toHaveBeenCalledWith(
            {},
            expect.objectContaining({ runid: "R3" }),
            expect.anything()
        );
    });
    it("Continue resumes the blocked merge, as the DAG view's resolve does", async () => {
        await rowAction(run, { key: "row:L:t5", taskId: "t5" }, "resolve");
        expect(RpcApi.DagMergeContinueCommand).toHaveBeenCalledWith(
            {},
            { channelid: "C", runid: "R3", taskid: "t5" },
            { timeout: DAG_ACTION_TIMEOUT_MS }
        );
    });
    it("anything else is an engine action", async () => {
        await rowAction(run, { key: "row:L:t9", taskId: "t9" }, "retry");
        expect(RpcApi.DagActionCommand).toHaveBeenCalledWith(
            {},
            { channelid: "C", runid: "R3", taskid: "t9", action: "retry" },
            { timeout: DAG_ACTION_TIMEOUT_MS }
        );
    });
});
