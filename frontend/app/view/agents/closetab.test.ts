// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { atoms } from "@/app/store/global-atoms";
import { globalStore } from "@/app/store/jotaiStore";
import type { PrimitiveAtom } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// what closeTabLogged calls out to: the close itself, the log, and wavesrv's PairCloseWorker. The pair store's other
// wavesrv reads are never made (a test seeds its mock lists), and the workspace's open tabs and their meta stand for the
// object store's.
const mocks = vi.hoisted(() => ({
    closeTab: vi.fn(),
    closeTabs: vi.fn(),
    sendLog: vi.fn(),
    closeWorker: vi.fn(),
    objects: {} as Record<string, unknown>,
}));

vi.mock("@/app/store/global", () => ({ getApi: () => ({ sendLog: mocks.sendLog }) }));
vi.mock("@/app/store/services", () => ({
    WorkspaceService: { CloseTab: mocks.closeTab, CloseTabs: mocks.closeTabs },
}));
vi.mock("@/app/store/global-atoms", async () => {
    const { atom } = await import("jotai");
    return { atoms: { workspace: atom({ oid: "ws-1", tabids: [] as string[] }) } };
});
vi.mock("@/app/store/wos", () => ({
    makeORef: (otype: string, oid: string) => `${otype}:${oid}`,
    getObjectValue: (oref: string) => mocks.objects[oref] ?? null,
}));
vi.mock("@/app/store/wps", () => ({ waveEventSubscribeSingle: () => () => {} }));
vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: { PairCloseWorkerCommand: mocks.closeWorker } }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("./devmock", async () => {
    const { atom } = await import("jotai");
    // never ready: a close here ends at the gate, as one during launch does (dropEmptyBlocks)
    return { devRosterAtom: atom<unknown[]>([]), devRosterReadyAtom: atom(false) };
});

import { closeTabLogged, closeTabsLogged } from "./closetab";
import { hiddenTabsAtom, isClosing, leavingTabsAtom, showAgain } from "./closingstore";
import { devMockPairsAtom, devMockRestingAtom } from "./pairstore";

const WS = "ws-1";
const WORKER = "61483cd6-5c1e-4b2a-9d3f-1a2b3c4d5e6f";
const JUDGE = "4c6ba858-0d7e-4f31-8a90-b1c2d3e4f5a6";
const JUDGE2 = "9e0f1a2b-3c4d-4e5f-8a6b-7c8d9e0f1a2b";
const ELSE_WORKER = "7a7a7a7a-0000-4000-8000-000000000001";

const resting = (tab: string, workertab: string): PairResting => ({
    tab,
    name: "Judge: " + workertab.slice(0, 4),
    workertab,
    pairid: "ended-" + tab.slice(0, 4),
    ts: 1,
});
const livePair = (worker: string, judge: string, launched?: boolean) =>
    ({
        id: "live-" + worker.slice(0, 4),
        state: "relaying",
        worker: { tab: worker, name: "w", harness: "claude" },
        judges: [{ tab: judge, name: "j", harness: "claude", launched }],
    }) as unknown as PairView;

const workspaceAtom = atoms.workspace as unknown as PrimitiveAtom<{ oid: string; tabids: string[] }>;
const setOpen = (...tabids: string[]) => globalStore.set(workspaceAtom, { oid: WS, tabids });
// wavesrv closed these tabs: its answer brings the workspace without them before the call returns (wos.ts)
const dropTabs = (...ids: string[]) =>
    setOpen(...globalStore.get(workspaceAtom).tabids.filter((id) => !ids.includes(id)));
const gone = (id: string) => globalStore.get(leavingTabsAtom).has(id) && globalStore.get(hiddenTabsAtom).has(id);
const closed = () => mocks.closeTab.mock.calls.map((c) => c[1]);
const names = (...judges: string[]) => mocks.closeWorker.mockResolvedValueOnce({ judges });

beforeEach(() => {
    mocks.closeTab.mockReset().mockResolvedValue({});
    mocks.closeTabs.mockReset().mockResolvedValue({});
    mocks.sendLog.mockReset();
    mocks.closeWorker.mockReset().mockResolvedValue({ judges: [] });
    globalStore.set(devMockRestingAtom, []);
    globalStore.set(devMockPairsAtom, []);
    mocks.objects = {};
    setOpen();
});
afterEach(() => {
    globalStore.set(devMockRestingAtom, null);
    globalStore.set(devMockPairsAtom, null);
    vi.restoreAllMocks();
});

