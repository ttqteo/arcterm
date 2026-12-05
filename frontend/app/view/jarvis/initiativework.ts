// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Working on an initiative from the Brief. Most sessions on an initiative used to open with a typed-out
// "check the <name> initiative, where are we"; Work on sends that prompt itself, and when an agent linked
// to the initiative is still open the Brief sends you back to it rather than starting a second session.
// Pure: no React, no Wave runtime imports.

import { formatAgeShort, type AgentVM } from "@/app/view/agents/agentsviewmodel";

const pad = (n: number) => String(n).padStart(2, "0");

// "09-29 16:17": the stamp `wsh effort show` prints on every note, so the prompt and the note agree
export function noteStamp(ts: number): string {
    const d = new Date(ts);
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// "Oct 9": a day for a person to read; noteStamp stays for prompts, which must match `wsh effort show`
export function shortDate(ts: number): string {
    return new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function workOnPrompt(title: string, effortOid: string, lastNote?: { ts: number }): string {
    const base = `check the initiative ${title} (effort:${effortOid}), where are we`;
    return lastNote != null ? `${base}. Pick up from the newest note (${noteStamp(lastNote.ts)}).` : base;
}

// An idea has no plan to pick up from, so its agent is asked for one: chunks only, and a stop for review,
// since a first chunk is what moves the idea to the cards.
export function planIdeaPrompt(title: string, effortOid: string): string {
    return `plan the idea ${title} (effort:${effortOid}): break it into chunks with \`wsh effort chunk add --proposed\`, then stop so I can review the plan before any work starts`;
}

// A chunk not yet done was written against the code of its day, and the code may have moved under it since
// (another chunk landed, a refactor): `wsh effort show` prints the commit each open chunk was written at and
// how many commits ago that was. The agent checks the chunk still holds before following it.
export const CHECK_PREMISE =
    "Before acting on it, check it still holds against the current code: `wsh effort show` prints the commit it was written at, so read what changed since (`git log --oneline <commit>..HEAD`). If the code has moved past it, say so and rewrite it (`wsh effort chunk rename`) instead of following it; once it is right for today's code, run `wsh effort chunk recheck`.";

// A chunk that came due (wsh effort chunk due) carries in its notes what to check and what the result decides;
// the agent does that and closes the loop on the chunk itself, so the reminder leaves Needs you.
export function dueChunkPrompt(title: string, effortOid: string, chunk: string): string {
    return `the chunk "${chunk}" of the initiative ${title} (effort:${effortOid}) has come due. Read its notes for what to check and what the result decides. ${CHECK_PREMISE} Then do it, add the result as a chunk note, then mark the chunk done, or move its date with \`wsh effort chunk due\``;
}

// Work on one chunk from the chunk panel: the agent does that chunk only and closes the loop on it
export function chunkPrompt(title: string, effortOid: string, chunk: string): string {
    return `work on the chunk "${chunk}" of the initiative ${title} (effort:${effortOid}): read its notes. ${CHECK_PREMISE} Then do it, add the result as a chunk note, then mark it done with \`wsh effort chunk status\``;
}

const STATE_RANK: Record<AgentVM["state"], number> = { asking: 0, working: 1, idle: 2 };

// A run's agents answer to their run, and a terminal is not an agent session: neither is "the session on
// this initiative". Among the rest, the one that needs you, then the busy one, then the most recently idle.
export function openAgentFor(effortOid: string, agents: ReadonlyArray<AgentVM>): AgentVM | undefined {
    return agents
        .filter((a) => a.effortId === effortOid && a.runId == null && a.kind !== "terminal")
        .sort((a, b) => STATE_RANK[a.state] - STATE_RANK[b.state] || (b.idleSince ?? 0) - (a.idleSince ?? 0))[0];
}

type Orderable = { oref: string; status: string; blockedChunks: string[]; updatedts: number };

// where the next hour goes: what is stuck, then what an agent is already on, then the freshest; paused last
export function orderInitiatives<T extends Orderable>(cards: T[], agents: AgentVM[]): T[] {
    const rank = (c: T) =>
        c.status === "paused"
            ? 3
            : c.blockedChunks.length > 0
              ? 0
              : openAgentFor(c.oref.replace(/^effort:/, ""), agents) != null
                ? 1
                : 2;
    return [...cards].sort((a, b) => rank(a) - rank(b) || b.updatedts - a.updatedts);
}

// The order the Brief holds while it stays open: orderInitiatives' order taken once, when the Brief mounts (`held`
// empty), then every initiative keeps its place however its rank or update time moves, so a note an agent writes never
// moves a row under the cursor. One that was not there comes first, in `next`'s order (what you just made, where you
// see it), and one that went away drops out. Leaving Jarvis and coming back re-sorts. Returns the rows and the order to
// hold for the next call.
export function holdOrder<T extends { oref: string }>(
    held: readonly string[],
    next: T[]
): { rows: T[]; held: string[] } {
    const byOref = new Map(next.map((c) => [c.oref, c]));
    const known = new Set(held);
    const fresh = next.filter((c) => !known.has(c.oref));
    const kept = held.flatMap((o) => {
        const c = byOref.get(o);
        return c != null ? [c] : [];
    });
    const rows = [...fresh, ...kept];
    return { rows, held: rows.map((c) => c.oref) };
}

export type InitiativeResume =
    | { kind: "go"; agentId: string; status: string }
    | { kind: "work"; status: string; when: string; note: string };

export function initiativeResume(
    effortOid: string,
    lastNote: { ts: number; text: string } | undefined,
    agents: AgentVM[],
    now: number
): InitiativeResume {
    const open = openAgentFor(effortOid, agents);
    if (open != null) {
        const how = open.state === "idle" ? `idle ${formatAgeShort(now - (open.idleSince ?? now))}` : open.state;
        return { kind: "go", agentId: open.id, status: `open · ${how}` };
    }
    if (lastNote == null) {
        return { kind: "work", status: "no notes yet", when: "", note: "" };
    }
    return { kind: "work", status: "last note", when: shortDate(lastNote.ts), note: lastNote.text };
}

// wshserver_effort.go stamps every new effort with this note, so it says nothing about where work was left
const CREATED_NOTE = "effort created";

// Whether the resume line has anything to say beyond "nobody has touched this": no agent open on it, and no
// note but the creation stamp. An idea's row drops such a line rather than repeating it on every idea.
export function resumeIsBlank(resume: InitiativeResume): boolean {
    return resume.kind === "work" && (resume.note === "" || resume.note === CREATED_NOTE);
}

// The Agent header's link back to the initiative. A session launched from it is already named after it, so
// the link then says only "initiative" rather than the title twice. No progress: the header reads the
// initiative once, and a count would go stale while the agent works on it.
export function initiativeLinkText(agentName: string, effort: { title: string } | undefined): string {
    return effort == null || effort.title === agentName ? "◇ initiative" : `◇ ${effort.title}`;
}

// Run autonomously starts a conductor for the initiative (spec "Starting"). What Arc refuses before it opens a tab
// (wshserver_conductor.go refuseConductorStart): a finished initiative, and one with no project, since the conductor
// works in the project's folder. The palette's row holds an EffortSummary, which names neither the conductor nor the
// live tabs, so it asks only this much and leaves a live conductor to EffortAutoCommand's own refusal.
export function canStartAutonomously(e: { status: string; project?: string }): boolean {
    return e.status !== "done" && e.status !== "archived" && !!e.project;
}

// The head also knows the conductor record and the roster, so it hides the button while a conductor is up: one that
// has not finished and whose tab is still open. A tab the person closed is their stop, and running again reopens it.
export function canRunAutonomously(
    e: { status: string; project?: string; conductor?: { tab: string; finished?: boolean } | null },
    liveAgents: ReadonlyArray<{ id: string }>
): boolean {
    const c = e.conductor;
    const live = c != null && !c.finished && c.tab !== "" && liveAgents.some((a) => a.id === c.tab);
    return canStartAutonomously(e) && !live;
}

// an initiative names its project; the project registry holds the folder an agent starts in
export function projectPathFor(project: string | undefined, registry: Record<string, { path?: string }>): string {
    return (project && registry[project]?.path) || "";
}
