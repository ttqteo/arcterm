// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The person's other machines in the Agent list (peerblockview.tsx) and the page of one of their agents (peerpane.tsx).
// Nothing here reads on a timer. Which machines get a block is the peer port's known list (PeerStatusCommand, a read
// of this machine's own file: no tailnet call), read when the tree mounts. A machine's agents are read when its block is
// opened and when the person presses its refresh; an agent's last answer when its page opens and on Read again, and an
// answer read before stands while the agent is in the same state (answerKey).

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { landOn } from "@/app/view/jarvis/returnsurface";
import { atom, type PrimitiveAtom } from "jotai";
import { atomFamily, atomWithStorage } from "jotai/utils";
import { centerModeAtom } from "./agentcenter";
import type { AgentsViewModel } from "./agents";
import { answerKey } from "./peerblock";

// a list crosses the tailnet: the peer's own list answers in about a second, and the call gives up at 4 s (pkg/peer)
const LIST_TIMEOUT_MS = 15_000;
// a read can wait on the peer reading the agent's transcript
const READ_TIMEOUT_MS = 20_000;
// a send to an asleep agent wakes it first (pkg/peer sendTimeout is 75 s)
const SEND_TIMEOUT_MS = 90_000;

/** The machines that get a block: the peer port's known machines, [] while it is off or has none, null until read. */
export const peerMachinesAtom = atom<string[] | null>(null) as PrimitiveAtom<string[] | null>;

let machinesRead = false;

/** Reads which machines get a block, once per launch: the peer port's own file, no tailnet call. */
export function loadPeerMachines(): void {
    if (machinesRead) {
        return;
    }
    machinesRead = true;
    RpcApi.PeerStatusCommand(TabRpcClient)
        .then((st) => globalStore.set(peerMachinesAtom, st?.on ? (st.known ?? []) : []))
        .catch((e) => {
            machinesRead = false;
            console.warn("peer block: peer status read failed", e);
        });
}

export type PeerListState = {
    agents: AgentInfo[];
    // why the last read failed (the machine could not be reached), "" when it answered
    err: string;
    // when the last read landed, 0 before any
    readAt: number;
    reading: boolean;
};

const EMPTY_LIST: PeerListState = { agents: [], err: "", readAt: 0, reading: false };

/** One machine's agents as last read. */
export const peerListAtom = atomFamily((_machine: string) => atom<PeerListState>(EMPTY_LIST));

/** The machines whose block is open. Not kept across launches: a block starts folded, so nothing is read unasked. */
export const peerOpenAtom = atom<ReadonlySet<string>>(new Set<string>()) as PrimitiveAtom<ReadonlySet<string>>;

/** The project each machine's block is narrowed to, by machine ("" or absent: every project). Kept across launches:
 *  it is where the person works on that machine. */
export const peerProjectAtom = atomWithStorage<Record<string, string>>("agent.peer.project", {});

export function setPeerProject(machine: string, project: string): void {
    const cur = globalStore.get(peerProjectAtom);
    const next = { ...cur };
    if (project === "") {
        delete next[machine];
    } else {
        next[machine] = project;
    }
    globalStore.set(peerProjectAtom, next);
}

/** The machines whose block lists every asleep agent, past "Show N more". */
export const peerShowAllAtom = atom<ReadonlySet<string>>(new Set<string>()) as PrimitiveAtom<ReadonlySet<string>>;

/** Reads one machine's agents into peerListAtom; a call made while a read is on its way makes no second one. A machine
 *  that cannot be reached keeps the agents last read out of the list (they would look live) and says why. */
export async function readPeerList(machine: string): Promise<void> {
    const cur = globalStore.get(peerListAtom(machine));
    if (cur.reading) {
        return;
    }
    globalStore.set(peerListAtom(machine), { ...cur, reading: true });
    try {
        const rtn = await RpcApi.PeerAgentsListCommand(TabRpcClient, { machine }, { timeout: LIST_TIMEOUT_MS });
        const one = rtn?.peers?.[0];
        globalStore.set(peerListAtom(machine), {
            agents: one?.err ? [] : (one?.agents ?? []),
            err: one?.err ?? "",
            readAt: Date.now(),
            reading: false,
        });
    } catch (e) {
        globalStore.set(peerListAtom(machine), { agents: [], err: String(e), readAt: Date.now(), reading: false });
    }
}

/** Opens or folds a machine's block; opening it reads the machine. */
export function togglePeerBlock(machine: string): void {
    const open = new Set(globalStore.get(peerOpenAtom));
    if (open.has(machine)) {
        open.delete(machine);
    } else {
        open.add(machine);
        void readPeerList(machine);
    }
    globalStore.set(peerOpenAtom, open);
}

export function togglePeerShowAll(machine: string): void {
    const all = new Set(globalStore.get(peerShowAllAtom));
    if (all.has(machine)) {
        all.delete(machine);
    } else {
        all.add(machine);
    }
    globalStore.set(peerShowAllAtom, all);
}

/** The peer agent the `peer` centre mode shows. */
export type PeerSel = { machine: string; tab: string };
export const peerSelAtom = atom<PeerSel | null>(null) as PrimitiveAtom<PeerSel | null>;

/** Opens a peer agent's page over the Agent surface's centre, reading its last answer unless one read before stands. */
export function showPeerAgent(model: Pick<AgentsViewModel, "surfaceAtom">, machine: string, agent: AgentInfo): void {
    globalStore.set(peerSelAtom, { machine, tab: agent.tabid });
    globalStore.set(centerModeAtom, "peer");
    landOn(model.surfaceAtom, "agent");
    void readPeerAnswer(machine, agent, false);
}

export type PeerAnswerState = {
    // the key the answer was read under (answerKey); a read under another key does not stand
    key: string;
    answer: string;
    answerTs: number;
    err: string;
    reading: boolean;
};

/** A peer agent's last answer as last read, by `<machine>:<tab>`. */
export const peerAnswerAtom = atomFamily(
    (_id: string) => atom<PeerAnswerState | null>(null) as PrimitiveAtom<PeerAnswerState | null>
);

/** Reads an agent's last answer into peerAnswerAtom, unless one read under the same key stands and `force` is off. */
export async function readPeerAnswer(machine: string, agent: AgentInfo, force: boolean): Promise<void> {
    const slot = peerAnswerAtom(`${machine}:${agent.tabid}`);
    const cur = globalStore.get(slot);
    const key = answerKey(agent);
    if (cur?.reading || (!force && cur != null && cur.key === key && cur.err === "")) {
        return;
    }
    globalStore.set(slot, { key, answer: cur?.answer ?? "", answerTs: cur?.answerTs ?? 0, err: "", reading: true });
    try {
        const rd = await RpcApi.PeerAgentsReadCommand(
            TabRpcClient,
            { machine, tab: agent.tabid },
            { timeout: READ_TIMEOUT_MS }
        );
        globalStore.set(slot, { key, answer: rd?.answer ?? "", answerTs: rd?.answerts ?? 0, err: "", reading: false });
    } catch (e) {
        globalStore.set(slot, {
            key,
            answer: cur?.answer ?? "",
            answerTs: cur?.answerTs ?? 0,
            err: String(e),
            reading: false,
        });
    }
}

/** Sends the person's own prompt to a peer agent, as typed there (no sender block: the far side adds no envelope). */
export async function sendToPeer(machine: string, tab: string, text: string): Promise<CommandAgentsSendRtnData> {
    return RpcApi.PeerAgentsSendCommand(
        TabRpcClient,
        { machine, tab, text, fromoref: "" },
        { timeout: SEND_TIMEOUT_MS }
    );
}
