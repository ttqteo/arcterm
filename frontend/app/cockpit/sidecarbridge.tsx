// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The cockpit's side of the Sidecar window (spec 2026-11-13-sidecar-design.md, section 2): while a Sidecar page is
// live it builds a SidecarSnapshot from the cockpit's own stores and emits it to the `sidecar` window, and it carries out
// each SidecarAct the page sends back. The page keeps no store and boots no cockpit. Mounted once in the cockpit shell,
// beside TrayBridge, which lives as long as arcterm does.
//
// It does no work while no page is live. A page is live from its `hello` until the host's `sidecar:closed`; it
// re-sends `hello` every 2 s until its first snapshot arrives, so either launch order works. The stores it watches are
// agentsAtom, liveLinesByIdAtom (the streams' raw lines: watching their projection would project every chunk even with
// no page live) and sentIdsAtom, and the Cockpit's filters and ~15 s structural clock, since the dashboard
// shows only what the Cockpit's grid shows (sidecarsnapshot.ts wallAgentIds); never the 1 s nowAtom tick (it reads
// `now` once per build): a subscription to the tick would re-emit forever. It never makes the main window stream more
// agents.
//
// Part 2 adds, still only while a page is live (every timer and subscription stops on sidecar:closed, a hold and unmount):
//   - the machine: one GetMachineStatsCommand at hello, then every 5 s, and the memorypressure events between; each
//     reading goes through the strain model's `trackStrain`, and the snapshot carries the rounded figures and the strain;
//   - the heavy agents, only while a strain band exists: by RAM the Consumers reading (loadConsumers every 5 s), by CPU
//     the per-agent CPU reading every 2 s; neither runs while the band is down;
//   - Stop and Sleep from a band row.
// The list holds only agents the main window streams (asking, working, idle within the grace window), and the leads of
// active runs.
//
// Part 3 (spec 2026-12-17-sidecar-simple-design.md) builds the dashboard's snapshot beside the tiles: the Needs you list
// (sidecarneeds.ts), the active runs and their leads, the plan windows, the agents' list, and the `need` act that opens
// a Jarvis row. Its stores rebuild only while a page is live.

import { sidecarShownAtom } from "@/app/cockpit/sidecarshown";
import { getApi } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { entriesToShow } from "@/app/view/agents/agentrowmodel";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { sleepWithConfirm } from "@/app/view/agents/agentsleep";
import type { AgentEntry, AgentVM } from "@/app/view/agents/agentsviewmodel";
import { answerAgentAsk } from "@/app/view/agents/askanswer";
import { attentionAtom, attentionFixtureAtom, loadAttention, splitAttention } from "@/app/view/agents/attentionstore";
import { diffStatsByIdAtom } from "@/app/view/agents/cardgitstore";
import { hiddenAgentIds } from "@/app/view/agents/cockpitsurfacemodel";
import { CONSUMERS_POLL_MS, consumersReadingAtom, loadConsumers } from "@/app/view/agents/consumersstore";
import { idsWithEntriesAtom, liveEntriesFor, liveLinesByIdAtom } from "@/app/view/agents/livetranscriptatoms";
import {
    activeClaudeKeyAtom,
    claudeIdentityAtom,
    planDonuts,
    savedRateLimitsAtom,
} from "@/app/view/agents/ratelimitstore";
import type { Lineage } from "@/app/view/agents/runlineage";
import { openAddress, openTarget } from "@/app/view/jarvis/openref";
import { runAct } from "@/app/view/jarvis/petactrun";
import { queueRows, rowPeekTarget, type PeekRow } from "@/app/view/jarvis/petpeekmodel";
import { petActStateAtom } from "@/app/view/jarvis/petstore";
import { landOn } from "@/app/view/jarvis/returnsurface";
import { isMacOS, isWindows } from "@/util/platformutil";
import { fireAndForget } from "@/util/util";
import { emitTo, listen } from "@tauri-apps/api/event";
import { getAllWindows } from "@tauri-apps/api/window";
import { useEffect } from "react";
import { jobQueueAtom } from "./jobqueuestore";
import {
    CPU_POLL_MS,
    EMPTY_FEED,
    EMPTY_NOTES,
    MACHINE_POLL_MS,
    afterClosed,
    afterEmit,
    afterHello,
    afterMachine,
    applyPressure,
    attachNotes,
    decorateTiles,
    failedAgentIds,
    heavyPolls,
    machineChanged,
    machineOf,
    planChange,
    readingFresh,
    readingOf,
    roundHeavy,
    runBoxesOf,
    runningJobs,
    setNote,
    sleepNote,
    stampSince,
    stopNote,
    strainOf,
    syncNotes,
    usageOf,
    validateAct,
    type FeedState,
    type HeavyNotes,
} from "./sidecarbridgemodel";
import { learnActOf, needActsOf, sidecarNeeds } from "./sidecarneeds";
import { waitingIds } from "./sidecarpagemodel";
import { END_NOTE_MS, endNote, otherKey, pushHistory, readFailure, resourcesOf } from "./sidecarresources";
import { listTiles, scopeTiles, sidecarSnapshot, wallAgentIds, type CockpitScope } from "./sidecarsnapshot";
import {
    EMPTY_TRACK,
    heavyAgents,
    strainBy,
    strainNow,
    trackStrain,
    type MachineReading,
    type StrainTrack,
} from "./sidecarstrainmodel";
import {
    SIDECAR_ACT_EVENT,
    SIDECAR_CLOSED_EVENT,
    SIDECAR_MACHINE_EVENT,
    SIDECAR_SNAPSHOT_EVENT,
    type SidecarAct,
    type SidecarResourcePoint,
    type SidecarSnapshot,
    type SidecarStrain,
    type SidecarUsage,
} from "./sidecartypes";
import { showMain } from "./traybridge";

