// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The chat box's `@` picker lists the live agents, the project's runs and its councils, the past conversations, the
// initiatives and the project's boards beside its files: a pick puts `agent:<id>`, `run:<id>`, `council:<id>`,
// `session:<id>`, `effort:<id>` or `board:<id>` in the text, a reference for the agent to read with `wsh read`, or for a
// board to draw on with `wsh board draw --board board:<id>` (the arc mod's prompt hook tells it so,
// claude/arc-mod/hooks/refs-core.ts), never an `@` mention, which a prompt starting with `@<tab id>` would send to that
// agent instead. Pure: the rows, the matching and the insert; filemention.tsx draws them.

import { normPath } from "./agentsidebarmodel";
import { formatAgo, type AgentVM } from "./agentsviewmodel";
import type { AgentTreeRow } from "./agenttreemodel";

export type RefKind = "agent" | "run" | "council" | "session" | "effort" | "board";

export interface RefItem {
    kind: RefKind;
    id: string;
    // the row's text: an agent's task title or name, a run's goal, a council's feature, a conversation's task, an
    // initiative's title
    label: string;
    // the line beside it: project, harness and state; status; state; project, runtime and age; chunks and status
    detail: string;
    // newest first within a kind
    ts: number;
    // more text the query finds the row by, not shown: a run's whole goal
    search?: string;
    // another id a bare query finds the row by: a lead's run row by the lead tab's id, which its row's Copy id gives
    alias?: string;
}

// the characters of an id a reference keeps: what `wsh agents list` and `wsh runs list` print, and what wsh read takes
export const REF_ID_LEN = 8;
// the rows the picker shows at most, so the files under them stay in reach
export const REF_MAX_ROWS = 6;
// the runs, councils, conversations and initiatives a project lists at most before a query narrows them
const PER_KIND = 20;

const KIND_WORDS: Record<RefKind, readonly string[]> = {
    agent: ["agent", "agents", "chat", "tab"],
    run: ["run", "runs"],
    council: ["council", "councils", "hội đồng"],
    session: ["session", "sessions", "conversation", "conversations", "hội thoại"],
    effort: ["effort", "efforts", "initiative", "initiatives"],
    board: ["board", "boards", "drawing", "bảng"],
};

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const oneLine = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/**
 * The rows the Agent tree shows at its top level, as the picker lists them, under the name the row shows: a plain
 * agent's row is `agent:` (a quick run's agent too, and one nested under the agent that started it or that it waits on);
 * an orchestrator's lead row, or its run's row before a lead, is `run:` under the run's title. A run's workers, its stage
 * sessions and a brainstorm's checks are read through the row that holds them, and a pair's judges have no row. The
 * chat's own row and plain terminals are left out; the agents of the chat's own project come first, each group in tree
 * order, and a run row carries its goal (`goals`, by run id) for the query to find it by.
 */
export function treeRefs(
    tree: readonly AgentTreeRow[],
    selfId: string,
    goals: ReadonlyMap<string, string> = new Map()
): RefItem[] {
    const self = tree.find(
        (r): r is Extract<AgentTreeRow, { kind: "parent" }> => r.kind === "parent" && r.agent.id === selfId
    );
    const project = self?.agent.project ?? "";
    const agents: AgentVM[] = [];
    const runs: RefItem[] = [];
    for (const r of tree) {
        if (r.kind === "parent") {
            const a = r.agent;
            if (a.id !== selfId && (a.kind == null || a.kind === "agent" || a.kind === "background")) {
                agents.push(a);
            }
        } else if (r.kind === "lead" || r.kind === "run") {
            runs.push({
                kind: "run",
                id: r.run.runId,
                label: clip(oneLine(r.run.title) || r.run.runId, 80),
                detail: [r.run.status, r.run.mode].filter(Boolean).join(" · "),
                ts: r.run.createdTs ?? 0,
                search: goals.get(r.run.runId),
                alias: r.kind === "lead" ? r.agent.id : undefined,
            });
        }
    }
    const ordered =
        project === ""
            ? agents
            : [...agents.filter((a) => a.project === project), ...agents.filter((a) => a.project !== project)];
    return [
        ...ordered.map((a, i) => ({
            kind: "agent" as const,
            id: a.id,
            // the row's own name (a rename, else the conversation's title), as the tree draws it
            label: clip(oneLine(a.name) || oneLine(a.task) || a.id, 80),
            detail: [a.project, a.agent, a.state].filter(Boolean).join(" · "),
            ts: -i,
        })),
        ...runs,
    ];
}

