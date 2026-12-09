// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The session a run was started from, read for the agent header and the run sheet, and the one way to open it; and
// the runs a session started, read for its header and for the run chip on its tree row.

import { globalStore } from "@/app/store/jotaiStore";
import * as WOS from "@/app/store/wos";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { openTarget } from "@/app/view/jarvis/openref";
import { showLibrarySession } from "@/app/view/library/librarystore";
import { fireAndForget } from "@/util/util";
import { atom, useAtomValue, type PrimitiveAtom } from "jotai";
import { useEffect, useMemo } from "react";
import type { AgentsViewModel } from "./agents";
import type { AgentVM } from "./agentsviewmodel";
import { RUN_GOAL_MAX } from "./channelruns";
import { channelsAtom, loadChannels } from "./channelsstore";
import { conversationRuns } from "./chatruncards";
import { runFocusAgent, type RunInfo } from "./runlineage";
import {
    originName,
    originRunInfo,
    parseHiddenRuns,
    runOrigin,
    runsStartedBy,
    withHiddenRuns,
    type OriginLinkTarget,
    type OriginRun,
    type RunOrigin,
} from "./runorigin";
import { loadSessionsArchive, sessionsArchiveAtom } from "./sessionsarchivestore";

// The finished runs the person hid from their sessions' run chips (the × on the chip), kept in this browser's
// localStorage: hiding is a view preference, so the run itself, Jarvis and `wsh runs` still have it.
const HIDDEN_RUNS_KEY = "agents.hiddenRuns";

function readHiddenRuns(): string[] {
    try {
        return parseHiddenRuns(localStorage.getItem(HIDDEN_RUNS_KEY));
    } catch {
        return [];
    }
}

const hiddenRunListAtom = atom<string[]>(readHiddenRuns());
export const hiddenRunIdsAtom = atom((get) => new Set(get(hiddenRunListAtom)));

export function hideStartedRuns(ids: readonly string[]): void {
    if (ids.length === 0) {
        return;
    }
    const next = withHiddenRuns(globalStore.get(hiddenRunListAtom), ids);
    globalStore.set(hiddenRunListAtom, next);
    try {
        localStorage.setItem(HIDDEN_RUNS_KEY, JSON.stringify(next));
    } catch {
        // storage unavailable: they stay hidden for this session
    }
}

export function useRunOrigin(model: AgentsViewModel, run: Run | undefined): RunOrigin | null {
    const roster = useAtomValue(model.agentsAtom);
    const archive = useAtomValue(sessionsArchiveAtom);
    const origin = runOrigin(run, roster, archive);
    // an ended session is found in Conversation History, which may not have been scanned yet
    const scan = origin?.kind === "gone" && archive == null;
    useEffect(() => {
        if (scan) {
            fireAndForget(loadSessionsArchive);
        }
    }, [scan]);
    return origin;
}

// openRunOrigin goes to the session: its terminal while it lives, its transcript (in Library) once it has ended
export function openRunOrigin(model: AgentsViewModel, origin: RunOrigin): void {
    if (origin.kind === "live") {
        fireAndForget(() => openTarget(model, { kind: "agent", tabId: origin.tabId }));
    } else if (origin.kind === "ended") {
        showLibrarySession(model, origin.sel, origin.member);
    }
}

// every run a session started, by id, as its channel listed it: what the session's header finds its runs among. Only
// the origin is read from these copies, which never changes; a run's status is its live object's.
// how much of a run's goal the lists here keep: they name a run by its goal's first line (channelruns.ts holds it)
export { RUN_GOAL_MAX };

// read by the run-origin hover too (runoriginlitstore.ts), which watches it with watchOriginRuns
export const originRunsAtom = atom<Record<string, Run>>({}) as PrimitiveAtom<Record<string, Run>>;

/** How many runs the origin index holds (the launch census, launchcensus.ts). */
export function originRunCount(): number {
    return Object.keys(globalStore.get(originRunsAtom)).length;
}

// originChannelIds is the channels a load reads. The full load asks wavesrv for the list rather than reading
// channelsAtom: that is the boot's snapshot, and a channel made since while no header watched (its run-created event
// heard by nobody) is not in it, so its runs never reached the index.
async function originChannelIds(channelId?: string): Promise<string[]> {
    if (channelId != null) {
        // a run in a project with no channel yet is in one the list has not loaded
        if (!(globalStore.get(channelsAtom) ?? []).some((c) => c.oid === channelId)) {
            await loadChannels();
        }
        return [channelId];
    }
    const rtn = await RpcApi.GetChannelsCommand(TabRpcClient);
    return (rtn.channels ?? []).map((c) => c.oid);
}

// loadOriginRuns reads every channel's runs, or one channel's when a run was just created in it
async function loadOriginRuns(channelId?: string): Promise<void> {
    const ids = await originChannelIds(channelId);
    const lists = await Promise.all(
        ids.map((id) =>
            // only the runs a session started, each goal cut to a line's worth: every channel's whole list (7.8 MB at
            // launch, one goal a 240 KB plan) came here to keep thirty
            RpcApi.GetChannelRunsCommand(TabRpcClient, { channelid: id, originonly: true, goalmax: RUN_GOAL_MAX }).then(
                (rtn) => rtn.runs ?? [],
                () => [] as Run[]
            )
        )
    );
    const found: Record<string, Run> = {};
    for (const run of lists.flat()) {
        if (run.origintabid) {
            found[run.oid] = run;
        }
    }
    globalStore.set(originRunsAtom, (prev) => ({ ...prev, ...found }));
}

