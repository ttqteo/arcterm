// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the menu of another machine's agent does there (peerblockview.tsx): wake, sleep, rename, close, pin, mark for later;
// and its page's Stop. The other machine decides as it does for its own menu, and its refusal is the toast. Close asks
// first, whatever the agent is doing: that machine's reopen key is not in reach from here.

import { pushToast } from "@/app/cockpit/notificationstore";
import { globalStore } from "@/app/store/jotaiStore";
import { modalsModel } from "@/app/store/modalmodel";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { fireAndForget } from "@/util/util";
import { backgroundConfirmText, compactingToastText, sleepToastText } from "./agentsleep";
import { peerAgentName } from "./peerblock";
import { notePeerStopped, peerListAtom, readPeerAnswer, readPeerList } from "./peerblockstore";

// a wake answers once the agent reports in there
const ACT_TIMEOUT_MS = 90_000;

type Act = {
    act: "wake" | "sleep" | "rename" | "close" | "pin" | "unpin" | "later" | "done" | "stop";
    name?: string;
    force?: boolean;
    ts?: number;
};

/** Does one thing to a peer agent; null when it was refused, which is toasted under `failed`. */
async function actOnPeer(
    machine: string,
    agent: AgentInfo,
    act: Act,
    failed: string
): Promise<CommandPeerAgentsActRtnData | null> {
    try {
        const rtn = await RpcApi.PeerAgentsActCommand(
            TabRpcClient,
            { machine, tab: agent.tabid, ...act },
            { timeout: ACT_TIMEOUT_MS }
        );
        if (!globalStore.get(peerListAtom(machine)).live) {
            void readPeerList(machine);
        }
        return rtn ?? {};
    } catch (e) {
        pushToast({ title: failed, message: String(e).replace(/^(Error:\s*)+/, ""), level: "error" });
        return null;
    }
}

export async function wakePeer(machine: string, agent: AgentInfo): Promise<void> {
    await actOnPeer(machine, agent, { act: "wake" }, `Couldn't wake ${peerAgentName(agent)}`);
}

// the agents whose stop is on its way: a second Esc meanwhile would be typed into the terminal after the turn ended
const stopping = new Set<string>();

/** Stops the turn a peer agent is in, as Esc does in its terminal. */
export async function stopPeer(machine: string, agent: AgentInfo): Promise<void> {
    const id = `${machine}:${agent.tabid}`;
    if (stopping.has(id)) {
        return;
    }
    stopping.add(id);
    try {
        if ((await actOnPeer(machine, agent, { act: "stop" }, `Couldn't stop ${peerAgentName(agent)}`)) == null) {
            return;
        }
        notePeerStopped(machine, agent.tabid);
        if (!globalStore.get(peerListAtom(machine)).live) {
            void readPeerAnswer(machine, agent, true);
        }
    } finally {
        stopping.delete(id);
    }
}

export async function renamePeer(machine: string, agent: AgentInfo, name: string): Promise<void> {
    await actOnPeer(machine, agent, { act: "rename", name: name.trim() }, `Couldn't rename ${peerAgentName(agent)}`);
}

/** Pins a peer agent on its own machine, or unpins it; that machine holds its cap on pins. */
export async function pinPeer(machine: string, agent: AgentInfo, on: boolean): Promise<void> {
    const name = peerAgentName(agent);
    await actOnPeer(machine, agent, { act: on ? "pin" : "unpin" }, `Couldn't ${on ? "pin" : "unpin"} ${name}`);
}

/** Marks a peer agent for later on its own machine (`ts` dates the mark, now when left out), or clears the mark; whether it
 *  did. */
export async function laterPeer(machine: string, agent: AgentInfo, on: boolean, ts?: number): Promise<boolean> {
    const name = peerAgentName(agent);
    const act: Act = on ? { act: "later", ...(ts ? { ts } : {}) } : { act: "done" };
    return (await actOnPeer(machine, agent, act, `Couldn't ${on ? "mark" : "clear the mark on"} ${name}`)) != null;
}

/** Puts a peer agent to sleep; with background work under it, that machine sleeps nothing and the person is asked. */
export async function sleepPeer(machine: string, agent: AgentInfo, force = false): Promise<void> {
    const name = peerAgentName(agent);
    const rtn = await actOnPeer(
        machine,
        agent,
        { act: "sleep", ...(force ? { force } : {}) },
        `Couldn't put ${name} to sleep`
    );
    if (rtn == null) {
        return;
    }
    const slept = rtn.sleep;
    if (!force && slept?.background?.length) {
        modalsModel.pushModal("ConfirmModal", {
            title: "Sleep agent",
            message: backgroundConfirmText(name, slept.background),
            confirmLabel: "Sleep anyway",
            destructive: true,
            onConfirm: () => fireAndForget(() => sleepPeer(machine, agent, true)),
        });
        return;
    }
    pushToast({
        title: slept?.compacting ? compactingToastText(name) : sleepToastText(name, slept?.freedbytes),
        message: "",
        level: "info",
    });
}

export function closePeer(machine: string, agent: AgentInfo): void {
    const name = peerAgentName(agent);
    modalsModel.pushModal("ConfirmModal", {
        title: `Close agent on ${machine}`,
        message: `Close "${name}" on ${machine}? ${
            agent.state === "working" ? "It is working, and this stops it. " : ""
        }Its conversation stays in History there.`,
        confirmLabel: "Close agent",
        onConfirm: () =>
            fireAndForget(async () => {
                const rtn = await actOnPeer(machine, agent, { act: "close" }, `Couldn't close ${name}`);
                if (rtn != null) {
                    pushToast({ title: `Closed ${name} on ${machine}`, message: "", level: "info", check: true });
                }
            }),
    });
}
