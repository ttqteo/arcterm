// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The block of another machine's agents at the end of the Agent list (peerblockview.tsx), and the page one of them opens
// (peerpane.tsx). Pure: what the block lists and in what order, what its divider says, and when an answer read
// before can stand. Nothing here reads on a timer: the block reads its machine when it is opened and when the person
// presses refresh (peerblockstore.ts).

import { formatAgo } from "./agentsviewmodel";
import { permissionRowLabel } from "./permissionmodel";

// the asleep agents drawn before "Show N more": the ones that slept last are the likeliest to be opened again
export const ASLEEP_FIRST = 5;

const SLEEPING = "sleeping";

/** The states a folded divider shows as a dot and a number each, from its last read: asking first, then working,
 *  idle and asleep, a state only when some agent is in it. */
export function peerStateCounts(agents: readonly AgentInfo[]): { state: string; n: number }[] {
    const order = ["asking", "working", "idle", SLEEPING];
    const n = new Map<string, number>();
    for (const a of agents) {
        n.set(a.state, (n.get(a.state) ?? 0) + 1);
    }
    return order.filter((s) => (n.get(s) ?? 0) > 0).map((s) => ({ state: s, n: n.get(s) ?? 0 }));
}

/** The same counts in words, for the dots' tooltip: "2 working · 2 idle · 16 asleep". */
export function peerCountsLine(agents: readonly AgentInfo[]): string {
    return peerStateCounts(agents)
        .map((c) => `${c.n} ${c.state === SLEEPING ? "asleep" : c.state}`)
        .join(" · ");
}

/** A machine's name on its divider: a Windows machine's default name (DESKTOP-XXXX, LAPTOP-XXXX) without the word
 *  every such machine shares; the full name stays in its title. */
export function machineShort(machine: string): string {
    const rest = machine.replace(/^(desktop|laptop)-/i, "");
    return rest === "" ? machine : rest;
}

/** The machines whose block the Agent list draws: the known ones less those the person switched off. */
export function shownMachines(machines: readonly string[], hidden: readonly string[]): string[] {
    return machines.filter((m) => !hidden.includes(m));
}

// the harnesses a machine puts to sleep, as consumers.ts SLEEPABLE_AGENTS has them
const SLEEPABLE: ReadonlySet<string> = new Set(["claude", "pi", "agy"]);

/** Whether a peer agent's menu offers Sleep, by the rule its own machine's row menu has (consumers.ts canSleep). */
export function peerCanSleep(a: AgentInfo): boolean {
    return (a.state === "idle" || a.state === "asking") && !a.runid && SLEEPABLE.has(a.harness);
}

/** Which marks a peer agent's menu offers, as its own machine's row menus do: a run's lead and its workers take no pin (their
 *  rows stand with the run), a worker no later mark. One already set can always be taken off. */
export function peerMarksOffered(a: AgentInfo): { pin: boolean; later: boolean } {
    return { pin: !!a.pinnedts || !(a.quiet && a.runid), later: !!a.laterts || !a.line };
}

/** Why a machine's agents could not be read, when that is anything but the machine being out of reach: null then, and the
 *  block says it is asleep or off. A read that failed here (tailscale not running) must not blame the other machine. */
export function peerReadProblem(err: string): string | null {
    const text = err.replace(/^(Error:\s*)+/, "").trim();
    return text === "" || /could not be reached|timed? ?out|deadline exceeded/i.test(text) ? null : text;
}

/** The words of a page whose read failed. A machine that sends its changes is read again as soon as it is heard from
 *  (pkg/peer sayAgain), so a call it did not answer says that; any other failure gives its reason as it came. */
export function peerReadFailure(machine: string, err: string, live: boolean): string {
    const text = err.replace(/^(Error:\s*)+/, "").trim();
    if (!live || !text.includes("could not be reached")) {
        return `Could not read it: ${text}`;
    }
    const waited = /\(no answer( in \S+?)\)/.exec(text)?.[1] ?? "";
    return `${machine} did not answer${waited}. Its connection may have dropped for a moment. This page reads again when it is back.`;
}

/** What a page may show around its messages. `failed`: the last read did not come back. `canReread`: Read again is
 *  offered, always by a machine that does not send its changes, and by one that does once a read failed.
 *  `knowsAnswer`: a read came back, so an empty page means the agent has not answered yet. */
export function peerReadView(o: { err: string; reading: boolean; live: boolean; offline: boolean }): {
    failed: boolean;
    canReread: boolean;
    knowsAnswer: boolean;
} {
    const failed = o.err !== "" && !o.reading;
    return { failed, canReread: !o.live || failed, knowsAnswer: !failed && !o.offline };
}

