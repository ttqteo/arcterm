// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { springFoldWidth } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { tipPlain } from "@/app/element/titletip";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { providerDot } from "@/app/view/agents/cockpitrailmodel";
import { toggleConsumers } from "@/app/view/agents/consumersstore";
import { RuntimeMark } from "@/app/view/agents/runtimemark";
import { useMeterItems } from "@/app/view/agents/usagemeters";
import { useWorkerCapacity } from "@/app/view/agents/workercapacitystore";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { TriangleAlert } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { compactAlert, type CompactAlert } from "./compactalert";
import { jobQueueAtom, toggleJobQueue } from "./jobqueuestore";
import { resmonSnapshotAtom } from "./resmonstore";

const TONE: Record<CompactAlert["tone"], string> = { warn: "text-warning", hot: "text-error" };

// The narrow app bar's one warning chip, in the place of the Jobs chip and the usage button (compactalert.ts picks it):
// nothing while all is well. It folds open and shut on the spring the Jarvis slot uses, so New and Sidecar slide aside
// rather than jump. The bar's gap rides inside the fold: the fold pulls back one gap (-ml) and the chip puts it back
// (ml), so a fold at width 0 takes no room at all. className: the app bar shows it below its breakpoint only
// (app-bar.tsx NARROW_ONLY), a CSS switch, so crossing the breakpoint while resizing does not animate.
export function CompactAlertChip({ model, className }: { model: AgentsViewModel; className?: string }) {
    const alert = compactAlert({
        usage: useMeterItems(model),
        cap: useWorkerCapacity(),
        arc: useAtomValue(resmonSnapshotAtom),
        jobs: useAtomValue(jobQueueAtom),
        // not read here yet, so the remote and servers warnings never raise
        remote: null,
        serversNoOwner: 0,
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
                    className={cn("-ml-2.5 flex h-[26px] flex-none", className)}
                    {...fold}
                >
                    <AlertButton alert={alert} />
                </motion.div>
            ) : null}
        </AnimatePresence>
    );
}

// the HeaderUsage button's border and height; the mark and the number in the tone each has today, a name muted before
// the number as the meters draw "wk"
function AlertButton({ alert }: { alert: CompactAlert }) {
    const tone = TONE[alert.tone];
    return (
        <button
            type="button"
            data-app-alert={alert.kind}
            aria-haspopup="dialog"
            title={tipPlain(alert.tip)}
            data-tip={alert.tip}
            onClick={(e) => {
                if (alert.open === "jobs") {
                    toggleJobQueue(e.currentTarget);
                } else if (alert.open !== "servers" && alert.open !== "remote") {
                    toggleConsumers(alert.open, e.currentTarget);
                }
            }}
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
