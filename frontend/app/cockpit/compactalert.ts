// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The narrow app bar's warning chip (spec 2026-12-16-compact-cockpit-design.md): below the bar's breakpoint the Jobs
// chip and the usage button hide, and this picks the one warning worth their place, at the red level only. Heaviest
// first: low free RAM, the job queue's warning, the highest plan window above 85%, then Arc busy. The machine's own CPU
// and amber usage never show it. compactalertchip.tsx draws what this returns.

import { tipTone } from "@/app/element/titletip";
import { usageLevel } from "@/app/view/agents/agentsviewmodel";
import type { ConsumersSort } from "@/app/view/agents/consumers";
import { formatGB, lowRam, type WorkerCapacity } from "@/app/view/agents/workercapacity";
import { bypassLine, bypassOnly, formatLeft, oldestWait, queueWarns } from "./jobqueue";
import { readout } from "./resmon";

/** One plan window as the app bar's meters read it (usagemeters.tsx MeterItem): its provider, short name ("wk"), percent
 * used, and its tooltip line (a key, a tab, the percent tone-marked). */
export interface UsageReading {
    provider: string;
    short: string;
    pct: number;
    tip: string;
}

export interface AlertInput {
    usage: readonly UsageReading[];
    cap: WorkerCapacity | null;
    arc: ResMonSnapshotData | null;
    jobs: JobQueueData | null;
    now: number;
}

/** What a click on the chip opens: the Jobs popover, or the Consumers panel ranked by RAM or by tokens. */
export type AlertOpen = "jobs" | ConsumersSort;

export interface CompactAlert {
    kind: "ram" | "jobs" | "usage" | "busy";
    /** the name drawn muted before the value, as the meters draw "wk"; null where the words are one toned label */
    name: string | null;
    /** the number that warns, in the tone */
    value: string;
    /** whose plan window, for its logo: usage only */
    provider: string | null;
    /** the tone it has today: amber, or the red of a meter past 85% */
    tone: "warn" | "hot";
    open: AlertOpen;
    /** the tooltip: what a click opens, a blank line, then every warning that holds, one per line (tipTone marks) */
    tip: string;
}

// a warning and its tooltip line (several lines for plan usage, one per window above 85%)
type Warning = Omit<CompactAlert, "tip"> & { line: string };

const HEADING: Record<AlertOpen, string> = {
    jobs: "Jobs: click for the queue",
    ram: "RAM: click for what uses it",
    tokens: "Tokens: click for use by agent",
};

/** The heaviest warning at the red level, with every one that holds in its tooltip; null while none does. */
export function compactAlert(input: AlertInput): CompactAlert | null {
    const warnings = [
        ramWarning(input.cap),
        jobsWarning(input.jobs, input.now),
        usageWarning(input.usage),
        busyWarning(input.arc),
    ].filter((w): w is Warning => w != null);
    if (warnings.length === 0) {
        return null;
    }
    const { line: _, ...top } = warnings[0];
    return { ...top, tip: `${HEADING[top.open]}\n\n${warnings.map((w) => w.line).join("\n")}` };
}

function ramWarning(cap: WorkerCapacity | null): Warning | null {
    if (cap == null || !lowRam(cap)) {
        return null;
    }
    const free = `${formatGB(cap.availablebytes)} free`;
    return {
        kind: "ram",
        name: null,
        value: free,
        provider: null,
        tone: "warn",
        open: "ram",
        line: `RAM\t${tipTone("warn", free)} of ${formatGB(cap.totalbytes)}`,
    };
}

function jobsWarning(d: JobQueueData | null, now: number): Warning | null {
    if (d == null || !queueWarns(d, now)) {
        return null;
    }
    const base = { kind: "jobs", name: null, provider: null, tone: "warn", open: "jobs" } as const;
    if (bypassOnly(d, now)) {
        const n = d.bypassed ?? 0;
        return {
            ...base,
            value: `${n} ${n === 1 ? "job" : "jobs"} ran unqueued`,
            line: `Jobs\t${tipTone("warn", bypassLine(d, now) ?? "")}`,
        };
    }
    // queueWarns without a bypass is a long wait, so a job waits; to the whole minute it has waited
    const waited = oldestWait(d, now) ?? 0;
    const words = `waiting ${formatLeft(waited - (waited % 60_000))}`;
    const queued = d.jobs.filter((j) => !j.running).length;
    return { ...base, value: `Jobs ${words}`, line: `Jobs\t${tipTone("warn", words)} · ${queued} queued` };
}

// the chip shows the highest window above 85%; the tooltip lists each of them, in the meters' order
function usageWarning(usage: readonly UsageReading[]): Warning | null {
    const hot = usage.filter((u) => usageLevel(u.pct) === "hot");
    if (hot.length === 0) {
        return null;
    }
    const top = hot.reduce((a, u) => (u.pct > a.pct ? u : a));
    return {
        kind: "usage",
        name: top.short,
        value: `${Math.round(top.pct)}%`,
        provider: top.provider,
        tone: "hot",
        open: "tokens",
        line: hot.map((u) => u.tip).join("\n"),
    };
}

// the Resource Manager's busy reading, for either reason: Arc's CPU sustained high (busycpu) or Arc holding most of the
// RAM (busymem); before its second sample, or off Windows, there is none
function busyWarning(arc: ResMonSnapshotData | null): Warning | null {
    const r = readout(arc);
    if (arc == null || r.busy == null) {
        return null;
    }
    return {
        kind: "busy",
        name: null,
        value: arc.busycpu ? `Arc ${r.cpu} CPU` : `Arc ${r.mem}`,
        provider: null,
        tone: "warn",
        open: "ram",
        line: `Arc\t${tipTone("warn", `${r.cpu} CPU · ${r.mem}`)}, ${r.busy}`,
    };
}
