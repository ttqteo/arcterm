// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { afterEach, describe, expect, it, vi } from "vitest";

const resync = vi.fn();
const getStatus = vi.fn();
let onControllerStatus: ((event: { data?: any }) => void) | undefined;
vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: { ControllerResyncCommand: (...a: any[]) => resync(...a) },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/store/services", () => ({ BlockService: { GetControllerStatus: (...a: any[]) => getStatus(...a) } }));
vi.mock("@/app/store/wps", () => ({
    waveEventSubscribeSingle: (sub: { handler: (event: { data?: any }) => void }) => {
        onControllerStatus = sub.handler;
    },
}));

import {
    fixtureBlockMissing,
    getControllerStatusAtom,
    getProcExitAtom,
    getStartErrorAtom,
    resetSeedRecords,
    resyncController,
    SEED_MAX_FAILURES,
    SEED_RETRY_MS,
    seedControllerStatus,
    seedControllerStatusOnce,
    seedReadDue,
    seedReadEnded,
    setFixtureRoster,
    setupControllerStatusSubscription,
} from "./agentcontrollerstore";
import { mergePendingLaunches, withStartError, workingCount } from "./agentsviewmodel";

const data = { tabid: "tab-1", blockid: "blk-1" };

afterEach(() => {
    vi.useRealTimers();
    resetSeedRecords();
    resync.mockReset();
    getStatus.mockReset();
    setFixtureRoster(false);
    globalStore.set(getStartErrorAtom("blk-1"), undefined);
    globalStore.set(getProcExitAtom("blk-1"), undefined);
    globalStore.set(getControllerStatusAtom("blk-1"), undefined);
});

describe("resyncController", () => {
    it("records the error and rethrows", async () => {
        resync.mockRejectedValue(new Error("remote connections are not supported"));
        await expect(resyncController(data)).rejects.toThrow("remote connections are not supported");
        expect(globalStore.get(getStartErrorAtom("blk-1"))).toBe("remote connections are not supported");
    });

    it("records a rejection that is not an Error by its text", async () => {
        resync.mockRejectedValue("controller refused");
        await expect(resyncController(data)).rejects.toBe("controller refused");
        expect(globalStore.get(getStartErrorAtom("blk-1"))).toBe("controller refused");
    });

    it("clears the error on success", async () => {
        globalStore.set(getStartErrorAtom("blk-1"), "earlier failure");
        resync.mockResolvedValue(undefined);
        await resyncController(data);
        expect(globalStore.get(getStartErrorAtom("blk-1"))).toBeUndefined();
        expect(resync).toHaveBeenCalledWith({}, data);
    });

    it("keeps one block's error off another block", async () => {
        resync.mockRejectedValue(new Error("refused"));
        await expect(resyncController(data)).rejects.toThrow("refused");
        expect(globalStore.get(getStartErrorAtom("blk-2"))).toBeUndefined();
    });

    it("a rejected resync marks the pending launch failed with its message and drops it from working", async () => {
        resync.mockRejectedValue(new Error("remote connections are not supported"));
        await expect(resyncController(data)).rejects.toThrow();
        const [booting] = mergePendingLaunches(
            [],
            [{ tabId: "tab-1", blockId: "blk-1", name: "Fix login", project: "proj", ts: 0, runtime: "claude" }],
            1000
        );
        expect(workingCount([booting])).toBe(1);
        const failed = withStartError(booting, globalStore.get(getStartErrorAtom("blk-1")));
        expect(failed).toMatchObject({
            id: "tab-1",
            state: "idle",
            agent: "claude",
            startError: "remote connections are not supported",
        });
        expect(workingCount([failed])).toBe(0);
    });
});

