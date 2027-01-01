// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// How many more workers the machine's free RAM holds, as the capacity tooltips and the worker steppers say it. The
// formula is the backend's (pkg/workercap); this file decides what a pick adds and how to word it.

export type WorkerCapacity = CommandGetWorkerCapacityRtnData;

const GIB = 1024 ** 3;

/** "1.3 GB", "8 GB": GiB to one decimal, a trailing .0 dropped. */
export function formatGB(bytes: number): string {
    return `${Number((bytes / GIB).toFixed(1))} GB`;
}

/** How many new workers a pick adds: the launcher's whole width (nothing while it is unset and the lead
 * decides), or on a live run the width above the tasks already running. */
export function extraWorkers(picked: number | null, running = 0): number {
    return picked == null ? 0 : Math.max(0, picked - running);
}

/** Whether a pick adds more workers than fit. Never without a reading: no number, no warning. */
export function overCapacity(cap: WorkerCapacity | null, extra: number): boolean {
    return cap != null && extra > cap.moreworkers;
}

function moreFit(n: number): string {
    return `~${n} more ${n === 1 ? "fits" : "fit"}`;
}

/** Free RAM below this is low: pkg/memgate's Headroom, below which the machine swaps hard and a heavy command
 * waits in the job queue. */
export const LOW_RAM_BYTES = 512 * 1024 ** 2;

/** The share of the machine's RAM in use (total less what is available), 0 to 100; null without a total. */
export function ramUsedPct(cap: Pick<WorkerCapacity, "totalbytes" | "availablebytes">): number | null {
    if (!(cap.totalbytes > 0)) {
        return null;
    }
    return (Math.max(0, cap.totalbytes - cap.availablebytes) / cap.totalbytes) * 100;
}

/** The machine's CPU above this reads hot: the Sidecar strain band's CPU_HOT_PCT. */
export const HOT_CPU_PCT = 90;

/** The machine's CPU as the app bar and Float show it, a whole percent ("42%"); a share above zero never reads 0%.
 * Null before wavesrv's first CPU reading: no number, no guess. */
export function cpuChipLabel(cap: WorkerCapacity): string | null {
    const pct = cap.cpupct;
    if (pct == null) {
        return null;
    }
    return `${pct > 0 ? Math.max(1, Math.round(pct)) : 0}%`;
}

/** Whether the CPU figure warns. */
export function hotCpu(cap: WorkerCapacity): boolean {
    return cap.cpupct != null && cap.cpupct >= HOT_CPU_PCT;
}

/** Whether the RAM figure warns: when the free RAM is low, not when one more worker does not fit. That holds
 * back a heavy job's extra (2 GB by default), so on an 8 GB machine it is nearly always true; the steppers and
 * the New agent modal warn about it where a pick adds one. */
export function lowRam(cap: Pick<WorkerCapacity, "availablebytes">): boolean {
    return cap.availablebytes < LOW_RAM_BYTES;
}

/** One machine figure of the app bar's box (usagemeters.tsx HeaderFigures). */
export interface MachineFigure {
    key: "cpu" | "ram";
    label: string;
    value: string;
    warn: boolean;
}

/** The machine's CPU (left out before its first reading), then its RAM in use. Each warns on its own: hotCpu, lowRam, or
 * Arc itself holding it high (`busy`, the Resource Manager's). The RAM does not warn by its percent: an 8 GB Mac reads past
 * 80% all day. */
export function machineFigures(
    cap: WorkerCapacity,
    busy: { cpu: boolean; mem: boolean } = { cpu: false, mem: false }
): MachineFigure[] {
    const out: MachineFigure[] = [];
    const cpu = cpuChipLabel(cap);
    if (cpu != null) {
        out.push({ key: "cpu", label: "CPU", value: cpu, warn: hotCpu(cap) || busy.cpu });
    }
    const ram = ramUsedPct(cap);
    if (ram != null) {
        out.push({ key: "ram", label: "RAM", value: `${Math.round(ram)}%`, warn: lowRam(cap) || busy.mem });
    }
    return out;
}

/** The capacity's tooltip, one fact per line. */
export function capacityTitle(cap: WorkerCapacity): string {
    return [
        `${formatGB(cap.availablebytes)} free of ${formatGB(cap.totalbytes)}`,
        `~${formatGB(cap.perworkerbytes)} per worker, ~${formatGB(cap.heavybytes)} for a heavy job (${cap.measured ? "measured" : "default"})`,
        `${cap.liveworkers} running · ${moreFit(cap.moreworkers)}`,
        cpuChipLabel(cap) != null ? `CPU ${cpuChipLabel(cap)} (the whole machine)` : null,
    ]
        .filter(Boolean)
        .join("\n");
}

/** capacityTitle, then what Arc and its agents use where the Resource Manager reads it (Windows; null elsewhere), with why
 * it reads busy. */
export function machineTitle(
    cap: WorkerCapacity,
    arc: { cpu: string; mem: string; busy: string | null } | null
): string {
    if (arc == null) {
        return capacityTitle(cap);
    }
    const why = arc.busy != null ? `, ${arc.busy}` : "";
    return `${capacityTitle(cap)}\nArc and its agents: ${arc.cpu} CPU · ${arc.mem}${why}`;
}

/** The worker stepper's warning tooltip. */
export function capacityWarnTitle(cap: WorkerCapacity): string {
    return `${moreFit(cap.moreworkers)} in RAM (${formatGB(cap.availablebytes)} free)`;
}

/** The launcher's low-RAM line: one more agent, or a Quick run's one worker, is one more worker-sized process tree, so
 * it warns when not even one more fits. A plain terminal is light and never warns; no reading, no warning. It blocks
 * nothing; the user decides. */
export function newAgentRamWarning(
    cap: WorkerCapacity | null,
    runtime: string,
    what: "agent" | "worker" = "agent"
): string | null {
    if (cap == null || runtime === "terminal" || !overCapacity(cap, 1)) {
        return null;
    }
    return `${formatGB(cap.availablebytes)} free of ${formatGB(cap.totalbytes)}. Another ${what} (~${formatGB(cap.perworkerbytes)}) may make the machine lag.`;
}