// the window label src-tauri/src/sidecar.rs gives the page
const SIDECAR_LABEL = "sidecar";

declare global {
    interface Window {
        // DEV test seams for the sidecar-full and sidecar-small CDP scenarios; all are compiled out of a production build
        // every act the bridge received, in order, valid or not
        __sidecarActs?: unknown[];
        // true: the bridge is not live (it emits nothing) and ignores hello, so the page stays on its waiting state;
        // clearing it lets the next hello through
        __sidecarHold?: boolean;
        // a machine reading used in place of the machine read and the memorypressure event while it is set
        __sidecarMachine?: MachineStatsData;
        // the heavy-agent readings used in place of the consumers and CPU polls while it is set; with it set a stop or
        // sleep act is logged in __sidecarActs and not run, and the row's note reads "Not run (fixture)"
        __sidecarHeavy?: { consumers?: CommandGetConsumersRtnData; agentcpu?: AgentCpuData };
        // the plan windows used in place of the ones read from the rate limits while it is set
        __sidecarUsage?: SidecarUsage;
        // re-reads the seams and rebuilds now, so a scenario needs no 5 s wait
        __sidecarRefresh?: () => Promise<void>;
        // starts the strain track over and pushes these readings through it in order, then rebuilds: the scenario feeds
        // 27 readings 5 s apart ending now to reach the 120 s CPU streak without waiting
        __sidecarFeed?: (readings: MachineReading[]) => void;
        // Needs you rows from Jarvis in place of the live attentionAtom while it is set (it sets attentionFixtureAtom; null:
        // back to the live list), then rebuilds now: the scenarios show a gate, a failed run and a due chunk with it
        __sidecarAttention?: (items: AttentionItem[] | null) => void;
        // a lineage in place of lineageAtom's while it is set (null: back to the live one), then rebuilds now. A fixture
        // roster has no server run in lineageAtom, so a scenario could show no run, lead or worker without it. The runs,
        // the list's scope and hiddenAgentIds all read it, so a fixture's leads and workers go through the real rules;
        // each run box's `failed` is derived from the needs, as it is for a real run
        __sidecarLineage?: (lineage: Lineage | null) => void;
    }
}

// the resource panel's poll: the Resource Manager's own pace (resmonstore.ts), and its timeout
const RESOURCES_POLL_MS = 2000;
const RESOURCES_RPC_TIMEOUT_MS = 5000;

function log(msg: string): void {
    getApi().sendLog(`[sidecar] ${msg}`);
}

function platformName(): "windows" | "macos" | "other" {
    return isWindows() ? "windows" : isMacOS() ? "macos" : "other";
}