describe("a closing tab leaves the cockpit before wavesrv answers", () => {
    it("is hidden while the close runs, and stays hidden after it", async () => {
        let answer!: (v: unknown) => void;
        mocks.closeTab.mockReturnValueOnce(new Promise((r) => (answer = r)));
        const done = closeTabLogged(WS, "slow", "x");
        expect(gone("slow")).toBe(true);
        expect(isClosing("slow")).toBe(true);
        answer({});
        await done;
        expect(gone("slow")).toBe(true);
        expect(isClosing("slow")).toBe(false);
    });

    it("comes back when the close fails", async () => {
        mocks.closeTab.mockRejectedValueOnce(new Error("busy"));
        await expect(closeTabLogged(WS, "stuck", "x")).rejects.toThrow("busy");
        expect(gone("stuck")).toBe(false);
    });

    it("goes with the rest of its batch, in one call; a tab wavesrv could not close comes back alone", async () => {
        mocks.closeTabs.mockImplementationOnce(async () => {
            expect(["r1", "r2", "r3"].map(gone)).toEqual([true, true, true]);
            return { failed: { r2: "busy" } };
        });
        await expect(closeTabsLogged(WS, ["r1", "r2", "r3"], "run")).rejects.toThrow("busy");
        expect(mocks.closeTabs.mock.calls).toStrictEqual([[WS, ["r1", "r2", "r3"]]]);
        expect(mocks.closeTab).not.toHaveBeenCalled();
        expect(["r1", "r2", "r3"].map(gone)).toEqual([true, false, true]);
        expect(["r1", "r2", "r3"].map(isClosing)).toEqual([false, false, false]);
        expect(mocks.sendLog.mock.calls.map((c) => c[0])).toStrictEqual([
            "[close] close tab=r1 why=run",
            "[close] close tab=r2 why=run",
            "[close] close tab=r3 why=run",
        ]);
    });

    it("brings the whole batch back when the call fails", async () => {
        mocks.closeTabs.mockRejectedValueOnce(new Error("socket dropped"));
        await expect(closeTabsLogged(WS, ["b1", "b2"], "run")).rejects.toThrow("socket dropped");
        expect(["b1", "b2"].map(gone)).toEqual([false, false]);
    });

    it("closes a worker with judges on its own, after the batch, with its judges", async () => {
        globalStore.set(devMockRestingAtom, [resting(JUDGE, WORKER)]);
        setOpen(WORKER, JUDGE);
        names(JUDGE);
        await closeTabsLogged(WS, ["p1", WORKER, "p2"], "run");
        expect(mocks.closeTabs.mock.calls).toStrictEqual([[WS, ["p1", "p2"]]]);
        expect(closed()).toStrictEqual([WORKER, JUDGE]);
        expect(mocks.closeTabs.mock.invocationCallOrder[0]).toBeLessThan(mocks.closeTab.mock.invocationCallOrder[0]);
    });
});

