// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The person's other machines in the Agent list (peerblockview.tsx) and the page of one of their agents (peerpane.tsx).
// A machine whose build can be followed sends each change of its agents as it happens (peer:agents, pkg/peer live.go), and
// its block, unread counts and open page keep up by themselves; one on an older build is read as described next.
// Nothing here reads on a timer. Which machines get a block is the peer port's known list (PeerStatusCommand, a read
// of this machine's own file: no tailnet call), read when the tree mounts. A machine's agents are read when its block is
// opened and when the person presses its refresh; an agent's last answer and its last PEER_PAGE messages when its page
// opens and on Read again (an answer read before stands until the agent moves on, answerKey), and the
// messages before those only when the person scrolls up to them (readPeerOlder). After the person sends from the page,
// it looks at that agent every few seconds until it has answered (waitPeerAnswer): bounded, started by the send, and
// stopped when the page closes.

import { globalStore } from "@/app/store/jotaiStore";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { landOn } from "@/app/view/jarvis/returnsurface";
import { atom, type PrimitiveAtom } from "jotai";
import { atomFamily, atomWithStorage } from "jotai/utils";
import { centerModeAtom } from "./agentcenter";
import type { AgentsViewModel } from "./agents";
import type { AttachmentsElsewhere } from "./composerattachments";
import {
    answerKey,
    PEER_PAGE,
    PEER_WAIT_MAX_FAILS,
    PEER_WAIT_POLL_MS,
    peerStillWaking,
    peerWaitStep,
    type PeerWaitEnd,
} from "./peerblock";
import { keepOlder, peerNextUnread } from "./peertree";

// a list crosses the tailnet: the peer's own list answers in about a second, and the call gives up at 4 s (pkg/peer)
const LIST_TIMEOUT_MS = 15_000;
// a read can wait on the peer reading the agent's transcript
const READ_TIMEOUT_MS = 20_000;
// a send to an asleep agent wakes it first (pkg/peer sendTimeout is 75 s)
const SEND_TIMEOUT_MS = 90_000;
// a file's copy (pkg/peer attachTimeout is 2 minutes)
const ATTACH_TIMEOUT_MS = 130_000;

/** The machines that get a block: the peer port's known machines, [] while it is off or has none, null until read. */
export const peerMachinesAtom = atom<string[] | null>(null) as PrimitiveAtom<string[] | null>;

let machinesRead = false;

