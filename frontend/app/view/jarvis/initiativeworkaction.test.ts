// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { AgentsViewModel } from "@/app/view/agents/agents";
import { atom, type PrimitiveAtom } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => ({ EffortAutoCommand: vi.fn() }));
const pushToast = vi.hoisted(() => vi.fn());
const openAddress = vi.hoisted(() => vi.fn());
const loadEffortDetail = vi.hoisted(() => vi.fn());

vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: rpc }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: { tab: true } }));
vi.mock("@/app/cockpit/notificationstore", () => ({ pushToast: (...a: unknown[]) => pushToast(...a) }));
vi.mock("@/app/cockpit/cockpit-actions", () => ({ launchAgent: vi.fn() }));
vi.mock("./effortstore", () => ({
    effortDetailAtom: {},
    loadEffortDetail: (...a: unknown[]) => loadEffortDetail(...a),
}));
vi.mock("./openref", () => ({ openTarget: vi.fn(), openAddress: (...a: unknown[]) => openAddress(...a) }));

import { globalStore } from "@/app/store/jotaiStore";
import { runAutonomously } from "./initiativeworkaction";

type Roster = { id: string }[];
const agentsAtom = atom<Roster>([]) as PrimitiveAtom<Roster>;
const terminalsAtom = atom<Roster>([]) as PrimitiveAtom<Roster>;
const model = { agentsAtom, terminalsAtom } as unknown as AgentsViewModel;
const effort = { oref: "effort:e1", title: "the big one" };

beforeEach(() => {
    rpc.EffortAutoCommand.mockReset();
    pushToast.mockReset();
    openAddress.mockReset();
    openAddress.mockResolvedValue({ ok: true });
    loadEffortDetail.mockReset();
    loadEffortDetail.mockResolvedValue(undefined);
    globalStore.set(agentsAtom, []);
    globalStore.set(terminalsAtom, []);
});

afterEach(() => {
    vi.useRealTimers();
});

describe("runAutonomously", () => {
    it("starts the conductor on the bare oid, then opens its tab through the router", async () => {
        rpc.EffortAutoCommand.mockResolvedValue({ tabid: "t-cond" });
        globalStore.set(agentsAtom, [{ id: "t-cond" }]);
        await runAutonomously(model, effort);
        expect(rpc.EffortAutoCommand).toHaveBeenCalledTimes(1);
        expect(rpc.EffortAutoCommand).toHaveBeenCalledWith({ tab: true }, { effortoid: "e1" });
        expect(openAddress).toHaveBeenCalledTimes(1);
        expect(openAddress).toHaveBeenCalledWith(model, "agent:t-cond");
        expect(pushToast).not.toHaveBeenCalled();
    });

    it("reloads the initiative, so its head sees the conductor it now has", async () => {
        rpc.EffortAutoCommand.mockResolvedValue({ tabid: "t-cond" });
        globalStore.set(agentsAtom, [{ id: "t-cond" }]);
        await runAutonomously(model, effort);
        // a freshness no cached entry can meet, so the read goes to the server
        expect(loadEffortDetail).toHaveBeenCalledWith("effort:e1", Number.MAX_SAFE_INTEGER);
    });

    it("opens the tab even when that reload fails: the conductor is up either way", async () => {
        rpc.EffortAutoCommand.mockResolvedValue({ tabid: "t-cond" });
        loadEffortDetail.mockRejectedValue(new Error("wavesrv is busy"));
        globalStore.set(agentsAtom, [{ id: "t-cond" }]);
        await runAutonomously(model, effort);
        expect(openAddress).toHaveBeenCalledWith(model, "agent:t-cond");
        expect(pushToast).not.toHaveBeenCalled();
    });

    it("toasts a refusal with its text, and opens nothing", async () => {
        rpc.EffortAutoCommand.mockRejectedValue(
            new Error(
                "EC-CONDUCTOR-PROJECT: initiative e1 has no project; name one with `wsh effort project e1 <name>`"
            )
        );
        await runAutonomously(model, effort);
        expect(openAddress).not.toHaveBeenCalled();
        expect(loadEffortDetail).not.toHaveBeenCalled();
        expect(pushToast).toHaveBeenCalledTimes(1);
        expect(pushToast).toHaveBeenCalledWith({
            title: "Couldn't run “the big one” autonomously",
            message: "EC-CONDUCTOR-PROJECT: initiative e1 has no project; name one with `wsh effort project e1 <name>`",
            level: "error",
        });
    });

    it("waits for the new tab to reach the roster before opening it: the roster learns of it after the start returns", async () => {
        rpc.EffortAutoCommand.mockResolvedValue({ tabid: "t-cond" });
        vi.useFakeTimers();
        const done = runAutonomously(model, effort);
        await vi.advanceTimersByTimeAsync(100);
        expect(rpc.EffortAutoCommand).toHaveBeenCalledTimes(1);
        expect(openAddress).not.toHaveBeenCalled();
        globalStore.set(agentsAtom, [{ id: "other" }]);
        await vi.advanceTimersByTimeAsync(100);
        expect(openAddress).not.toHaveBeenCalled();
        globalStore.set(agentsAtom, [{ id: "other" }, { id: "t-cond" }]);
        await vi.advanceTimersByTimeAsync(100);
        expect(openAddress).toHaveBeenCalledWith(model, "agent:t-cond");
        await done;
    });

    it("counts a tab on the terminals roster too, as the router does: the Agent surface shows either", async () => {
        // fake timers: only the subscription can end the wait, not the 15 s give-up
        vi.useFakeTimers();
        rpc.EffortAutoCommand.mockResolvedValue({ tabid: "t-cond" });
        const done = runAutonomously(model, effort);
        await vi.advanceTimersByTimeAsync(100);
        expect(rpc.EffortAutoCommand).toHaveBeenCalledTimes(1);
        expect(openAddress).not.toHaveBeenCalled();
        globalStore.set(terminalsAtom, [{ id: "t-cond" }]);
        await vi.advanceTimersByTimeAsync(100);
        expect(openAddress).toHaveBeenCalledWith(model, "agent:t-cond");
        await done;
    });

    it("opens anyway once the wait runs out, so the router says what it finds", async () => {
        vi.useFakeTimers();
        rpc.EffortAutoCommand.mockResolvedValue({ tabid: "t-cond" });
        const done = runAutonomously(model, effort);
        await vi.advanceTimersByTimeAsync(60_000);
        await done;
        expect(openAddress).toHaveBeenCalledWith(model, "agent:t-cond");
    });
});
