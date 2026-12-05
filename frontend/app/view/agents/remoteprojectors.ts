// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Entry of the phone page's projector bundle (pkg/remotemode/web/static/projectors.js, built by
// scripts/sync-remote-web.mjs). The bundle holds the two projectors and the desk's Chat model (chatItems and the
// step helpers), so the phone builds its chat from the desk's own code. Import nothing that reaches React, jotai,
// motion, the Tauri bridge or frontend/app/store/: the phone page cannot load them, and
// pkg/remotemode/web/projectors.test.js fails naming the import chain that does.

import type { AgentEntry } from "./agentsviewmodel";
import { chatItems, type ChatItem } from "./chatmodel";
import { foldOf, stepOf, stepRows } from "./chatsteps";
import { stepSummary, stretchTime } from "./chatstepsummary";
import { groupCompact } from "./compacttimeline";
import { projectPiTranscript } from "./pitranscriptprojection";
import { projectTranscript } from "./transcriptprojection";

export { foldOf, groupCompact, stepOf, stepRows, stepSummary, stretchTime };

export function projectFor(runtime: string, lines: string[]): AgentEntry[] {
    if (runtime === "claude") {
        return projectTranscript(lines);
    }
    if (runtime === "pi") {
        return projectPiTranscript(lines);
    }
    return [];
}

// One projection of a transcript: the entries (the phone's permission card and live-step check read them) and the
// desk's Chat items built from them. Both are [] for a runtime with no projector.
export function chatItemsFor(runtime: string, lines: string[]): { entries: AgentEntry[]; items: ChatItem[] } {
    const entries = projectFor(runtime, lines);
    return { entries, items: chatItems(entries) };
}
