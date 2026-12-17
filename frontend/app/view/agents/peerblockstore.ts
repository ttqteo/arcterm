// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The person's other machines in the Agent list (peerblockview.tsx) and the page of one of their agents (peerpane.tsx).
// Nothing here reads on a timer. Which machines get a block is the peer port's known list (PeerStatusCommand, a read
// of this machine's own file: no tailnet call), read when the tree mounts. A machine's agents are read when its block is
// opened and when the person presses its refresh; an agent's last answer and its last PEER_PAGE messages when its page
// opens and on Read again (an answer read before stands while the agent is in the same state, answerKey), and the
// messages before those only when the person scrolls up to them (readPeerOlder). After the person sends from the page,
// it looks at that agent every few seconds until it has answered (waitPeerAnswer): bounded, started by the send, and
// stopped when the page closes.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { landOn } from "@/app/view/jarvis/returnsurface";
import { atom, type PrimitiveAtom } from "jotai";
import { atomFamily, atomWithStorage } from "jotai/utils";
import { centerModeAtom } from "./agentcenter";
import type { AgentsViewModel } from "./agents";
import {
    answerKey,
    PEER_PAGE,
    PEER_WAIT_MAX_FAILS,
    PEER_WAIT_POLL_MS,
    peerWaitStep,
    type PeerWaitEnd,
} from "./peerblock";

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

/** The machines whose block the person switched off in the Sidebar panel (railmodebutton.tsx). Kept across launches; read
 *  at once on load, so a block that is off never flashes in the list first. */
export const peerHiddenAtom = atomWithStorage<string[]>("agent.peer.hidden", [], undefined, {
    getOnInit: true,
}) as PrimitiveAtom<string[]>;

/** Takes a machine's block out of the Agent list or puts it back. Taking it out folds it, so it comes back as a block
 *  starts: folded, and read when opened, rather than open on agents read long ago. */
export function setPeerHidden(machine: string, hidden: boolean): void {
    const rest = globalStore.get(peerHiddenAtom).filter((m) => m !== machine);
    globalStore.set(peerHiddenAtom, hidden ? [...rest, machine] : rest);
    if (hidden) {
        const open = new Set(globalStore.get(peerOpenAtom));
        open.delete(machine);
        globalStore.set(peerOpenAtom, open);
    }
}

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
    // its prompts and answers read so far, oldest first; null when the machine sent none (a harness other than Claude
    // Code, or a build that predates them): the page then shows the last answer alone
    messages: SessionPeekMessage[] | null;
    // where the page before the oldest message read starts; before 0: nothing older is left
    before: number;
    answered: boolean;
    // an older page is on its way, and why the last one failed ("" when it did not)
    older: boolean;
    olderErr: string;
};

const NO_MESSAGES = { messages: null, before: 0, answered: false, older: false, olderErr: "" };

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
    // what was read before stays drawn while the read is on its way, and when it fails
    const kept = {
        answer: cur?.answer ?? "",
        answerTs: cur?.answerTs ?? 0,
        ...NO_MESSAGES,
        messages: cur?.messages ?? null,
        before: cur?.before ?? 0,
        answered: cur?.answered ?? false,
    };
    globalStore.set(slot, { key, ...kept, err: "", reading: true });
    try {
        const rd = await RpcApi.PeerAgentsReadCommand(
            TabRpcClient,
            { machine, tab: agent.tabid, messages: { count: PEER_PAGE } },
            { timeout: READ_TIMEOUT_MS }
        );
        const page = rd?.messages;
        globalStore.set(slot, {
            key,
            answer: rd?.answer ?? "",
            answerTs: rd?.answerts ?? 0,
            err: "",
            reading: false,
            ...NO_MESSAGES,
            ...(page != null
                ? { messages: page.messages ?? [], before: page.before ?? 0, answered: !!page.answered }
                : {}),
        });
    } catch (e) {
        globalStore.set(slot, { key, ...kept, err: String(e), reading: false });
    }
}

/** Reads the PEER_PAGE messages before the oldest one read, and puts them in front. A call while one is on its way,
 *  while the answer is being read again, or with nothing older left makes none; a page that lands after Read again
 *  moved the cursor is dropped. */
