// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { bindingsAtom } from "@/app/store/keybindings/store";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { MachineServersChip } from "@/app/view/agents/machineserverschip";
import { FooterUsage } from "@/app/view/agents/usagemeters";
import { formatChordString } from "@/util/keysym";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { Bug, CircleHelp } from "lucide-react";
import { bugReportAtom, openBugReport } from "./bugreportstore";
import { JobQueueChip } from "./jobqueuechip";
import { RemoteReadout } from "./remotereadout";
import { cheatsheetOpenAtom } from "./shortcuts-cheatsheet";
import { VersionTag } from "./versiontag";
import { useWideWindow } from "./widewindow";

// The right end of a hints bar: from a wide window on (widewindow.ts) the figures the app bar no longer draws, then remote
// mode (only once it is set up), servers on the machine, the shortcuts button, then the app's version, which opens What's
// new. Both hints bars draw it (the global footer and the Cockpit surface's own), so it reads the same on every surface. The
// `?` button is the cheat sheet's door with the mouse: Shift+? drops
// while typing in a terminal, and the button is there in every posture. The bug button before it opens the bug box
// (bugreportbox.tsx), lit while the box is open; its tooltip draws the chord from the binding.
//
// The figures, as plain text, before the servers chip: the Jobs chip, the free RAM and the CPU, then each provider's plan
// windows (FooterUsage). A narrow window keeps them in the app bar (its 5h figures and warning chip), so this draws none
// there. `figures` false leaves them out where another bar on screen already shows them: the Cockpit's own bar stays while a
// leader key or Ctrl is held and the hints footer comes under it, and only the Cockpit's bar draws the figures then
// (hints-footer.tsx knows the surface).
export function FooterStatus({ model, figures = true }: { model: AgentsViewModel; figures?: boolean }) {
    const bugOpen = useAtomValue(bugReportAtom).kind === "open";
    const bugKeys = useAtomValue(bindingsAtom).find((b) => b.id === "global:bug-report")?.keys;
    const bugTitle = bugKeys == null ? "Báo lỗi arcterm" : `Báo lỗi arcterm · ${formatChordString(bugKeys)}`;
    const wide = useWideWindow();
    return (
        <div className="ml-auto flex shrink-0 items-center gap-3">
            {figures && wide ? <FooterFigures model={model} /> : null}
            <RemoteReadout model={model} />
            <MachineServersChip model={model} />
            <button
                type="button"
                data-bug-report-button=""
                title={bugTitle}
                aria-label="Báo lỗi arcterm"
                aria-pressed={bugOpen}
                onClick={() => void openBugReport(model)}
                className={cn(
                    "flex size-[22px] cursor-pointer items-center justify-center rounded-md text-secondary hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                    bugOpen && "bg-surface-hover text-primary"
                )}
            >
                <Bug size={13} strokeWidth={1.8} aria-hidden />
            </button>
            <button
                type="button"
                title="Keyboard shortcuts"
                aria-label="Keyboard shortcuts"
                onClick={() => globalStore.set(cheatsheetOpenAtom, true)}
                className="flex size-[18px] cursor-pointer items-center justify-center rounded-full text-secondary hover:text-primary"
            >
                <CircleHelp size={14} strokeWidth={1.8} aria-hidden />
            </button>
            <VersionTag />
        </div>
    );
}

// The figures group: the Jobs chip (nothing while the queue is empty), then the usage button (nothing until there is a
// reading). What a panel opened from the palette hangs from when the chip it names is not on screen (appBarOpener).
function FooterFigures({ model }: { model: AgentsViewModel }) {
    return (
        <div data-footer-figures className="flex shrink-0 items-center gap-3">
            <JobQueueChip />
            <FooterUsage model={model} />
        </div>
    );
}
