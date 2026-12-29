// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { atom } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { centerModeAtom } from "./agentcenter";
import type { AgentsViewModel } from "./agents";
import { notePeerAgents, peerSelAtom } from "./peerblockstore";
import { editPeerStart, openPeerStart, peerStartAtom, startPeerAgent } from "./peerstartstore";

vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));

const model = { surfaceAtom: atom("agent") } as unknown as Pick<AgentsViewModel, "surfaceAtom">;
const options = { projects: [{ name: "arcterm", path: "/a", model: "opus" }], models: [{ id: "opus", label: "Opus" }] };
const agent = (tabid: string) => ({ tabid, name: tabid, state: "working", project: "arcterm" }) as AgentInfo;

async function filled(machine: string): Promise<void> {
    vi.spyOn(RpcApi, "PeerStartOptionsCommand").mockResolvedValue(options as PeerStartOptions);
    vi.spyOn(RpcApi, "PeerAgentsReadCommand").mockResolvedValue({} as CommandAgentsReadRtnData);
    notePeerAgents({ machine, live: true, agents: [] });
    globalStore.set(centerModeAtom, "terminal");
    globalStore.set(peerSelAtom, null);
    await openPeerStart(machine);
    editPeerStart(machine, { goal: " fix the build " });
}

afterEach(() => vi.restoreAllMocks());

describe("startPeerAgent", () => {
    it("starts once and opens the agent's page when its machine lists it", async () => {
        await filled("m1");
        const start = vi.spyOn(RpcApi, "PeerAgentsStartCommand").mockResolvedValue({ tab: "new" });
        const done = startPeerAgent(model, "m1");
        void startPeerAgent(model, "m1");
        await vi.waitFor(() => expect(globalStore.get(peerStartAtom("m1"))?.step).toBe("opening"));
        expect(start).toHaveBeenCalledTimes(1);
        expect(start.mock.calls[0][1]).toEqual({ machine: "m1", path: "/a", goal: "fix the build", model: "" });
        notePeerAgents({ machine: "m1", live: true, agents: [agent("new")] });
        await done;
        expect(globalStore.get(peerSelAtom)).toEqual({ machine: "m1", tab: "new" });
        expect(globalStore.get(peerStartAtom("m1"))).toBeNull();
    });

    it("leaves a person who moved on where they are", async () => {
        await filled("m2");
        vi.spyOn(RpcApi, "PeerAgentsStartCommand").mockResolvedValue({ tab: "new" });
        const done = startPeerAgent(model, "m2");
        const other = { machine: "m2", tab: "other" };
        globalStore.set(peerSelAtom, other);
        notePeerAgents({ machine: "m2", live: true, agents: [agent("new")] });
        await done;
        expect(globalStore.get(peerSelAtom)).toEqual(other);
    });

    it("keeps the task when the start is refused", async () => {
        await filled("m3");
        vi.spyOn(RpcApi, "PeerAgentsStartCommand").mockRejectedValue(new Error("no window open"));
        await startPeerAgent(model, "m3");
        expect(globalStore.get(peerStartAtom("m3"))).toMatchObject({
            step: "edit",
            err: "no window open",
            goal: " fix the build ",
        });
    });
});