const PEER_BOX = "peer:";

/** What an agent's page keeps under: its pins, and its message box's draft and way in from outside (chatinsert.ts), beside
 *  the tab ids of this machine's agents. */
export function peerBoxId(machine: string, tab: string): string {
    return `${PEER_BOX}${machine}:${tab}`;
}

export function isPeerBoxId(id: string): boolean {
    return id.startsWith(PEER_BOX);
}

/** A peer agent's name in its row: the name the person gave it, else its task title, else its tab's name, else its id. */
export function peerAgentName(a: AgentInfo): string {
    return (a.label ?? "").trim() || (a.title ?? "").trim() || a.name.trim() || a.tabid.slice(0, 8);
}

/** A peer agent's meta line after its state word: its project, its run or worktree, and how long an asleep one has
 *  slept. A worktree is named by its folder, the last segment of the session's own directory when it is not the
 *  project's. */
export function peerAgentMeta(a: AgentInfo, now: number, projectShown = true): string {
    const parts = projectShown ? [a.project || "No folder"] : [];
    if (a.runid) {
        parts.push(`run ${a.runid.slice(0, 8)}`);
    } else if (a.cwd && a.projectpath && a.cwd !== a.projectpath) {
        const seg = a.cwd.split(/[\\/]/).filter(Boolean).pop();
        if (seg) {
            parts.push(`worktree ${seg}`);
        }
    }
    if (a.state === SLEEPING && a.sleptat) {
        parts.push(formatAgo(now - a.sleptat));
    }
    return parts.join(" · ");
}

/** A row's second line: what it asks permission for, else what a run's worker works on, else the worktree a session works in; "" for a plain agent, whose
 *  folder and glyph say the rest. */
export function peerRowNote(a: AgentInfo): string {
    if (a.perm) {
        return permissionRowLabel(a.perm).text;
    }
    if (a.line) {
        return a.line;
    }
    if (a.runid) {
        return `run ${a.runid.slice(0, 8)}`;
    }
    return peerAgentMeta({ ...a, sleptat: undefined }, 0, false);
}

/** The words a row and the page use for a state, as the local tree's rows say them. */
export function peerStateWord(state: string): string {
    return state === "asking" ? "asks" : state === SLEEPING ? "asleep" : state;
}

/** The key an answer read from an agent is kept under: an asleep agent's answer cannot change until it wakes, so it
 *  stands while the agent sleeps on from the same moment; an idle one's stands until another turn ends (a machine whose
 *  build does not say when leaves it standing while the agent is idle); any other's until its state changes. */
export function answerKey(a: Pick<AgentInfo, "tabid" | "state" | "sleptat" | "turnts">): string {
    const since = a.state === SLEEPING ? a.sleptat : a.state === "idle" ? a.turnts : undefined;
    return `${a.tabid}|${a.state}|${since ?? ""}`;
}

// how many messages the page reads at once: the last ones when it opens, then a page before them each time the person
// scrolls up to the oldest
// (20 is also the most a read returns: peekMaxCount in pkg/agentsessions)
export const PEER_PAGE = 20;

// how close to the top the person scrolls before the page reads the messages before the oldest one shown
export const PEER_OLDER_EDGE_PX = 160;

/** The page's conversation, oldest first. The machine clips a very long message (PageFullText in
 *  pkg/agentsessions; a build before it, every one past 1,500 characters); when the newest is an answer, the full last
 *  answer, read with it, stands in for its clipped copy. */
export function peerConversation(messages: readonly SessionPeekMessage[], answer: string): SessionPeekMessage[] {
    const out = [...messages];
    const last = out.length - 1;
    if (last >= 0 && out[last].role === "assistant" && answer.trim() !== "") {
        out[last] = { ...out[last], text: answer };
    }
    return out;
}

/** Whether a scroll at `scrollTop` reads the page before the oldest message shown: near the top, with something older
 *  left and no read on its way or failed (a failed one is tried again by its button, not by every scroll). */
export function peerWantsOlder(scrollTop: number, before: number, busy: boolean, failed: boolean): boolean {
    return scrollTop <= PEER_OLDER_EDGE_PX && before > 0 && !busy && !failed;
}

// after a send the page looks at the agent every PEER_WAIT_POLL_MS until it has answered (peerWaitStep), and gives up
// after PEER_WAIT_MAX_MS, after PEER_WAIT_MAX_FAILS reads in a row that fail, or when a send that should have started a
// turn has seen none in PEER_WAKE_CONFIRM_MS (orchestrate.WakeConfirmTimeout, as `wsh agents wait` does)
export const PEER_WAIT_POLL_MS = 3_000;
export const PEER_WAIT_MAX_MS = 10 * 60_000;
export const PEER_WAKE_CONFIRM_MS = 30_000;
export const PEER_WAIT_MAX_FAILS = 3;

