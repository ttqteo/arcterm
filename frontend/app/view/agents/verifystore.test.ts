// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const getState = vi.fn();
const skipCmd = vi.fn();
vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        GetVerifyStateCommand: (...a: any[]) => getState(...a),
        VerifySkipCommand: (...a: any[]) => skipCmd(...a),
    },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/store/wps", () => ({ waveEventSubscribeSingle: () => () => {} }));

import { globalStore } from "@/app/store/jotaiStore";
import { agentStateChanged, loadVerify, skipVerify, verifyStateAtom, watchVerify } from "./verifystore";

const state = (verdict: string): VerifyStateData => ({ rows: [], verdict }) as VerifyStateData;

let errorLog: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
    getState.mockReset();
    skipCmd.mockReset();
    errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
    errorLog.mockRestore();
});

const logged = (what: string) => errorLog.mock.calls.filter((c) => String(c[0]).startsWith(what)).length;

describe("reads", () => {
    test("a failed read keeps the state the block had", async () => {
        getState.mockResolvedValueOnce(state("red"));
        await loadVerify("keep", "/r");
        getState.mockRejectedValueOnce(new Error("timeout"));
        await loadVerify("keep", "/r");
        expect(globalStore.get(verifyStateAtom("keep"))?.verdict).toBe("red");
    });

    test("a failing read is logged when it starts failing, and again once a read went through in between", async () => {
        getState.mockResolvedValueOnce(state("passed"));
        await loadVerify("log", "/r");
        getState.mockRejectedValue(new Error("timeout"));
        await loadVerify("log", "/r");
        await loadVerify("log", "/r");
        expect(logged("GetVerifyStateCommand")).toBe(1);
        getState.mockResolvedValueOnce(state("passed"));
        await loadVerify("log", "/r");
        await loadVerify("log", "/r");
        expect(logged("GetVerifyStateCommand")).toBe(2);
    });
});

describe("skipVerify", () => {
    test("a failed skip throws the message the tile shows, and is logged even after a failed read", async () => {
        getState.mockRejectedValueOnce(new Error("timeout"));
        await loadVerify("skipfail", "/r");
        skipCmd.mockRejectedValueOnce(new Error("the store is not running"));
        await expect(skipVerify("skipfail", "/r", "a", false)).rejects.toThrow(
            "Couldn't skip: the store is not running"
        );
        expect(logged("VerifySkipCommand")).toBe(1);
        // nothing changed at the server: no read follows
        expect(getState).toHaveBeenCalledTimes(1);
    });

    test("a failed undo says it was the undo", async () => {
        skipCmd.mockRejectedValueOnce(new Error("refused"));
        await expect(skipVerify("undofail", "/r", "", true)).rejects.toThrow("Couldn't undo the skip: refused");
    });

    test("a skip that went through reads the state again", async () => {
        skipCmd.mockResolvedValueOnce(undefined);
        getState.mockResolvedValueOnce(state("passed"));
        await skipVerify("skipok", "/r", "a", false);
        expect(skipCmd).toHaveBeenCalledWith({}, { blockid: "skipok", scenario: "a", undo: false });
        expect(globalStore.get(verifyStateAtom("skipok"))?.verdict).toBe("passed");
    });
});

describe("agentStateChanged", () => {
    test("the rail and the header chip showing one agent read once between them when its state changes", () => {
        const rail = watchVerify("two", "/r");
        const chip = watchVerify("two", "/r");
        // the first state each view sees is the one the mount read covered
        expect(agentStateChanged("two", "/r", "idle")).toBe(false);
        expect(agentStateChanged("two", "/r", "idle")).toBe(false);
        expect(agentStateChanged("two", "/r", "working")).toBe(true);
        expect(agentStateChanged("two", "/r", "working")).toBe(false);
        expect(agentStateChanged("two", "/r", "idle")).toBe(true);
        expect(agentStateChanged("two", "/r", "idle")).toBe(false);
        rail();
        chip();
    });

    test("a block no view shows, or a cwd it is not shown against, reads nothing", () => {
        expect(agentStateChanged("nobody", "/r", "working")).toBe(false);
        const release = watchVerify("other", "/a");
        agentStateChanged("other", "/a", "idle");
        expect(agentStateChanged("other", "/b", "working")).toBe(false);
        release();
    });

    test("a new cwd starts afresh: its first state is its mount read's", () => {
        const a = watchVerify("cwd", "/a");
        agentStateChanged("cwd", "/a", "idle");
        expect(agentStateChanged("cwd", "/a", "working")).toBe(true);
        a();
        const b = watchVerify("cwd", "/b");
        expect(agentStateChanged("cwd", "/b", "idle")).toBe(false);
        b();
    });

    test("once the last view lets go, the next one starts afresh", () => {
        const one = watchVerify("gone", "/r");
        const two = watchVerify("gone", "/r");
        agentStateChanged("gone", "/r", "idle");
        one();
        // one view still shows it: a change still reads
        expect(agentStateChanged("gone", "/r", "working")).toBe(true);
        two();
        expect(agentStateChanged("gone", "/r", "idle")).toBe(false);
        const again = watchVerify("gone", "/r");
        expect(agentStateChanged("gone", "/r", "idle")).toBe(false);
        expect(agentStateChanged("gone", "/r", "working")).toBe(true);
        again();
    });
});
