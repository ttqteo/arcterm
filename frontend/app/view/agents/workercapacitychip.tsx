// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { cn } from "@/util/util";
import { MemoryStick, TriangleAlert } from "lucide-react";
import {
    capacityChipLabel,
    capacityTitle,
    cpuChipLabel,
    formatGB,
    hotCpu,
    lowRam,
    type WorkerCapacity,
} from "./workercapacity";

// The free RAM, in a wide window's footer (usagemeters.tsx FooterCapacity) and as the RAM half of Float's usage button
// (FloatUsage): a narrow app bar draws no RAM at rest and raises its warning chip when it runs low (compactalert.ts). The free RAM and the machine's CPU, with how many
// more workers that holds in the tooltip, and where the Resource Manager runs (Windows), what Arc and its agents use. A
// click on it opens the Consumers panel sorted by RAM. When the free RAM is low (lowRam) or the Resource Manager reads
// Arc as busy, it takes the warning tone. Float has it short: the GB alone, "free" and "CPU" left to the tooltip; the
// full words ("3.8 GB free · 30% CPU", amber from 90%) are the footer's. In the footer it is plain text (`plain`): no
// icon at rest, and only the warning keeps its triangle.
export function WorkerCapacityChip({
    cap,
    busy = null,
    arc = null,
    short = false,
    plain = false,
}: {
    cap: WorkerCapacity;
    busy?: string | null;
    arc?: { cpu: string; mem: string } | null;
    short?: boolean;
    plain?: boolean;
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
                "flex shrink-0 items-center gap-1 whitespace-nowrap text-[11.5px] tabular-nums",
                plain && !low ? "font-normal" : "font-semibold",
                low ? "text-warning" : "text-muted"
            )}
        >
            {plain && !low ? null : <Icon size={12} aria-hidden />}
            {short ? formatGB(cap.availablebytes) : capacityChipLabel(cap)}
            {cpu != null ? (
                <>
                    <span aria-hidden className="text-muted">
                        ·
                    </span>
                    <span data-machine-cpu className={hotCpu(cap) ? "text-warning" : undefined}>
                        {cpu}
                        {short ? null : " CPU"}
                    </span>
                </>
            ) : null}
        </span>
    );
}
