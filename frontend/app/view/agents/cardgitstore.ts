// frontend/app/view/agents/cardgitstore.ts
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Per-card git diff stats (files/adds/dels) for the cockpit grid. Mirrors railstore.ts (which loads
// the same for the single focused agent) but keyed by agent id for every rendered card. The card
// grid effect drives this: refreshCardGit on enter, scheduleCardGit (debounced) on transcript
// activity, dropCardGit on leave. cwd resolution + the pure GitChanges parse are shared with the
// Files surface / rail.

import { sidecarShownAtom } from "@/app/cockpit/sidecarshown";
import { pageHidden } from "@/app/element/pagehidden";
import { globalStore } from "@/app/store/jotaiStore";
import { atom, type PrimitiveAtom } from "jotai";
import { readAgentCounts } from "./agentchanges";
import { resolveCwd } from "./agentcwdresolve";
import { ensureSessionStart } from "./agentsessionstore";
import type { DiffStats } from "./agentsviewmodel";
import { parseGitChanges, type GitChanges } from "./gitstatus";

export const diffStatsByIdAtom = atom<Record<string, DiffStats>>({}) as PrimitiveAtom<Record<string, DiffStats>>;

/** Pure: collapse a GitChanges into the card's headline stats. */
export function diffStatsFromChanges(changes: GitChanges): DiffStats {
    return { files: changes.files.length, adds: changes.adds, dels: changes.dels };
}

// debounce after transcript activity — git runs while an agent works, idles when quiet
const DEBOUNCE_MS = 4000;
// and no sooner than this after the card's last read: an agent that edits as it works changes what the backend builds
// its diff from at each edit, and one build took 5 to 13 s of git processes on a 40-file session (2026-12-01), asked
// for about every 10 s. The count on a working agent's card can be this far behind; the read after its last activity
// still comes.
const MIN_GAP_MS = 30_000;

/** Pure: how long a refresh asked for at `now` waits, given when the card's last read started. */
export function cardGitDelay(now: number, lastReadAt: number | undefined): number {
    return Math.max(DEBOUNCE_MS, lastReadAt == null ? 0 : lastReadAt + MIN_GAP_MS - now);
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();
const lastReadAt = new Map<string, number>();
// monotonically-increasing load token per id: a newer load supersedes an in-flight older one
const loadSeq = new Map<string, number>();

type CardGitArgs = { transcriptPath?: string; blockId?: string; runtime?: string };

// The pills are drawn by the main window (cards, the agent tree, the office) and by Sidecar's wall. While neither shows
// (the window minimized or covered, Sidecar closed or hidden), a read draws nothing anyone sees and runs git for it: an
// agent working through a long minimized stretch asked for one every 30 s. Such a read waits here, the last asked per
// card, and runs once something shows the pills again, so they are fresh when looked at.
const deferred = new Map<string, CardGitArgs>();
let watching = false;

function pillsShown(): boolean {
    return !pageHidden() || globalStore.get(sidecarShownAtom);
}

function runDeferred(): void {
    if (!pillsShown()) {
        return;
    }
    const due = [...deferred];
    deferred.clear();
    for (const [id, a] of due) {
        void refreshCardGit(id, a.transcriptPath, a.blockId, a.runtime);
    }
}

function deferCardGit(id: string, args: CardGitArgs): void {
    deferred.set(id, args);
    if (watching) {
        return;
    }
    watching = true;
    globalThis.document?.addEventListener("visibilitychange", runDeferred);
    globalStore.sub(sidecarShownAtom, runDeferred);
}

function setStats(id: string, stats: DiffStats | null): void {
    const cur = globalStore.get(diffStatsByIdAtom);
    if (stats == null) {
        if (!(id in cur)) {
            return;
        }
        const { [id]: _, ...rest } = cur;
        globalStore.set(diffStatsByIdAtom, rest);
        return;
    }
    globalStore.set(diffStatsByIdAtom, { ...cur, [id]: stats });
}

/** Resolve the agent's cwd and load git changes for it, updating diffStatsByIdAtom. A clean repo,
 *  non-repo, or unresolvable cwd drops the id from the map (the card's diff button hides). Guarded
 *  so a superseding load (or a drop) discards a slower older result. `runtime` is the AgentVM's `agent`:
 *  a Claude agent (absent counts as one) is counted on its own edits, any other on its checkout. */
export async function refreshCardGit(
    id: string,
    transcriptPath: string | undefined,
    blockId?: string,
    runtime?: string
): Promise<void> {
    if (!pillsShown()) {
        deferCardGit(id, { transcriptPath, blockId, runtime });
        return;
    }
    const seq = (loadSeq.get(id) ?? 0) + 1;
    loadSeq.set(id, seq);
    lastReadAt.set(id, Date.now());
    const [cwd, startTs] = await Promise.all([resolveCwd(transcriptPath, blockId), ensureSessionStart(transcriptPath)]);
    if (loadSeq.get(id) !== seq) {
        return;
    }
    if (!cwd) {
        setStats(id, null);
        return;
    }
    try {
        // a Claude agent's pill counts only its own edits (none yet: no pill); any other anchors on the commit that was
        // HEAD when its session began (commits since start + uncommitted), and a null ts (no transcript yet) degrades to
        // the live working-tree-vs-HEAD diff
        const ch = await readAgentCounts(cwd, { transcriptPath, runtime }, startTs);
        if (loadSeq.get(id) !== seq) {
            return;
        }
        if (ch == null || !ch.isrepo) {
            setStats(id, null);
            return;
        }
        if (ch.numstaterror) {
            // the file list is there but its line counts are not: a +0 −0 chip would claim no edits
            console.warn(`cardgit: line counts failed for agent ${id}`, ch.numstaterror);
            setStats(id, null);
            return;
        }
        const stats = diffStatsFromChanges(parseGitChanges(ch.statusz, ch.numstat));
        setStats(id, stats.files > 0 ? stats : null);
    } catch {
        if (loadSeq.get(id) === seq) {
            setStats(id, null);
        }
    }
}

/** Debounced refresh, coalescing a burst of transcript activity into one git load. */
export function scheduleCardGit(
    id: string,
    transcriptPath: string | undefined,
    blockId?: string,
    runtime?: string
): void {
    const existing = timers.get(id);
    if (existing) {
        clearTimeout(existing);
    }
    timers.set(
        id,
        setTimeout(
            () => {
                timers.delete(id);
                void refreshCardGit(id, transcriptPath, blockId, runtime);
            },
            cardGitDelay(Date.now(), lastReadAt.get(id))
        )
    );
}

/** Stop tracking an agent that left the rendered set: cancel its pending refresh, invalidate any
 *  in-flight load, and drop its stats. */
export function dropCardGit(id: string): void {
    const existing = timers.get(id);
    if (existing) {
        clearTimeout(existing);
        timers.delete(id);
    }
    loadSeq.set(id, (loadSeq.get(id) ?? 0) + 1);
    lastReadAt.delete(id);
    deferred.delete(id);
    setStats(id, null);
}
