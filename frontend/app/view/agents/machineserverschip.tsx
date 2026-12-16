// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { Network } from "lucide-react";
import type { AgentsViewModel } from "./agents";
import { portsLabel } from "./devserversmodel";
import { toggleMachineServers } from "./machineserversopen";
import { machineServersReadingAtom } from "./machineserversstore";
import { useMachineServersView } from "./usemachineservers";

// The footer's Servers chip: how many servers run inside a git repo and, in the warning tone,
// how many of those nothing holds. Muted and icon-only with none in a repo, an icon and `?` when the last read failed.
// A click opens the Servers popover above it. Nothing until there is a reading, or a failed one.
export function MachineServersChip({ model }: { model: AgentsViewModel }) {
    const reading = useAtomValue(machineServersReadingAtom);
    const view = useMachineServersView(model);
    // a first read that failed still draws the chip, with its `?`
    if (view == null && !reading.failed) {
        return null;
    }
    const rows = view?.groups.flatMap((g) => g.rows) ?? [];
    const repoCount = view?.repoCount ?? 0;
    const noOwnerCount = view?.noOwnerCount ?? 0;
    const muted = reading.failed || repoCount === 0;
    return (
        <button
            type="button"
            data-machine-servers-chip
            aria-haspopup="dialog"
            title={rows.map((r) => portsLabel(r.server.ports)).join(" ")}
            onClick={(e) => toggleMachineServers(e.currentTarget)}
            className={cn(
                "flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded px-1 py-0.5 text-[11.5px] font-semibold tabular-nums hover:bg-surface-hover",
                muted ? "text-muted" : "text-secondary"
            )}
        >
            <Network size={12} aria-hidden />
            {reading.failed ? (
                <span>?</span>
            ) : repoCount === 0 ? null : (
                <span>
                    {repoCount}
                    {noOwnerCount > 0 ? <span className="text-warning"> · {noOwnerCount} no owner</span> : null}
                </span>
            )}
        </button>
    );
}
