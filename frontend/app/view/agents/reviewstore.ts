// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Review the sidebar, the state half (reviewmodel.ts is the pure half; docs/superpowers/specs/2026-12-14-sidebar-review-design.md,
// D1–D5, D14, D17): one review session in a module-level atom, so it outlives the page. The page (reviewpage.tsx) is the
// Agent surface's `review` centre mode; opening an agent from a row leaves it, and Back to review shows the same session
// again with its picks. Cancel, Esc, Close N and Close nothing end it.
//
// What wavesrv reads is one RpcApi.ReviewSidebarCommand stream: an answer per agent, each landing in `reads` as it
// arrives. The picks are the person's flips alone (D4): an untouched row follows its live suggestion. Close N sends the
// kept marks, then closes the Close rows one by one through the normal close path (D14).

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { landOn } from "@/app/view/jarvis/returnsurface";
import { atom, type Atom, type PrimitiveAtom } from "jotai";
import { closeSessionsEach } from "./agentactions";
import { centerModeAtom, leaveCenter } from "./agentcenter";
import type { AgentsViewModel } from "./agents";
import type { AgentVM } from "./agentsviewmodel";
import { doneSuggestion } from "./donesuggest";
import {
    buildReview,
    closeOutcome,
    reviewFacts,
    reviewRoster,
    ruleSuggestion,
    type ReviewPick,
    type ReviewView,
} from "./reviewmodel";
import { runQueueAtom } from "./runqueuestore";
import { backgroundTasksByIdAtom } from "./subagentsstore";
import { runningBackgroundTasks } from "./transcriptprojection";
import { unreadAgentsAtom } from "./unreadagentsstore";

/** What the review reads of the Agent surface's model. */
export type ReviewModel = Pick<
    AgentsViewModel,
    | "agentsAtom"
    | "lineageAtom"
    | "projectFilterAtom"
    | "dismissedAtom"
    | "pendingLaunchesAtom"
    | "surfaceAtom"
    | "structuralNowAtom"
>;

// the one stream of answers for a set of rows, which `cancel` ends (wavesrv drops the reads still queued and ends the
// calls in flight)
interface ReviewStream {
    gen: AsyncGenerator<SidebarReviewResult, void, boolean>;
    cancelled: boolean;
}

export interface ReviewSession {
    sid: number; // told apart from the sessions before and after it: a close or a stream that outlives its session lands nowhere
    ids: string[]; // the rows, in the order the page lists them: the sidebar's at open, then whoever joined at Read again
    reads: Record<string, SidebarReviewResult>; // wavesrv's answers so far, by agent id
    flips: Record<string, ReviewPick>; // the picks the person pressed, even one equal to the suggestion (D17 needs them)
    closeErrors: Record<string, string>; // why a close failed, by agent id
    closed: string[]; // the rows Close N closed: they fold away even while the roster still lists them
    closing: boolean; // Close N is running
    leaving: boolean; // every close went through: the page leaves once the closed rows have folded away
    keptOpen: boolean; // Kept earlier is open
    stream: ReviewStream | null;
}

/** The review in progress, null when none is open. */
export const reviewSessionAtom = atom<ReviewSession | null>(null) as PrimitiveAtom<ReviewSession | null>;

let sessionCount = 0;

function updateSession(sid: number, fn: (s: ReviewSession) => ReviewSession): void {
    const s = globalStore.get(reviewSessionAtom);
    if (s != null && s.sid === sid) {
        globalStore.set(reviewSessionAtom, fn(s));
    }
}

// --- the roster and what the rules read -----------------------------------------------------------------------------

function rosterNow(model: ReviewModel): AgentVM[] {
    return reviewRoster(globalStore.get(model.agentsAtom), {
        projectFilter: globalStore.get(model.projectFilterAtom),
        dismissed: globalStore.get(model.dismissedAtom),
        pendingIds: new Set(globalStore.get(model.pendingLaunchesAtom).map((p) => p.tabId)),
    });
}

function factsOf(agents: AgentVM[]): SidebarReviewAgent[] {
    const unread = globalStore.get(unreadAgentsAtom);
    const now = Date.now();
    return agents.map((a) => reviewFacts(a, unread.get(a.id) ?? 0, now));
}

export interface ReviewState {
    session: ReviewSession;
    agents: AgentVM[]; // the rows now: the session's, still in the review roster, less the ones Close N closed
    view: ReviewView;
}

const stateAtoms = new WeakMap<object, Atom<ReviewState | null>>();

/** The page as the model sees it now: the session's rows narrowed by the live roster (D5), each rule computed from the
 *  inputs the sidebar row reads for its ✓ Close (D8), and the whole of it through buildReview. Null with no session. */