describe("closeTabLogged", () => {
    it("closes the tab it is given, in that workspace, and logs the close with its route", async () => {
        await closeTabLogged(WS, WORKER, "agent row ×");
        expect(mocks.closeTab).toHaveBeenCalledTimes(1);
        expect(mocks.closeTab).toHaveBeenCalledWith(WS, WORKER);
        expect(mocks.sendLog).toHaveBeenCalledWith("[close] close tab=61483cd6 why=agent row ×");
    });

    it("asks wavesrv nothing for a tab that is no worker of a pair", async () => {
        globalStore.set(devMockRestingAtom, [resting(JUDGE, ELSE_WORKER)]);
        await closeTabLogged(WS, WORKER, "x");
        expect(mocks.closeWorker).not.toHaveBeenCalled();
        expect(closed()).toStrictEqual([WORKER]);
    });

    it("returns what closing the worker returned", async () => {
        globalStore.set(devMockRestingAtom, [resting(JUDGE, WORKER)]);
        const rtn = { closedtabid: WORKER } as unknown as CloseTabRtnType;
        mocks.closeTab.mockResolvedValueOnce(rtn);
        await expect(closeTabLogged(WS, WORKER, "x")).resolves.toBe(rtn);
    });

    it("closes the judges wavesrv names after the worker, asleep or awake, each with its own why", async () => {
        globalStore.set(devMockRestingAtom, [resting(JUDGE, WORKER)]);
        setOpen(WORKER, JUDGE, JUDGE2);
        names(JUDGE, JUDGE2);

        await closeTabLogged(WS, WORKER, "agent row ×");

        // wavesrv is asked (and ends the live pair) before the worker's tab goes
        expect(mocks.closeWorker).toHaveBeenCalledWith({}, { workertab: WORKER });
        expect(mocks.closeWorker.mock.invocationCallOrder[0]).toBeLessThan(mocks.closeTab.mock.invocationCallOrder[0]);
        expect(closed()).toStrictEqual([WORKER, JUDGE, JUDGE2]);
        expect(mocks.closeTab).toHaveBeenNthCalledWith(2, WS, JUDGE);
        expect(mocks.sendLog.mock.calls.map((c) => c[0])).toStrictEqual([
            "[close] close tab=61483cd6 why=agent row ×",
            "[close] close tab=4c6ba858 why=judge of closed worker 61483cd6",
            "[close] close tab=9e0f1a2b why=judge of closed worker 61483cd6",
        ]);
    });

    it("asks wavesrv for the worker of a live pair, though no judge rests yet", async () => {
        globalStore.set(devMockPairsAtom, [livePair(WORKER, JUDGE)]);
        setOpen(WORKER, JUDGE);
        names(JUDGE);
        await closeTabLogged(WS, WORKER, "x");
        expect(closed()).toStrictEqual([WORKER, JUDGE]);
    });

    it("leaves a named judge whose tab is not open alone: there is nothing to close", async () => {
        globalStore.set(devMockRestingAtom, [resting(JUDGE, WORKER)]);
        setOpen(WORKER);
        names(JUDGE);
        await closeTabLogged(WS, WORKER, "x");
        expect(closed()).toStrictEqual([WORKER]);
    });

    it("falls back on the worker's resting judges when wavesrv cannot answer", async () => {
        const err = vi.spyOn(console, "error").mockImplementation(() => {});
        globalStore.set(devMockRestingAtom, [resting(JUDGE, WORKER), resting(JUDGE2, ELSE_WORKER)]);
        setOpen(WORKER, JUDGE, JUDGE2);
        mocks.closeWorker.mockRejectedValueOnce(new Error("wavesrv down"));
        await closeTabLogged(WS, WORKER, "x");
        expect(closed()).toStrictEqual([WORKER, JUDGE]);
        expect(err).toHaveBeenCalled();
    });

    it("closes no judge when the worker's own close fails, and passes the failure on", async () => {
        globalStore.set(devMockRestingAtom, [resting(JUDGE, WORKER)]);
        setOpen(WORKER, JUDGE);
        names(JUDGE);
        mocks.closeTab.mockRejectedValueOnce(new Error("no such tab"));
        await expect(closeTabLogged(WS, WORKER, "x")).rejects.toThrow("no such tab");
        expect(closed()).toStrictEqual([WORKER]);
    });

    it("still closes the worker when a judge's close fails: logs it, never fails the worker's close", async () => {
        const err = vi.spyOn(console, "error").mockImplementation(() => {});
        globalStore.set(devMockRestingAtom, [resting(JUDGE, WORKER), resting(JUDGE2, WORKER)]);
        setOpen(WORKER, JUDGE, JUDGE2);
        names(JUDGE, JUDGE2);
        mocks.closeTab.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("busy"));

        await expect(closeTabLogged(WS, WORKER, "x")).resolves.toBeDefined();

        // the second judge is still tried after the first one failed
        expect(closed()).toStrictEqual([WORKER, JUDGE, JUDGE2]);
        expect(err).toHaveBeenCalled();
    });

    it("reads the open tabs before the worker closes: a judge that leaves them later is still asked to close", async () => {
        globalStore.set(devMockRestingAtom, [resting(JUDGE, WORKER)]);
        setOpen(WORKER, JUDGE);
        names(JUDGE);
        mocks.closeTab.mockImplementationOnce(async () => {
            globalStore.set(devMockRestingAtom, []);
            setOpen();
            return {};
        });
        await closeTabLogged(WS, WORKER, "x");
        expect(closed()).toStrictEqual([WORKER, JUDGE]);
    });
});

