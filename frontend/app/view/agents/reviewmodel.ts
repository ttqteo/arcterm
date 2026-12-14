// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Review the sidebar, as pure functions: which agents the page reviews, what the rules decide, which group each row sits
// in, its pick, and the header, footer and warning copy (docs/superpowers/specs/2026-12-14-sidebar-review-design.md,
// decisions D4–D8, D11, D14, D15, D17). The store (reviewstore.ts) holds the inputs and the page (reviewpage.tsx) draws
// the view; neither decides anything.

import { filterAgents, formatAgeShort, projectOf, type AgentVM } from "./agentsviewmodel";
import { dismissKey } from "./cockpitsurfacemodel";
import { isFinalStageId } from "./finalstage";
import { isEndedWorkerId } from "./runlineage";

export type ReviewPick = "close" | "keep";
export type ReviewGlyph = "idle" | "working" | "asking";

export interface ReviewRow {
    id: string;
    title: string;
    meta: string; // project · state · age
    glyph: ReviewGlyph;
    summary: string;
    summaryFaint: boolean; // the skipped, empty and bare kept-earlier lines
    suggestion: ReviewPick; // what the row's group says: the rule, else haiku's, else keep
    pick: ReviewPick; // the person's flip, else the suggestion
    error?: string; // why closing it failed
}

export type ReviewGroupKey = "close" | "keep" | "reading" | "kept";
// the order the page lists the groups in, and the person reads the rows in
const GROUP_ORDER: readonly ReviewGroupKey[] = ["close", "keep", "reading", "kept"];

export interface ReviewView {
    groups: Record<ReviewGroupKey, ReviewRow[]>;
    header: string;
    footer: { count: number; text: string; button: string };
    warnings: string[];
    closeIds: string[];
    keepPaths: string[];
}

const READING = "Reading…";
const FAILED = "Could not read this agent.";
const SKIPPED = "No summary: only Claude agents are read for now.";
const EMPTY = "No conversation yet.";
const KEPT = "Kept earlier.";

/** Pure: the agents the page reviews, from the sidebar's roster (D6): plain terminals and detached claude jobs have no
 *  tab to close, engine sessions are closed by the engine, ended workers and final stages are rows with no tab, a launch
 *  still pending has no session yet, and a dismissed agent is one the person already put away. Then the project filter,
 *  so Close N never reaches an agent the sidebar is hiding. Asleep agents stay. */
export function reviewRoster(
    agents: AgentVM[],
    o: { projectFilter: string; dismissed: ReadonlySet<string>; pendingIds: ReadonlySet<string> }
): AgentVM[] {
    const open = agents.filter(
        (a) =>
            a.kind !== "terminal" &&
            a.kind !== "background" &&
            a.runId == null &&
            !isEndedWorkerId(a.id) &&
            !isFinalStageId(a.id) &&
            !o.pendingIds.has(a.id) &&
            !o.dismissed.has(dismissKey(a))
    );
    return filterAgents(open, o.projectFilter, false);
}

/** Pure: what the rules are sure of (D8). Asking or working → Keep; idle, awake and done (doneSuggestion, which the
 *  caller computes from the inputs the sidebar row reads) → Close. An asleep agent has no rule, unless it sleeps while
 *  asking: the tree never offers ✓ Close on an asleep agent. */
export function ruleSuggestion(agent: AgentVM, done: boolean): ReviewPick | null {
    if (agent.state === "asking" || agent.state === "working" || agent.sleeping?.asking) {
        return "keep";
    }
    if (agent.sleeping != null) {
        return null;
    }
    return agent.state === "idle" && done ? "close" : null;
}

/** Pure: the harness, as chatCapable reads it (D7). Only "claude" is read. */
export function reviewHarness(agent: Pick<AgentVM, "agent">): string {
    return (agent.agent || "claude").toLowerCase();
}

// how long the agent has been in its state: the stamp that state began at, else the duration the roster read once
function stateAgeMs(agent: AgentVM, now: number): number | undefined {
    if (agent.sleeping != null) {
        return Math.max(0, now - agent.sleeping.since);
    }
    if (agent.state === "idle") {
        return agent.idleSince != null ? Math.max(0, now - agent.idleSince) : undefined;
    }
    if (agent.stateSince != null) {
        return Math.max(0, now - agent.stateSince);
    }
    return agent.state === "asking" ? agent.blockedMs : agent.activeMs;
}

