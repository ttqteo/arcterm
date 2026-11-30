// frontend/app/view/agents/sessionsarchivestore.ts
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Sessions archive store, read by Conversation History, the Agent sidebar's ended sessions and the session pane: the
// loaded SessionActivity[] from GetSessionsActivity (one Go parser feeds summary + per-session lifecycle events), a
// pure live-roster overlay, and pure grouping/filter/feed helpers. Replaces the retired Activity FE extraction stack
// (activitystore/activityevents/discovery).

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, type PrimitiveAtom } from "jotai";
import type { AgentVM } from "./agentsviewmodel";

// one page of the newest-first scan; the older ones come a page at a time through loadMoreSessionsArchive
const PAGE = 100;

// null = not loaded yet; [] = loaded-empty.
export const sessionsArchiveAtom = atom<SessionActivity[] | null>(null) as PrimitiveAtom<SessionActivity[] | null>;
// true = the last scan failed (so an empty list reads as an error, not "no sessions"). Mirrors usagestore.
export const sessionsErrorAtom = atom<boolean>(false) as PrimitiveAtom<boolean>;
// where the next older page starts; "" = every session on disk is loaded
export const sessionsCursorAtom = atom<string>("") as PrimitiveAtom<string>;
// true while an older page is being fetched, for the list's "Loading older sessions…" row
export const sessionsLoadingMoreAtom = atom<boolean>(false) as PrimitiveAtom<boolean>;

const sessionId = (s: Pick<SessionActivity, "runtime" | "id">) => `${s.runtime}:${s.id}`;

/** Pure: a refreshed first page over the sessions already loaded. The fresh page leads; behind it come the kept
 *  sessions older than its oldest that it does not list, so the older pages a refresh never re-reads survive it, a
 *  session that moved up is listed once, and one that is gone from the fresh page's range drops out. The cursor is the
 *  kept one while such older sessions remain, else the fresh page's own. Identity is runtime + id. */
export function mergeFreshPage(
    fresh: SessionActivity[],
    freshCursor: string,
    kept: SessionActivity[],
    keptCursor: string
): { sessions: SessionActivity[]; cursor: string } {
    if (fresh.length === 0) {
        return { sessions: fresh, cursor: freshCursor };
    }
    const oldest = Math.min(...fresh.map((s) => s.lastactivets));
    const listed = new Set(fresh.map(sessionId));
    const older = kept.filter((s) => !listed.has(sessionId(s)) && s.lastactivets <= oldest);
    if (older.length === 0) {
        return { sessions: fresh, cursor: freshCursor };
    }
    return { sessions: [...fresh, ...older], cursor: keptCursor };
}

/** Pure: an older page behind the sessions loaded, less the ones already listed (identity is runtime + id). */
export function appendPage(have: SessionActivity[], page: SessionActivity[]): SessionActivity[] {
    const listed = new Set(have.map(sessionId));
    return [...have, ...page.filter((s) => !listed.has(sessionId(s)))];
}

// a failed scan (one past its 30 s deadline while the machine is loaded at boot, a backend not up yet) is tried again on
// its own after these waits, so the Agent tree does not sit on an empty Conversations section; a success starts over
const RETRY_MS = [5_000, 20_000, 60_000];
let failures = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;

/** Pure: how long to wait before retrying after the `failures`-th failed scan in a row, or null once the retries are
 *  spent (the Conversations section then offers Retry). */
export function archiveRetryDelay(failures: number): number | null {
    return failures >= 1 && failures <= RETRY_MS.length ? RETRY_MS[failures - 1] : null;
}

let loading = false;
// a refresh asked for while a scan is running (an agent just exited) would be dropped, and the scan under way may have
// read the transcripts before that session ended: it runs once more when this one finishes
let again = false;
let loadingMore = false;