/** How long the page of an agent its machine stopped listing stays. One that slept is being woken: its machine lists it
 *  again once its harness reports, several seconds after its terminal opened. Any other was closed there, or is starting
 *  a new session. */
export function peerGoneAfterMs(lastState: string): number {
    return lastState === SLEEPING ? 60_000 : 5_000;
}

/** Whether a read that failed while waiting for an answer says nothing yet: the send woke the agent, which its machine
 *  does not list until it is up. */
export function peerStillWaking(stateAtSend: string, waitedMs: number): boolean {
    return stateAtSend === SLEEPING && waitedMs < PEER_WAKE_CONFIRM_MS;
}

/** How a wait after a send ended: the agent answered it, it is asking the person something, it never started a turn,
 *  it was still at it when the wait gave up, its machine stopped answering, or the person stopped the turn. */
export type PeerWaitEnd = "answered" | "asking" | "no-start" | "timeout" | "unreachable" | "stopped";

/** One look at the agent while the page waits for its answer to a send (sentTs, midTurn: the send's answer), as
 *  `wsh agents wait` decides it: done once it is no longer working and its last answer is newer than the send, or
 *  once it asks; a send into a running turn has no start to see. `started` carries over between looks. */
export function peerWaitStep(
    r: { state: string; answerts: number },
    sent: { sentts: number; midturn: boolean },
    started: boolean,
    elapsedMs: number
): { end: PeerWaitEnd | null; started: boolean } {
    const now = started || sent.midturn || r.state !== "idle";
    if (r.state === "asking") {
        return { end: "asking", started: now };
    }
    if (r.state !== "working" && r.answerts > sent.sentts) {
        return { end: "answered", started: now };
    }
    if (!now && elapsedMs >= PEER_WAKE_CONFIRM_MS) {
        return { end: "no-start", started: now };
    }
    if (elapsedMs >= PEER_WAIT_MAX_MS) {
        return { end: "timeout", started: now };
    }
    return { end: null, started: now };
}

/** What the page says under a prompt it sent once the wait for its answer gave up; "" when the agent asks, which the page
 *  shows by itself. An answer takes the prompt's bubble away: the conversation read again holds both. */
export function sentEndNote(end: Exclude<PeerWaitEnd, "answered">, machine: string): string {
    switch (end) {
        case "asking":
            return "";
        case "no-start":
            return `Sent, but it did not start a turn in ${PEER_WAKE_CONFIRM_MS / 1000} s · look at its terminal on ${machine}`;
        case "timeout":
            return `Sent · still working after ${PEER_WAIT_MAX_MS / 60_000} min`;
        case "stopped":
            return "Stopped";
        case "unreachable":
            return `Sent · ${machine} stopped answering while the page waited · Read again later`;
    }
}

/** "read just now", "read 3m ago": when the block last read its machine. */
export function readAgoLine(readAt: number, now: number): string {
    return `read ${formatAgo(now - readAt)}`;
}

/** The project a peer agent counts under in the block's project picker: its project's name, or "No folder". */
export function peerProjectOf(a: Pick<AgentInfo, "project">): string {
    return a.project || "No folder";
}

export type PeerProject = { name: string; count: number; awake: number };

/** The projects the machine's agents are in, for the picker: the ones with agents awake first (most awake leading),
 *  then by how many agents each has, then by name. */
export function peerProjects(agents: readonly AgentInfo[]): PeerProject[] {
    const by = new Map<string, PeerProject>();
    for (const a of agents) {
        const name = peerProjectOf(a);
        const p = by.get(name) ?? { name, count: 0, awake: 0 };
        p.count++;
        if (a.state !== SLEEPING) {
            p.awake++;
        }
        by.set(name, p);
    }
    return [...by.values()].sort((x, y) => y.awake - x.awake || y.count - x.count || x.name.localeCompare(y.name));
}

/** The agents the block shows with `project` picked ("" for every project), and how many it leaves out. */
export function peerInProject(
    agents: readonly AgentInfo[],
    project: string
): { shown: AgentInfo[]; elsewhere: number } {
    if (project === "") {
        return { shown: [...agents], elsewhere: 0 };
    }
    const shown = agents.filter((a) => peerProjectOf(a) === project);
    return { shown, elsewhere: agents.length - shown.length };
}