/** The runs a tree row of treeRefs already stands for: a lead's or run row's run, and a quick run whose agent has a plain
 *  row (its `agent:` reads the conversation still going; `run:` holds only the goal until the report lands). */
export function runsInTree(tree: readonly AgentTreeRow[]): Set<string> {
    const ids = new Set<string>();
    for (const r of tree) {
        if (r.kind === "lead" || r.kind === "run") {
            ids.add(r.run.runId);
        } else if (r.kind === "parent" && r.agent.runId != null) {
            ids.add(r.agent.runId);
        }
    }
    return ids;
}

/** A project's runs a chat can refer to that the tree has no row for (`shown`, runsInTree): the top-level ones, newest
 *  first, under their goal's first line, the whole goal searched. A task's run, a stage session's (plan reviewer,
 *  verifier, land resolver, builder check, judge) and a reviewer's are read through the run that started them; the rule
 *  is the backend's top-level run (pkg/runqueue/rules.go). */
export function runRefs(runs: readonly Run[] | null | undefined, shown: ReadonlySet<string> = new Set()): RefItem[] {
    return (runs ?? [])
        .filter((r) => !r.parentleadoref && !r.taskid && !r.stagerole && !r.review && !shown.has(r.oid))
        .map((r) => ({
            kind: "run" as const,
            id: r.oid,
            label: clip(oneLine((r.goal ?? "").trim().split(/\r?\n/, 1)[0]) || r.oid, 80),
            detail: [r.status, r.mode].filter(Boolean).join(" · "),
            ts: r.createdts ?? 0,
            search: r.goal,
        }))
        .sort((a, b) => b.ts - a.ts)
        .slice(0, PER_KIND);
}

/** A project's councils a chat can refer to, newest save first, as the list holds them. */
export function councilRefs(councils: readonly Council[] | null | undefined): RefItem[] {
    return (councils ?? []).slice(0, PER_KIND).map((c, i) => ({
        kind: "council" as const,
        id: c.id,
        label: clip(oneLine(c.feature) || c.id, 80),
        detail: c.state ?? "",
        // the list is newest first already; its order is kept
        ts: -i,
    }));
}

/** The past conversations a chat can refer to, from the archive's loaded pages: the ones the command palette lists
 *  (resumable, outside an engine run or its lead; a run's workers, reviewers and stages would fill the 20), the newest
 *  20, those at the chat project's path first (`projectPath`, the registered path; the scan names a session's project for the last segment of
 *  its cwd, which a registered name need not equal), each group newest first. Ordered before the cut, so the project's one
 *  old conversation is not pushed out by 20 newer ones elsewhere. A conversation a live agent holds (`live`, its
 *  liveSessionKeys) is left out: that agent's own row stands for it. */
export function sessionRefs(
    sessions: readonly SessionActivity[] | null | undefined,
    projectPath: string,
    now: number,
    live: ReadonlySet<string> = new Set()
): RefItem[] {
    const here = projectPath === "" ? "" : normPath(projectPath);
    // paletteSessions' rule; sessionsarchivestore.ts is not pure, so it is repeated here
    const picked = (sessions ?? []).filter(
        (s) =>
            s.resumecommand &&
            (!s.role || s.role === "lead") &&
            !live.has(s.id.toLowerCase()) &&
            !(s.transcriptpath && live.has(normPath(s.transcriptpath)))
    );
    const newestFirst = [...picked].sort((a, b) => b.lastactivets - a.lastactivets);
    const ordered =
        here === ""
            ? newestFirst
            : [
                  ...newestFirst.filter((s) => normPath(s.projectpath ?? "") === here),
                  ...newestFirst.filter((s) => normPath(s.projectpath ?? "") !== here),
              ];
    return ordered.slice(0, PER_KIND).map((s, i) => ({
        kind: "session" as const,
        id: s.id,
        label: clip(oneLine((s.task ?? "").trim().split(/\r?\n/, 1)[0]) || s.projectname, 80),
        detail: [s.projectname, s.runtime, formatAgo(now - s.lastactivets)].filter(Boolean).join(" · "),
        // the project's group leads, then the rest; refMatches' ts sort keeps that order
        ts: -i,
    }));
}