// The tree nests the sessions a close takes with it under the closing agent's row. Hiding that row alone turned each of
// them into a row of its own until wavesrv had closed it.
describe("what closes with a tab leaves the cockpit at the same press", () => {
    const CHECK = "c0c0c0c0-0000-4000-8000-000000000001";
    const BJUDGE = "c0c0c0c0-0000-4000-8000-000000000002";
    const OTHER = "c0c0c0c0-0000-4000-8000-000000000003";

    // an agent whose brainstorm started a builder check (its run on the tab) and a judge (its run on the block alone, as a
    // session just launched has it)
    const brainstorm = (owner: string) => {
        mocks.objects = {
            [`tab:${owner}`]: { meta: { "brainstorm:checkrun": "run-check", "brainstorm:judgerun": "run-judge" } },
            [`tab:${CHECK}`]: { meta: { "jarvis:runoref": "run:run-check" }, blockids: [] },
            [`tab:${BJUDGE}`]: { meta: {}, blockids: ["b-judge"] },
            "block:b-judge": { meta: { "agent:runid": "run-judge" } },
            [`tab:${OTHER}`]: { meta: { "jarvis:runoref": "run:run-other" }, blockids: [] },
        };
        setOpen(owner, CHECK, BJUDGE, OTHER);
    };
    // unhide what an earlier test closed: the ids are shared, and a closed tab's id stays hidden
    beforeEach(() => showAgain([WORKER, JUDGE, JUDGE2, CHECK, BJUDGE, OTHER]));

    it("hides a brainstorm's builder check and judge with their agent, and nothing else", async () => {
        brainstorm(WORKER);
        mocks.closeTab.mockImplementationOnce(async () => {
            expect([WORKER, CHECK, BJUDGE, OTHER].map(gone)).toEqual([true, true, true, false]);
            dropTabs(WORKER, CHECK, BJUDGE);
            return {};
        });
        await closeTabLogged(WS, WORKER, "x");
        // wavesrv closes them inside the agent's own close
        expect(closed()).toStrictEqual([WORKER]);
        expect([WORKER, CHECK, BJUDGE, OTHER].map(gone)).toEqual([true, true, true, false]);
        expect([CHECK, BJUDGE].map(isClosing)).toEqual([false, false]);
    });

    it("brings back a check wavesrv could not close", async () => {
        brainstorm(WORKER);
        mocks.closeTab.mockImplementationOnce(async () => {
            dropTabs(WORKER, BJUDGE);
            return {};
        });
        await closeTabLogged(WS, WORKER, "x");
        expect([WORKER, CHECK, BJUDGE].map(gone)).toEqual([true, false, true]);
        expect(isClosing(CHECK)).toBe(false);
    });

    it("brings them all back when the agent's close fails", async () => {
        brainstorm(WORKER);
        mocks.closeTab.mockRejectedValueOnce(new Error("busy"));
        await expect(closeTabLogged(WS, WORKER, "x")).rejects.toThrow("busy");
        expect([WORKER, CHECK, BJUDGE].map(gone)).toEqual([false, false, false]);
    });

    it("hides them with their agent in a batch too", async () => {
        brainstorm(WORKER);
        setOpen(WORKER, "p1", CHECK, BJUDGE);
        mocks.closeTabs.mockImplementationOnce(async () => {
            expect([WORKER, "p1", CHECK, BJUDGE].map(gone)).toEqual([true, true, true, true]);
            dropTabs(WORKER, "p1", CHECK);
            return {};
        });
        await closeTabsLogged(WS, [WORKER, "p1"], "picked");
        expect(mocks.closeTabs.mock.calls).toStrictEqual([[WS, [WORKER, "p1"]]]);
        expect([CHECK, BJUDGE].map(gone)).toEqual([true, false]);
    });

    it("brings them back with the batch when the call fails", async () => {
        brainstorm(WORKER);
        mocks.closeTabs.mockRejectedValueOnce(new Error("socket dropped"));
        await expect(closeTabsLogged(WS, [WORKER], "picked")).rejects.toThrow("socket dropped");
        expect([WORKER, CHECK, BJUDGE].map(gone)).toEqual([false, false, false]);
    });

    it("hides the judges arcterm launched before it asks wavesrv, and still closes them", async () => {
        globalStore.set(devMockPairsAtom, [livePair(WORKER, JUDGE, true)]);
        globalStore.set(devMockRestingAtom, [resting(JUDGE2, WORKER)]);
        setOpen(WORKER, JUDGE, JUDGE2);
        mocks.closeWorker.mockImplementationOnce(async () => {
            expect([WORKER, JUDGE, JUDGE2].map(gone)).toEqual([true, true, true]);
            return { judges: [JUDGE, JUDGE2] };
        });
        mocks.closeTab.mockImplementation(async (_ws: string, id: string) => {
            expect([WORKER, JUDGE, JUDGE2].map(gone)).toEqual([true, true, true]);
            dropTabs(id);
            return {};
        });
        await closeTabLogged(WS, WORKER, "x");
        expect(closed()).toStrictEqual([WORKER, JUDGE, JUDGE2]);
        expect([WORKER, JUDGE, JUDGE2].map(gone)).toEqual([true, true, true]);
    });

    it("leaves a judge the person picked where it is: it does not close", async () => {
        globalStore.set(devMockPairsAtom, [livePair(WORKER, JUDGE)]);
        setOpen(WORKER, JUDGE);
        mocks.closeTab.mockImplementationOnce(async () => {
            expect([WORKER, JUDGE].map(gone)).toEqual([true, false]);
            return {};
        });
        await closeTabLogged(WS, WORKER, "x");
        expect(closed()).toStrictEqual([WORKER]);
        expect(gone(JUDGE)).toBe(false);
    });

    it("brings back a judge whose own close fails", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        globalStore.set(devMockRestingAtom, [resting(JUDGE, WORKER)]);
        setOpen(WORKER, JUDGE);
        names(JUDGE);
        mocks.closeTab.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("busy"));
        await closeTabLogged(WS, WORKER, "x");
        expect([WORKER, JUDGE].map(gone)).toEqual([true, false]);
    });
});
