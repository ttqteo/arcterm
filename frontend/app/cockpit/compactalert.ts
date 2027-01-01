// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The app bar's warning chip (specs 2026-12-16-compact-cockpit-design.md and -2-design.md), in a narrow window only
// (widewindow.ts). From 1200px the bar draws the RAM and the job queue itself, so compactalertchip.tsx hands this neither
// there. It is where the things the bar does not draw show up when they need the person, and nothing at rest. This picks
// the one warning to draw, heaviest first: low free RAM, remote down, the job queue's warning, a non-Claude plan's weekly window above 85%,
// the job queue held or paused, Arc busy, then servers with no owner. The machine's own CPU, amber usage and any 5h
// window never show it: the 5h meter on the bar turns red by itself, and Claude's weekly window is the Chat limit
// strip's. compactalertchip.tsx draws what this returns.

import { tipTone } from "@/app/element/titletip";
import { usageLevel } from "@/app/view/agents/agentsviewmodel";
import type { ConsumersSort } from "@/app/view/agents/consumers";
import { remoteChip } from "@/app/view/agents/remotemodel";
import { formatGB, lowRam, type WorkerCapacity } from "@/app/view/agents/workercapacity";
import {
    bypassLine,
    bypassOnly,
    chipText,
    formatLeft,
    oldestWait,
    pauseLeft,
    protectedJob,
    queueHeld,
    queueWarns,
} from "./jobqueue";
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
    /** null before a reading, and where the app bar draws the RAM itself */
    cap: WorkerCapacity | null;
    arc: ResMonSnapshotData | null;
    /** null before a reading, and where the app bar draws the Jobs chip itself */
    jobs: JobQueueData | null;
    remote: RemoteStatusData | null;
    /** the Servers reading's noOwnerCount; 0 while it is unread */
    serversNoOwner: number;
    now: number;
}

/** What a click on the chip opens: the Jobs or Servers popover, Settings > Remote, or the Consumers panel ranked by RAM
 * or by spend. */
export type AlertOpen = "jobs" | "servers" | "remote" | ConsumersSort;

export interface CompactAlert {
    // declared in the order they rank, heaviest first
    kind: "ram" | "remote" | "jobs" | "usage" | "held" | "busy" | "servers";
    /** the name drawn muted before the value, as the meters draw "wk"; null where the words are one toned label */
    name: string | null;
    /** the number that warns, in the tone */
    value: string;
    /** whose plan window, for its logo: usage only */
    provider: string | null;
    /** the tone it has today: amber, or the red of a plan window past 85% */
    tone: "warn" | "hot";
    open: AlertOpen;
    /** the tooltip: what a click opens, a blank line, then every warning that holds, one per line (tipTone marks) */
    tip: string;
}

// a warning and its tooltip line (several lines for plan usage, one per window above 85%)
type Warning = Omit<CompactAlert, "tip"> & { line: string };

const HEADING: Record<AlertOpen, string> = {
    jobs: "Jobs: click for the queue",
    cpu: "CPU: click for what uses it",
    ram: "RAM: click for what uses it",
    spend: "Plan use: click for what spends it",
    servers: "Servers: click for the list",
    remote: "Remote: click for Settings",
};

/** The heaviest warning, with every one that holds in its tooltip; null while none does. */
export function compactAlert(input: AlertInput): CompactAlert | null {
    // the array's order is the ranking: the chip shows the first, the tooltip lists them all in this order
    const warnings = [
        ramWarning(input.cap),
        remoteWarning(input.remote),
        jobsWarning(input.jobs, input.now),
        usageWarning(input.usage),
        heldWarning(input.jobs, input.now),
        busyWarning(input.arc),
        serversWarning(input.serversNoOwner),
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

// only the tunnel being down needs the person: off, starting and on are Settings > Remote's to show
function remoteWarning(status: RemoteStatusData | null): Warning | null {
    const chip = remoteChip(status);
    if (chip == null || chip.tone !== "down") {
        return null;
    }
    return {
        kind: "remote",
        name: null,
        value: chip.label,
        provider: null,
        tone: "warn",
        open: "remote",
        line: `Remote\t${tipTone("warn", chip.title)}`,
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

// the chip shows the highest weekly window above 85% of a provider the Chat limit strip does not read (it reads Claude
// accounts only); a 5h window never warns, its meter on the bar is red already. The tooltip lists each of them.
function usageWarning(usage: readonly UsageReading[]): Warning | null {
    const hot = usage.filter((u) => u.short === "wk" && u.provider !== "claude" && usageLevel(u.pct) === "hot");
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
        open: "spend",
        line: hot.map((u) => u.tip).join("\n"),
    };
}

// the queue held (Clean Slate) or paused: the states queueWarns leaves out because they are on purpose, and which the
// removed Jobs chip showed so they were never forgotten. A Protect job holds whatever a pause says, so it is no warning.
function heldWarning(d: JobQueueData | null, now: number): Warning | null {
    if (d == null) {
        return null;
    }
    if (!queueHeld(d) && (pauseLeft(d, now) == null || protectedJob(d) != null)) {
        return null;
    }
    const text = chipText(d, now) ?? "";
    return {
        kind: "held",
        name: null,
        value: `Jobs ${text}`,
        provider: null,
        tone: "warn",
        open: "jobs",
        line: `Jobs\t${tipTone("warn", text)}`,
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

// dev servers nobody owns any more (what the removed servers chip counted "· N no owner")
function serversWarning(noOwner: number): Warning | null {
    if (noOwner <= 0) {
        return null;
    }
    const value = `${noOwner} ${noOwner === 1 ? "server" : "servers"} no owner`;
    return {
        kind: "servers",
        name: null,
        value,
        provider: null,
        tone: "warn",
        open: "servers",
        line: `Servers\t${tipTone("warn", value)}`,
    };
}
