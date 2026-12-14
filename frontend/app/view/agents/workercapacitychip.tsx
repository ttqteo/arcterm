// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { cn } from "@/util/util";
import { MemoryStick, TriangleAlert } from "lucide-react";
import { capacityTitle, cpuChipLabel, formatGB, hotCpu, lowRam, type WorkerCapacity } from "./workercapacity";

// The RAM half of the app bar's usage button (usagemeters.tsx HeaderUsage): the free RAM and the machine's CPU
// ("3.8 GB free · 30% CPU", amber from 90%), with how many more workers that holds in the tooltip, and where the Resource Manager runs (Windows), what Arc and its agents use. A click on it
// opens the Consumers panel sorted by RAM. When the free RAM is low (lowRam) or the Resource Manager reads Arc as busy,
// it takes the warning tone. Float's ledge has it short: the GB alone, "free" left to the tooltip.
export function WorkerCapacityChip({
    cap,
    busy = null,
    arc = null,
    short = false,
}: {
    cap: WorkerCapacity;
    busy?: string | null;
    arc?: { cpu: string; mem: string } | null;
    short?: boolean;
}) {
    const low = lowRam(cap) || busy != null;
    const cpu = cpuChipLabel(cap);
    const Icon = low ? TriangleAlert : MemoryStick;
    const title = [
        capacityTitle(cap),
        arc ? `Arc and its agents: ${arc.cpu} CPU · ${arc.mem}${busy ? `, ${busy}` : ""}` : null,
    ]
        .filter(Boolean)
        .join("\n");
    return (
        <span
            data-worker-capacity
            title={title}
            className={cn(
                "flex shrink-0 items-center gap-1 whitespace-nowrap text-[11.5px] font-semibold tabular-nums",
                low ? "text-warning" : "text-muted"
            )}
        >
            <Icon size={12} aria-hidden />
            {/* below 1200px the app bar has it short too, "free" and "CPU" left to the tooltip: at a 1000px window
                the bar pushed the window's Close past its edge (app-bar-narrow) */}
            {short ? (
                formatGB(cap.availablebytes)
            ) : (
                // capacityChipLabel is the GB and " free"; the word alone hides, so the text stays one label
                <span>
                    {formatGB(cap.availablebytes)}
                    <span className="max-[1199px]:hidden"> free</span>
                </span>
            )}
            {cpu != null ? (
                <>
                    <span aria-hidden className="text-muted">
                        ·
                    </span>
                    <span data-machine-cpu className={hotCpu(cap) ? "text-warning" : undefined}>
                        {cpu}
                        {short ? null : <span className="max-[1199px]:hidden"> CPU</span>}
                    </span>
                </>
            ) : null}
        </span>
    );
}
