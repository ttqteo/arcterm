// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The folded agent rail's meters, under its icons: the machine (CPU, RAM), only in a window too narrow for the app bar's own
// CPU and RAM box (widewindow.ts useFiguresInBar), and, past a rule, the Claude account's quota (5h, 7d), each a thin
// vertical bar with its label and number (railmetersmodel.ts). Only the folded strip draws them; the open rail is unchanged. While the quota is here the app bar leaves Claude's windows to it (railMetersShownAtom).
// A click opens the Consumers panel, the app bar box's panel, ranked by the figure pressed: CPU, RAM, or spend for the quota.
//
// A short window drops CPU and RAM first: the box is a size container that takes the strip's height left under the icons,
// and the machine group shows only from 312px of it (MACHINE_GROUP). No measuring in JS.

import { useFiguresInBar } from "@/app/cockpit/widewindow";
import { cn } from "@/util/util";
import { useAtomValue, useSetAtom } from "jotai";
import { useEffect } from "react";
import type { AgentsViewModel } from "./agents";
import type { ConsumersSort } from "./consumers";
import { toggleConsumers } from "./consumersstore";
import { machineMeters, quotaMeters, railMetersShownAtom, type MeterLevel, type RailMeter } from "./railmetersmodel";
import { usePlanDonuts } from "./usagemeters";
import { FAST_POLL_MS, useWorkerCapacity } from "./workercapacitystore";

const FILL: Record<MeterLevel, string> = { ok: "bg-muted", warn: "bg-warning", hot: "bg-error" };
const VALUE: Record<MeterLevel, string> = {
    ok: "text-secondary",
    warn: "text-warning font-semibold",
    hot: "text-error font-semibold",
};

// One meter is 61px tall (a 36px track, a 9px label, a 10px number, 3px between); with 10px between the pieces the box
// holds all four from 21 (top padding and rule) + 143 (CPU, RAM, the rule) + 10 + 132 (5h, 7d) = 306px: the 312px in
// the class is that with a few to spare, written out in full so Tailwind sees it.
const MACHINE_GROUP = "hidden flex-col items-center gap-[10px] [@container(min-height:312px)]:flex";

function Rule() {
    return <span aria-hidden className="block h-px w-[22px] flex-none bg-border" />;
}

const SORT: Record<RailMeter["key"], ConsumersSort> = { cpu: "cpu", ram: "ram", "5h": "spend", "7d": "spend" };

function Meter({ m }: { m: RailMeter }) {
    return (
        <button
            type="button"
            data-rail-meter={m.key}
            data-level={m.level}
            title={m.tip}
            aria-label={m.tip}
            onClick={(e) => toggleConsumers(SORT[m.key], e.currentTarget)}
            className="flex w-[34px] flex-none cursor-pointer flex-col items-center gap-[3px] rounded-[6px] hover:bg-surface-hover"
        >
            <span className="relative block h-[36px] w-[4px] overflow-hidden rounded-[2px] bg-border">
                <span className={cn("absolute inset-x-0 bottom-0", FILL[m.level])} style={{ height: `${m.pct}%` }} />
            </span>
            <span className="text-[9px] leading-none text-muted">{m.label}</span>
            <span className={cn("text-[10px] leading-none tabular-nums", VALUE[m.level])}>{m.pct}</span>
        </button>
    );
}

export function RailMeters({ model }: { model: AgentsViewModel }) {
    const inBar = useFiguresInBar();
    const cap = useWorkerCapacity(inBar ? undefined : FAST_POLL_MS);
    const machine = inBar ? [] : machineMeters(cap);
    const claude = usePlanDonuts(model).find((d) => d.provider === "claude");
    const quota = quotaMeters(claude, useAtomValue(model.nowAtom));
    const setShown = useSetAtom(railMetersShownAtom);
    const quotaShown = quota.length > 0;
    useEffect(() => {
        if (!quotaShown) {
            return;
        }
        setShown(true);
        return () => setShown(false);
    }, [quotaShown, setShown]);
    if (machine.length === 0 && !quotaShown) {
        return null;
    }
    return (
        <div
            data-rail-meters
            data-tip-placement="left"
            className="flex min-h-0 w-full flex-1 flex-col items-center gap-[10px] overflow-hidden pt-[10px] [container-type:size]"
        >
            <Rule />
            {machine.length > 0 ? (
                <div data-rail-meter-group="machine" className={MACHINE_GROUP}>
                    {machine.map((m) => (
                        <Meter key={m.key} m={m} />
                    ))}
                    {quotaShown ? <Rule /> : null}
                </div>
            ) : null}
            {quotaShown ? (
                <div data-rail-meter-group="quota" className="flex flex-col items-center gap-[10px]">
                    {quota.map((m) => (
                        <Meter key={m.key} m={m} />
                    ))}
                </div>
            ) : null}
        </div>
    );
}