describe("a dev fixture roster's made-up blocks", () => {
    it("is a missing block only while a fixture roster stands in", () => {
        expect(fixtureBlockMissing(true, "error getting block: not found")).toBe(true);
        expect(fixtureBlockMissing(false, "error getting block: not found")).toBe(false);
        expect(fixtureBlockMissing(true, "remote connections are not supported")).toBe(false);
    });

    it("a start that finds no block under a fixture roster records no failure and does not throw", async () => {
        setFixtureRoster(true);
        resync.mockRejectedValue(new Error("error getting block: not found"));
        await expect(resyncController(data)).resolves.toBeUndefined();
        expect(globalStore.get(getStartErrorAtom("blk-1"))).toBeUndefined();
    });

    it("a missing-block refusal recorded before the fixture roster stood in is cleared when it does", async () => {
        // a scenario that set the same made-up roster without the flag left the refusal on the block
        resync.mockRejectedValue(new Error("error getting block: not found"));
        await expect(resyncController(data)).rejects.toThrow();
        globalStore.set(getStartErrorAtom("blk-2"), "remote connections are not supported");
        setFixtureRoster(true);
        expect(globalStore.get(getStartErrorAtom("blk-1"))).toBeUndefined();
        expect(globalStore.get(getStartErrorAtom("blk-2"))).toBe("remote connections are not supported");
        globalStore.set(getStartErrorAtom("blk-2"), undefined);
    });

    it("a missing-block start under a fixture roster clears an earlier refusal of that block", async () => {
        globalStore.set(getStartErrorAtom("blk-1"), "error getting block: not found");
        setFixtureRoster(true);
        globalStore.set(getStartErrorAtom("blk-1"), "error getting block: not found");
        resync.mockRejectedValue(new Error("error getting block: not found"));
        await expect(resyncController(data)).resolves.toBeUndefined();
        expect(globalStore.get(getStartErrorAtom("blk-1"))).toBeUndefined();
    });

    it("any other refusal under a fixture roster is still the agent failing to start", async () => {
        setFixtureRoster(true);
        resync.mockRejectedValue(new Error("remote connections are not supported"));
        await expect(resyncController(data)).rejects.toThrow("remote connections are not supported");
        expect(globalStore.get(getStartErrorAtom("blk-1"))).toBe("remote connections are not supported");
    });
});

describe("the controllerstatus subscription", () => {
    it("clears a start error once the block's process runs", () => {
        setupControllerStatusSubscription();
        globalStore.set(getStartErrorAtom("blk-1"), "earlier failure");
        onControllerStatus?.({ data: { blockid: "blk-1", shellprocstatus: "init" } });
        expect(globalStore.get(getStartErrorAtom("blk-1"))).toBe("earlier failure");
        onControllerStatus?.({ data: { blockid: "blk-1", shellprocstatus: "running" } });
        expect(globalStore.get(getStartErrorAtom("blk-1"))).toBeUndefined();
    });
});

