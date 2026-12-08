// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the cockpit's webview holds, written to waveapp.log three minutes after launch and every ten minutes after: the
// mounted terminals with the lines in each buffer, the wave objects the cache holds by type, the DOM's size, the runs and
// transcripts the stores hold, and the event subscriptions and open RPCs. The first sits beside wavesrv's launch-load
// summary (pkg/loadledger), which counts what was sent; this counts what was kept. The webview held ~600 MB of JS within
// three minutes on 2026-11-29, and its JS grew from 882 to 1205 MB over the next 30 minutes of use (2026-11-30): the
// later censuses show which count grows with it. No profiler reaches a release WKWebView.

import { allRunsAtom } from "@/app/cockpit/palette-data";
import { globalStore } from "@/app/store/jotaiStore";
import { cachedObjectCounts } from "@/app/store/wos";
import { eventSubjectCounts } from "@/app/store/wps";
import { DefaultRouter, TabRpcClient } from "@/app/store/wshrpcutil";
import { activeChannelRunsAtom } from "@/app/view/agents/channelsstore";
import { liveEntriesByIdAtom } from "@/app/view/agents/livetranscriptatoms";
import { projectRunsAtom } from "@/app/view/agents/projecthistorystore";
import { originRunCount } from "@/app/view/agents/runoriginstore";
import { parentTailCounts } from "@/app/view/agents/subagentsstore";
import { recordRunsAtom } from "@/app/view/jarvis/jarvissubjectstore";
import { mountedTerminals } from "@/app/view/term/termwrap";

/** When the first census is taken: as wavesrv's ledger window closes. */
export const LAUNCH_CENSUS_MS = 3 * 60 * 1000;
/** How often a census is taken after the first. */
export const CENSUS_EVERY_MS = 10 * 60 * 1000;

// xterm keeps each buffer cell as three 32-bit words
const BYTES_PER_CELL = 12;

export interface CensusTerm {
    blockId: string;
    cols: number;
    lines: number;
    renderer: string;
}

/** Pure: the census's log lines, the terminals biggest first. `runs` is how many runs each store holds, `transcripts`
 *  how much transcript each store that keeps one holds. */
export function formatCensus(
    terms: CensusTerm[],
    objects: Record<string, number>,
    domNodes: number,
    runs: Record<string, number> = {},
    transcripts: Record<string, string> = {}
): string[] {
    const cells = (t: CensusTerm) => t.cols * t.lines;
    const mb = (n: number) => (n / (1 << 20)).toFixed(1);
    const totalBytes = terms.reduce((s, t) => s + cells(t) * BYTES_PER_CELL, 0);
    const webgl = terms.filter((t) => t.renderer === "webgl").length;
    const objs = Object.entries(objects)
        .sort((a, b) => b[1] - a[1])
        .map(([k, n]) => `${k}=${n}`)
        .join(" ");
    const runList = Object.entries(runs)
        .map(([k, n]) => `${k}=${n}`)
        .join(" ");
    const out = [
        `[census] ${terms.length} terminals (${webgl} webgl), buffers ~${mb(totalBytes)} MB; objects ${objs || "none"}; dom ${domNodes} nodes`,
    ];
    if (runList !== "") {
        out.push(`[census] runs held: ${runList}`);
    }
    const trList = Object.entries(transcripts)
        .map(([k, v]) => `${k}=${v}`)
        .join(" ");
    if (trList !== "") {
        out.push(`[census] transcripts held: ${trList}`);
    }
    for (const t of [...terms].sort((a, b) => cells(b) - cells(a))) {
        out.push(
            `[census] term ${t.blockId.slice(0, 8)} ${t.cols}x${t.lines} lines ~${mb(cells(t) * BYTES_PER_CELL)} MB ${t.renderer}`
        );
    }
    return out;
}

export interface CensusWiring {
    events: number; // event types with a subscriber
    handlers: number; // handlers across them
    files: number; // open file subjects
    openRpcs: number; // the tab client's calls awaiting an answer or still streaming
    routedRpcs: number; // the router's calls in flight
    routes: number; // routes the router holds
    openCommands?: string[]; // the command of each open call, so a count that keeps growing names what holds it
}

// "streamagenttranscript 3, consult 1": the open calls by command, most first
function commandCounts(commands: string[]): string {
    const counts = new Map<string, number>();
    for (const c of commands) {
        counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    return [...counts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([c, n]) => `${c} ${n}`)
        .join(", ");
}

/** Pure: the census's heading line, minutes since launch, and its wiring line. */
export function formatWiring(minutes: number, w: CensusWiring): string[] {
    const open = w.openCommands?.length ? `${w.openRpcs} (${commandCounts(w.openCommands)})` : `${w.openRpcs}`;
    return [
        `[census] at ${minutes}m`,
        `[census] wiring: events ${w.events} (handlers ${w.handlers}), file subjects ${w.files}, open rpcs ${open}, routed rpcs ${w.routedRpcs}, routes ${w.routes}`,
    ];
}

function wiring(): CensusWiring {
    const ev = eventSubjectCounts();
    return {
        ...ev,
        openRpcs: TabRpcClient?.openRpcs.size ?? 0,
        openCommands: [...(TabRpcClient?.openRpcs.values() ?? [])].map((e) => e.command),
        routedRpcs: DefaultRouter?.rpcMap.size ?? 0,
        routes: DefaultRouter?.routeMap.size ?? 0,
    };
}

// how many runs each store that keeps them holds
function runsHeld(): Record<string, number> {
    const history = [...projectRunsAtom.getParams()].reduce(
        (s, path) => s + (globalStore.get(projectRunsAtom(path)).runs?.length ?? 0),
        0
    );
    const records = Object.values(globalStore.get(recordRunsAtom)).reduce((s, l) => s + l.length, 0);
    return {
        origin: originRunCount(),
        history,
        palette: globalStore.get(allRunsAtom).length,
        records,
        channel: globalStore.get(activeChannelRunsAtom).length,
    };
}

// how much transcript the stores that keep one hold, as agents/items: Chat's live entries per agent, and the parent
// windows the subagent refresh reads (subagentsstore.ts); railtranscript's view cache is an LRU of 8 windows
function transcriptsHeld(): Record<string, string> {
    const live = Object.values(globalStore.get(liveEntriesByIdAtom));
    const parent = parentTailCounts();
    return {
        "live-entries": `${live.length}/${live.reduce((s, l) => s + l.length, 0)}`,
        "parent-lines": `${parent.parents}/${parent.lines}`,
    };
}

/** Takes a census LAUNCH_CENSUS_MS after it is installed and every CENSUS_EVERY_MS after, writing each line to `log`. */
export function installLaunchCensus(log: (msg: string) => void): void {
    const startedAt = Date.now();
    const take = () => {
        try {
            const lines = [
                ...formatWiring(Math.round((Date.now() - startedAt) / 60_000), wiring()),
                ...formatCensus(
                    mountedTerminals(),
                    cachedObjectCounts(),
                    document.getElementsByTagName("*").length,
                    runsHeld(),
                    transcriptsHeld()
                ),
            ];
            for (const ln of lines) {
                log(ln);
            }
        } catch (e) {
            log(`[census] failed: ${String(e)}`);
        }
    };
    setTimeout(() => {
        take();
        setInterval(take, CENSUS_EVERY_MS);
    }, LAUNCH_CENSUS_MS);
}