export function reviewStateAtom(model: ReviewModel): Atom<ReviewState | null> {
    let a = stateAtoms.get(model);
    if (a == null) {
        a = atom((get) => {
            const session = get(reviewSessionAtom);
            if (session == null) {
                return null;
            }
            const live = new Map(
                reviewRoster(get(model.agentsAtom), {
                    projectFilter: get(model.projectFilterAtom),
                    dismissed: get(model.dismissedAtom),
                    pendingIds: new Set(get(model.pendingLaunchesAtom).map((p) => p.tabId)),
                }).map((agent) => [agent.id, agent])
            );
            const closed = new Set(session.closed);
            const agents = session.ids.flatMap((id) => (closed.has(id) ? [] : (live.get(id) ?? [])));
            const unread = get(unreadAgentsAtom);
            const runs = get(model.lineageAtom).runs;
            const background = get(backgroundTasksByIdAtom);
            const queue = get(runQueueAtom);
            const rules: Record<string, ReviewPick | null> = {};
            for (const agent of agents) {
                const done = doneSuggestion(
                    agent,
                    unread.get(agent.id) ?? 0,
                    runs,
                    runningBackgroundTasks(background[agent.id]).length,
                    queue
                );
                rules[agent.id] = ruleSuggestion(agent, done);
            }
            // ages read to the minute: the sidebar's clock ticks every 15 s and a row's age is shown in minutes
            const now = Math.floor(get(model.structuralNowAtom) / 60_000) * 60_000;
            const view = buildReview({
                agents,
                reads: session.reads,
                rules,
                flips: session.flips,
                closeErrors: session.closeErrors,
                now,
            });
            return { session, agents, view };
        });
        stateAtoms.set(model, a);
    }
    return a;
}

// --- the stream ------------------------------------------------------------------------------------------------------

// wavesrv reads two agents at a time and a read has a minute (D12), so the whole read has ⌈rows/2⌉ minutes and one more
function streamTimeoutMs(rows: number): number {
    return (Math.ceil(rows / 2) * 60 + 60) * 1000;
}

function cancelStream(stream: ReviewStream | null): void {
    if (stream != null && !stream.cancelled) {
        stream.cancelled = true;
        void stream.gen.return?.(undefined);
    }
}

function land(sid: number, stream: ReviewStream, results: Record<string, SidebarReviewResult>): void {
    if (!stream.cancelled && Object.keys(results).length > 0) {
        updateSession(sid, (s) => ({ ...s, reads: { ...s.reads, ...results } }));
    }
}

// the rows of `ids` no answer has reached, answered as failed with `why`: a read that stopped must not leave a row on Reading…
function failUnanswered(sid: number, stream: ReviewStream, ids: string[], why: string): void {
    if (stream.cancelled) {
        return;
    }
    updateSession(sid, (s) => {
        const reads = { ...s.reads };
        for (const id of ids) {
            if (reads[id] == null) {
                reads[id] = { id, status: "failed", error: why };
            }
        }
        return { ...s, reads };
    });
}

// Starts the read of `facts`' agents; null when there is nothing to read. Each answer lands as it arrives.
function startStream(sid: number, facts: SidebarReviewAgent[]): ReviewStream | null {
    if (facts.length === 0) {
        return null;
    }
    const ids = facts.map((f) => f.id);
    const gen = RpcApi.ReviewSidebarCommand(
        TabRpcClient,
        { agents: facts },
        { timeout: streamTimeoutMs(facts.length) }
    );
    const stream: ReviewStream = { gen, cancelled: false };
    void (async () => {
        try {
            for await (const result of gen) {
                if (stream.cancelled) {
                    break;
                }
                if (result?.id) {
                    land(sid, stream, { [result.id]: result });
                }
            }
            failUnanswered(sid, stream, ids, "The read ended without an answer.");
        } catch (err) {
            if (!stream.cancelled) {
                console.error("reading the sidebar failed", err);
            }
            failUnanswered(sid, stream, ids, err instanceof Error ? err.message : String(err));
        }
    })();
    return stream;
}

// --- opening, reading again, leaving --------------------------------------------------------------------------------

/** Shows the review page. With none open it starts one: the rows are the sidebar's agents now (reviewRoster), the page
 *  opens at once and the read streams in. With one open (an agent was opened from a row) it shows the same page again. */
export function openReview(model: ReviewModel): void {
    landOn(model.surfaceAtom, "agent");
    if (globalStore.get(reviewSessionAtom) == null) {
        const agents = rosterNow(model);
        const sid = ++sessionCount;
        const session: ReviewSession = {
            sid,
            ids: agents.map((a) => a.id),
            reads: {},
            flips: {},
            closeErrors: {},
            closed: [],
            closing: false,
            leaving: false,
            keptOpen: false,
            stream: null,
        };
        globalStore.set(reviewSessionAtom, session);
        updateSession(sid, (s) => ({ ...s, stream: startStream(sid, factsOf(agents)) }));
    }
    globalStore.set(centerModeAtom, "review");
}