/** The keys sessionRefs knows a live agent's conversation by: its session id and its transcript's path. */
export function liveSessionKeys(agents: readonly Pick<AgentVM, "sessionId" | "transcriptPath">[]): Set<string> {
    const keys = new Set<string>();
    for (const a of agents) {
        if (a.sessionId) {
            keys.add(a.sessionId.toLowerCase());
        }
        if (a.transcriptPath) {
            keys.add(normPath(a.transcriptPath));
        }
    }
    return keys;
}

/** The initiatives a chat can refer to: those not archived, the ones of the chat's project first (`projectName`, the
 *  registered name an initiative's `project` holds), each group by last update, newest first. */
export function effortRefs(efforts: readonly EffortSummary[] | null | undefined, projectName: string): RefItem[] {
    const open = (efforts ?? []).filter((e) => e.status !== "archived").sort((a, b) => b.updatedts - a.updatedts);
    const ordered =
        projectName === ""
            ? open
            : [...open.filter((e) => e.project === projectName), ...open.filter((e) => e.project !== projectName)];
    return ordered.slice(0, PER_KIND).map((e, i) => ({
        kind: "effort" as const,
        id: e.oref.replace(/^effort:/, ""),
        label: clip(oneLine(e.title) || e.oref, 80),
        detail: `${e.done}/${e.total} chunks · ${e.status}`,
        ts: -i,
    }));
}

/** The boards of the chat's project (`projectName`, the registered name a board's `project` holds) a chat can draw on:
 *  the one open beside this Chat first (`openBoardId`), then the rest by last activity, newest first. A chat outside a
 *  project lists none: a board belongs to one. */
export function boardRefs(
    boards: readonly BoardInfo[] | null | undefined,
    projectName: string,
    openBoardId?: string
): RefItem[] {
    if (projectName === "") {
        return [];
    }
    const mine = (boards ?? []).filter((b) => b.project === projectName && !b.loaderror);
    const ordered = [...mine].sort(
        (a, b) => Number(b.id === openBoardId) - Number(a.id === openBoardId) || b.activets - a.activets
    );
    return ordered.slice(0, PER_KIND).map((b, i) => ({
        kind: "board" as const,
        id: b.id,
        label: clip(oneLine(b.name) || b.id, 80),
        detail: [b.id === openBoardId ? "open" : "", b.shapes != null ? `${b.shapes} shapes` : "", b.agenttitle ?? ""]
            .filter(Boolean)
            .join(" · "),
        ts: -i,
    }));
}

// The text as the picker compares it: lowercase, with no diacritics (đ read as d) and, with `dropSpaces`, no whitespace,
// and where each kept character sits in the text. Vietnamese is typed with its tone on either vowel ("báo", "baó"), so a
// query only matches what it spells when both lose their marks.
function fold(text: string, dropSpaces = false): { text: string; at: number[] } {
    let out = "";
    const at: number[] = [];
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (dropSpaces && /\s/.test(c)) {
            continue;
        }
        const base = c.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
        for (const b of base) {
            out += b;
            at.push(i);
        }
    }
    return { text: out, at };
}

/** Whether `hay` holds `q` once both are folded and their whitespace taken out: `buildl` is in "Build Library". */
function holdsCompact(hay: string, q: string): boolean {
    const needle = fold(q, true).text;
    return needle !== "" && fold(hay, true).text.includes(needle);
}

/** Whether `hay` holds every word of `q`, both folded: `baó` is in "Nút báo lỗi". */
function holdsWords(hay: string, q: string): boolean {
    const folded = fold(hay).text;
    return q
        .split(/\s+/)
        .filter((w) => w !== "")
        .every((w) => folded.includes(fold(w).text));
}

/**
 * Which characters of a row's label the query matched, for the picker to draw in the accent: each word of the query
 * where it first sits in the label, or, when a word is not there, the whole query read without its spaces (`buildl`
 * marks "Build L" in "Build Library"), both with the diacritics aside (`baó` marks "báo"). A kind word or an id the
 * row matched by marks nothing.
 */
export function refHitMask(query: string, label: string): boolean[] {
    const mask = new Array<boolean>(label.length).fill(false);
    const q = query.trim().toLowerCase();
    if (q === "" || queryKind(q) != null || ADDRESS_QUERY.test(q)) {
        return mask;
    }
    const flat = fold(label);
    const words = q
        .split(/\s+/)
        .map((w) => fold(w).text)
        .filter((w) => w !== "");
    if (words.length > 0 && words.every((w) => flat.text.includes(w))) {
        for (const w of words) {
            const at = flat.text.indexOf(w);
            mask.fill(true, flat.at[at], flat.at[at + w.length - 1] + 1);
        }
        return mask;
    }
    const tight = fold(label, true);
    const needle = fold(q, true).text;
    const at = tight.text.indexOf(needle);
    if (needle !== "" && at >= 0) {
        for (let i = at; i < at + needle.length; i++) {
            mask[tight.at[i]] = true;
        }
    }
    return mask;
}

