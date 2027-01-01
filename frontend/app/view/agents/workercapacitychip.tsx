// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { cn } from "@/util/util";
import { MemoryStick, TriangleAlert } from "lucide-react";
import { cpuChipLabel, formatGB, hotCpu, lowRam, machineTitle, type WorkerCapacity } from "./workercapacity";

// The free RAM and the machine's CPU as the RAM half of Float's usage button (usagemeters.tsx FloatUsage), short: the GB
// and the percent alone, "free" and "CPU" left to the tooltip. The app bar draws them in its own box (HeaderFigures). The
// tooltip has how many more workers the RAM holds, and where the Resource Manager runs (Windows), what Arc and its agents
// use. When the free RAM is low (lowRam) or the Resource Manager reads Arc as busy, it takes the warning tone.
export function WorkerCapacityChip({
    cap,
    arc = null,
}: {
    cap: WorkerCapacity;
    arc?: { cpu: string; mem: string; busy: string | null } | null;
}) {
    const low = lowRam(cap) || arc?.busy != null;
    const cpu = cpuChipLabel(cap);
    const Icon = low ? TriangleAlert : MemoryStick;
    return (
        <span
            data-worker-capacity
            title={machineTitle(cap, arc)}
            className={cn(
                "flex shrink-0 items-center gap-1 whitespace-nowrap text-[11.5px] font-semibold tabular-nums",
                low ? "text-warning" : "text-muted"
            )}
        >
            <Icon size={12} aria-hidden />
            {formatGB(cap.availablebytes)}
            {cpu != null ? (
                <>
                    <span aria-hidden className="text-muted">
                        ·
                    </span>
                    <span data-machine-cpu className={hotCpu(cap) ? "text-warning" : undefined}>
                        {cpu}
                    </span>
                </>
            ) : null}
        </span>
    );
}
