// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the cockpit's webview holds three minutes after launch, written to waveapp.log once: the mounted terminals with
// the lines in each buffer, the wave objects the cache holds by type, and the DOM's size. It sits beside wavesrv's
// launch-load summary (pkg/loadledger), which counts what was sent; this counts what was kept. The webview held ~600 MB
// of JS within three minutes on 2026-11-29, and no profiler reaches a release WKWebView.

import { allRunsAtom } from "@/app/cockpit/palette-data";
import { globalStore } from "@/app/store/jotaiStore";
import { cachedObjectCounts } from "@/app/store/wos";
import { activeChannelRunsAtom } from "@/app/view/agents/channelsstore";
import { liveEntriesByIdAtom } from "@/app/view/agents/livetranscriptatoms";
import { projectRunsAtom } from "@/app/view/agents/projecthistorystore";
import { originRunCount } from "@/app/view/agents/runoriginstore";
import { parentTailCounts } from "@/app/view/agents/subagentsstore";
import { recordRunsAtom } from "@/app/view/jarvis/jarvissubjectstore";
import { mountedTerminals } from "@/app/view/term/termwrap";

/** When the census is taken: as wavesrv's ledger window closes. */
export const LAUNCH_CENSUS_MS = 3 * 60 * 1000;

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

/** Takes the census once, LAUNCH_CENSUS_MS after it is installed, writing each line to `log`. */
export function installLaunchCensus(log: (msg: string) => void): void {
    setTimeout(() => {
        try {
            const lines = formatCensus(
                mountedTerminals(),
                cachedObjectCounts(),
                document.getElementsByTagName("*").length,
                runsHeld(),
                transcriptsHeld()
            );
            for (const ln of lines) {
                log(ln);
            }
        } catch (e) {
            log(`[census] failed: ${String(e)}`);
        }
    }, LAUNCH_CENSUS_MS);
}
