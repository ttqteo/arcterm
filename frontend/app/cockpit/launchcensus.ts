// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the cockpit's webview holds three minutes after launch, written to waveapp.log once: the mounted terminals with
// the lines in each buffer, the wave objects the cache holds by type, and the DOM's size. It sits beside wavesrv's
// launch-load summary (pkg/loadledger), which counts what was sent; this counts what was kept. The webview held ~600 MB
// of JS within three minutes on 2026-11-29, and no profiler reaches a release WKWebView.

import { cachedObjectCounts } from "@/app/store/wos";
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

/** Pure: the census's log lines, the terminals biggest first. */
export function formatCensus(terms: CensusTerm[], objects: Record<string, number>, domNodes: number): string[] {
    const cells = (t: CensusTerm) => t.cols * t.lines;
    const mb = (n: number) => (n / (1 << 20)).toFixed(1);
    const totalBytes = terms.reduce((s, t) => s + cells(t) * BYTES_PER_CELL, 0);
    const webgl = terms.filter((t) => t.renderer === "webgl").length;
    const objs = Object.entries(objects)
        .sort((a, b) => b[1] - a[1])
        .map(([k, n]) => `${k}=${n}`)
        .join(" ");
    const out = [
        `[census] ${terms.length} terminals (${webgl} webgl), buffers ~${mb(totalBytes)} MB; objects ${objs || "none"}; dom ${domNodes} nodes`,
    ];
    for (const t of [...terms].sort((a, b) => cells(b) - cells(a))) {
        out.push(
            `[census] term ${t.blockId.slice(0, 8)} ${t.cols}x${t.lines} lines ~${mb(cells(t) * BYTES_PER_CELL)} MB ${t.renderer}`
        );
    }
    return out;
}

/** Takes the census once, LAUNCH_CENSUS_MS after it is installed, writing each line to `log`. */
export function installLaunchCensus(log: (msg: string) => void): void {
    setTimeout(() => {
        try {
            const lines = formatCensus(
                mountedTerminals(),
                cachedObjectCounts(),
                document.getElementsByTagName("*").length
            );
            for (const ln of lines) {
                log(ln);
            }
        } catch (e) {
            log(`[census] failed: ${String(e)}`);
        }
    }, LAUNCH_CENSUS_MS);
}