// one load and one event subscription however many headers are open
let watchers = 0;
let unwatch: (() => void) | null = null;

export function watchOriginRuns(): () => void {
    if (watchers++ === 0) {
        fireAndForget(() => loadOriginRuns());
        // unscoped: a run created in any project may be this session's
        unwatch = waveEventSubscribeSingle({
            eventType: "run:event",
            handler: (event) => {
                const data = event?.data as RunEventData | undefined;
                if (data?.event?.kind === "run-created" && data.channelid) {
                    fireAndForget(() => loadOriginRuns(data.channelid));
                }
            },
        });
    }
    return () => {
        if (--watchers === 0) {
            unwatch?.();
            unwatch = null;
        }
    };
}

// useRunsStartedBy is the runs this session started with `wsh runs start`, live, the ones still going first
export function useRunsStartedBy(agent: Pick<AgentVM, "id" | "transcriptPath">): Run[] {
    useEffect(() => watchOriginRuns(), []);
    const index = useAtomValue(originRunsAtom);
    const mine = useMemo(() => runsStartedBy(agent, Object.values(index)), [index, agent.id, agent.transcriptPath]);
    const live = useMemo(
        () => atom((get) => mine.map((r) => get(WOS.getWaveObjectAtom<Run>(WOS.makeORef("run", r.oid))) ?? r)),
        [mine]
    );
    const runs = useAtomValue(live);
    return useMemo(() => runsStartedBy(agent, runs), [runs, agent.id, agent.transcriptPath]);
}

/** The runs one conversation started, oldest first, live: those whose origin transcript is `transcriptPath` (a tab spans
 *  `/clear`, resumed sessions and forks, so the transcript, not the tab, says whose they are). Read from the same
 *  origin-run index as `useRunsStartedBy`, so a run with no origin tab is not in it; the brainstorm's run, which a
 *  launcher run has no origin for, is the conversation's to add (`conversationRuns`). */
export function useConversationRuns(transcriptPath: string | undefined): Run[] {
    useEffect(() => watchOriginRuns(), []);
    const index = useAtomValue(originRunsAtom);
    const mine = useMemo(
        () => conversationRuns(transcriptPath, Object.values(index)).map((id) => index[id]),
        [index, transcriptPath]
    );
    const live = useMemo(
        () => atom((get) => mine.map((r) => get(WOS.getWaveObjectAtom<Run>(WOS.makeORef("run", r.oid))) ?? r)),
        [mine]
    );
    return useAtomValue(live);
}

/** The runs a session started as the tree's run chip reads them, by run id: every run the channels list under its tab
 *  (one held in planning, or over with its sessions closed, has no agent in the roster for the lineage to find it by),
 *  with the lineage's own copy of a run it knows, which carries the digest. */
export function useOriginRuns(
    agent: Pick<AgentVM, "id" | "transcriptPath">,
    lineageRuns: Record<string, RunInfo>
): Record<string, OriginRun> {
    const started = useRunsStartedBy(agent);
    // a run's dag loads on first read; dagoref holds its bare id
    const infosAtom = useMemo(
        () =>
            atom((get) => {
                const infos: Record<string, OriginRun> = {};
                for (const run of started) {
                    const dag = run.dagoref
                        ? get(WOS.getWaveObjectAtom<TaskGroup>(WOS.makeORef("dag", run.dagoref)))
                        : undefined;
                    infos[run.oid] = originRunInfo(run, dag);
                }
                return infos;
            }),
        [started]
    );
    const infos = useAtomValue(infosAtom);
    return useMemo(() => ({ ...infos, ...lineageRuns }), [infos, lineageRuns]);
}

/** The name a run's row says it came `from`, while its origin tab is in the roster (originName). A string, so a row
 *  re-renders when the name changes and not on every roster update. */
export function useOriginName(model: AgentsViewModel, originId: string | undefined): string | null {
    const nameAtom = useMemo(() => atom((get) => originName({ originId }, get(model.agentsAtom))), [model, originId]);
    return useAtomValue(nameAtom);
}

/** A click on a session's run chip, through the one router (openTarget): a run that has an agent at work in the roster
 *  focuses that agent, which is its row on the tree; one with none (not started, or its agents gone) opens its sheet. A
 *  queued entry has no target the router knows, so its row is scrolled into view. */
export function openOriginLink(model: AgentsViewModel, target: OriginLinkTarget): void {
    if (target.kind === "queued") {
        document.querySelector(`[data-run-queue-row="${CSS.escape(target.entryId)}"]`)?.scrollIntoView({
            block: "nearest",
        });
        return;
    }
    const focus = runFocusAgent(globalStore.get(model.lineageAtom), globalStore.get(model.agentsAtom), target.runId);
    fireAndForget(() =>
        openTarget(model, focus != null ? { kind: "agent", tabId: focus.id } : { kind: "run", runId: target.runId })
    );
}

/** A click on a run's `from <session>`: the session that started it, focused. */
export function openOriginSession(model: AgentsViewModel, tabId: string): void {
    fireAndForget(() => openTarget(model, { kind: "agent", tabId }));
}
