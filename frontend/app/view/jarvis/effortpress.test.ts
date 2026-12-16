// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A press on an initiative (pause, archive, pin) against the real briefing store: what the Brief's lists read while
// the write and the briefing's reload are still on their way, and after a refusal.

import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => ({
    EffortPinCommand: vi.fn(),
    EffortMutateCommand: vi.fn(),
    EffortListCommand: vi.fn(),
    JarvisStateCommand: vi.fn(),
}));
const pushToast = vi.hoisted(() => vi.fn());
vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: rpc }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/cockpit/notificationstore", () => ({ pushToast: (...a: unknown[]) => pushToast(...a) }));

import { globalStore } from "@/app/store/jotaiStore";
import { briefingStateAtom, fetchedArchivedAtom, fetchedBriefingStateAtom, loadBriefingAsync } from "./briefingstore";
import { effortOverlaysAtom } from "./effortoverlay";
import { archivedEffortsAtom, effortDetailAtom, setEffortStatus, togglePin, unarchiveEffort } from "./effortstore";

const row = (id: string, over: Partial<EffortSummary> = {}): EffortSummary => ({
    oref: "effort:" + id,
    title: id,
    status: "active",
    done: 0,
    total: 1,
    updatedts: 10,
    pinnedts: 0,
    ...over,
});

function deferred<T>() {
    let resolve: (v: T) => void;
    let reject: (e: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve: resolve!, reject: reject! };
}

// A write still on its way. Writes to one initiative queue up in the store, across tests too, so the ones a test left
// hanging are answered when it ends.
const holding: ReturnType<typeof deferred<unknown>>[] = [];
function held(): Promise<unknown> {
    const d = deferred<unknown>();
    holding.push(d);
    return d.promise;
}

const briefing = (efforts: EffortSummary[]) => ({ state: { efforts, sources: {} } as unknown as WorkState });
const live = () => globalStore.get(briefingStateAtom).snapshot?.state.efforts ?? [];
const find = (id: string) => live().find((e) => e.oref === "effort:" + id);
const archived = () => globalStore.get(archivedEffortsAtom).map((e) => e.oref);
const flush = () => vi.advanceTimersByTimeAsync(5);

beforeEach(async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    Object.values(rpc).forEach((f) => f.mockReset());
    pushToast.mockReset();
    globalStore.set(effortOverlaysAtom, []);
    globalStore.set(effortDetailAtom, new Map());
    rpc.EffortListCommand.mockResolvedValue({ efforts: [] });
    globalStore.set(fetchedArchivedAtom, { efforts: [row("old", { status: "archived" })], askedAt: Date.now() });
    rpc.JarvisStateCommand.mockResolvedValue(briefing([row("a"), row("b", { pinnedts: 5 })]));
    await loadBriefingAsync();
    await vi.advanceTimersByTimeAsync(100);
    return async () => {
        while (holding.length > 0) {
            holding.pop()!.resolve({ effort: { oid: "x", status: "active", updatedts: 1 }, pinned: true });
            await vi.advanceTimersByTimeAsync(5);
        }
        vi.useRealTimers();
    };
});

