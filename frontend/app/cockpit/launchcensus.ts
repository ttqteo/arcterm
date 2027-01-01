// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the cockpit's webview holds, written to waveapp.log three minutes after launch and every ten minutes after: the
// mounted terminals with the lines in each buffer, the wave objects the cache holds by type, the DOM's size, the runs and
// transcripts the stores hold, the event subscriptions and open RPCs, and the memory of arcterm's own processes as
// the Resource Manager reads it (renderer, wavesrv, GPU process, host). The first sits beside wavesrv's launch-load
// summary (pkg/loadledger), which counts what was sent; this counts what was kept. The webview held ~600 MB of JS within
// three minutes on 2026-11-29, and its JS grew from 882 to 1205 MB over the next 30 minutes of use (2026-11-30): the
// later censuses show which count grows with it. No profiler reaches a release WKWebView.
//
// The "drawn" lines count what the page and each mounted Chat have drawn, by kind. In Chromium the cockpit's live JS
// objects were 49 MB at launch and 70 MB with an agent open while the renderer held ~580 MB in the engine's own
// allocators (2027-01-01), and the release webview stepped up ~180 MB when the first agent opened with the DOM under
// 2,000 nodes: these counts are there to show which kind of drawn thing that step follows.

import { allRunsAtom } from "@/app/cockpit/palette-data";
import { RESMON_RPC_TIMEOUT_MS } from "@/app/cockpit/resmonstore";
import { globalStore } from "@/app/store/jotaiStore";
import { cachedObjectCounts } from "@/app/store/wos";
import { eventSubjectCounts } from "@/app/store/wps";
import { RpcApi } from "@/app/store/wshclientapi";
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

/** What an element's subtree has drawn, by the kinds that cost the engine memory outside the JS heap. */
export interface CensusDrawn {
    nodes: number; // elements
    svgs: number; // svg roots (a mermaid diagram, an icon)
    svgNodes: number; // elements inside them
    math: number; // KaTeX formulas
    code: number; // pre blocks
    images: number;
    imageBytes: number; // their decoded pixels, 4 bytes each
    canvases: number;
    canvasBytes: number; // their backing stores, 4 bytes a pixel
    iframes: number;
    textChars: number;
}

export interface CensusChat extends CensusDrawn {
    agentId: string;
    items: number; // conversation rows drawn
    shown: boolean; // false while its agent is off screen
}

function drawnParts(d: CensusDrawn): string {
    const mb = (n: number) => (n / (1 << 20)).toFixed(1);
    return (
        `${d.nodes} nodes, svg ${d.svgs} (${d.svgNodes} nodes), math ${d.math}, code ${d.code}, ` +
        `images ${d.images} (~${mb(d.imageBytes)} MB), canvases ${d.canvases} (~${mb(d.canvasBytes)} MB), ` +
        `iframes ${d.iframes}, text ${d.textChars} chars`
    );
}

