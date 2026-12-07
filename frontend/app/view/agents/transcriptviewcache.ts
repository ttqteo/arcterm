// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The transcript windows Chat and the rail's Transcript tab read (railtranscript.tsx useTranscriptWindow), kept across a
// switch between agents, and the read that fills one before its agent is shown. An agent whose window is kept opens at
// once; one that is not used to open on a skeleton while its tail was read. Two things keep that skeleton off screen
// (2026-12-05): a pause on the agent's row in the tree reads its tail ahead (prefetchTranscript), and a switch to an
// agent whose Chat has nothing kept waits for that read before it draws, the old agent staying on screen meanwhile
// (chatReady, focusswitch.ts). Kept here, apart from the tab's components, so the tree and the key bindings can reach it.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import type { AgentsViewModel } from "./agents";
import type { AgentEntry, AgentVM } from "./agentsviewmodel";
import { showsChat } from "./chatmode";
import { getChatMode } from "./chatmodestore";
import { firstWindow, keyOffsetAfter, prependChunk, type LoadedWindow, type ReadAnswer } from "./railtranscriptmodel";
import { TranscriptCache } from "./transcriptcache";
import { transcriptPlace } from "./transcriptplace";
import { projectorFor } from "./transcriptregistry";
import { unreadAgentsAtom } from "./unreadagentsstore";

// lines in the first read: what a switch to the agent waits for, the last turn or two (a few KB to a few hundred).
// The last 2,000 lines of a Claude transcript were 1–14 MB (12 recent ones, 2026-12-05), sent over the websocket and
// parsed line by line before Chat drew anything; 300 lines still kept the webview busy about 0.5 s a switch on an 8 GB
// Mac deep in swap. The rest of FILL_LINES is read right after the first draw (railtranscript.tsx fill), and earlier
// lines as the reader asks (Show earlier, the top of the rail's tab) or as Chat needs them for a kept place or the first
// unread turn (chatconversation.tsx).
export const FIRST_LINES = 50;
export const FILL_LINES = 300;

// how many windows are kept. 12, up from 8 when a window was the last 2,000 lines: a window of FILL_LINES is several
// times smaller, so 12 of them hold less than 8 did
const KEPT_WINDOWS = 12;

// the tab's loaded part and what is drawn from it. `entries` are the projection of every loaded line, `keyOffset` how many
// entries the loads have put in front of the first read's, less those the cache's trim took off the front (so an entry's
// index less keyOffset names the same entry while the window lasts: CompactTranscript's keys and folds stay with their
// items, and Chat's kept reading place with its message), and `epoch` changes on each fresh read of the tail, which starts
// the draw over
export interface TranscriptView {
    path: string;
    win: LoadedWindow;
    entries: AgentEntry[];
    keyOffset: number;
    epoch: number;
    scroll?: { index: number; nonce: number };
}

// the windows read most recently, by transcript: an agent switched back to shows its kept window at once and reads only
// what was written since (transcriptcache.ts). Kept without a pending scroll, which belonged to the press that asked it
export const viewCache = new TranscriptCache<TranscriptView>(KEPT_WINDOWS);

// epochs count across every reader, so a kept window's epoch never matches a fresh read's in another one
let epochs = 0;
export function nextEpoch(): number {
    epochs += 1;
    return epochs;
}

export function answerOf(rtn: CommandGetAgentTranscriptRtnData): ReadAnswer {
    return { lines: rtn.lines ?? [], start: rtn.start, total: rtn.total, end: rtn.end, partial: rtn.partial };
}

// pi's parent-linked active branch needs the whole file, so it reads it whole and never loads earlier (as livetranscript.ts)
export function wholeFile(runtime: string | undefined, path: string): boolean {
    return runtime?.toLowerCase() === "pi" || path.replace(/\\/g, "/").includes("/.pi/agent/sessions/");
}

/** The entries of the window most recently loaded for a transcript (the Chat pane and the rail read the same one), or
 *  null when none is kept. A caller that holds no entries of its own reads them here, such as a Brainstorm action
 *  counting the user messages that already hold the text it sends (chatpending.ts userTextCount). */
export function cachedTranscriptEntries(path: string | undefined, runtime: string | undefined): AgentEntry[] | null {
    return path ? (viewCache.get(path, runtime)?.entries ?? null) : null;
}

const inFlight = new Map<string, Promise<void>>();

/** Pure: whether Chat opens above its end, at the first unread turn or at a place the reader left it on (`place` kept
 *  and not left at the end). */
export function opensAboveEnd(unread: number, placeKept: boolean): boolean {
    return unread > 0 || placeKept;
}

