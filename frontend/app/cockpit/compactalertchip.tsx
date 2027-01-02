// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { springFoldWidth } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { tipPlain } from "@/app/element/titletip";
import { globalStore } from "@/app/store/jotaiStore";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { providerDot } from "@/app/view/agents/cockpitrailmodel";
import { toggleConsumers } from "@/app/view/agents/consumersstore";
import { toggleMachineServers } from "@/app/view/agents/machineserversopen";
import { remoteStatusAtom } from "@/app/view/agents/remotestore";
import { RuntimeMark } from "@/app/view/agents/runtimemark";
import { pendingSettingsSectionAtom } from "@/app/view/agents/settingsstore";
import { useMeterItems } from "@/app/view/agents/usagemeters";
import { useMachineServersView } from "@/app/view/agents/usemachineservers";
import { useWorkerCapacity } from "@/app/view/agents/workercapacitystore";
import { landOn } from "@/app/view/jarvis/returnsurface";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { TriangleAlert } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { compactAlert, type CompactAlert } from "./compactalert";
import { jobQueueAtom, toggleJobQueue } from "./jobqueuestore";
import { resmonSnapshotAtom } from "./resmonstore";
import { useFiguresInBar } from "./widewindow";

const TONE: Record<CompactAlert["tone"], string> = { warn: "text-warning", hot: "text-error" };

// A narrow window's one warning chip on the app bar (compactalert.ts picks it; a wide window's bar draws none): nothing while
// all is well, and what the bar does not draw at rest (a weekly window, Arc, the remote, the servers, and the job queue and
// the free RAM where the bar has no boxes for them) when it needs the person. It folds open and shut on the spring the Jarvis
// slot uses, so New and Sidecar slide aside rather than jump. The bar's gap rides inside the fold: the fold pulls back one gap (-ml) and the chip puts it back (ml), so a fold at width
// 0 takes no room at all.
export function CompactAlertChip({ model }: { model: AgentsViewModel }) {
    const cap = useWorkerCapacity();
    const jobs = useAtomValue(jobQueueAtom);
    // the bar's own RAM figure and Jobs chip turn amber (HeaderFigures, JobQueueChip), so this does not say it a second time
    const figuresHere = useFiguresInBar();
    const alert = compactAlert({
        usage: useMeterItems(model),
        cap: figuresHere ? null : cap,
        arc: useAtomValue(resmonSnapshotAtom),
        jobs: figuresHere ? null : jobs,
        remote: useAtomValue(remoteStatusAtom),
        // 0 while the Servers reading is unread; the popover and this chip build the same view (usemachineservers.ts)
        serversNoOwner: useMachineServersView(model)?.noOwnerCount ?? 0,
        // the 1s clock the meters already tick on: a waiting job turns to its warning without an event to say so
        now: useAtomValue(model.nowAtom),
    });
    const fold = usePartMotion(springFoldWidth);
    return (
        <AnimatePresence initial={false}>
            {alert ? (
                <motion.div
                    key="alert"
                    data-tauri-drag-region
                    data-app-alert-fold
                    data-spot="bar"
                    className="-ml-2.5 flex h-[26px] flex-none"
                    {...fold}
                >
                    <AlertButton model={model} alert={alert} />
                </motion.div>
            ) : null}
        </AnimatePresence>
    );
}

// a click opens what its tooltip heading names (compactalert.ts HEADING): a popover that hangs from this chip, Settings >
// Remote (as the remote pill did), or the Consumers panel ranked by RAM or by spend
function openAlert(model: AgentsViewModel, open: CompactAlert["open"], chip: Element): void {
    switch (open) {
        case "jobs":
            toggleJobQueue(chip);
            return;
        case "servers":
            toggleMachineServers(chip);
            return;
        case "remote":
            globalStore.set(pendingSettingsSectionAtom, "remote");
            landOn(model.surfaceAtom, "settings");
            return;
        default:
            toggleConsumers(open, chip);
    }
}

// the HeaderFigures box's border and height; the mark and the number in the tone each has today, a name muted before
// the number as the meters draw "wk"
function AlertButton({ model, alert }: { model: AgentsViewModel; alert: CompactAlert }) {
    const tone = TONE[alert.tone];
    return (
        <button
            type="button"
            data-app-alert={alert.kind}
            aria-haspopup="dialog"
            title={tipPlain(alert.tip)}
            data-tip={alert.tip}
            onClick={(e) => openAlert(model, alert.open, e.currentTarget)}
            className="ml-2.5 flex h-[26px] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded border border-edge-mid bg-transparent px-2.5 text-[11.5px] font-semibold tabular-nums hover:border-edge-strong hover:bg-surface-raised"
        >
            <TriangleAlert size={12} aria-hidden className={tone} />
            {alert.provider != null ? (
                <RuntimeMark
                    runtime={alert.provider}
                    imageClassName="h-3 w-3 shrink-0"
                    className={cn("h-1.5 w-1.5 shrink-0 rounded-full", providerDot(alert.provider))}
                />
            ) : null}
            {alert.name != null ? <span className="text-[10.5px] font-normal text-muted">{alert.name}</span> : null}
            <span className={tone}>{alert.value}</span>
        </button>
    );
}