/** Pure: the census's drawn lines, the page first and then each mounted Chat, the one with most nodes first. */
export function formatDrawn(page: CensusDrawn, chats: CensusChat[]): string[] {
    const out = [`[census] drawn: ${drawnParts(page)}`];
    for (const c of [...chats].sort((a, b) => b.nodes - a.nodes)) {
        out.push(
            `[census] chat ${c.agentId.slice(0, 8)} ${c.shown ? "shown" : "hidden"}: ${c.items} items, ${drawnParts(c)}`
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
    routedCommands?: string[]; // the command of each call the router still routes, likewise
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
    const named = (n: number, commands?: string[]) => (commands?.length ? `${n} (${commandCounts(commands)})` : `${n}`);
    return [
        `[census] at ${minutes}m`,
        `[census] wiring: events ${w.events} (handlers ${w.handlers}), file subjects ${w.files}, open rpcs ${named(w.openRpcs, w.openCommands)}, routed rpcs ${named(w.routedRpcs, w.routedCommands)}, routes ${w.routes}`,
    ];
}

// roles past this many fold into one "N more" count
const MEMORY_ROLES_SHOWN = 6;

/** Pure: the census's memory line from the Resource Manager's arcterm rows (pkg/resmon): each role's private working
 *  set summed (the renderer, wavesrv as Backend, the GPU process, the host), heaviest first, and the total. `rows` is
 *  undefined when the sampler had no sample yet. */
export function formatMemory(rows: ProcessInfo[] | undefined): string {
    if (rows == null) {
        return "[census] memory: unread";
    }
    const byRole = new Map<string, number>();
    for (const r of rows) {
        if (r.mem >= 0) {
            const key = r.role || r.name || `pid ${r.pid}`;
            byRole.set(key, (byRole.get(key) ?? 0) + r.mem);
        }
    }
    const mb = (n: number) => Math.round(n / (1 << 20));
    const sorted = [...byRole.entries()].sort((a, b) => b[1] - a[1]);
    const parts = sorted.slice(0, MEMORY_ROLES_SHOWN).map(([k, n]) => `${k} ${mb(n)} MB`);
    const rest = sorted.slice(MEMORY_ROLES_SHOWN);
    if (rest.length > 0) {
        parts.push(`${rest.length} more ${mb(rest.reduce((s, [, n]) => s + n, 0))} MB`);
    }
    const total = sorted.reduce((s, [, n]) => s + n, 0);
    return `[census] memory: ${parts.join(", ")}; total ${mb(total)} MB`;
}

// The sampler runs only while it is asked (pkg/resmon idleStop 10 s) and the window's poll stops while hidden, so
// the first ask may find it stopped: it starts, and a second ask after one sample (2 s) reads it.
async function arcMemoryRows(): Promise<ProcessInfo[] | undefined> {
    const read = async () => {
        const snap = await RpcApi.ResMonSnapshotCommand(TabRpcClient, {}, { timeout: RESMON_RPC_TIMEOUT_MS });
        if (snap?.supported === false) {
            return [];
        }
        return snap?.groups?.find((g) => g.ownerkind === "arc")?.rows;
    };
    const first = await read();
    if (first != null) {
        return first;
    }
    await new Promise((resolve) => setTimeout(resolve, 2500));
    return read();
}

function wiring(): CensusWiring {
    const ev = eventSubjectCounts();
    return {
        ...ev,
        openRpcs: TabRpcClient?.openRpcs.size ?? 0,
        openCommands: [...(TabRpcClient?.openRpcs.values() ?? [])].map((e) => e.command),
        routedRpcs: DefaultRouter?.rpcMap.size ?? 0,
        routedCommands: [...(DefaultRouter?.rpcMap.values() ?? [])].map((r) => r.command),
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

const BYTES_PER_PIXEL = 4;

function drawnIn(root: Element): CensusDrawn {
    const svgs = root.querySelectorAll("svg");
    const images = [...root.querySelectorAll("img")];
    const canvases = [...root.querySelectorAll("canvas")];
    return {
        nodes: root.getElementsByTagName("*").length,
        svgs: svgs.length,
        svgNodes: root.querySelectorAll("svg *").length,
        math: root.querySelectorAll(".katex").length,
        code: root.querySelectorAll("pre").length,
        images: images.length,
        imageBytes: images.reduce((s, i) => s + i.naturalWidth * i.naturalHeight * BYTES_PER_PIXEL, 0),
        canvases: canvases.length,
        canvasBytes: canvases.reduce((s, c) => s + c.width * c.height * BYTES_PER_PIXEL, 0),
        iframes: root.querySelectorAll("iframe").length,
        textChars: root.textContent?.length ?? 0,
    };
}

// every mounted Chat (chatpane.tsx data-agent-chat): the Agent surface keeps its agents' Chats mounted off screen
function chatsDrawn(): CensusChat[] {
    return [...document.querySelectorAll<HTMLElement>("[data-agent-chat]")].map((el) => ({
        ...drawnIn(el),
        agentId: el.dataset.agentChat ?? "",
        items: el.querySelectorAll("[data-chat-item]").length,
        shown: el.getClientRects().length > 0,
    }));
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
                ...formatDrawn(drawnIn(document.body), chatsDrawn()),
            ];
            for (const ln of lines) {
                log(ln);
            }
        } catch (e) {
            log(`[census] failed: ${String(e)}`);
        }
        arcMemoryRows().then(
            (rows) => log(formatMemory(rows)),
            (e) => log(`[census] memory: failed: ${String(e)}`)
        );
    };
    setTimeout(() => {
        take();
        setInterval(take, CENSUS_EVERY_MS);
    }, LAUNCH_CENSUS_MS);
}
