// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Load each agent's disk-backed subagents into subagentsByIdAtom (and its background tasks and compactions into
// backgroundTasksByIdAtom and compactionsByIdAtom): refresh on enter and when its transcript path changes, debounce on
// parent transcript activity or a parent state change, poll while a child or a background task still reads as
// working, drop on leave.
// Two polls: the 15 s full refresh of every parent with a child or a background task working, and, for a *watched*
// parent (the focused agent, or the parent of the open subagent, with a child working), its listing alone every 2 s.
// The focused agent and the parent of the open subagent are the *counted* parents: their children's tool counts are
// asked for (they cost whole-file reads on the server), so a parent that becomes counted is read once at once.
// The shell (cockpitshell AgentStreams) is its one caller, over the roster on every surface. Safe to mount in more
// than one place at once: refreshSubagents is seq-guarded and dropSubagents only clears ids this caller tracked.

import { globalStore } from "@/app/store/jotaiStore";
import { useAtomValue } from "jotai";
import { useEffect, useRef } from "react";
import { getProcExitAtom } from "./agentcontrollerstore";
import { lastActivityByIdAtom } from "./livetranscript";
import {
    backgroundRunningIds,
    countedParentIds,
    LIVE_LISTING_POLL_MS,
    statusChangedIds,
    watchedParentIds,
    WORKING_CHILD_POLL_MS,
    workingChildIds,
    type StatusTrackable,
} from "./subagentrefresh";
import {
    backgroundTasksByIdAtom,
    dropSubagents,
    focusSubagentAtom,
    pollListing,
    refreshSubagents,
    scheduleSubagents,
    setSubagentReadOpts,
    subagentsByIdAtom,
} from "./subagentsstore";

type Trackable = StatusTrackable & { transcriptPath?: string; sleeping?: unknown; blockId?: string };

// pure: the ids to read on entering tracking: new ids, and tracked ids whose transcript path changed (a launch
// whose path arrives after it entered)
export function enterRefreshes(tracked: Map<string, string | undefined>, agents: Trackable[]): string[] {
    return agents.filter((a) => !tracked.has(a.id) || tracked.get(a.id) !== a.transcriptPath).map((a) => a.id);
}

/** Whether the agent's session is over, so a child of it that has not finished is lost with it: it was put to sleep (its
 *  process freed), or its block reported its process exited. Reads the exit atom, so it is the state of the call. */
export function parentSessionEnded(a: Trackable): boolean {
    return a.sleeping != null || (a.blockId != null && globalStore.get(getProcExitAtom(a.blockId)) != null);
}

/** Re-read the listing of each of `targets()` (asked afresh at every read) every LIVE_LISTING_POLL_MS, the next only
 *  once a read has ended so reads never overlap. A target with no transcript is skipped. Returns its stop, after which
 *  nothing more is read or armed. */
export function startListingPoll(
    targets: () => { id: string; transcriptPath?: string }[],
    read: (id: string, path: string) => Promise<void> = pollListing
): () => void {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
        timer = setTimeout(() => void tick(), LIVE_LISTING_POLL_MS);
    };
    const tick = async () => {
        const watched = targets().filter((t): t is { id: string; transcriptPath: string } => t.transcriptPath != null);
        await Promise.all(watched.map((t) => read(t.id, t.transcriptPath)));
        if (live) {
            arm();
        }
    };
    arm();
    return () => {
        live = false;
        clearTimeout(timer);
    };
}

export function useSubagentTracking(agents: Trackable[], focusId: string | undefined): void {
    const lastActivity = useAtomValue(lastActivityByIdAtom);
    const subs = useAtomValue(subagentsByIdAtom);
    const bg = useAtomValue(backgroundTasksByIdAtom);
    const focusSub = useAtomValue(focusSubagentAtom);
    const trackedRef = useRef<Map<string, string | undefined>>(new Map());
    const statusRef = useRef<Map<string, string>>(new Map());
    const countedRef = useRef<Set<string>>(new Set());
    const agentsRef = useRef(agents);
    agentsRef.current = agents;
    const counted = countedParentIds(focusId, focusSub, agents);
    // how every read of each parent is made, whoever starts it (the refreshes and polls here, scheduleSubagents, a
    // card's own refresh): set in the render, so an effect's read below already has them
    for (const a of agents) {
        setSubagentReadOpts(a.id, { counts: counted.includes(a.id), parentEnded: () => parentSessionEnded(a) });
    }
    // a parent that becomes counted is read once at once, so its counts appear without waiting on activity. Declared
    // before the enter effect: one entering in this same commit is read there, with its counts, and not twice
    const countedKey = counted.join(",");
    useEffect(() => {
        const was = countedRef.current;
        countedRef.current = new Set(counted);
        const entering = new Set(enterRefreshes(trackedRef.current, agents));
        for (const a of agents) {
            if (countedRef.current.has(a.id) && !was.has(a.id) && !entering.has(a.id)) {
                void refreshSubagents(a.id, a.transcriptPath);
            }
        }
    }, [countedKey]);
    const enterKey = agents.map((a) => `${a.id}=${a.transcriptPath ?? ""}`).join(",");
    useEffect(() => {
        const byId = new Map(agents.map((a) => [a.id, a]));
        for (const id of enterRefreshes(trackedRef.current, agents)) {
            const a = byId.get(id)!;
            void refreshSubagents(a.id, a.transcriptPath);
        }
        for (const id of trackedRef.current.keys()) {
            if (!byId.has(id)) {
                dropSubagents(id);
            }
        }
        trackedRef.current = new Map(agents.map((a) => [a.id, a.transcriptPath]));
    }, [enterKey]);
    useEffect(() => {
        for (const a of agents) {
            if (lastActivity[a.id]) {
                scheduleSubagents(a.id, a.transcriptPath);
            }
        }
    }, [lastActivity]);
    // an agent the shell does not stream (idle past its grace, not focused) stamps no activity, so its sidebar hears
    // of such a parent only through its state
    useEffect(() => {
        const changed = new Set(statusChangedIds(statusRef.current, agents));
        for (const a of agents) {
            if (changed.has(a.id)) {
                scheduleSubagents(a.id, a.transcriptPath);
            }
        }
    });
    const pollKey = [...new Set([...workingChildIds(agents, subs), ...backgroundRunningIds(agents, bg)])].join(",");
    useEffect(() => {
        if (!pollKey) {
            return;
        }
        const ids = new Set(pollKey.split(","));
        const timer = setInterval(() => {
            for (const a of agentsRef.current) {
                if (ids.has(a.id)) {
                    void refreshSubagents(a.id, a.transcriptPath);
                }
            }
        }, WORKING_CHILD_POLL_MS);
        return () => clearInterval(timer);
    }, [pollKey]);
    // a watched parent's listing alone, every 2 s: the person is looking at a child that runs on while its parent sits
    // quiet. The key falls empty when its last working child ends (or a failed read cleared the list), which stops it
    const watchKey = watchedParentIds(focusId, focusSub, agents, subs).join(",");
    useEffect(() => {
        if (!watchKey) {
            return;
        }
        const ids = new Set(watchKey.split(","));
        return startListingPoll(() => agentsRef.current.filter((a) => ids.has(a.id)));
    }, [watchKey]);
}