/** Read again: the agents the sidebar lists now that are not on the page join it (D5), a failed answer is dropped, and every
 *  row is read once more (wavesrv answers an unchanged transcript from its cache). A read still running is cancelled first. */
export function readAgain(model: ReviewModel): void {
    const s = globalStore.get(reviewSessionAtom);
    if (s == null || s.closing) {
        return;
    }
    cancelStream(s.stream);
    const roster = rosterNow(model);
    const have = new Set(s.ids);
    const ids = [...s.ids, ...roster.filter((a) => !have.has(a.id)).map((a) => a.id)];
    const closed = new Set(s.closed);
    const live = new Map(roster.map((a) => [a.id, a]));
    // every row still on the page, in the page's order: the agents the sidebar no longer lists have nothing to read
    const rows = ids.flatMap((id) => (closed.has(id) ? [] : (live.get(id) ?? [])));
    const reads = Object.fromEntries(Object.entries(s.reads).filter(([, r]) => r.status !== "failed"));
    globalStore.set(reviewSessionAtom, { ...s, ids, reads, stream: startStream(s.sid, factsOf(rows)) });
}

function endSession(): void {
    const s = globalStore.get(reviewSessionAtom);
    cancelStream(s?.stream ?? null);
    globalStore.set(reviewSessionAtom, null);
    if (globalStore.get(centerModeAtom) === "review") {
        leaveCenter();
    }
}

/** Cancel, Esc and the Sidebar panel's Close review: the review ends with no marks written, and the page goes. */
export function cancelReview(): void {
    endSession();
}

/** The page's own leave, once Close N's closed rows have folded away: the review ends. */
export function finishReview(): void {
    endSession();
}

/** Show or fold Kept earlier. */
export function toggleKeptEarlier(): void {
    const s = globalStore.get(reviewSessionAtom);
    if (s != null) {
        updateSession(s.sid, (cur) => ({ ...cur, keptOpen: !cur.keptOpen }));
    }
}

/** Press a row's Close / Keep switch. Every press is recorded, one equal to the suggestion too: a row the person pressed Keep
 *  on gets its kept mark even while it is still being read (D17). A press clears the row's close error. */
export function setReviewPick(id: string, pick: ReviewPick): void {
    const s = globalStore.get(reviewSessionAtom);
    if (s == null) {
        return;
    }
    updateSession(s.sid, (cur) => {
        const closeErrors = { ...cur.closeErrors };
        delete closeErrors[id];
        return { ...cur, flips: { ...cur.flips, [id]: pick }, closeErrors };
    });
}

// --- Close N ---------------------------------------------------------------------------------------------------------

/** Close N agents (D14). The kept marks go first (a failure is logged and does not stop the closes), then the Close rows close
 *  one by one, carrying on past a failure. With none failed the closed rows fold away and the page leaves (the page ends the
 *  session once the fold is done); with one it stays, and the failed rows keep their error line. With nothing set to Close
 *  (Close nothing) the marks are written and the review ends. */
export async function closeReviewed(model: ReviewModel): Promise<void> {
    const state = globalStore.get(reviewStateAtom(model));
    if (state == null || state.session.closing) {
        return;
    }
    const sid = state.session.sid;
    const { closeIds, keepPaths } = state.view;
    updateSession(sid, (s) => ({ ...s, closing: true, closeErrors: {} }));
    if (keepPaths.length > 0) {
        try {
            await RpcApi.ReviewSidebarKeepCommand(TabRpcClient, { transcriptpaths: keepPaths });
        } catch (err) {
            console.error("marking the kept agents failed", err);
        }
    }
    if (closeIds.length === 0) {
        if (globalStore.get(reviewSessionAtom)?.sid === sid) {
            endSession();
        }
        return;
    }
    const byId = new Map(state.agents.map((a) => [a.id, a]));
    const vms = closeIds.flatMap((id) => {
        const a = byId.get(id);
        return a == null ? [] : [{ id: a.id, name: a.name, kind: a.kind, transcriptPath: a.transcriptPath }];
    });
    const errors = await closeSessionsEach(vms, "review the sidebar");
    const outcome = closeOutcome(
        vms.map((v) => v.id),
        errors
    );
    updateSession(sid, (s) => ({
        ...s,
        closing: false,
        closed: [...s.closed, ...outcome.closed],
        closeErrors: outcome.failed,
        leaving: outcome.leave,
    }));
    // nobody is looking at the page (an agent was opened while the closes ran): there is no fold to wait for
    if (
        outcome.leave &&
        globalStore.get(centerModeAtom) !== "review" &&
        globalStore.get(reviewSessionAtom)?.sid === sid
    ) {
        endSession();
    }
}