export function SidecarBridge({ model }: { model: AgentsViewModel }) {
    useEffect(() => {
        let mounted = true;
        let live = false;
        let feed: FeedState = EMPTY_FEED;
        let timer: ReturnType<typeof setTimeout> | null = null;

        // The machine and the strain band (decisions 8 to 11).
        let stats: MachineStatsData | null = null; // the last poll, with memorypressure events laid over it
        let track: StrainTrack = EMPTY_TRACK;
        let notes: HeavyNotes = EMPTY_NOTES;
        let cpuReading: { data: AgentCpuData; at: number } | null = null;
        let polls = heavyPolls(null);
        let machineTimer: ReturnType<typeof setInterval> | null = null;
        let offPressure: (() => void) | null = null;
        let consumersTimer: ReturnType<typeof setInterval> | null = null;
        let cpuTimer: ReturnType<typeof setInterval> | null = null;
        // The resource panel (the page's machine figures, clicked): polled only while the page has it open.
        // `ask` is the page's opening number, sent back on the resources so the page can tell them from a closed one's
        let resPanel: { pids: number[]; ask?: number } | null = null;
        let resReading: ResMonSnapshotData | null = null;
        // the machine's readings for the charts, the last 5 minutes; kept only while the band or the panel shows
        let resHistory: SidecarResourcePoint[] = [];
        let resTimer: ReturnType<typeof setInterval> | null = null;
        // a read is out: the next tick skips, so reads slower than the poll (a busy backend) never stack up behind it, as
        // resmonstore.ts's poll does
        let resInFlight = false;
        // why the last read failed, until one succeeds: the panel says it instead of measuring on forever
        let resFailed: string | null = null;
        // what an End task came to, by the other app's row key, each until its timer drops it
        const endNotes = new Map<string, string>();
        const endNoteTimers = new Map<string, ReturnType<typeof setTimeout>>();
        // the page is hidden (it said so): nothing is built or sent until it shows again. Each snapshot is parsed and
        // drawn in Sidecar's own WebContent process, whose heap climbs with them (95 to 110 MB on a Mac, 2026-11-18)
        let hidden = false;
        // what the main window's stores read to know Sidecar's wall is on a screen (sidecarshown.ts)
        const syncShown = () => globalStore.set(sidecarShownAtom, live && !hidden);

        // The dashboard (plan Task 4): what waits on you, the active run and who leads it.
        // the Jarvis rows' peek rows of the last build, by need key: a `need` act opens the target the tray's peek opens
        let peekRows = new Map<string, PeekRow>();
        // the Jarvis items of the last build, by key: a learned rule's Accept and Dismiss decide its learnid
        let jarvisItems = new Map<string, AttentionItem>();
        // what an act pressed on a Jarvis row came to when it did not settle the row, by need key, each until its timer
        const needNotes = new Map<string, string>();
        const needNoteTimers = new Map<string, ReturnType<typeof setTimeout>>();
        // a tile with no state clock is dated by the first build that saw it, so its need row does not change every build
        let needSince = new Map<string, number>();
        // the DEV lineage seam: a fixture's runs, leads and workers in place of the live lineage
        let lineageSeamValue: Lineage | null = null;
        // a poll that keeps failing logs once, not every 2 s; a success lets the next failure log again
        const failedLogged = new Set<string>();
        const failure = (what: string, e: unknown) => {
            if (!failedLogged.has(what)) {
                failedLogged.add(what);
                log(`${what} failed: ${e instanceof Error ? e.message : String(e)}`);
            }
        };
        const recovered = (what: string) => failedLogged.delete(what);

        const cancelTimer = () => {
            if (timer != null) {
                clearTimeout(timer);
                timer = null;
            }
        };
        const machineSeam = (): MachineStatsData | null =>
            import.meta.env.DEV ? (window.__sidecarMachine ?? null) : null;
        const heavySeam = () => (import.meta.env.DEV ? (window.__sidecarHeavy ?? null) : null);

        const stopResources = () => {
            if (resTimer != null) {
                clearInterval(resTimer);
                resTimer = null;
            }
            resPanel = null;
            resReading = null;
            resHistory = [];
            resFailed = null;
            endNoteTimers.forEach((t) => clearTimeout(t));
            endNoteTimers.clear();
            endNotes.clear();
        };

        // Stops every timer and subscription of the machine and the heavy polls and forgets what they read: the page is
        // gone (or held), and the next one starts from nothing.
        const stopFeeds = () => {
            if (machineTimer != null) {
                clearInterval(machineTimer);
                machineTimer = null;
            }
            offPressure?.();
            offPressure = null;
            if (consumersTimer != null) {
                clearInterval(consumersTimer);
                consumersTimer = null;
            }
            if (cpuTimer != null) {
                clearInterval(cpuTimer);
                cpuTimer = null;
            }
            stats = null;
            track = EMPTY_TRACK;
            notes = EMPTY_NOTES;
            cpuReading = null;
            polls = heavyPolls(null);
            failedLogged.clear();
            stopResources();
        };

        const held = () => import.meta.env.DEV && window.__sidecarHold === true;
        // a hold makes the bridge not live, not only deaf to hello: a snapshot sent mid-hold would overwrite the waiting
        // state the scenario is shooting
        const isLive = () => {
            if (held()) {
                live = false;
                syncShown();
                cancelTimer();
                stopFeeds();
                return false;
            }
            return live;
        };

        // the roster's blockId of a tile, what Stop and the CPU reading name an agent by
        const blockIds = () => new Map(globalStore.get(model.agentsAtom).map((a) => [a.id, a.blockId]));

        // the heavy rows by the band's measure, from a fresh reading (a reading a panel took an hour ago names no one)
        const heavyRows = (by: "ram" | "cpu", tiles: SidecarSnapshot["tiles"]) => {
            const seam = heavySeam();
            let consumers: CommandGetConsumersRtnData | null = null;
            let cpu: AgentCpuData | null = null;
            if (seam != null) {
                consumers = seam.consumers ?? null;
                cpu = seam.agentcpu ?? null;
            } else {
                const now = Date.now();
                const r = globalStore.get(consumersReadingAtom);
                consumers = readingFresh(r.lastOkMs, now) ? r.data : null;
                cpu = cpuReading != null && readingFresh(cpuReading.at, now) ? cpuReading.data : null;
            }
            const blocks = blockIds();
            // the notes go on after they are synced to the rows, so heavyAgents gets none
            return heavyAgents(by, tiles, consumers, cpu, (id) => blocks.get(id), {});
        };

        // the Cockpit's own filters, read where its surface keeps them (cockpitsurface.tsx), and the runs and who needs
        // you, which decide whose line the list keeps (sidecarsnapshot.ts wallAgentIds)
        const cockpitScope = (agents: AgentVM[], lineage: Lineage, needsYou: ReadonlySet<string>): CockpitScope => ({
            now: globalStore.get(model.structuralNowAtom),
            dismissed: globalStore.get(model.dismissedAtom),
            backgrounded: globalStore.get(model.backgroundedIdsAtom),
            projectFilter: globalStore.get(model.projectFilterAtom),
            liveOnly: globalStore.get(model.liveOnlyAtom),
            hidden: hiddenAgentIds(agents, globalStore.get(idsWithEntriesAtom), lineage),
            lineage,
            needsYou,
        });

        // the runs and who works for them: the seam's lineage (DEV), else the live one
        const lineageNow = (): Lineage =>
            (import.meta.env.DEV ? lineageSeamValue : null) ?? globalStore.get(model.lineageAtom);

        const assemble = (): SidecarSnapshot => {
            const agents = globalStore.get(model.agentsAtom);
            const base = sidecarSnapshot(agents, globalStore.get(model.sentIdsAtom), globalStore.get(model.nowAtom));

            // ---- what waits on you (decisions 3 and 4)
            const attention =
                (import.meta.env.DEV ? globalStore.get(attentionFixtureAtom) : null) ?? globalStore.get(attentionAtom);
            const jarvis = splitAttention(attention).jarvis;
            // the full last message, not the tile's cut rows: only a finished agent can have a question row
            const byId = new Map(agents.map((a) => [a.id, a]));
            const entriesById: Record<string, AgentEntry[]> = {};
            for (const t of base.tiles) {
                if (t.state === "review" || t.state === "idle") {
                    entriesById[t.id] = entriesToShow(liveEntriesFor(t.id) ?? [], byId.get(t.id)?.previousInfo);
                }
            }
            const stamped = stampSince(base.tiles, needSince, base.now);
            needSince = stamped.seen;
            peekRows = new Map(queueRows(jarvis, agents).map((r) => [r.key, r]));
            jarvisItems = new Map(jarvis.map((i) => [i.key, i]));
            const needs = sidecarNeeds({ tiles: stamped.tiles, entriesById, jarvis, now: base.now }).map((n) => {
                if (n.kind !== "jarvis") {
                    return n;
                }
                const acts = needActsOf(peekRows.get(n.key), jarvisItems.get(n.key));
                const note = needNotes.get(n.key);
                return { ...n, ...(acts.length > 0 ? { acts } : {}), ...(note != null ? { note } : {}) };
            });

            // ---- the runs: every active run, newest first, each with the lead the roster has for it
            const itemByKey = new Map(jarvis.map((i) => [i.key, i]));
            const lineage = lineageNow();
            const runs = runBoxesOf(lineage, agents, needs, itemByKey);
            // a failed run's lead and a failed task's worker say `failed` in the list
            const failed = failedAgentIds(runs, needs, itemByKey, lineage, agents);

            // ---- the agents' list: the Cockpit's scope, the leads of active runs, a run's workers only while they
            // need you (they ask, have a question row, or failed)
            const waiting = waitingIds(needs);
            const decorated = decorateTiles(base.tiles, { failed, diffs: globalStore.get(diffStatsByIdAtom) });
            const needsYou = new Set([...waiting, ...decorated.filter((t) => t.failed === true).map((t) => t.id)]);
            const shown = scopeTiles(
                { ...base, tiles: decorated },
                wallAgentIds(agents, cockpitScope(agents, lineage, needsYou))
            );
            const runLeads = new Set(runs.flatMap((r) => (r.leadId != null ? [r.leadId] : [])));
            const list = listTiles(shown.tiles, waiting, runLeads);

            // ---- the plan rings (decision 7)
            const usage =
                (import.meta.env.DEV ? window.__sidecarUsage : undefined) ??
                usageOf(
                    planDonuts(
                        agents,
                        globalStore.get(savedRateLimitsAtom),
                        globalStore.get(activeClaudeKeyAtom),
                        globalStore.get(claudeIdentityAtom),
                        base.now
                    )
                );

            const state = strainNow(track);
            let strain: SidecarStrain | undefined;
            if (state != null) {
                const rows = heavyRows(strainBy(state), base.tiles);
                notes = syncNotes(
                    notes,
                    state.level,
                    rows.map((r) => r.id)
                );
                strain = strainOf(
                    state,
                    base.counts.working,
                    runningJobs(globalStore.get(jobQueueAtom)),
                    attachNotes(roundHeavy(rows), notes.byId)
                );
            } else {
                notes = syncNotes(notes, null, []);
            }
            // The list draws what the Cockpit's grid shows, with no limit; the band
            // above ranked the whole roster, idle agents included, since an idle agent holding memory is the one to put to
            // sleep. `counts` stays the whole roster's.
            return {
                now: base.now,
                counts: base.counts,
                tiles: list,
                needs,
                ...(runs.length > 0 ? { runs } : {}),
                usage,
                ...(stats != null ? { machine: machineOf(stats, platformName()) } : {}),
                ...(strain != null ? { strain } : {}),
                ...(resPanel != null
                    ? {
                          resources: {
                              ...resourcesOf(resReading, resPanel.pids, resHistory, endNotes, resFailed),
                              ...(resPanel.ask != null ? { ask: resPanel.ask } : {}),
                          },
                      }
                    : {}),
            };
        };

        // the heavy polls the band needs now: started when a strain band appears, stopped when it goes or its measure moves
        const syncPolls = () => {
            polls = heavyPolls(strainNow(track));
            if (polls.consumers && consumersTimer == null) {
                consumersTimer = setInterval(() => void pollConsumers(), CONSUMERS_POLL_MS);
                void pollConsumers();
            } else if (!polls.consumers && consumersTimer != null) {
                clearInterval(consumersTimer);
                consumersTimer = null;
            }
            if (polls.cpu && cpuTimer == null) {
                cpuTimer = setInterval(() => void pollCpu(), CPU_POLL_MS);
                void pollCpu();
            } else if (!polls.cpu && cpuTimer != null) {
                clearInterval(cpuTimer);
                cpuTimer = null;
            }
            if (!polls.cpu) {
                cpuReading = null;
            }
        };

        // a build and the polls it starts: the ones the band needs
        const build = (): SidecarSnapshot => {
            const snap = assemble();
            syncPolls();
            return snap;
        };

        const send = (snap: SidecarSnapshot) => {
            feed = afterEmit(snap, Date.now());
            emitTo(SIDECAR_LABEL, SIDECAR_SNAPSHOT_EVENT, snap).catch((e) => log(`snapshot not sent: ${String(e)}`));
        };

        // a store changed: the trailing emit of a throttled burst builds its own fresh snapshot when it fires
        function onChange(): void {
            if (!isLive() || hidden) {
                return;
            }
            const snap = build();
            const step = planChange(feed, snap, timer != null, Date.now());
            switch (step.kind) {
                case "emit":
                    cancelTimer();
                    send(snap);
                    return;
                case "later":
                    timer = setTimeout(() => {
                        timer = null;
                        onChange();
                    }, step.delayMs);
                    return;
                case "none":
                    // the dashboard is as sent; new machine figures go alone (a trailing emit, when one is due, carries them)
                    if (timer == null && machineChanged(feed, snap.machine)) {
                        const machine = snap.machine!;
                        feed = afterMachine(feed, machine);
                        emitTo(SIDECAR_LABEL, SIDECAR_MACHINE_EVENT, machine).catch((e) =>
                            log(`machine figures not sent: ${String(e)}`)
                        );
                    }
                    return;
            }
        }

        // ---- the machine ----
        const takeStats = (s: MachineStatsData) => {
            stats = s;
            track = trackStrain(track, readingOf(s, Date.now()));
            onChange();
        };

        const readMachine = async (): Promise<void> => {
            const seam = machineSeam();
            if (seam != null) {
                takeStats(seam);
                return;
            }
            try {
                const s = await RpcApi.GetMachineStatsCommand(TabRpcClient);
                recovered("machine read");
                // dropped when the page closed while the read was out, or a seam took over
                if (machineTimer != null && machineSeam() == null) {
                    takeStats(s);
                }
            } catch (e) {
                failure("machine read", e);
            }
        };

        const startMachine = () => {
            if (machineTimer != null) {
                return;
            }
            machineTimer = setInterval(() => void readMachine(), MACHINE_POLL_MS);
            offPressure = waveEventSubscribeSingle({
                eventType: "memorypressure",
                handler: (e) => {
                    if (machineSeam() != null) {
                        return;
                    }
                    // laid over the last poll, so the reading it makes carries that poll's CPU and total
                    const next = applyPressure(stats, e.data as MemoryPressureData);
                    if (next != null) {
                        takeStats(next);
                    }
                },
            });
            void readMachine();
        };

        // ---- the heavy agents ----
        async function pollConsumers(): Promise<void> {
            if (heavySeam() != null) {
                return;
            }
            // loadConsumers keeps its own failure in consumersReadingAtom; the stale reading is refused by readingFresh
            await loadConsumers();
        }

        async function pollCpu(): Promise<void> {
            if (heavySeam() != null) {
                return;
            }
            try {
                const data = await RpcApi.AgentCpuCommand(TabRpcClient);
                recovered("agent CPU read");
                // dropped when the band went down while the read was out
                if (polls.cpu) {
                    cpuReading = { data, at: Date.now() };
                    onChange();
                }
            } catch (e) {
                failure("agent CPU read", e);
            }
        }

        // after a Stop: read again what the band measures by, so the row's process is gone at once
        const refreshHeavy = async () => {
            if (polls.consumers) {
                await pollConsumers();
            }
            if (polls.cpu) {
                await pollCpu();
            }
        };

        // a Stop or Sleep outcome onto the row it was pressed on
        const noteRow = (id: string, note: string) => {
            notes = setNote(notes, id, note);
            onChange();
        };

        const hello = () => {
            if (held()) {
                return;
            }
            live = true;
            // a page that loads is shown; a hidden one says so after its first snapshot
            hidden = false;
            syncShown();
            // a reloaded or reopened page has none of the last snapshot: this one goes out even if nothing changed
            feed = afterHello(feed);
            // a reloaded page starts with its resource panel shut: it says so again if it opens it
            stopResources();
            cancelTimer();
            send(build());
            startMachine();
        };

        // the Resource Manager's snapshot with the processes outside arcterm; the backend samples them only while asked
        const pollResources = async (): Promise<void> => {
            if (resInFlight) {
                return;
            }
            resInFlight = true;
            try {
                const snap = await RpcApi.ResMonSnapshotCommand(
                    TabRpcClient,
                    { others: true },
                    { timeout: RESOURCES_RPC_TIMEOUT_MS }
                );
                recovered("resources read");
                // dropped when the panel closed while the read was out
                if (resPanel != null) {
                    resReading = snap ?? null;
                    resHistory = pushHistory(resHistory, resReading);
                    resFailed = null;
                    onChange();
                }
            } catch (e) {
                failure("resources read", e);
                // the last reading stays drawn; with none yet, the panel says why instead of measuring
                const why = readFailure(e);
                if (resPanel != null && resFailed !== why) {
                    resFailed = why;
                    onChange();
                }
            } finally {
                resInFlight = false;
            }
        };

        // an End task's outcome onto its row, for END_NOTE_MS
        const noteApp = (key: string, note: string) => {
            clearTimeout(endNoteTimers.get(key));
            endNotes.set(key, note);
            endNoteTimers.set(
                key,
                setTimeout(() => {
                    endNoteTimers.delete(key);
                    endNotes.delete(key);
                    onChange();
                }, END_NOTE_MS)
            );
            onChange();
        };

        // an act's failure onto the row it was pressed on, for END_NOTE_MS
        const noteNeed = (key: string, note: string) => {
            clearTimeout(needNoteTimers.get(key));
            needNotes.set(key, note);
            needNoteTimers.set(
                key,
                setTimeout(() => {
                    needNoteTimers.delete(key);
                    needNotes.delete(key);
                    onChange();
                }, END_NOTE_MS)
            );
            onChange();
        };

        // A Jarvis row's button: a learned rule's Accept or Dismiss (the Needs you strip's LearnDecideCommand), else the
        // tray peek's own act for the item, run as the peek runs it. An act that leaves for the main window (Open, Work
        // on) raises it; one that settles in place (Accept, Approve, Retry, Land again or Land anyway, Next week) reloads
        // the attention, which drops the row, or puts its error on the row.
        const runNeedAct = async (key: string, actId: string): Promise<void> => {
            const learn = learnActOf(actId);
            if (learn != null) {
                const learnId = jarvisItems.get(key)?.learnid;
                if (learnId == null) {
                    noteNeed(key, "Couldn't decide it: the rule is gone");
                    return;
                }
                try {
                    await RpcApi.LearnDecideCommand(TabRpcClient, { id: learnId, accept: learn.accept });
                    await loadAttention();
                } catch (e) {
                    noteNeed(key, e instanceof Error ? e.message : String(e));
                }
                return;
            }
            const row = peekRows.get(key);
            const act = [row?.primary, ...(row?.links ?? []), ...(row?.answers ?? [])].find((a) => a?.id === actId);
            if (act == null) {
                noteNeed(key, "Couldn't do it: the item changed");
                return;
            }
            const leaves = act.verb === "open" || act.verb === "work-on" || act.verb === "open-brief";
            try {
                await runAct(model, act);
            } catch (e) {
                noteNeed(key, e instanceof Error ? e.message : String(e));
                return;
            }
            // runAct puts a failure on the act (the peek shows it there): Sidecar shows it on the row
            const state = globalStore.get(petActStateAtom)[act.id];
            if (state?.status === "error") {
                noteNeed(key, state.text ?? "Couldn't do it");
            }
            if (leaves) {
                await showMain(model);
            }
        };

        const carryOut = (act: SidecarAct) => {
            switch (act.kind) {
                case "resources":
                    if (!act.open) {
                        stopResources();
                        onChange();
                        return;
                    }
                    resPanel = { pids: act.pids, ...(act.ask != null ? { ask: act.ask } : {}) };
                    if (resTimer == null) {
                        resTimer = setInterval(() => void pollResources(), RESOURCES_POLL_MS);
                        void pollResources();
                    }
                    // the panel shows at once, measuring until the first reading lands
                    onChange();
                    return;
                case "hello":
                    hello();
                    return;
                case "visible":
                    hidden = !act.visible;
                    syncShown();
                    cancelTimer();
                    if (!hidden && isLive()) {
                        // what changed while it was hidden was never sent: this one goes out even if the last did not change
                        feed = afterHello(feed);
                        send(build());
                    }
                    return;
                case "open":
                    fireAndForget(async () => {
                        const result = await openTarget(model, { kind: "agent", tabId: act.id });
                        if (result.ok === false) {
                            log(`open ${act.id} failed: ${result.message}`);
                        }
                        // raised either way: a failed open says why in a toast of the main window
                        await showMain(model);
                    });
                    return;
                case "need": {
                    // a Jarvis row: the target the tray's peek row opens (its escort), through the router the tray uses
                    const target = rowPeekTarget(peekRows.get(act.key));
                    if (target == null) {
                        log(`need ${act.key} has no target to open`);
                        return;
                    }
                    fireAndForget(async () => {
                        const result = await openAddress(model, target.ref, { anchor: target.anchor });
                        if (result.ok === false) {
                            log(`need ${act.key} failed: ${result.message}`);
                        }
                        // raised either way: a failed open says why in a toast of the main window
                        await showMain(model);
                    });
                    return;
                }
                case "answer": {
                    // act.key is the ask the page showed: a newer ask the throttle has not sent yet takes nothing
                    const sent = answerAgentAsk(model, act.id, { 0: new Set([act.option]) }, {}, act.key);
                    if (!sent) {
                        log(
                            `answer ${act.option + 1} to ${act.id} refused: nothing sent (the agent is gone, its ask was already answered or changed, or it has no ask to answer)`
                        );
                    }
                    return;
                }
                case "stop":
                    fireAndForget(async () => {
                        if (heavySeam() != null) {
                            noteRow(act.id, "Not run (fixture)");
                            return;
                        }
                        const block = blockIds().get(act.id);
                        if (block == null) {
                            noteRow(act.id, "Couldn't stop it: the agent has no terminal");
                            return;
                        }
                        try {
                            await RpcApi.StopProcessCommand(TabRpcClient, { blockid: block, pid: act.pid });
                        } catch (e) {
                            noteRow(act.id, stopNote(e));
                        }
                        await refreshHeavy();
                    });
                    return;
                case "needact":
                    fireAndForget(() => runNeedAct(act.key, act.act));
                    return;
                case "run":
                    fireAndForget(async () => {
                        if (act.id == null) {
                            // the runs live in Jarvis: the rows Sidecar left out are there
                            landOn(model.surfaceAtom, "jarvis");
                        } else {
                            const result = await openTarget(model, { kind: "run", runId: act.id });
                            if (result.ok === false) {
                                log(`open run ${act.id} failed: ${result.message}`);
                            }
                        }
                        // raised either way: a failed open says why in a toast of the main window
                        await showMain(model);
                    });
                    return;
                case "endapp": {
                    const key = otherKey(act.name);
                    const count = resReading?.others?.find((o) => otherKey(o.name) === key)?.count;
                    fireAndForget(async () => {
                        let rtn: ResMonKillRtnData | null = null;
                        try {
                            rtn = await RpcApi.ResMonEndAppCommand(TabRpcClient, { name: act.name });
                        } catch (e) {
                            log(`end ${act.name} failed: ${e instanceof Error ? e.message : String(e)}`);
                        }
                        const note = endNote(rtn, count);
                        if (note != null) {
                            noteApp(key, note);
                        }
                        // the row leaves (or shows what is left) at once, not at the next 2 s poll
                        if (resPanel != null) {
                            await pollResources();
                        }
                    });
                    return;
                }
                case "sleep":
                    fireAndForget(async () => {
                        if (heavySeam() != null) {
                            noteRow(act.id, "Not run (fixture)");
                            return;
                        }
                        const vm = globalStore.get(model.agentsAtom).find((a) => a.id === act.id);
                        if (vm == null) {
                            noteRow(act.id, "Couldn't put it to sleep: the agent is gone");
                            return;
                        }
                        const outcome = await sleepWithConfirm({ id: vm.id, name: vm.name });
                        noteRow(act.id, sleepNote(outcome));
                        if (outcome === "asked") {
                            // the confirm opened in the main window: bring it up
                            await showMain(model);
                        }
                    });
                    return;
            }
        };

        const onAct = (raw: unknown) => {
            if (import.meta.env.DEV) {
                (window.__sidecarActs ??= []).push(raw);
            }
            const check = validateAct(raw, feed.lastSent);
            if (check.ok === false) {
                log(`act refused: ${check.reason}`);
                return;
            }
            carryOut(check.act);
        };

        // The page sends hello only until its first snapshot, so a main window that reloads (a dev full reload, a
        // scenario's teardown) while Sidecar stays open would hear none, and Sidecar would keep its last snapshot,
        // stale. One look for the window at mount stands in for that hello. A page still loading misses this emit and
        // its own hello loop answers it.
        fireAndForget(async () => {
            const windows = await getAllWindows();
            if (mounted && windows.some((w) => w.label === SIDECAR_LABEL)) {
                hello();
            }
        });

        if (import.meta.env.DEV) {
            window.__sidecarRefresh = async () => {
                await readMachine();
                await refreshHeavy();
                onChange();
            };
            window.__sidecarFeed = (readings) => {
                // from nothing: the track ignores a reading older than the last it took, so feeding on top of the live
                // track would drop these
                track = EMPTY_TRACK;
                for (const r of readings) {
                    track = trackStrain(track, r);
                }
                onChange();
            };
            window.__sidecarAttention = (items) => {
                globalStore.set(attentionFixtureAtom, items);
                onChange();
            };
            window.__sidecarLineage = (lineage) => {
                lineageSeamValue = lineage;
                onChange();
            };
        }

        const offs = [
            globalStore.sub(model.agentsAtom, onChange),
            globalStore.sub(liveLinesByIdAtom, onChange),
            globalStore.sub(model.sentIdsAtom, onChange),
            // the Cockpit's filters, and its ~15 s clock that ends a just-finished agent's grace window; a rebuild that
            // changes no tile sends nothing (planChange)
            globalStore.sub(model.dismissedAtom, onChange),
            globalStore.sub(model.backgroundedIdsAtom, onChange),
            globalStore.sub(model.projectFilterAtom, onChange),
            globalStore.sub(model.liveOnlyAtom, onChange),
            globalStore.sub(model.structuralNowAtom, onChange),
            // the heavy readings and the running jobs only matter to a band that exists
            globalStore.sub(consumersReadingAtom, () => {
                if (polls.consumers) {
                    onChange();
                }
            }),
            globalStore.sub(jobQueueAtom, () => {
                if (polls.consumers || polls.cpu) {
                    onChange();
                }
            }),
            // the dashboard's sources: what Jarvis holds for you (the live list, and the DEV fixture over it), the runs
            // and their leads, the lines a finished agent's work changed, and the plan windows; each rebuilds only while a
            // page is live (onChange), and a rebuild that changes nothing sends nothing (planChange)
            globalStore.sub(attentionAtom, onChange),
            ...(import.meta.env.DEV ? [globalStore.sub(attentionFixtureAtom, onChange)] : []),
            globalStore.sub(model.lineageAtom, onChange),
            globalStore.sub(diffStatsByIdAtom, onChange),
            globalStore.sub(savedRateLimitsAtom, onChange),
        ];
        const listeners = [
            listen<unknown>(SIDECAR_ACT_EVENT, (e) => onAct(e.payload)),
            listen(SIDECAR_CLOSED_EVENT, () => {
                live = false;
                syncShown();
                feed = afterClosed();
                cancelTimer();
                stopFeeds();
            }),
        ];
        return () => {
            mounted = false;
            globalStore.set(sidecarShownAtom, false);
            cancelTimer();
            stopFeeds();
            needNoteTimers.forEach((t) => clearTimeout(t));
            needNoteTimers.clear();
            if (import.meta.env.DEV) {
                delete window.__sidecarRefresh;
                delete window.__sidecarFeed;
                delete window.__sidecarAttention;
                delete window.__sidecarLineage;
            }
            offs.forEach((off) => off());
            listeners.forEach((p) => void p.then((off) => off()));
        };
    }, [model]);

    return null;
}