export async function loadSessionsArchive(): Promise<void> {
    if (loading) {
        again = true;
        return;
    }
    loading = true;
    clearTimeout(retryTimer);
    retryTimer = undefined;
    try {
        const rtn = await RpcApi.GetSessionsActivityCommand(TabRpcClient, { limit: PAGE });
        // merged against what is loaded when the answer lands, so a page that arrived meanwhile is not lost
        const merged = mergeFreshPage(
            rtn.sessions ?? [],
            rtn.nextcursor ?? "",
            globalStore.get(sessionsArchiveAtom) ?? [],
            globalStore.get(sessionsCursorAtom)
        );
        globalStore.set(sessionsArchiveAtom, merged.sessions);
        globalStore.set(sessionsCursorAtom, merged.cursor);
        globalStore.set(sessionsErrorAtom, false);
        failures = 0;
    } catch (e) {
        // surface the failure distinctly instead of an indistinguishable empty list. Keep any last-good
        // data; mark loaded (null -> []) so the surface shows the error banner, not a permanent skeleton.
        console.warn("sessions archive: scan failed", e);
        globalStore.set(sessionsErrorAtom, true);
        globalStore.set(sessionsArchiveAtom, (prev) => prev ?? []);
        const wait = archiveRetryDelay(++failures);
        if (wait != null) {
            retryTimer = setTimeout(() => void loadSessionsArchive(), wait);
        }
    } finally {
        loading = false;
        if (again) {
            again = false;
            void loadSessionsArchive();
        }
    }
}

/** Append the next older page. One request at a time; nothing once every session is loaded (cursor ""), so a list that
 *  never fills ends its refill there instead of asking again. A failed page keeps the cursor: a later scroll retries. */
export async function loadMoreSessionsArchive(): Promise<void> {
    const cursor = globalStore.get(sessionsCursorAtom);
    if (loadingMore || cursor === "" || globalStore.get(sessionsArchiveAtom) == null) {
        return;
    }
    loadingMore = true;
    globalStore.set(sessionsLoadingMoreAtom, true);
    try {
        const rtn = await RpcApi.GetSessionsActivityCommand(TabRpcClient, { limit: PAGE, cursor });
        globalStore.set(sessionsArchiveAtom, (prev) => appendPage(prev ?? [], rtn.sessions ?? []));
        globalStore.set(sessionsCursorAtom, rtn.nextcursor ?? "");
    } catch {
        // the rows already loaded stay as they are
    } finally {
        loadingMore = false;
        globalStore.set(sessionsLoadingMoreAtom, false);
    }
}

// Sessions read by id, outside the archive's pages: the ones Jarvis's For later names, whatever their age. `ids` is what
// the last finished lookup asked for, so an id it covers that has no session reads as gone, not as loading. The session
// pane resolves from these too, so a mark older than the archive's loaded pages still opens its transcript.
export type SessionLookup = { ids: string[]; sessions: SessionActivity[] };
export const sessionLookupAtom = atom<SessionLookup>({ ids: [], sessions: [] }) as PrimitiveAtom<SessionLookup>;

let lookupWanted = "";

/** Read the sessions whose transcript stems are `ids`. A lookup overtaken by a newer one drops its answer; a failed one
 *  keeps what was looked up before, so its rows stay loading rather than reading as gone. */
export async function lookupSessions(ids: string[]): Promise<void> {
    const key = [...ids].sort().join(" ");
    lookupWanted = key;
    if (ids.length === 0) {
        globalStore.set(sessionLookupAtom, { ids: [], sessions: [] });
        return;
    }
    try {
        const rtn = await RpcApi.GetSessionsActivityCommand(TabRpcClient, { ids });
        if (lookupWanted === key) {
            globalStore.set(sessionLookupAtom, { ids, sessions: rtn.sessions ?? [] });
        }
    } catch (e) {
        console.warn("sessions lookup by id failed", e);
    }
}

/** Pure: the archive with the sessions looked up by id that it does not list behind it, for a reader resolving one
 *  session by its key. */
export function withLookedUp(archive: SessionActivity[], lookedUp: SessionActivity[]): SessionActivity[] {
    return lookedUp.length === 0 ? archive : appendPage(archive, lookedUp);
}

// Sessions an opener already holds, handed to the session pane with the open: the Overview's History reads its project's
// own pages, which the archive's pages need not reach. The newest handed first, a few kept.
export const handedSessionsAtom = atom<SessionActivity[]>([]) as PrimitiveAtom<SessionActivity[]>;
const HANDED_KEEP = 20;

/** Keep `s` where the session pane resolves it from, before opening it there (showLibrarySession). */
export function handSession(s: SessionActivity): void {
    globalStore.set(handedSessionsAtom, (prev) =>
        [s, ...prev.filter((x) => sessionId(x) !== sessionId(s))].slice(0, HANDED_KEEP)
    );
}

