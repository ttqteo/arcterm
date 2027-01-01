// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The tray popover's display rules (spec 2026-10-15-tray-popover-design.md): sizes, the memory card's words, the
// bars' widths and the CPU load. traypage.tsx and traysubpages.tsx draw them. No React.

import type { TrayDisk, TrayJob, TrayLevel, TrayStorage, TrayWait } from "./traytypes";

const MIB = 1024 * 1024;
const GIB = 1024 * MIB;
const MB = 1000 * 1000;
const GB = 1000 * MB;

/** GB from 0.1 GB up, so 0.3 GB reads as 0.3 GB; one decimal under 100 GB, none when it is .0. */
function sizeIn(bytes: number, mb: number, gb: number): string {
    if (bytes < gb / 10) {
        return `${Math.round(bytes / mb)} MB`;
    }
    const g = bytes / gb;
    return g < 100 ? `${g.toFixed(1).replace(/\.0$/, "")} GB` : `${Math.round(g)} GB`;
}

/** Memory, in binary units labelled as Activity Monitor and Task Manager label them. */
export function fmtSize(bytes: number): string {
    return sizeIn(bytes, MIB, GIB);
}

/** Disk, in decimal units as Finder and System Settings count them: a 245 GB drive reads 245 GB, not 228. */
export function fmtDisk(bytes: number): string {
    return sizeIn(bytes, MB, GB);
}

/** A drive's line in a machine with several: "335" and "511 GB", so it reads "335 of 511 GB free"; each keeps its unit
 * when they differ ("51 MB" of "511 GB"). */
export function driveFigures(d: Pick<TrayDisk, "free" | "total">): { free: string; total: string } {
    const [free, unit] = fmtDisk(d.free).split(" ");
    const total = fmtDisk(d.total);
    return { free: total.endsWith(` ${unit}`) ? free : `${free} ${unit}`, total };
}

/** A drive's short name: "C:" for a Windows drive, whose label is long; else the volume's own name. */
export function driveName(d: Pick<TrayDisk, "name" | "root">): string {
    return /^[a-z]:/i.test(d.root) ? d.root.slice(0, 2) : d.name;
}

/** "1 running, 2 queued", "1 queued"; "" with no job. */
export function jobsWord(jobs: readonly Pick<TrayJob, "running">[]): string {
    const running = jobs.filter((j) => j.running).length;
    const queued = jobs.length - running;
    return [running > 0 ? `${running} running` : "", queued > 0 ? `${queued} queued` : ""]
        .filter((p) => p !== "")
        .join(", ");
}

/** The question whose answers show: the one picked, else the first that still wants one. One at a time, so the digits
 * have one meaning. None opens by itself while an answer is on its way, or a second press of the same key would answer
 * the next question. */
export function openAsk(waits: readonly TrayWait[], picked: string | null): TrayWait | null {
    const wants = waits.filter((w) => w.options.length > 0 && w.sent == null);
    return wants.find((w) => w.key === picked) ?? (waits.some((w) => w.sent != null) ? null : (wants[0] ?? null));
}

/** The option a bare digit picks, by its place in the list; null for any other key. */
export function optionOfKey(w: TrayWait | null, key: string): number | null {
    return w != null && /^[1-9]$/.test(key) && Number(key) <= w.options.length ? Number(key) - 1 : null;
}

/** Clean up's head: "127 GB free" for one disk, "C: 48 GB · D: 480 GB free" for several. */
export function disksFree(disks: readonly TrayDisk[]): string {
    if (disks.length === 1) {
        return `${fmtDisk(disks[0].free)} free`;
    }
    return `${disks.map((d) => `${d.root.replace(/[\\/]+$/, "")} ${fmtDisk(d.free)}`).join(" · ")} free`;
}

export function levelWord(level: TrayLevel): string | null {
    switch (level) {
        case "normal":
            return "Normal";
        case "high":
            return "High";
        case "critical":
            return "Critical";
        default:
            return null;
    }
}

/** The memory card's swap in use, in memory's units; "none" with no swap file (a Mac before its first swap). */
export function swapUsed(used: number, total: number): string {
    return total <= 0 ? "none" : fmtSize(used);
}

/** The CPU card's load: wavesrv's last 5-second reading, whole-machine, a dash before wavesrv's first reading. */
export function cpuLoad(pct: number | null): string {
    return pct == null ? "—" : `${Math.round(pct)}%`;
}

/** A split bar: arcterm's share and the rest of what is used, in whole percent of total. */
export function split(total: number, used: number, arc: number): { arc: number; other: number } {
    if (total <= 0) {
        return { arc: 0, other: 0 };
    }
    const arcPct = Math.round((Math.min(used, Math.max(0, arc)) / total) * 100);
    const usedP = Math.min(100, Math.round((used / total) * 100));
    return { arc: arcPct, other: Math.max(0, usedP - arcPct) };
}

function sameDay(a: Date, b: Date): boolean {
    return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Clean up's "auto-clean took 1.1 GB today at 09:12": today's clean reads "today", an earlier one its date. */
export function autoCleanLine(last: TrayStorage["lastAuto"], now: number): string | null {
    if (last == null) {
        return null;
    }
    const at = new Date(last.ts);
    const clock = at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
    const day = sameDay(at, new Date(now)) ? "today" : at.toLocaleDateString([], { month: "short", day: "numeric" });
    return `auto-clean took ${fmtDisk(last.bytes)} ${day} at ${clock}${last.error ? ` · ${last.error}` : ""}`;
}

export type PageState = "loading" | "offline" | "ready";

export function pageState(snapshot: unknown, offline: boolean): PageState {
    if (offline) {
        return "offline";
    }
    return snapshot == null ? "loading" : "ready";
}

// status colours by level: the word and its dot, and the memory bar
export const LEVEL_TEXT: Record<TrayLevel, string> = {
    normal: "text-working",
    high: "text-asking",
    critical: "text-error",
    unknown: "text-muted",
};
export const LEVEL_DOT: Record<TrayLevel, string> = {
    normal: "bg-working",
    high: "bg-asking",
    critical: "bg-error",
    unknown: "bg-muted",
};
export const LEVEL_BAR: Record<TrayLevel, string> = {
    normal: "bg-muted",
    high: "bg-asking",
    critical: "bg-error",
    unknown: "bg-muted",
};
// the 5h tile, as the app bar's meter colours its percent (usagemeters.tsx LEVEL_TXT) and the Usage surface its bars
// (usagesurface.tsx LEVEL_FILL): neutral while ok, amber and red as the signal
export const USAGE_BAR = { ok: "bg-muted", warn: "bg-warning", hot: "bg-error" } as const;
export const USAGE_TEXT = { ok: "text-primary", warn: "text-warning", hot: "text-error" } as const;