/** Reads which machines get a block, once per launch: the peer port's own file, no tailnet call. */
export function loadPeerMachines(): void {
    if (machinesRead) {
        return;
    }
    machinesRead = true;
    followPeers();
    RpcApi.PeerStatusCommand(TabRpcClient)
        .then((st) => {
            const heard = globalStore.get(peerMachinesAtom) ?? [];
            globalStore.set(peerMachinesAtom, st?.on ? [...new Set([...(st.known ?? []), ...heard])].sort() : []);
        })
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
    // the machine sends each change as it happens: nothing to refresh
    live?: boolean;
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

/** The folders that list every asleep agent, past "Show N more", as `<machine>/<project>`. */
export const peerShowAllAtom = atom<ReadonlySet<string>>(new Set<string>()) as PrimitiveAtom<ReadonlySet<string>>;

/** Reads one machine's agents into peerListAtom; a call made while a read is on its way makes no second one. A machine
 *  that cannot be reached keeps the agents last read out of the list (they would look live) and says why. */
export async function readPeerList(machine: string): Promise<void> {
    const cur = globalStore.get(peerListAtom(machine));
    if (cur.reading) {
        return;
    }
    globalStore.set(peerListAtom(machine), { ...cur, reading: true });
    let heard: PeerAgents;
    try {
        const rtn = await RpcApi.PeerAgentsListCommand(TabRpcClient, { machine }, { timeout: LIST_TIMEOUT_MS });
        heard = rtn?.peers?.[0] ?? { machine, agents: [] };
    } catch (e) {
        heard = { machine, agents: [], err: String(e) };
    }
    if (globalStore.get(peerListAtom(machine)).live) {
        // it began to send its changes while this read was on its way: what it sent is newer
        globalStore.set(peerListAtom(machine), { ...globalStore.get(peerListAtom(machine)), reading: false });
        return;
    }
    notePeerAgents(heard);
}

let following = false;

/** Hears the machines that send their changes: what each last said, then every change after it. */
function followPeers(): void {
    if (following) {
        return;
    }
    following = true;
    waveEventSubscribeSingle({ eventType: "peer:agents", handler: (event) => notePeerAgents(event.data) });
    RpcApi.PeerLiveCommand(TabRpcClient)
        .then((all) =>
            (all ?? []).forEach((p) => {
                // an event that came first is newer
                if (globalStore.get(peerListAtom(p.machine)).readAt === 0) {
                    notePeerAgents(p);
                }
            })
        )
        .catch((e) => console.warn("peer block: reading the followed machines failed", e));
}

// each machine's agents as they last answered, kept while it is out of reach: a turn that ended meanwhile is unread
const lastHeard = new Map<string, AgentInfo[]>();

type PeerNews = (machine: string, before: readonly AgentInfo[], agents: readonly AgentInfo[]) => void;
const newsHeard = new Set<PeerNews>();

/** Hears each change a followed machine sends of its agents, with its agents as they were before it. A machine read only
 *  when its block is opened or refreshed tells nothing: the person is looking at it then. Returns the unsubscribe. */
export function onPeerNews(hear: PeerNews): () => void {
    newsHeard.add(hear);
    return () => newsHeard.delete(hear);
}

/** Takes in what a machine said of its agents: its list, the unread counts, and its agent's page when that is open. */
export function notePeerAgents(p: PeerAgents): void {
    const { machine } = p;
    const agents = p.err ? [] : (p.agents ?? []);
    const known = globalStore.get(peerMachinesAtom);
    if (known != null && !known.includes(machine)) {
        globalStore.set(peerMachinesAtom, [...known, machine].sort());
    }
    globalStore.set(peerListAtom(machine), {
        agents,
        err: p.err ?? "",
        readAt: Date.now(),
        reading: false,
        live: p.live === true,
    });
    if (p.err) {
        return;
    }
    const sel = globalStore.get(peerSelAtom);
    const viewing = sel?.machine === machine && pageSeen() ? sel.tab : null;
    const slot = peerUnreadAtom(machine);
    const before = lastHeard.get(machine) ?? [];
    globalStore.set(slot, peerNextUnread(globalStore.get(slot), before, agents, viewing));
    lastHeard.set(machine, agents);
    if (p.live) {
        newsHeard.forEach((hear) => hear(machine, before, agents));
        catchUpPage(machine);
    }
}

/** How many turns each of a machine's agents finished that the person has not read, by tab. */
export const peerUnreadAtom = atomFamily(
    (_machine: string) => atom<ReadonlyMap<string, number>>(new Map()) as PrimitiveAtom<ReadonlyMap<string, number>>
);

// set by the page while it is mounted: whether the Agent surface shows it (peerpane.tsx)
let pageShown = false;

/** Whether the person has a peer agent's page before their eyes: on screen, in a focused window. */
function pageSeen(): boolean {
    return pageShown && document.hasFocus();
}

/** Takes a peer agent's finished turns as read. */
export function markPeerRead(machine: string, tab: string): void {
    const slot = peerUnreadAtom(machine);
    const cur = globalStore.get(slot);
    if (cur.has(tab)) {
        const next = new Map(cur);
        next.delete(tab);
        globalStore.set(slot, next);
    }
}

/** The page says whether it is on screen; one that is, in a focused window, reads its agent's turns. */
export function notePeerPage(shown: boolean): void {
    pageShown = shown;
    const sel = globalStore.get(peerSelAtom);
    if (sel == null || !pageSeen()) {
        return;
    }
    markPeerRead(sel.machine, sel.tab);
}

// reads the open page's agent again when it moved on since the page's last read
function catchUpPage(machine: string): void {
    const sel = globalStore.get(peerSelAtom);
    if (sel?.machine !== machine || globalStore.get(centerModeAtom) !== "peer") {
        return;
    }
    const agent = globalStore.get(peerListAtom(machine)).agents.find((a) => a.tabid === sel.tab);
    if (agent != null) {
        void readPeerAnswer(machine, agent, false);
    }
}

/** The folders folded in the machines' blocks, as `<machine>/<project>`. Kept across launches. */
export const peerFoldedAtom = atomWithStorage<string[]>("agent.peer.folded", []);

export function togglePeerFolder(machine: string, project: string): void {
    const key = `${machine}/${project}`;
    const cur = globalStore.get(peerFoldedAtom);
    globalStore.set(peerFoldedAtom, cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key]);
}

/** Answers the question a peer agent asks, as its own machine's card would. */
export async function answerPeerAsk(
    machine: string,
    tab: string,
    askid: string,
    answers: AgentAnswerItem[]
): Promise<void> {
    await RpcApi.PeerAgentsAnswerCommand(TabRpcClient, { machine, tab, askid, answers }, { timeout: READ_TIMEOUT_MS });
    if (!globalStore.get(peerListAtom(machine)).live) {
        void readPeerList(machine);
    }
}

/** Allows once, or denies, the permission prompt `id` that a peer agent's terminal shows. */
export async function permitPeerAgent(machine: string, tab: string, id: string, allow: boolean): Promise<void> {
    await RpcApi.PeerAgentsPermitCommand(TabRpcClient, { machine, tab, id, allow }, { timeout: READ_TIMEOUT_MS });
    if (!globalStore.get(peerListAtom(machine)).live) {
        void readPeerList(machine);
    }
}

