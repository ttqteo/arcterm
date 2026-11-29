// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the Sidecar page holds, written to the app log every ten minutes: the DOM's size and the last snapshot's size and
// contents. Its JS grew from 51 MB fresh to 120 MB after about 45 minutes open on a Mac (2026-11-30); the lines show
// whether the snapshot itself grows or what the page builds from it does.

import type { SidecarSnapshot } from "@/app/cockpit/sidecartypes";
import { invoke } from "@tauri-apps/api/core";

/** How often the Sidecar census is taken, the first one included. */
export const SIDECAR_CENSUS_EVERY_MS = 10 * 60 * 1000;

let lastSnap: SidecarSnapshot | null = null;
let snapsHeard = 0;

/** Keeps the latest snapshot for the census; called on every one the page hears. */
export function noteSidecarSnapshot(snap: SidecarSnapshot): void {
    lastSnap = snap;
    snapsHeard++;
}

/** Pure: the census line. `snapBytes` is the last snapshot as JSON, 0 when none has arrived. */
export function formatSidecarCensus(
    minutes: number,
    domNodes: number,
    snapsHeard: number,
    snapBytes: number,
    snap: SidecarSnapshot | null
): string {
    const kb = (snapBytes / 1024).toFixed(1);
    const parts = [
        `[census sidecar] at ${minutes}m: dom ${domNodes} nodes, ${snapsHeard} snapshots heard, last ${kb} KB`,
    ];
    if (snap != null) {
        const res = snap.resources;
        parts.push(
            `tiles ${snap.tiles.length} needs ${snap.needs?.length ?? 0} runs ${snap.runs?.length ?? 0}` +
                (res != null
                    ? ` resources rows ${res.rows.length} others ${res.others.length} history ${res.history.length}`
                    : "")
        );
    }
    return parts.join(", ");
}

/** Takes the census every SIDECAR_CENSUS_EVERY_MS, into the app log through the host's fe_log. */
export function installSidecarCensus(): void {
    const startedAt = Date.now();
    setInterval(() => {
        try {
            const line = formatSidecarCensus(
                Math.round((Date.now() - startedAt) / 60_000),
                document.getElementsByTagName("*").length,
                snapsHeard,
                lastSnap == null ? 0 : JSON.stringify(lastSnap).length,
                lastSnap
            );
            invoke("fe_log", { msg: line }).catch(() => {});
        } catch {
            // a census that cannot be taken is no reason to disturb the page
        }
    }, SIDECAR_CENSUS_EVERY_MS);
}
