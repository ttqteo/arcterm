// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure: the folded agent rail's meters (railmeters.tsx), two groups of thin vertical bars: the machine (CPU, RAM) and
// the Claude account's quota (5h, 7d). Each has a short label, a whole number with no "%" so it fits the 44px strip,
// a level that colours it only near the limit, and the full text for its tooltip. No React.

import { atom } from "jotai";
import { formatResetClock, usageBarVisible } from "./cockpitrailmodel";
import type { ProviderDonuts } from "./ratelimitstore";
import type { WorkerCapacity } from "./workercapacity";

/** True while the folded rail draws the Claude quota (railmeters.tsx): the app bar then leaves Claude's windows out
 *  (usagemeters.tsx), so the same number is not shown twice. */
export const railMetersShownAtom = atom(false);

export type MeterLevel = "ok" | "warn" | "hot";

// grey below, so the one coloured bar is the alarm
export const METER_WARN_PCT = 80;
export const METER_HOT_PCT = 95;

export function meterLevel(pct: number): MeterLevel {
    if (pct >= METER_HOT_PCT) {
        return "hot";
    }
    return pct >= METER_WARN_PCT ? "warn" : "ok";
}

export interface RailMeter {
    key: "cpu" | "ram" | "5h" | "7d";
    label: string;
    // 0 to 100
    pct: number;
    level: MeterLevel;
    tip: string;
}

function meter(key: RailMeter["key"], label: string, raw: number, tip: (pct: number) => string): RailMeter {
    const pct = Math.min(100, Math.max(0, Math.round(raw)));
    return { key, label, pct, level: meterLevel(pct), tip: tip(pct) };
}

const GIB = 1024 ** 3;
const gb = (bytes: number): string => `${Number((bytes / GIB).toFixed(1))}`;

/** CPU and RAM from the worker-capacity reading: the machine's busy share over the last second, and the share of RAM in
 *  use (total less what is available). CPU is left out before wavesrv's first CPU reading; both without a reading. */
export function machineMeters(cap: WorkerCapacity | null): RailMeter[] {
    if (cap == null) {
        return [];
    }
    const out: RailMeter[] = [];
    if (cap.cpupct != null) {
        out.push(meter("cpu", "CPU", cap.cpupct, (p) => `CPU ${p}%`));
    }
    if (cap.totalbytes > 0) {
        const used = Math.max(0, cap.totalbytes - cap.availablebytes);
        out.push(
            meter(
                "ram",
                "RAM",
                (used / cap.totalbytes) * 100,
                (p) => `RAM ${p}% · ${gb(used)} of ${gb(cap.totalbytes)} GB`
            )
        );
    }
    return out;
}

/** The Claude account's 5-hour and weekly windows, as the app bar reads them (usePlanDonuts), each while it has a
 *  reading worth a bar (usageBarVisible). `now` in epoch ms, for the reset's wording. */
export function quotaMeters(claude: ProviderDonuts | undefined, now: number): RailMeter[] {
    if (claude == null) {
        return [];
    }
    const stale = claude.stale != null;
    const windows = [
        { key: "5h" as const, name: "5-hour", w: claude.fivehour },
        { key: "7d" as const, name: "Weekly", w: claude.week },
    ];
    return windows
        .filter(({ w }) => usageBarVisible(w.pct, stale, w.reset))
        .map(({ key, name, w }) =>
            meter(key, key, w.pct!, (p) =>
                [
                    `${name} ${p}%`,
                    w.reset ? `resets ${formatResetClock(w.reset, now)}` : "",
                    stale ? "last reading" : "",
                ]
                    .filter(Boolean)
                    .join(" · ")
            )
        );
}
