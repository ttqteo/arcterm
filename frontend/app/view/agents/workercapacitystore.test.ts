// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: { GetWorkerCapacityCommand: vi.fn() } }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
const unsubscribe = vi.fn();
const subscribe = vi.fn((_: { eventType: string; handler: (e: { data: unknown }) => void }) => unsubscribe);
vi.mock("@/app/store/wps", () => ({ waveEventSubscribeSingle: (s: Parameters<typeof subscribe>[0]) => subscribe(s) }));

import { globalStore } from "@/app/store/jotaiStore";
import type { WorkerCapacity } from "./workercapacity";
import {
    FAST_POLL_MS,
    POLL_MS,
    acquireCapacityPoll,
    loadWorkerCapacity,
    takeMachineCpu,
    workerCapacityAtom,
} from "./workercapacitystore";

const reading: WorkerCapacity = {
    totalbytes: 8,
    availablebytes: 4,
    perworkerbytes: 1,
    heavybytes: 3,
    measured: true,
    liveworkers: 0,
    reservebytes: 0,
    moreworkers: 4,
};

describe("loadWorkerCapacity", () => {
    afterEach(() => vi.restoreAllMocks());

    it("stores a reading", async () => {
        await loadWorkerCapacity(async () => reading);
        expect(globalStore.get(workerCapacityAtom)).toEqual(reading);
    });

    it("clears the reading on a failure and warns once per failure streak", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        await loadWorkerCapacity(async () => reading);
        const fail = async (): Promise<WorkerCapacity> => {
            throw new Error("no such command");
        };
        await loadWorkerCapacity(fail);
        expect(globalStore.get(workerCapacityAtom)).toBeNull();
        await loadWorkerCapacity(fail);
        expect(warn).toHaveBeenCalledTimes(1);
        await loadWorkerCapacity(async () => reading);
        await loadWorkerCapacity(fail);
        expect(warn).toHaveBeenCalledTimes(2);
    });
});

describe("acquireCapacityPoll", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("runs one poll however many users, and stops with the last", () => {
        const load = vi.fn();
        const releaseA = acquireCapacityPoll(load);
        const releaseB = acquireCapacityPoll(load);
        expect(load).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(POLL_MS);
        expect(load).toHaveBeenCalledTimes(2);

        releaseA();
        releaseA(); // a second release of the same user is a no-op
        vi.advanceTimersByTime(POLL_MS);
        expect(load).toHaveBeenCalledTimes(3);

        releaseB();
        vi.advanceTimersByTime(POLL_MS * 3);
        expect(load).toHaveBeenCalledTimes(3);
    });

    it("runs at the shortest interval asked for, and slows back when that user leaves", () => {
        const load = vi.fn();
        const slow = acquireCapacityPoll(load);
        const fast = acquireCapacityPoll(load, FAST_POLL_MS);
        expect(load).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(FAST_POLL_MS * 2);
        expect(load).toHaveBeenCalledTimes(3);

        fast();
        vi.advanceTimersByTime(POLL_MS - 1);
        expect(load).toHaveBeenCalledTimes(3);
        vi.advanceTimersByTime(1);
        expect(load).toHaveBeenCalledTimes(4);
        slow();
    });

    it("starts again for a user after the last one left", () => {
        const load = vi.fn();
        acquireCapacityPoll(load)();
        const release = acquireCapacityPoll(load);
        expect(load).toHaveBeenCalledTimes(2);
        release();
    });
});

describe("the CPU wavesrv sends", () => {
    beforeEach(() => {
        subscribe.mockClear();
        unsubscribe.mockClear();
    });

    it("replaces the CPU of the last reading and nothing else", async () => {
        await loadWorkerCapacity(async () => ({ ...reading, cpupct: 57.2 }));
        takeMachineCpu(32);
        expect(globalStore.get(workerCapacityAtom)).toEqual({ ...reading, cpupct: 32 });
    });

    it("keeps the same object when the figure is the same, so nothing redraws", async () => {
        await loadWorkerCapacity(async () => ({ ...reading, cpupct: 32 }));
        const before = globalStore.get(workerCapacityAtom);
        takeMachineCpu(32);
        expect(globalStore.get(workerCapacityAtom)).toBe(before);
    });

    it("makes no reading of its own", () => {
        globalStore.set(workerCapacityAtom, null);
        takeMachineCpu(32);
        expect(globalStore.get(workerCapacityAtom)).toBeNull();
    });

    it("is heard once however many users, until the last leaves", () => {
        globalStore.set(workerCapacityAtom, reading);
        const a = acquireCapacityPoll(vi.fn());
        const b = acquireCapacityPoll(vi.fn(), FAST_POLL_MS);
        expect(subscribe).toHaveBeenCalledTimes(1);
        const { eventType, handler } = subscribe.mock.calls[0][0];
        expect(eventType).toBe("machinecpu");
        handler({ data: { pct: 0 } });
        expect(globalStore.get(workerCapacityAtom)?.cpupct).toBe(0);
        a();
        expect(unsubscribe).not.toHaveBeenCalled();
        b();
        expect(unsubscribe).toHaveBeenCalledTimes(1);
    });
});