const kindOrder: Record<RefKind, number> = { agent: 0, run: 1, council: 2, session: 3, effort: 4, board: 5 };

// one letter names a kind outright: `@a` the agents, `@c` the councils… (a one-letter search would match nearly every row)
const KIND_LETTERS: Record<string, RefKind> = {
    a: "agent",
    r: "run",
    c: "council",
    s: "session",
    e: "effort",
    b: "board",
};

/** The kind a query asks for by name: "@run", "@coun", "@agent", or one letter of KIND_LETTERS ("@a"), else null. */
export function queryKind(query: string): RefKind | null {
    const q = query.trim().toLowerCase();
    if (q.length < 2) {
        return KIND_LETTERS[q] ?? null;
    }
    for (const kind of Object.keys(KIND_WORDS) as RefKind[]) {
        if (KIND_WORDS[kind].some((w) => w.startsWith(q))) {
            return kind;
        }
    }
    return null;
}

// a query written as a reference: `agent:b9b1`, `tab:b9b1`, `run:`, `council:0c28`, `session:9f31`, `effort:e9b2`,
// `board:3f2a` (an id pasted after the `@`)
const ADDRESS_QUERY = /^(agent|tab|run|council|session|effort|board):([0-9a-f-]*)$/;

/**
 * The rows the `@` query lists, at most REF_MAX_ROWS: with no query none (a bare `@` lists files, as it always has); a
 * query that names a kind lists that kind's items; a query written as `kind:<id>` lists that kind's items whose id
 * starts with it; any other lists the items whose id or alias (a lead's tab id) starts with it, whose label or detail
 * holds every word of it, or whose label holds it once the spaces of both are taken out (`buildl` finds "Build Library"), diacritics aside in
 * both (`baó` finds "báo", the tone typed on the other vowel).
 * A query that holds a `/` or a `.` is a path, and lists none. Agents first, then runs, councils, conversations,
 * initiatives and boards, each newest first.
 */
export function refMatches(query: string, items: readonly RefItem[]): RefItem[] {
    const q = query.trim().toLowerCase();
    if (q === "" || /[/.\\]/.test(q)) {
        return [];
    }
    const address = ADDRESS_QUERY.exec(q);
    if (address != null) {
        const kind: RefKind = address[1] === "tab" ? "agent" : (address[1] as RefKind);
        const id = address[2];
        return items
            .filter((it) => it.kind === kind && it.id.toLowerCase().startsWith(id))
            .sort((a, b) => b.ts - a.ts)
            .slice(0, REF_MAX_ROWS);
    }
    const kind = queryKind(q);
    const hit = (it: RefItem) => {
        if (kind != null) {
            return it.kind === kind;
        }
        if (it.id.toLowerCase().startsWith(q) || (it.alias?.toLowerCase().startsWith(q) ?? false)) {
            return true;
        }
        return holdsWords(`${it.label} ${it.detail} ${it.search ?? ""}`, q) || holdsCompact(it.label, q);
    };
    return items
        .filter(hit)
        .sort((a, b) => kindOrder[a.kind] - kindOrder[b.kind] || b.ts - a.ts)
        .slice(0, REF_MAX_ROWS);
}

/** What a pick writes: `kind:` and the id's first REF_ID_LEN characters. */
export function refToken(item: Pick<RefItem, "kind" | "id">): string {
    return `${item.kind}:${item.id.slice(0, REF_ID_LEN)}`;
}

/** The text with the `@query` from `start` to `caret` replaced by the item's reference and one space, and the caret
 *  after that space (a space already after the caret is not doubled). */
export function insertRef(
    text: string,
    start: number,
    caret: number,
    item: Pick<RefItem, "kind" | "id">
): { text: string; caret: number } {
    const token = refToken(item);
    const rest = text.slice(caret);
    const next = text.slice(0, start) + token + (rest.startsWith(" ") ? "" : " ") + rest;
    return { text: next, caret: start + token.length + 1 };
}
