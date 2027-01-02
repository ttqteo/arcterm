// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The app bar's figures, one box beside New: the machine's CPU and RAM, then the plan windows. Each figure is a button onto
// the same Consumers panel (consumerspanel.tsx), which spells all of them out at its top and lists who uses them: the one
// clicked picks the column the list is ranked by. They were two boxes, and a click on either opened the same thing.
// The quota stands in the bar at every width; CPU and RAM from FIGURES_BAR_PX on (widewindow.ts). A narrow window's quota is
// each provider's 5-hour window as its logo, a muted "5h" and the percent, coloured by how much is used (usageLevel, not by
// pace: a fast start read red at 27%); a weekly window there raises the warning chip when it warns (compactalert.ts). A wide
// window has every window, each with a small bar, a tick at how much of its time has passed, and the 5-hour countdown.
// A model's own weekly window (a Team seat's Fable share) is left to the Usage surface.
// Float has no app bar: its ledge shows FloatUsage, the free RAM short, then each provider's first
// window alone (the 5-hour one), the rest in its tooltip, one borderless button onto the same Consumers panel.

import { readout } from "@/app/cockpit/resmon";
import { resmonSnapshotAtom } from "@/app/cockpit/resmonstore";
import { Meter } from "@/app/element/meter";
import { tipPlain } from "@/app/element/titletip";
import { cn, fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import { Fragment, useEffect, type ReactNode } from "react";
import type { AgentsViewModel } from "./agents";
import { usageLevel } from "./agentsviewmodel";
import {
    formatResetShort,
    meterDetail,
    meterTip,
    meterTitle,
    providerDot,
    usageBarVisible,
    windowElapsed,
    windowUsedTokens,
} from "./cockpitrailmodel";
import type { ConsumersSort } from "./consumers";
import { toggleConsumers } from "./consumersstore";
import { railMetersShownAtom } from "./railmetersmodel";
import {
    activeClaudeKeyAtom,
    claudeIdentityAtom,
    planDonuts,
    planWindows,
    savedRateLimitsAtom,
} from "./ratelimitstore";
import { RuntimeMark } from "./runtimemark";
import { loadWindowTokens, windowTokensAtom, type WindowTokens } from "./windowtokenstore";
import { machineFigures, machineTitle } from "./workercapacity";
import { WorkerCapacityChip } from "./workercapacitychip";
import { useWorkerCapacity } from "./workercapacitystore";

// neutral while ok, as on the Usage surface: amber and red are the signal, and the accent stays the New button's
const LEVEL_BAR: Record<"ok" | "warn" | "hot", string> = { ok: "bg-muted", warn: "bg-warning", hot: "bg-error" };
export const LEVEL_TXT: Record<"ok" | "warn" | "hot", string> = {
    ok: "text-primary",
    warn: "text-warning",
    hot: "text-error",
};

// The app bar is always mounted, so this reads everything itself rather than borrowing a surface's state.
// Rate-limit windows are account-scoped, not per-agent: every agent's live reading collapses to one block
// per provider (last live wins), merged over the saved snapshot so it survives idle — the aggregation the
// Usage surface uses. Only running agents count as live (liveWindowAgents): an idle one holds the reading
// frozen at its last turn and would pin the meter to that old value. Claude's windows are the active Claude
// account's only (planDonuts). The 1s clock rolls a window over the moment it resets.
/** The plan windows the app bar shows: every live agent's reading merged over the saved snapshot (planDonuts). */
export function usePlanDonuts(model: AgentsViewModel): ReturnType<typeof planDonuts> {
    const agents = useAtomValue(model.agentsAtom);
    const saved = useAtomValue(savedRateLimitsAtom);
    const activeKey = useAtomValue(activeClaudeKeyAtom);
    const identity = useAtomValue(claudeIdentityAtom);
    const now = useAtomValue(model.nowAtom);
    return planDonuts(agents, saved, activeKey, identity, now);
}

export interface MeterItem {
    key: string;
    provider: string;
    // the provider's first window shown, which carries its logo
    first: boolean;
    short: string;
    pct: number;
    // how much of the window has passed, 0 to 1: the pace tick on its bar
    elapsed: number | null;
    // the 5-hour window's time left; a weekly window is days out and nobody waits it out: the tooltip says the time
    countdown: string | null;
    title: string;
    // its tokens and its reset, without the percent (cockpitrailmodel.ts meterDetail)
    detail: string;
    // the same reading with its use toned, for the hover tip (cockpitrailmodel.ts meterTip)
    tip: string;
}

/** Every window worth a bar, each provider's 5-hour one first, with the tokens for the tooltips loaded as windows reset. */
export function useMeterItems(model: AgentsViewModel): MeterItem[] {
    const windowTokens = useAtomValue(windowTokensAtom);
    const now = useAtomValue(model.nowAtom);
    const donuts = usePlanDonuts(model);
    const claude = donuts.find((d) => d.provider === "claude");
    useEffect(() => {
        if (claude == null) {
            return;
        }
        fireAndForget(() => loadWindowTokens(claude.fivehour.reset, claude.week.reset));
    }, [claude?.fivehour.reset, claude?.week.reset]);
    return meterItems(donuts, windowTokens, now);
}

// the box of the Jobs chip (jobqueuechip.tsx), made as the figures' box beside it is
export const BAR_BOX =
    "flex h-[26px] shrink-0 cursor-pointer items-center gap-2.5 whitespace-nowrap rounded border border-edge-mid bg-transparent px-2.5 hover:border-edge-strong hover:bg-surface-raised";

/** A plan window's use as a bar, with a tick at how much of its time has passed. */
export function PlanBar({ item, height, className }: { item: MeterItem; height: number; className?: string }) {
    return (
        <span data-usage-bar className={cn("relative block", className)}>
            <Meter
                pct={item.pct}
                fill={LEVEL_BAR[usageLevel(item.pct)]}
                height={height}
                radius={3}
                className="w-full"
            />
            {item.elapsed != null ? (
                <span
                    data-usage-pace
                    className="absolute -bottom-0.5 -top-0.5 -ml-px w-0.5 rounded-[1px] bg-ink-hi"
                    style={{ left: `${item.elapsed * 100}%` }}
                />
            ) : null}
        </span>
    );
}

const FIGURES = "[data-app-figures]";

// one figure of the box: a click opens the panel ranked by it, hung from the whole box whichever figure was pressed
function BarFigure({
    sort,
    tip,
    children,
    ...attrs
}: {
    sort: ConsumersSort;
    tip: string;
    children: ReactNode;
    "data-machine-figure"?: string;
    "data-usage-window"?: string;
}) {
    return (
        <button
            type="button"
            {...attrs}
            aria-haspopup="dialog"
            title={tipPlain(tip)}
            data-tip={tip}
            onClick={(e) => toggleConsumers(sort, e.currentTarget.closest(FIGURES))}
            className="flex h-full cursor-pointer items-center gap-1.5 px-2.5 hover:bg-surface-raised focus-visible:outline focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent"
        >
            {children}
        </button>
    );
}

const Rule = () => <span aria-hidden className="h-3.5 w-px flex-none bg-edge-mid" />;

/** The app bar's figures, beside New. `machine` adds the CPU and the RAM in use (widewindow.ts useFiguresInBar), each
 *  amber when it warns (machineFigures); `wide` draws every plan window with its bar (useWideWindow), else each
 *  provider's 5h figure alone. */
export function HeaderFigures({ model, wide, machine }: { model: AgentsViewModel; wide: boolean; machine: boolean }) {
    // while the folded agent rail on screen draws Claude's 5h and 7d (railmeters.tsx), the bar leaves Claude to it, so the
    // same number is not shown twice; another provider's windows stay
    const railShown = useAtomValue(railMetersShownAtom);
    const onAgent = useAtomValue(model.surfaceAtom) === "agent";
    const omit = railShown && onAgent ? "claude" : undefined;
    const items = useMeterItems(model).filter((m) => m.provider !== omit);
    const windows = wide ? items : items.filter((m) => m.short === "5h");
    const cap = useWorkerCapacity();
    const snap = useAtomValue(resmonSnapshotAtom);
    // what Arc and its agents use, where the Resource Manager reads it: a figure warns when Arc holds it high
    const arc = readout(snap);
    const busy = arc.busy != null && snap != null ? { cpu: snap.busycpu, mem: snap.busymem } : undefined;
    const figures = machine && cap != null ? machineFigures(cap, busy) : [];
    if (figures.length === 0 && windows.length === 0) {
        return null;
    }
    const machineTip = (what: string) =>
        `${what}: click for what uses it\n\n${machineTitle(cap!, arc.ready ? arc : null)}`;
    // every window's line, with the time the 5-hour one has left where the bar itself does not draw it
    const planTip = [
        "Plan use: click for what spends it",
        "",
        ...items.map((m) => (!wide && m.countdown != null ? `${m.tip} · ${m.countdown} left` : m.tip)),
    ].join("\n");
    return (
        <div
            data-app-figures
            data-spot="bar"
            role="group"
            aria-label="CPU, RAM and plan use"
            className="flex h-[26px] shrink-0 items-center overflow-hidden whitespace-nowrap rounded border border-edge-mid hover:border-edge-strong"
        >
            {figures.length > 0 ? (
                <span data-app-machine className="flex h-full items-center">
                    {figures.map((f, i) => (
                        <Fragment key={f.key}>
                            {i > 0 ? <Rule /> : null}
                            <BarFigure sort={f.key} tip={machineTip(f.label)} data-machine-figure={f.key}>
                                <span className="text-[10.5px] text-muted">{f.label}</span>
                                {/* room for two digits always, so the agent's header does not shift as a figure crosses 10% */}
                                <span
                                    className={cn(
                                        "min-w-[3ch] text-right text-[11px] font-semibold tabular-nums",
                                        f.warn ? "text-warning" : "text-primary"
                                    )}
                                >
                                    {f.value}
                                </span>
                            </BarFigure>
                        </Fragment>
                    ))}
                </span>
            ) : null}
            {figures.length > 0 && windows.length > 0 ? <Rule /> : null}
            {windows.length > 0 ? (
                <span data-app-usage className="flex h-full items-center">
                    {windows.map((m, i) => (
                        <Fragment key={m.key}>
                            {i > 0 ? <Rule /> : null}
                            <BarFigure sort="spend" tip={planTip} data-usage-window={m.short}>
                                {m.first ? (
                                    <RuntimeMark
                                        runtime={m.provider}
                                        imageClassName="h-3 w-3 shrink-0"
                                        className={cn("h-1.5 w-1.5 shrink-0 rounded-full", providerDot(m.provider))}
                                    />
                                ) : null}
                                {/* named, so the 5-hour figure is never read as the weekly one */}
                                <span className="text-[10.5px] text-muted">{m.short}</span>
                                {wide ? <PlanBar item={m} height={5} className="w-11" /> : null}
                                <span
                                    className={cn(
                                        "text-[11px] font-semibold tabular-nums",
                                        LEVEL_TXT[usageLevel(m.pct)]
                                    )}
                                >
                                    {Math.round(m.pct)}%
                                </span>
                                {wide && m.countdown != null ? (
                                    <span className="text-[10.5px] tabular-nums text-muted">{m.countdown}</span>
                                ) : null}
                            </BarFigure>
                        </Fragment>
                    ))}
                </span>
            ) : null}
        </div>
    );
}

/** Float's usage, on the ledge (float-ledge.tsx): the free RAM (the GB alone), then each provider's first window, its
 *  logo and the percent alone, kept compact for a narrow float; the 5-hour countdown and every window are in the
 *  tooltip. One borderless button: the RAM half opens the Consumers panel ranked by RAM, where an agent is put to sleep
 *  or stopped to free memory, anywhere else ranked by spend; the panel narrows to the float (PANEL_MAX_WIDTH). */
export function FloatUsage({ model }: { model: AgentsViewModel }) {
    const items = useMeterItems(model);
    const cap = useWorkerCapacity();
    const arc = readout(useAtomValue(resmonSnapshotAtom));
    const shown = items.filter((m) => m.first);
    if (cap == null && shown.length === 0) {
        return null;
    }
    const floatTip = [
        cap != null ? "RAM: click for what uses it" : "Plan use: click for what spends it",
        "",
        ...items.map((m) => m.tip),
    ]
        .join("\n")
        .trim();
    return (
        <button
            type="button"
            data-float-usage
            aria-haspopup="dialog"
            title={tipPlain(floatTip)}
            data-tip={floatTip}
            onClick={(e) =>
                toggleConsumers(
                    (e.target as Element).closest("[data-worker-capacity]") != null ? "ram" : "spend",
                    e.currentTarget
                )
            }
            className="mr-1.5 flex h-[26px] flex-none cursor-pointer items-center gap-1.5 rounded-[7px] border-0 bg-transparent px-1.5 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
            {cap != null ? <WorkerCapacityChip cap={cap} arc={arc.ready ? arc : null} /> : null}
            {cap != null && shown.length > 0 ? <span aria-hidden className="h-3.5 w-px bg-edge-mid" /> : null}
            {shown.map((m) => {
                const lvl = usageLevel(m.pct);
                return (
                    <span key={m.key} className="flex items-center gap-1">
                        <RuntimeMark
                            runtime={m.provider}
                            imageClassName="h-3 w-3 shrink-0"
                            className={cn("h-1.5 w-1.5 shrink-0 rounded-full", providerDot(m.provider))}
                        />
                        {/* Float keeps to the number: the bar and the reset countdown are in the tooltip's line */}
                        <span className={cn("text-[11px] font-semibold tabular-nums", LEVEL_TXT[lvl])}>
                            {Math.round(m.pct)}%
                        </span>
                    </span>
                );
            })}
        </button>
    );
}

function meterItems(
    donuts: ReturnType<typeof planDonuts>,
    windowTokens: WindowTokens | null,
    now: number
): MeterItem[] {
    return donuts.flatMap((d) =>
        planWindows(d)
            // a model's own weekly window (Fable wk) stays on the Usage surface: the app bar keeps to 5h and wk
            .filter((p) => !p.key.startsWith("scoped:"))
            .filter((p) => usageBarVisible(p.w.pct, d.stale != null, p.w.reset))
            .map((p, i) => {
                const reset = p.w.reset;
                const used = p.tokens ? windowUsedTokens(d.provider, windowTokens, p.tokens) : undefined;
                return {
                    key: `${d.provider}:${p.key}`,
                    provider: d.provider,
                    first: i === 0,
                    short: p.short,
                    pct: p.w.pct!,
                    elapsed: windowElapsed(reset, p.windowMs, now) ?? null,
                    countdown: p.key === "fivehour" && reset ? formatResetShort(reset, now) : null,
                    title: meterTitle(p.label, p.w.pct!, used, reset, now),
                    detail: meterDetail(used, reset, now),
                    tip: meterTip(p.label, p.w.pct!, usageLevel(p.w.pct!), used, reset, now),
                };
            })
    );
}