describe("a block's controller status, for Chat's exited state", () => {
    const status = (version: number, shellprocstatus: string, extra: Partial<BlockControllerRuntimeStatus> = {}) =>
        ({
            blockid: "blk-1",
            version,
            shellprocstatus,
            shellprocexitcode: 0,
            ...extra,
        }) as BlockControllerRuntimeStatus;
    const publish = (data: BlockControllerRuntimeStatus) => {
        setupControllerStatusSubscription();
        onControllerStatus?.({ data });
    };

    it("keeps the start and exit stamps and the exit code from a controllerstatus event", () => {
        publish(status(10, "running", { shellprocstartts: 1000 }));
        publish(status(12, "done", { shellprocexitcode: 3, shellprocstartts: 1000, shellprocexitts: 3000 }));
        expect(globalStore.get(getControllerStatusAtom("blk-1"))).toMatchObject({
            shellprocstatus: "done",
            shellprocexitcode: 3,
            shellprocstartts: 1000,
            shellprocexitts: 3000,
        });
    });

    it("lets the newest version win, so a late older event does not bring a run back", () => {
        publish(status(12, "done", { shellprocexitcode: 3, shellprocexitts: 3000 }));
        publish(status(11, "running", { shellprocstartts: 1000 }));
        expect(globalStore.get(getControllerStatusAtom("blk-1"))?.shellprocstatus).toBe("done");
    });

    it("clears the exit once the controller runs again, and keeps the exit atom's own behaviour", () => {
        publish(status(12, "done", { shellprocexitcode: 3, shellprocstartts: 1000, shellprocexitts: 3000 }));
        expect(globalStore.get(getProcExitAtom("blk-1"))?.code).toBe(3);
        publish(status(14, "running", { shellprocstartts: 5000 }));
        const now = globalStore.get(getControllerStatusAtom("blk-1"));
        expect(now?.shellprocstatus).toBe("running");
        expect(now?.shellprocstartts).toBe(5000);
        expect(now?.shellprocexitts).toBeUndefined();
        expect(globalStore.get(getProcExitAtom("blk-1"))).toBeUndefined();
    });

    it("ignores an event with no block", () => {
        publish({ ...status(10, "done"), blockid: "" });
        expect(globalStore.get(getControllerStatusAtom(""))).toBeUndefined();
    });

    it("reads the status once when it holds none, as a reload does, with its stamps", async () => {
        getStatus.mockResolvedValue(
            status(5, "done", { shellprocexitcode: 3, shellprocstartts: 1000, shellprocexitts: 3000 })
        );
        await seedControllerStatus("blk-1");
        expect(getStatus).toHaveBeenCalledWith("blk-1");
        expect(globalStore.get(getControllerStatusAtom("blk-1"))).toMatchObject({
            shellprocstatus: "done",
            shellprocexitcode: 3,
            shellprocstartts: 1000,
            shellprocexitts: 3000,
        });
    });

    it("does not read it when an event already brought one", async () => {
        publish(status(5, "running"));
        await seedControllerStatus("blk-1");
        expect(getStatus).not.toHaveBeenCalled();
    });

    it("does not let a read that answers after a newer event replace it", async () => {
        let answer: (s: BlockControllerRuntimeStatus) => void = () => {};
        getStatus.mockReturnValue(new Promise<BlockControllerRuntimeStatus>((r) => (answer = r)));
        const seeding = seedControllerStatus("blk-1");
        publish(status(9, "done", { shellprocexitcode: 1, shellprocexitts: 3000 }));
        answer(status(8, "running"));
        await seeding;
        expect(globalStore.get(getControllerStatusAtom("blk-1"))?.shellprocstatus).toBe("done");
    });

    it("keeps no status for a block the backend has no controller for", async () => {
        getStatus.mockResolvedValue(null);
        await seedControllerStatus("blk-1");
        expect(globalStore.get(getControllerStatusAtom("blk-1"))).toBeUndefined();
    });

    it("keeps one block's status off another's", () => {
        publish(status(10, "done", { shellprocexitcode: 3 }));
        expect(globalStore.get(getControllerStatusAtom("blk-2"))).toBeUndefined();
    });

    it("a read that fails leaves the block with no status, does not throw, and says it was not answered", async () => {
        getStatus.mockRejectedValue(new Error("no such block"));
        await expect(seedControllerStatus("blk-1")).resolves.toBe(false);
        expect(globalStore.get(getControllerStatusAtom("blk-1"))).toBeUndefined();
    });

    it("a block with no controller is an answered read", async () => {
        getStatus.mockResolvedValue(null);
        await expect(seedControllerStatus("blk-1")).resolves.toBe(true);
    });
});