function stateWord(agent: AgentVM): string {
    return agent.sleeping != null ? "asleep" : agent.state;
}

function rowTitle(agent: AgentVM): string {
    return agent.name || agent.task || agent.id;
}

function rowGlyph(agent: AgentVM): ReviewGlyph {
    if (agent.state === "asking" || agent.sleeping?.asking) {
        return "asking";
    }
    return agent.state === "working" ? "working" : "idle";
}

/** Pure: the facts of one agent that wavesrv cannot know (the wire's SidebarReviewAgent): state (asleep when sleeping)
 *  and the age since that state began, in whole milliseconds. */
export function reviewFacts(agent: AgentVM, unread: number, now: number): SidebarReviewAgent {
    const title = [agent.name, agent.task].filter(Boolean).join(": ") || agent.id;
    const project = projectOf(agent);
    const facts: SidebarReviewAgent = {
        id: agent.id,
        transcriptpath: agent.transcriptPath ?? "",
        harness: reviewHarness(agent),
        title,
        state: stateWord(agent),
        agems: Math.max(0, Math.round(stateAgeMs(agent, now) ?? 0)),
    };
    if (project) {
        facts.project = project;
    }
    if (agent.committed === true) {
        facts.committed = true;
    }
    if (unread > 0) {
        facts.unread = unread;
    }
    return facts;
}

export interface ReviewInput {
    agents: AgentVM[]; // the review's rows, in the order the page lists them
    reads: Record<string, SidebarReviewResult>; // wavesrv's answers so far, by agent id
    rules: Record<string, ReviewPick | null>; // ruleSuggestion per agent id
    flips: Record<string, ReviewPick>; // the picks the person changed
    closeErrors: Record<string, string>; // why a close failed, by agent id
    now: number;
}

type Placed = { group: ReviewGroupKey; row: ReviewRow; agent: AgentVM; status: string | undefined };

function summaryOf(status: string | undefined, read: SidebarReviewResult | undefined, claude: boolean) {
    if (status === "kept") {
        return read?.summary ? { text: read.summary, faint: false } : { text: KEPT, faint: true };
    }
    if (status === "read") {
        return { text: read?.summary ?? "", faint: false };
    }
    if (status === "failed") {
        return { text: FAILED, faint: false };
    }
    if (status === "empty") {
        return { text: EMPTY, faint: true };
    }
    if (status === "skipped" || !claude) {
        // nobody waits on a read for a harness that is never read
        return { text: SKIPPED, faint: true };
    }
    return { text: READING, faint: false };
}

function place(agent: AgentVM, input: ReviewInput): Placed {
    const read: SidebarReviewResult | undefined = input.reads[agent.id];
    const rule = input.rules[agent.id] ?? null;
    const claude = reviewHarness(agent) === "claude";
    const status = read?.status ?? (claude ? undefined : "skipped");
    const { text, faint } = summaryOf(status, read, claude);

    let suggestion: ReviewPick;
    let group: ReviewGroupKey;
    if (status === "kept") {
        suggestion = "keep";
        group = "kept";
    } else {
        const haiku = status === "read" && read?.suggest === "close" ? "close" : "keep";
        suggestion = rule ?? haiku;
        group = status == null && rule == null ? "reading" : suggestion;
    }
    const error: string | undefined = input.closeErrors[agent.id];
    const ageMs = stateAgeMs(agent, input.now);
    const row: ReviewRow = {
        id: agent.id,
        title: rowTitle(agent),
        meta: [projectOf(agent), stateWord(agent), ageMs != null ? formatAgeShort(ageMs) : ""]
            .filter(Boolean)
            .join(" · "),
        glyph: rowGlyph(agent),
        summary: text,
        summaryFaint: faint,
        suggestion,
        pick: input.flips[agent.id] ?? suggestion,
    };
    if (error != null) {
        row.error = error;
    }
    return { group, row, agent, status };
}

function warningFor(p: Placed): string | null {
    const a = p.agent;
    if (a.state === "asking" || a.sleeping?.asking) {
        return `${p.row.title} is asking you; its question will be dropped.`;
    }
    if (a.state === "working") {
        return `${p.row.title} is still working and will be stopped.`;
    }
    return null;
}