/** Opens or folds a machine's block; opening it reads the machine. */
export function togglePeerBlock(machine: string): void {
    const open = new Set(globalStore.get(peerOpenAtom));
    if (open.has(machine)) {
        open.delete(machine);
    } else {
        open.add(machine);
        if (!globalStore.get(peerListAtom(machine)).live) {
            void readPeerList(machine);
        }
    }
    globalStore.set(peerOpenAtom, open);
}

export function togglePeerShowAll(key: string): void {
    const all = new Set(globalStore.get(peerShowAllAtom));
    if (all.has(key)) {
        all.delete(key);
    } else {
        all.add(key);
    }
    globalStore.set(peerShowAllAtom, all);
}

/** The peer agent the `peer` centre mode shows. */
export type PeerSel = { machine: string; tab: string };
export const peerSelAtom = atom<PeerSel | null>(null) as PrimitiveAtom<PeerSel | null>;

/** The agent whose page has the centre, while it is in a turn that can be stopped from here; null otherwise. */
export const peerWorkingAtom = atom<{ machine: string; agent: AgentInfo } | null>((get) => {
    const sel = get(peerSelAtom);
    if (sel == null || get(centerModeAtom) !== "peer") {
        return null;
    }
    const agent = get(peerListAtom(sel.machine)).agents.find((a) => a.tabid === sel.tab);
    return agent?.state === "working" ? { machine: sel.machine, agent } : null;
});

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
            { machine, tab: agent.tabid, messages: { count: PEER_PAGE, tasks: true } },
            { timeout: READ_TIMEOUT_MS }
        );
        const page = rd?.messages;
        // the older pages the person scrolled up to stay in front, with the cursor that reads on from them
        const now = globalStore.get(slot);
        const merged = page != null && now?.messages != null ? keepOlder(now.messages, page.messages ?? []) : null;
        globalStore.set(slot, {
            key,
            answer: rd?.answer ?? "",
            answerTs: rd?.answerts ?? 0,
            err: "",
            reading: false,
            ...NO_MESSAGES,
            ...(page != null
                ? merged != null && now != null
                    ? { messages: merged, before: now.before, answered: now.answered }
                    : { messages: page.messages ?? [], before: page.before ?? 0, answered: !!page.answered }
                : {}),
        });
        // it moved on while this read was on its way
        if (globalStore.get(peerListAtom(machine)).live) {
            catchUpPage(machine);
        }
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
            { machine, tab, messages: { count: PEER_PAGE, tasks: true, before, answered } },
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
/** Where the message box of an agent's page keeps its files: copied to the agent's machine, which is where it reads them. */
export function peerAttachments(machine: string): AttachmentsElsewhere {
    const send = async (file: { path?: string; filename?: string; data64?: string }) => {
        const rtn = await RpcApi.PeerAgentsAttachCommand(
            TabRpcClient,
            { machine, ...file },
            { timeout: ATTACH_TIMEOUT_MS }
        );
        return rtn.path;
    };
    return { sendFile: (filename, data64) => send({ filename, data64 }), sendPath: (path) => send({ path }) };
}

export async function sendToPeer(machine: string, tab: string, text: string): Promise<CommandAgentsSendRtnData> {
    return RpcApi.PeerAgentsSendCommand(
        TabRpcClient,
        { machine, tab, text, fromoref: "" },
        { timeout: SEND_TIMEOUT_MS }
    );
}

// the wait on its way for each `<machine>:<tab>`: a newer send, or the page closing, takes it away. `wake` ends its pause
// between two looks, and `stopped` says the person stopped the turn meanwhile
type Wait = { stopped: boolean; wake: () => void };
const waits = new Map<string, Wait>();

/** Stops the wait for an answer on a peer agent's page, when the page closes. */
export function stopPeerWait(machine: string, tab: string): void {
    waits.delete(`${machine}:${tab}`);
}

/** The person stopped the agent's turn: no answer comes, so the page's wait for one ends at once. */
export function notePeerStopped(machine: string, tab: string): void {
    const wait = waits.get(`${machine}:${tab}`);
    if (wait != null) {
        wait.stopped = true;
        wait.wake();
    }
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
    const mine: Wait = { stopped: false, wake: () => {} };
    waits.set(id, mine);
    const live = () => waits.get(id) === mine;
    const start = Date.now();
    let started = false;
    let fails = 0;
    let state = agent.state;
    try {
        while (live()) {
            await new Promise<void>((r) => {
                mine.wake = r;
                setTimeout(r, PEER_WAIT_POLL_MS);
            });
            if (!live()) {
                return null;
            }
            if (mine.stopped) {
                return "stopped";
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
                if (!peerStillWaking(agent.state, Date.now() - start) && ++fails >= PEER_WAIT_MAX_FAILS) {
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