/** Read one session by its transcript stem and hand it to the session pane, for an opener that holds only the id (Usage's
 *  By session table, whose 7 days reach past the archive's first page). It goes through handSession, not lookupSessions,
 *  which would replace Jarvis's For later lookup. A failed read hands nothing: the pane then says the session is not in
 *  the archive, as before. */
export async function fetchAndHandSession(id: string): Promise<void> {
    if (id === "") {
        return;
    }
    try {
        const rtn = await RpcApi.GetSessionsActivityCommand(TabRpcClient, { ids: [id] });
        for (const s of rtn.sessions ?? []) {
            handSession(s);
        }
    } catch (e) {
        console.warn("session read by id failed", e);
    }
}

/** Take a session's row out now: a delete reloads only the first page, which would leave a row from an older page. */
export function dropFromArchive(transcriptPath: string): void {
    if (transcriptPath === "") {
        return;
    }
    const gone = norm(transcriptPath);
    globalStore.set(sessionsArchiveAtom, (prev) =>
        prev == null ? prev : prev.filter((s) => norm(s.transcriptpath ?? "") !== gone)
    );
}

/** Pure: the sessions the command palette lists: resumable ones outside an engine run, or a run's lead. A run's workers,
 *  reviewers and stage sessions are not conversations to pick from. */
export function paletteSessions<T extends SessionActivity>(list: T[]): T[] {
    return list.filter((s) => s.resumecommand && (!s.role || s.role === "lead"));
}

export type SessionStatusFilter = "all" | "live" | "done" | "needs";

export interface LiveSession extends SessionActivity {
    live: boolean;
    liveId?: string; // roster tabId when live (jump target)
    needsAttention: boolean;
}

function norm(p: string): string {
    return p.replace(/\\/g, "/").toLowerCase();
}

/** Pure: the roster agent whose tab holds this transcript, awake or asleep (a sleeping agent keeps its transcript path
 *  in its block meta), or undefined. A resume of a session a tab holds goes to that tab: a second tab on it would run
 *  two processes writing one transcript. */
export function sessionHolder<T extends Pick<AgentVM, "transcriptPath">>(
    roster: T[],
    transcriptPath: string | undefined
): T | undefined {
    if (!transcriptPath) {
        return undefined;
    }
    const want = norm(transcriptPath);
    return roster.find((a) => a.transcriptPath && norm(a.transcriptPath) === want);
}

/** A block in a tab, with its meta as the store keeps it: what a launch wrote and the hooks stamped, which outlive
 *  a restart of arcterm. */
export interface StoredAgentBlock {
    tabId: string;
    name: string;
    blockId: string;
    meta: Record<string, unknown>;
}

// the flag each harness's resume key sits behind, first in cmd:args (blockcontroller's agentResumeFlags)
const RESUME_FLAGS: Record<string, string> = {
    claude: "--resume",
    opencode: "-s",
    pi: "--session",
    agy: "--conversation",
    codex: "resume",
};

/** Pure: the agent blocks whose meta says they hold this transcript: the transcript path their hooks stamped, or the
 *  session their cmd:args resume (claude's by the transcript's file stem, pi's by the path whole). sessionHolder reads
 *  the roster, which an agent joins only once it reports in; an agent the server brought back after a restart runs
 *  its session before that, and only its block says so. Whether its process still runs is the caller's to ask. */
export function storedSessionHolders(
    blocks: StoredAgentBlock[],
    transcriptPath: string | undefined
): StoredAgentBlock[] {
    if (!transcriptPath) {
        return [];
    }
    const want = norm(transcriptPath);
    const stem = want.slice(want.lastIndexOf("/") + 1).replace(/\.jsonl$/, "");
    return blocks.filter(({ meta }) => {
        const flag = RESUME_FLAGS[meta["cmd"] as string];
        if (meta["controller"] !== "cmd" || flag == null) {
            return false;
        }
        const stamped = meta["agent:transcriptpath"];
        if (typeof stamped === "string" && stamped !== "" && norm(stamped) === want) {
            return true;
        }
        const args = meta["cmd:args"];
        if (!Array.isArray(args) || args[0] !== flag || typeof args[1] !== "string") {
            return false;
        }
        const key = norm(args[1]);
        return key === want || key === stem;
    });
}

