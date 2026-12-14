// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A run's ⋯ menu: Pause while the run can be paused, Resume while it is paused (runmenumodel.ts says which). One button
// for the run sheet's header, the lead card and the DAG header, so a run reads the same wherever it is acted on. The menu
// is the app's context menu, opened under the button; Cancel stays its own button beside it, never an item in here.

import { useMenuButton } from "@/app/element/usemenubutton";
import { cn, fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import { Ellipsis, Pause, Play } from "lucide-react";
import { pauseRun, pausingRunIdsAtom, resumePausedRun, resumingRunIdsAtom } from "./runactions";
import { runMenuChoices, type RunMenuKey, type RunMenuRun } from "./runmenumodel";

const BUTTON =
    "flex h-[23px] w-[25px] flex-none cursor-pointer items-center justify-center rounded-[6px] border border-edge-mid text-secondary hover:border-edge-strong hover:bg-surface-hover hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

const ACTION: Record<
    RunMenuKey,
    {
        icon: React.ReactNode;
        attrs: ContextMenuItem["attrs"];
        call: (channelId: string, runId: string) => Promise<void>;
    }
> = {
    pause: { icon: <Pause />, attrs: { "data-run-menu-pause": "" }, call: pauseRun },
    resume: { icon: <Play />, attrs: { "data-run-menu-resume": "" }, call: resumePausedRun },
};

export function RunMenu({
    channelId,
    runId,
    run,
    className,
}: {
    channelId: string;
    runId: string;
    run: RunMenuRun;
    className?: string;
}) {
    const pausing = useAtomValue(pausingRunIdsAtom).has(runId);
    const resuming = useAtomValue(resumingRunIdsAtom).has(runId);
    const choices = runMenuChoices(run, { pausing, resuming });
    const items = choices.map(
        (c): ContextMenuItem => ({
            label: c.label,
            title: c.title,
            enabled: c.enabled,
            icon: ACTION[c.key].icon,
            attrs: ACTION[c.key].attrs,
            click: () => fireAndForget(() => ACTION[c.key].call(channelId, runId)),
        })
    );
    const { open, onClick } = useMenuButton(items);
    if (choices.length === 0) {
        return null;
    }
    return (
        <button
            type="button"
            data-run-menu
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label="Run actions"
            title={`More: ${choices.map((c) => c.label).join(", ")}`}
            onClick={onClick}
            className={cn(BUTTON, open && "bg-surface-hover text-primary", className)}
        >
            <Ellipsis size={15} strokeWidth={1.8} aria-hidden />
        </button>
    );
}