function footerOf(count: number): ReviewView["footer"] {
    if (count === 0) {
        return { count, text: "Nothing will be archived.", button: "Archive nothing" };
    }
    if (count === 1) {
        return {
            count,
            text: "1 agent will be archived. Its conversation stays in History.",
            button: "Archive 1 agent",
        };
    }
    return {
        count,
        text: `${count} agents will be archived. Their conversations stay in History.`,
        button: `Archive ${count} agents`,
    };
}

// the answers D17 lets a Keep row's mark follow: a row somebody has read, or never will
const MARKED_STATUSES: ReadonlySet<string> = new Set(["read", "kept", "skipped"]);

/** Pure: the whole page — the four groups, the header line, the footer, the warnings for busy picks, the ids Close N
 *  closes and the transcripts it marks as kept (D4, D11, D15, D17). Rows sit in the group of their suggestion, never of
 *  their pick, so a switch never moves the row under the pointer. */
export function buildReview(input: ReviewInput): ReviewView {
    const groups: ReviewView["groups"] = { close: [], keep: [], reading: [], kept: [] };
    const placed: Placed[] = input.agents.map((a) => place(a, input));
    for (const p of placed) {
        groups[p.group].push(p.row);
    }
    // the order the person reads the rows in: group by group
    const ordered = GROUP_ORDER.flatMap((g) => placed.filter((p) => p.group === g));

    const closing = ordered.filter((p) => p.row.pick === "close");

    // k counts the rows kept earlier only; to read counts the Claude rows with a transcript that are not kept earlier
    // (a codex row and a row with no conversation yet need no read)
    const toRead = placed.filter(
        (p) =>
            reviewHarness(p.agent) === "claude" &&
            Boolean(p.agent.transcriptPath) &&
            p.status !== "kept" &&
            p.status !== "empty" &&
            p.status !== "skipped"
    );
    const readCount = toRead.filter((p) => p.status === "read").length;
    const keptCount = placed.filter((p) => p.status === "kept").length;
    const header = `${readCount} of ${toRead.length} read${keptCount > 0 ? ` · ${keptCount} skipped, kept earlier` : ""}`;

    const keepPaths: string[] = [];
    for (const p of ordered) {
        const path = p.agent.transcriptPath;
        if (p.row.pick !== "keep" || !path || keepPaths.includes(path)) {
            continue;
        }
        const flippedToKeep = input.flips[p.row.id] === "keep";
        if (flippedToKeep || (p.status != null && MARKED_STATUSES.has(p.status))) {
            keepPaths.push(path);
        }
    }

    return {
        groups,
        header,
        footer: footerOf(closing.length),
        warnings: closing.map(warningFor).filter((w): w is string => w != null),
        closeIds: closing.map((p) => p.row.id),
        keepPaths,
    };
}

/** One line of the page's list: a group's head, or a row. */
export type ReviewItem =
    | { kind: "head"; group: ReviewGroupKey; count: number }
    | { kind: "row"; group: ReviewGroupKey; row: ReviewRow };

/** Pure: the page's list, top to bottom. Each group that holds rows is its head, then its rows; Kept earlier's rows only
 *  while it is open, its head showing the count either way. The page draws this as one keyed list, so a row whose group
 *  changes is the same item moving to its new place, never a copy left behind in the old group. */
export function reviewItems(groups: ReviewView["groups"], keptOpen: boolean): ReviewItem[] {
    return GROUP_ORDER.flatMap((group): ReviewItem[] => {
        const rows = groups[group];
        if (rows.length === 0) {
            return [];
        }
        const shown = group === "kept" && !keptOpen ? [] : rows;
        return [
            { kind: "head", group, count: rows.length },
            ...shown.map((row) => ({ kind: "row" as const, group, row })),
        ];
    });
}

/** Pure: what Close N did (D14): the ids closed, the ones that failed with their message, and whether the page leaves,
 *  which it does only when no close failed. */
export function closeOutcome(
    closeIds: string[],
    errors: ReadonlyMap<string, string>
): { closed: string[]; failed: Record<string, string>; leave: boolean } {
    const closed: string[] = [];
    const failed: Record<string, string> = {};
    for (const id of closeIds) {
        const err = errors.get(id);
        if (err != null) {
            failed[id] = err;
        } else {
            closed.push(id);
        }
    }
    return { closed, failed, leave: Object.keys(failed).length === 0 };
}