// Overlay the live roster onto the scanned sessions: match on transcript path, strip the synthetic
// "finished" event for live sessions, and compute needsAttention (live+asking, or ended waiting).
// What Library's Conversations reads of a live agent: where its session is (overlayLive), whose run it works for
// (sessionsruns.ts memberLiveSession), whether it asks or waits at its prompt, and the words a roster session is made of
// (rosterSession). The roster hands out new agent objects at every status or usage event of any agent, with new ages
// in them, and none of that is drawn here: sameLibraryRoster lets the list keep the roster it has until one of these
// fields changes, so it does not render again (every card of it) for each such event.
const LIBRARY_AGENT_FIELDS = [
    "id",
    "transcriptPath",
    "state",
    "atPrompt",
    "runId",
    "agent",
    "project",
    "task",
    "model",
] as const satisfies readonly (keyof AgentVM)[];

export function sameLibraryRoster(a: AgentVM[], b: AgentVM[]): boolean {
    return (
        a === b ||
        (a.length === b.length && a.every((x, i) => x === b[i] || LIBRARY_AGENT_FIELDS.every((f) => x[f] === b[i][f])))
    );
}

export function overlayLive(base: SessionActivity[], roster: AgentVM[], _now: number): LiveSession[] {
    const liveByPath = new Map<string, { id: string; asking: boolean }>();
    for (const a of roster) {
        if (a.transcriptPath) {
            liveByPath.set(norm(a.transcriptPath), { id: a.id, asking: a.state === "asking" });
        }
    }
    return base.map((s) => {
        const hit = s.transcriptpath ? liveByPath.get(norm(s.transcriptpath)) : undefined;
        const live = hit != null;
        const events = live ? s.events.filter((e) => e.type !== "finished") : s.events;
        const needsAttention = live ? !!hit?.asking : s.status === "waiting";
        return { ...s, events, live, liveId: hit?.id, needsAttention };
    });
}

export function filterByStatus(list: LiveSession[], f: SessionStatusFilter): LiveSession[] {
    if (f === "all") {
        return list;
    }
    if (f === "live") {
        return list.filter((s) => s.live);
    }
    if (f === "done") {
        return list.filter((s) => !s.live && s.status === "done");
    }
    return list.filter((s) => s.needsAttention); // "needs"
}

export function resolveSelectedSession(list: LiveSession[], selection: string): LiveSession | undefined {
    return selection === "all" ? undefined : list.find((session) => `${session.runtime}:${session.id}` === selection);
}

export interface RecencyGroup<T = LiveSession> {
    key: "live" | "today" | "earlier";
    label: string;
    items: T[];
}

type Recent = { live: boolean; lastactivets: number };

export function groupByRecency<T extends Recent>(list: T[], now: number): RecencyGroup<T>[] {
    const startOfToday = new Date(now).setHours(0, 0, 0, 0);
    const live: T[] = [];
    const today: T[] = [];
    const earlier: T[] = [];
    for (const s of list) {
        if (s.live) {
            live.push(s);
        } else if (s.lastactivets >= startOfToday) {
            today.push(s);
        } else {
            earlier.push(s);
        }
    }
    const desc = (a: T, b: T) => b.lastactivets - a.lastactivets;
    live.sort(desc);
    today.sort(desc);
    earlier.sort(desc);
    return (
        [
            { key: "live", label: "Live now", items: live },
            { key: "today", label: "Today", items: today },
            { key: "earlier", label: "Earlier", items: earlier },
        ] as RecencyGroup<T>[]
    ).filter((g) => g.items.length > 0);
}

export interface MergedItem {
    key: string;
    type: string;
    ts: number;
    text: string;
    sessionKey: string; // `${runtime}:${id}` — selection target
    sessionTitle: string;
    project: string;
    runtime: string;
}

export function mergedFeed(
    list: LiveSession[],
    label: (s: LiveSession) => string = (s) => s.task || "(untitled session)"
): MergedItem[] {
    const items: MergedItem[] = [];
    for (const s of list) {
        const sessionKey = `${s.runtime}:${s.id}`;
        for (let i = 0; i < s.events.length; i++) {
            const e = s.events[i];
            items.push({
                key: `${sessionKey}#${i}`,
                type: e.type,
                ts: e.ts,
                text: e.text,
                sessionKey,
                sessionTitle: label(s),
                project: s.projectname,
                runtime: s.runtime,
            });
        }
    }
    items.sort((a, b) => b.ts - a.ts);
    return items;
}

export function totalEvents(list: LiveSession[]): number {
    return list.reduce((n, s) => n + s.events.length, 0);
}
