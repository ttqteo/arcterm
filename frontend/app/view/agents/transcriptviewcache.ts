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
import { firstWindow, type LoadedWindow, type ReadAnswer } from "./railtranscriptmodel";
import { TranscriptCache } from "./transcriptcache";
import { projectorFor } from "./transcriptregistry";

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

/** Reads a transcript's first window into the cache unless one is kept; one read at a time per transcript. Undefined
 *  when there is nothing to read: no path, a window kept, or a pi session (read whole, too much to read ahead). */
export function prefetchTranscript(path: string | undefined, runtime: string | undefined): Promise<void> | undefined {
    if (!path || wholeFile(runtime, path) || viewCache.has(path, runtime)) {
        return undefined;
    }
    const key = `${runtime ?? ""}\u0000${path}`;
    const running = inFlight.get(key);
    if (running != null) {
        return running;
    }
    const run = RpcApi.GetAgentTranscriptCommand(TabRpcClient, { path, maxlines: FIRST_LINES })
        .then((rtn) => {
            // a reader that mounted meanwhile read it too: its window stands
            if (viewCache.has(path, runtime)) {
                return;
            }
            const win = firstWindow(answerOf(rtn));
            const entries = projectorFor(runtime, path).project(win.lines);
            viewCache.put(path, runtime, { path, win, entries, keyOffset: 0, epoch: nextEpoch() });
        })
        .catch(() => {
            // the reader reads it again when the agent is shown, and says what failed
        })
        .finally(() => inFlight.delete(key));
    inFlight.set(key, run);
    return run;
}

/** What a switch to `agent` waits for before it draws: its Chat's first window, when its cell shows Chat and none is
 *  kept (the read starts here if a pause on its row did not start it). Undefined when there is nothing to wait for. */
export function chatReady(agent: AgentVM | undefined): Promise<void> | undefined {
    if (agent == null || !showsChat(agent, getChatMode(agent))) {
        return undefined;
    }
    return prefetchTranscript(agent.transcriptPath, agent.agent);
}

/** chatReady for the roster agent `id` (a terminal or an id not in the roster waits for nothing). */
export function chatReadyFor(model: Pick<AgentsViewModel, "agentsAtom">, id: string): Promise<void> | undefined {
    return chatReady(globalStore.get(model.agentsAtom).find((a) => a.id === id));
}