export async function readPeerOlder(machine: string, tab: string): Promise<void> {
    const slot = peerAnswerAtom(`${machine}:${tab}`);
    const cur = globalStore.get(slot);
    if (cur == null || cur.messages == null || cur.older || cur.reading || cur.before <= 0) {
        return;
    }
    const { before, answered } = cur;
    globalStore.set(slot, { ...cur, older: true, olderErr: "" });
    let older: SessionPeekMessage[] = [];
    let cursor = { before: 0, answered: false };
    let olderErr = "";
    try {
        const rd = await RpcApi.PeerAgentsReadCommand(
            TabRpcClient,
            { machine, tab, messages: { count: PEER_PAGE, before, answered } },
            { timeout: READ_TIMEOUT_MS }
        );
        // a machine that sent no page has nothing more to give
        older = rd?.messages?.messages ?? [];
        cursor = { before: rd?.messages?.before ?? 0, answered: !!rd?.messages?.answered };
    } catch (e) {
        cursor = { before, answered };
        olderErr = String(e).replace(/^Error:\s*/, "");
    }
    const now = globalStore.get(slot);
    if (now == null || now.messages == null || now.before !== before) {
        return;
    }
    globalStore.set(slot, { ...now, ...cursor, messages: [...older, ...now.messages], older: false, olderErr });
}

/** Sends the person's own prompt to a peer agent, as typed there (no sender block: the far side adds no envelope). */
export async function sendToPeer(machine: string, tab: string, text: string): Promise<CommandAgentsSendRtnData> {
    return RpcApi.PeerAgentsSendCommand(
        TabRpcClient,
        { machine, tab, text, fromoref: "" },
        { timeout: SEND_TIMEOUT_MS }
    );
}

// the wait on its way for each `<machine>:<tab>`: a newer send, or the page closing, takes its number away
const waits = new Map<string, number>();
let waitSeq = 0;

/** Stops the wait for an answer on a peer agent's page, when the page closes. */
export function stopPeerWait(machine: string, tab: string): void {
    waits.delete(`${machine}:${tab}`);
}

/** Waits for a peer agent to answer the prompt the page sent it: looks at it every PEER_WAIT_POLL_MS (a read without
 *  messages) until peerWaitStep ends it, keeping its state in the machine's list so the page's header follows it, and
 *  once it answered reads its messages again. Resolves with how it ended, or null when the page closed or sent again
 *  first. */
export async function waitPeerAnswer(
    machine: string,
    agent: AgentInfo,
    sent: CommandAgentsSendRtnData
): Promise<PeerWaitEnd | null> {
    const id = `${machine}:${agent.tabid}`;
    const mine = ++waitSeq;
    waits.set(id, mine);
    const live = () => waits.get(id) === mine;
    const start = Date.now();
    let started = false;
    let fails = 0;
    let state = agent.state;
    try {
        while (live()) {
            await new Promise((r) => setTimeout(r, PEER_WAIT_POLL_MS));
            if (!live()) {
                return null;
            }
            let rd: CommandAgentsReadRtnData;
            try {
                rd = await RpcApi.PeerAgentsReadCommand(
                    TabRpcClient,
                    { machine, tab: agent.tabid },
                    { timeout: READ_TIMEOUT_MS }
                );
            } catch (e) {
                console.warn("peer page: a read while waiting for an answer failed", e);
                if (++fails >= PEER_WAIT_MAX_FAILS) {
                    return "unreachable";
                }
                continue;
            }
            fails = 0;
            if (!live()) {
                return null;
            }
            state = rd?.state || state;
            setPeerAgentState(machine, agent.tabid, state);
            const step = peerWaitStep(
                { state, answerts: rd?.answerts ?? 0 },
                { sentts: sent.sentts, midturn: sent.midturn },
                started,
                Date.now() - start
            );
            started = step.started;
            if (step.end === "answered") {
                await readPeerAnswer(machine, { ...agent, state }, true);
            }
            if (step.end != null) {
                return step.end;
            }
        }
        return null;
    } finally {
        if (live()) {
            waits.delete(id);
        }
    }
}

/** Puts a state read from one agent into its machine's list, so what shows it (the page's header, the block's row)
 *  follows without reading the whole machine again. */
function setPeerAgentState(machine: string, tab: string, state: string): void {
    const slot = peerListAtom(machine);
    const cur = globalStore.get(slot);
    if (!cur.agents.some((a) => a.tabid === tab && a.state !== state)) {
        return;
    }
    globalStore.set(slot, { ...cur, agents: cur.agents.map((a) => (a.tabid === tab ? { ...a, state } : a)) });
}