/** Pure: how many lines a switch reads before it draws. A Chat opening at its end draws the last FIRST_LINES, and the
 *  fill puts the rest in front while it stays pinned to the end. One opening above it needs the turns before the last,
 *  which the last FIRST_LINES seldom hold (the last turn alone often runs past 50 lines): drawn at its end, it jumped up
 *  to the unread turn or the kept place once the fill landed, the reader's view moving by itself (2026-12-06). It reads
 *  FILL_LINES first and draws once, already there. */
export function firstReadLines(aboveEnd: boolean): number {
    return aboveEnd ? FILL_LINES : FIRST_LINES;
}

/** Reads a transcript's first window into the cache unless one of at least `lines` lines (or the whole file) is kept,
 *  putting the lines before a shorter kept window in front of it; one read at a time per transcript and size. Undefined
 *  when there is nothing to read: no path, a window kept, or a pi session (read whole, too much to read ahead). */
export function prefetchTranscript(
    path: string | undefined,
    runtime: string | undefined,
    lines: number = FIRST_LINES
): Promise<void> | undefined {
    if (!path || wholeFile(runtime, path)) {
        return undefined;
    }
    const kept = viewCache.has(path, runtime) ? viewCache.get(path, runtime) : undefined;
    if (kept != null && (kept.win.start === 0 || kept.win.lines.length >= lines)) {
        return undefined;
    }
    const key = `${runtime ?? ""}\u0000${path}\u0000${lines}`;
    const running = inFlight.get(key);
    if (running != null) {
        return running;
    }
    const run = (kept == null ? readFresh(path, runtime, lines) : readFront(path, runtime, kept, lines))
        .catch(() => {
            // the reader reads it again when the agent is shown, and says what failed
        })
        .finally(() => inFlight.delete(key));
    inFlight.set(key, run);
    return run;
}

async function readFresh(path: string, runtime: string | undefined, lines: number): Promise<void> {
    const rtn = await RpcApi.GetAgentTranscriptCommand(TabRpcClient, { path, maxlines: lines });
    // a reader that mounted meanwhile read it too: its window stands
    if (viewCache.has(path, runtime)) {
        return;
    }
    const win = firstWindow(answerOf(rtn));
    const entries = projectorFor(runtime, path).project(win.lines);
    viewCache.put(path, runtime, { path, win, entries, keyOffset: 0, epoch: nextEpoch() });
}

// the lines before a kept window shorter than `lines`, put in front of it as the reader's own loads do (railtranscript.tsx
// loadChunk), so its keys and a place kept under them hold. Left as it is when a reader replaced it meanwhile
async function readFront(
    path: string,
    runtime: string | undefined,
    kept: TranscriptView,
    lines: number
): Promise<void> {
    const rtn = await RpcApi.GetAgentTranscriptCommand(TabRpcClient, {
        path,
        maxlines: lines - kept.win.lines.length,
        before: kept.win.start,
    });
    if (viewCache.get(path, runtime) !== kept) {
        return;
    }
    const win = prependChunk(kept.win, answerOf(rtn));
    if (win === "reread") {
        // the file changed under the window: the reader reads its tail again when shown
        return;
    }
    const entries = projectorFor(runtime, path).project(win.lines);
    viewCache.put(path, runtime, {
        ...kept,
        win,
        entries,
        keyOffset: keyOffsetAfter(kept.keyOffset, kept.entries.length, entries.length),
    });
}

/** What a switch to `agent` waits for before it draws: its Chat's first window, when its cell shows Chat and none of the
 *  lines it opens on is kept (the read starts here if a pause on its row did not start it): the last FIRST_LINES, or
 *  FILL_LINES when it opens above its end (firstReadLines). Undefined when there is nothing to wait for. */
export function chatReady(agent: AgentVM | undefined): Promise<void> | undefined {
    if (agent == null || !showsChat(agent, getChatMode(agent))) {
        return undefined;
    }
    // ChatPane's placeId (chatpane.tsx)
    const placeId = `chat:${agent.id}:${agent.transcriptPath ?? ""}`;
    const unread = globalStore.get(unreadAgentsAtom).get(agent.id) ?? 0;
    const lines = firstReadLines(opensAboveEnd(unread, transcriptPlace(placeId) != null));
    return prefetchTranscript(agent.transcriptPath, agent.agent, lines);
}

/** chatReady for the roster agent `id` (a terminal or an id not in the roster waits for nothing). */
export function chatReadyFor(model: Pick<AgentsViewModel, "agentsAtom">, id: string): Promise<void> | undefined {
    return chatReady(globalStore.get(model.agentsAtom).find((a) => a.id === id));
}