describe("seedReadDue", () => {
    const failed = (failures: number, lastFailAt: number) => ({
        inFlight: false,
        answered: false,
        failures,
        lastFailAt,
    });

    it("reads a block it has no record of", () => {
        expect(seedReadDue(undefined, 0)).toBe(true);
    });

    it("does not read a block whose read is in flight or answered", () => {
        expect(seedReadDue({ inFlight: true, answered: false, failures: 0, lastFailAt: 0 }, 1e9)).toBe(false);
        expect(seedReadDue({ inFlight: false, answered: true, failures: 0, lastFailAt: 0 }, 1e9)).toBe(false);
    });

    it("tries a failed read again once a gap that doubles with each failure has passed", () => {
        expect(seedReadDue(failed(1, 10_000), 10_000 + SEED_RETRY_MS - 1)).toBe(false);
        expect(seedReadDue(failed(1, 10_000), 10_000 + SEED_RETRY_MS)).toBe(true);
        expect(seedReadDue(failed(2, 10_000), 10_000 + SEED_RETRY_MS)).toBe(false);
        expect(seedReadDue(failed(2, 10_000), 10_000 + 2 * SEED_RETRY_MS)).toBe(true);
        expect(seedReadDue(failed(3, 10_000), 10_000 + 4 * SEED_RETRY_MS)).toBe(true);
    });

    it("gives a block up after SEED_MAX_FAILURES failed reads", () => {
        expect(seedReadDue(failed(SEED_MAX_FAILURES, 0), 1e12)).toBe(false);
    });
});

describe("seedReadEnded", () => {
    it("counts a failure and stamps it", () => {
        const one = seedReadEnded(undefined, false, 500);
        expect(one).toEqual({ inFlight: false, answered: false, failures: 1, lastFailAt: 500 });
        expect(seedReadEnded(one, false, 900)).toEqual({
            inFlight: false,
            answered: false,
            failures: 2,
            lastFailAt: 900,
        });
    });

    it("marks an answered read done with", () => {
        expect(seedReadEnded(undefined, true, 500)).toMatchObject({ inFlight: false, answered: true });
    });
});

describe("seedControllerStatusOnce", () => {
    const done = {
        blockid: "blk-1",
        version: 5,
        shellprocstatus: "done",
        shellprocexitcode: 1,
    } as BlockControllerRuntimeStatus;

    it("reads a block whose read answered only once", async () => {
        getStatus.mockResolvedValue(null);
        await seedControllerStatusOnce("blk-1");
        await seedControllerStatusOnce("blk-1");
        expect(getStatus).toHaveBeenCalledTimes(1);
    });

    it("tries a failed read again on a later call once its gap passed, and seeds the status then", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(100_000);
        getStatus.mockRejectedValueOnce(new Error("rpc not ready")).mockResolvedValue(done);
        await seedControllerStatusOnce("blk-1");
        expect(globalStore.get(getControllerStatusAtom("blk-1"))).toBeUndefined();

        await seedControllerStatusOnce("blk-1"); // a roster change right after: inside the gap
        expect(getStatus).toHaveBeenCalledTimes(1);

        vi.setSystemTime(100_000 + SEED_RETRY_MS);
        await seedControllerStatusOnce("blk-1");
        expect(getStatus).toHaveBeenCalledTimes(2);
        expect(globalStore.get(getControllerStatusAtom("blk-1"))?.shellprocstatus).toBe("done");
    });

    it("does not read a block that keeps failing more than SEED_MAX_FAILURES times", async () => {
        vi.useFakeTimers();
        let now = 100_000;
        vi.setSystemTime(now);
        getStatus.mockRejectedValue(new Error("no such block"));
        for (let i = 0; i < SEED_MAX_FAILURES + 3; i++) {
            await seedControllerStatusOnce("blk-1");
            now += 2 ** SEED_MAX_FAILURES * SEED_RETRY_MS;
            vi.setSystemTime(now);
        }
        expect(getStatus).toHaveBeenCalledTimes(SEED_MAX_FAILURES);
    });

    it("does not start a second read while one is in flight", async () => {
        let answer: (s: BlockControllerRuntimeStatus) => void = () => {};
        getStatus.mockReturnValue(new Promise<BlockControllerRuntimeStatus>((r) => (answer = r)));
        const first = seedControllerStatusOnce("blk-1");
        await seedControllerStatusOnce("blk-1");
        answer(done);
        await first;
        expect(getStatus).toHaveBeenCalledTimes(1);
    });
});