describe("a status press", () => {
    it("shows at the press, before the server has answered", () => {
        rpc.EffortMutateCommand.mockImplementation(held);
        void setEffortStatus("effort:a", "paused");
        expect(find("a")?.status).toBe("paused");
    });

    it("moves an archived row between the two lists, unpinned", () => {
        rpc.EffortMutateCommand.mockImplementation(held);
        void setEffortStatus("effort:b", "archived");
        expect(find("b")).toBeUndefined();
        expect(archived()).toEqual(["effort:old", "effort:b"]);
        expect(globalStore.get(archivedEffortsAtom)[1].pinnedts).toBe(0);
    });

    it("brings an unarchived row back to the open list", () => {
        rpc.EffortMutateCommand.mockImplementation(held);
        void unarchiveEffort("effort:old");
        expect(find("old")?.status).toBe("active");
        expect(archived()).toEqual([]);
    });

    it("goes back on a refusal, and throws so the caller can say why", async () => {
        globalStore.set(effortDetailAtom, new Map([["effort:a", { oid: "a", status: "active" } as Effort]]));
        const answer = deferred<never>();
        rpc.EffortMutateCommand.mockReturnValue(answer.promise);
        const write = setEffortStatus("effort:a", "archived");
        expect(globalStore.get(effortDetailAtom).get("effort:a")?.status).toBe("archived");
        answer.reject(new Error("EC-BUSY"));
        await expect(write).rejects.toThrow("EC-BUSY");
        expect(find("a")?.status).toBe("active");
        expect(archived()).toEqual(["effort:old"]);
        expect(globalStore.get(effortDetailAtom).get("effort:a")?.status).toBe("active");
    });

    // the flash this exists to prevent: a briefing asked for before the press lands after it
    it("outlives a briefing that was asked for before the write landed", async () => {
        const slow = deferred<ReturnType<typeof briefing>>();
        rpc.JarvisStateCommand.mockReturnValueOnce(slow.promise);
        void loadBriefingAsync();
        rpc.EffortMutateCommand.mockImplementation(held);
        void setEffortStatus("effort:a", "paused");
        slow.resolve(briefing([row("a")]));
        await flush();
        expect(find("a")?.status).toBe("paused");
    });

    it("gives way to the briefing read after the write, whatever that says", async () => {
        rpc.EffortMutateCommand.mockResolvedValue({ effort: { oid: "a", status: "paused", updatedts: 77 } });
        const reload = deferred<ReturnType<typeof briefing>>();
        rpc.JarvisStateCommand.mockReturnValueOnce(reload.promise);
        await setEffortStatus("effort:a", "paused");
        expect([find("a")?.status, find("a")?.updatedts]).toEqual(["paused", 77]);
        reload.resolve(briefing([row("a", { status: "done" })]));
        await flush();
        expect(find("a")?.status).toBe("done");
    });

    it("sends an Undo after the write it undoes, and shows the Undo meanwhile", async () => {
        const first = deferred<unknown>();
        rpc.EffortMutateCommand.mockReturnValueOnce(first.promise).mockImplementation(held);
        void setEffortStatus("effort:a", "paused");
        void setEffortStatus("effort:a", "active");
        await flush();
        expect(rpc.EffortMutateCommand).toHaveBeenCalledTimes(1);
        expect(find("a")?.status).toBe("active");
        first.resolve({ effort: { oid: "a", status: "paused", updatedts: 77 } });
        await flush();
        expect(rpc.EffortMutateCommand).toHaveBeenCalledTimes(2);
        expect(find("a")?.status).toBe("active");
    });

    it("undoes an archive to the status it had", async () => {
        rpc.EffortMutateCommand.mockImplementation(held);
        void setEffortStatus("effort:a", "paused");
        void setEffortStatus("effort:a", "archived");
        void unarchiveEffort("effort:a");
        expect(find("a")?.status).toBe("paused");
    });

    it("leaves the server's own lists as they are", () => {
        rpc.EffortMutateCommand.mockImplementation(held);
        void setEffortStatus("effort:a", "archived");
        const fetched = globalStore.get(fetchedBriefingStateAtom).snapshot?.state.efforts;
        expect(fetched?.map((e) => e.oref)).toContain("effort:a");
    });
});

describe("a pin press", () => {
    it("shows at the press and goes back on a refusal", async () => {
        const answer = deferred<never>();
        rpc.EffortPinCommand.mockReturnValue(answer.promise);
        const write = togglePin("effort:a");
        expect(find("a")?.pinnedts).toBeGreaterThan(0);
        answer.reject(new Error("store is down"));
        await write;
        expect(find("a")?.pinnedts).toBe(0);
        expect(pushToast).toHaveBeenCalledTimes(1);
    });

    it("draws nothing at the cap, then swaps the oldest pin for this one when asked to", async () => {
        const six = ["p1", "p2", "p3", "p4", "p5", "p6"].map((id, i) => row(id, { pinnedts: i + 1 }));
        rpc.JarvisStateCommand.mockResolvedValue(briefing([row("a"), ...six]));
        await loadBriefingAsync();
        rpc.EffortPinCommand.mockResolvedValueOnce({
            pinned: false,
            capreached: true,
            oldest: { oid: "p1", title: "p1" },
        });
        const write = togglePin("effort:a");
        expect(find("a")?.pinnedts).toBe(0);
        await write;
        expect(find("a")?.pinnedts).toBe(0);
        rpc.EffortPinCommand.mockImplementation(held);
        pushToast.mock.calls[0][0].action.run();
        expect(find("a")?.pinnedts).toBeGreaterThan(0);
        expect(find("p1")?.pinnedts).toBe(0);
    });
});
