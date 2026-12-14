// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The block of another machine's agents at the end of the Agent list (peerblockview.tsx), and the page one of them opens
// (peerpane.tsx). Pure: what the block lists and in what order, what its divider says, and when an answer read
// before can stand. Nothing here reads on a timer: the block reads its machine when it is opened and when the person
// presses refresh (peerblockstore.ts).

import { formatAgo } from "./agentsviewmodel";

// the asleep agents drawn before "Show N more": the ones that slept last are the likeliest to be opened again
export const ASLEEP_FIRST = 5;

const SLEEPING = "sleeping";

// awake ones lead by how much they want you: a question first, then work under way, then the ones resting
const AWAKE_ORDER: Record<string, number> = { asking: 0, working: 1, idle: 2 };

export type PeerBlockList = {
    awake: AgentInfo[];
    // the asleep agents drawn, newest asleep first
    asleep: AgentInfo[];
    // how many asleep agents "Show N more" holds back
    more: number;
};

/** What the open block lists: the awake agents (asking, working, idle; the machine's order within each), then the
 *  asleep ones that slept last, ASLEEP_FIRST of them unless `all`, with the count held back. */
export function peerBlockList(agents: readonly AgentInfo[], all: boolean): PeerBlockList {
    const awake = agents
        .map((a, i) => ({ a, i }))
        .filter(({ a }) => a.state !== SLEEPING)
        .sort((x, y) => (AWAKE_ORDER[x.a.state] ?? 3) - (AWAKE_ORDER[y.a.state] ?? 3) || x.i - y.i)
        .map(({ a }) => a);
    const sleeping = agents
        .map((a, i) => ({ a, i }))
        .filter(({ a }) => a.state === SLEEPING)
        .sort((x, y) => (y.a.sleptat ?? 0) - (x.a.sleptat ?? 0) || x.i - y.i)
        .map(({ a }) => a);
    const asleep = all ? sleeping : sleeping.slice(0, ASLEEP_FIRST);
    return { awake, asleep, more: sleeping.length - asleep.length };
}

/** What a folded divider says of its last read: "2 working · 2 idle · 16 asleep", a state only when some agent is
 *  in it, asking first. */
export function peerCountsLine(agents: readonly AgentInfo[]): string {
    const order = ["asking", "working", "idle", SLEEPING];
    const n = new Map<string, number>();
    for (const a of agents) {
        n.set(a.state, (n.get(a.state) ?? 0) + 1);
    }
    return order
        .filter((s) => (n.get(s) ?? 0) > 0)
        .map((s) => `${n.get(s)} ${s === SLEEPING ? "asleep" : s}`)
        .join(" · ");
}

/** A machine's name on its divider: a Windows machine's default name (DESKTOP-XXXX, LAPTOP-XXXX) without the word
 *  every such machine shares; the full name stays in its title. */
export function machineShort(machine: string): string {
    const rest = machine.replace(/^(desktop|laptop)-/i, "");
    return rest === "" ? machine : rest;
}

/** A peer agent's name in its row: its task title, else its tab's name, else its id. */
export function peerAgentName(a: AgentInfo): string {
    return (a.title ?? "").trim() || a.name.trim() || a.tabid.slice(0, 8);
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

/** The words a row and the page use for a state, as the local tree's rows say them. */
export function peerStateWord(state: string): string {
    return state === "asking" ? "asks" : state === SLEEPING ? "asleep" : state;
}

/** The key an answer read from an agent is kept under: an asleep agent's answer cannot change until it wakes, so it
 *  stands while the agent sleeps on from the same moment; an awake one's stands until its state changes. */
export function answerKey(a: Pick<AgentInfo, "tabid" | "state" | "sleptat">): string {
    return `${a.tabid}|${a.state}|${a.state === SLEEPING ? (a.sleptat ?? 0) : ""}`;
}

// how many messages the page reads at once: the last ones when it opens, then a page before them each time the person
// scrolls up to the oldest
export const PEER_PAGE = 5;

// how close to the top the person scrolls before the page reads the messages before the oldest one shown
export const PEER_OLDER_EDGE_PX = 160;

/** The page's conversation, oldest first. The machine clips each message it sends; when the newest is an answer, the
 *  full last answer, read with it, stands in for its clipped copy. */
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

/** What the page says under a prompt it sent: the agent was mid-turn and reads it once that turn ends, or it was
 *  free and its answer shows here when read again. */
export function sentNote(midTurn: boolean): string {
    return midTurn
        ? "Sent · it was working, so it reads this when its turn ends"
        : "Sent · read again for its answer once it has replied";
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
