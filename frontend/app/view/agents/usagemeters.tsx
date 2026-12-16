// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The app bar's usage button, at every width. A wide window (widewindow.ts) has the full one: the free RAM
// (WorkerCapacityChip), then each provider's logo and its 5-hour and weekly windows as small bars, each with a tick at how
// much of its window has passed, and the 5-hour countdown; a click on the RAM half ranks the Consumers panel by RAM,
// anywhere else by tokens. A narrow one has FiveHourUsage: each provider's 5-hour window as its logo, a muted "5h" and the
// percent, coloured by how much is used (usageLevel, not by pace: a fast start read red at 27%). No bar and no countdown,
// so the quota stays in sight without taking the room the bar's other boxes need; every window's line (the weekly ones
// too, a model's own weekly window, a Team seat's Fable share, is left to the Usage surface), its tokens, its reset
// time and the 5-hour countdown are on hover. A click opens the Consumers panel ranked by tokens (consumerspanel.tsx).
// There the weekly window and the free RAM are not drawn at rest: they raise the warning chip when they warn
// (compactalert.ts). Float has no app bar: its ledge shows FloatUsage, the free RAM short, then each provider's first
// window alone (the 5-hour one), the rest in its tooltip, one borderless button onto the same Consumers panel.

import { readout } from "@/app/cockpit/resmon";
import { resmonSnapshotAtom } from "@/app/cockpit/resmonstore";
import { Meter } from "@/app/element/meter";
import { tipPlain } from "@/app/element/titletip";
import { cn, fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import { Fragment, useEffect } from "react";
import type { AgentsViewModel } from "./agents";
import { usageLevel } from "./agentsviewmodel";
import {
    formatResetShort,
    meterTip,
    meterTitle,
    providerDot,
    usageBarVisible,
    windowElapsed,
    windowUsedTokens,
} from "./cockpitrailmodel";
import { toggleConsumers } from "./consumersstore";
import {
    activeClaudeKeyAtom,
    claudeIdentityAtom,
    planDonuts,
    planWindows,
    savedRateLimitsAtom,
} from "./ratelimitstore";
import { RuntimeMark } from "./runtimemark";
import { loadWindowTokens, windowTokensAtom, type WindowTokens } from "./windowtokenstore";
import { WorkerCapacityChip } from "./workercapacitychip";
import { useWorkerCapacity } from "./workercapacitystore";

// neutral while ok, as on the Usage surface: amber and red are the signal, and the accent stays the New button's
const LEVEL_BAR: Record<"ok" | "warn" | "hot", string> = { ok: "bg-muted", warn: "bg-warning", hot: "bg-error" };
const LEVEL_TXT: Record<"ok" | "warn" | "hot", string> = {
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
    // the 5-hour window's time left; a weekly window is days out and nobody waits it out: its tick says the pace, the
    // tooltip the time
    countdown: string | null;
    title: string;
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

/** The app bar's usage button. full: a wide window's (widewindow.ts), the free RAM and every meter; else the 5h figures. */
export function HeaderUsage({ model, full }: { model: AgentsViewModel; full: boolean }) {
    return full ? <FullUsage model={model} /> : <FiveHourUsage model={model} />;
}

function FullUsage({ model }: { model: AgentsViewModel }) {
    const items = useMeterItems(model);
    const cap = useWorkerCapacity();
    // what Arc and its agents use, where the Resource Manager reads it (Windows): the chip warns when Arc is busy
    const arc = readout(useAtomValue(resmonSnapshotAtom));
    // nothing until there is a reading of either
    if (cap == null && items.length === 0) {
        return null;
    }
    return (
        <button
            type="button"
            data-app-usage
            aria-haspopup="dialog"
            onClick={(e) =>
                toggleConsumers(
                    (e.target as Element).closest("[data-worker-capacity]") != null ? "ram" : "tokens",
                    e.currentTarget
                )
            }
            className="flex h-[26px] shrink-0 cursor-pointer items-center gap-2.5 rounded border border-edge-mid bg-transparent px-2.5 hover:border-edge-strong hover:bg-surface-raised"
        >
            {cap != null ? <WorkerCapacityChip cap={cap} busy={arc.busy} arc={arc.ready ? arc : null} /> : null}
            {cap != null && items.length > 0 ? <span className="h-3.5 w-px bg-edge-mid" /> : null}
            <UsageMeters items={items} />
        </button>
    );
}

function FiveHourUsage({ model }: { model: AgentsViewModel }) {
    // no refresh button here: the poll keeps the reading current and an account switch asks at once
    // (claudequota.ts); the Usage surface keeps the manual one
    const items = useMeterItems(model);
    const fiveHour = items.filter((m) => m.short === "5h");
    // nothing until a provider has a 5-hour reading
    if (fiveHour.length === 0) {
        return null;
    }
    // every window's line, the 5-hour one with the time it has left, which the bar itself does not draw
    const tip = [
        "Token use by agent",
        "",
        ...items.map((m) => (m.short === "5h" && m.countdown != null ? `${m.tip} · ${m.countdown} left` : m.tip)),
    ].join("\n");
    return (
        <button
            type="button"
            data-app-usage
            aria-haspopup="dialog"
            title={tipPlain(tip)}
            data-tip={tip}
            onClick={(e) => toggleConsumers("tokens", e.currentTarget)}
            className="flex h-[26px] shrink-0 cursor-pointer items-center gap-2.5 rounded border border-edge-mid bg-transparent px-2.5 hover:border-edge-strong hover:bg-surface-raised"
        >
            <span data-usage-meters className="flex items-center gap-2.5">
                {fiveHour.map((m, i) => (
                    <Fragment key={m.key}>
                        {i > 0 ? <span className="h-3.5 w-px bg-edge-mid" /> : null}
                        <span className="flex items-center gap-1">
                            <RuntimeMark
                                runtime={m.provider}
                                imageClassName="h-3 w-3 shrink-0"
                                className={cn("h-1.5 w-1.5 shrink-0 rounded-full", providerDot(m.provider))}
                            />
                            {/* named, so it is never read as the weekly figure */}
                            <span className="text-[10.5px] text-muted">{m.short}</span>
                            <span
                                className={cn("text-[11px] font-semibold tabular-nums", LEVEL_TXT[usageLevel(m.pct)])}
                            >
                                {Math.round(m.pct)}%
                            </span>
                        </span>
                    </Fragment>
                ))}
            </span>
        </button>
    );
}

/** Float's usage, on the ledge (float-ledge.tsx): the free RAM (the GB alone), then each provider's first window, its
 *  logo and the percent alone, kept compact for a narrow float; the 5-hour countdown and every window are in the
 *  tooltip. One borderless button: the RAM half opens the Consumers panel ranked by RAM, where an agent is put to sleep
 *  or stopped to free memory, anywhere else ranked by tokens; the panel narrows to the float (PANEL_MAX_WIDTH). */
export function FloatUsage({ model }: { model: AgentsViewModel }) {
    const items = useMeterItems(model);
    const cap = useWorkerCapacity();
    const arc = readout(useAtomValue(resmonSnapshotAtom));
    const shown = items.filter((m) => m.first);
    if (cap == null && shown.length === 0) {
        return null;
    }
    const floatTip = [
        cap != null ? "RAM: click for what uses it" : "Token use by agent",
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
                    (e.target as Element).closest("[data-worker-capacity]") != null ? "ram" : "tokens",
                    e.currentTarget
                )
            }
            className="mr-1.5 flex h-[26px] flex-none cursor-pointer items-center gap-1.5 rounded-[7px] border-0 bg-transparent px-1.5 hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
            {cap != null ? <WorkerCapacityChip cap={cap} busy={arc.busy} arc={arc.ready ? arc : null} short /> : null}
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
                    elapsed: windowElapsed(reset, p.windowMs, now),
                    countdown: p.key === "fivehour" && reset ? formatResetShort(reset, now) : null,
                    title: meterTitle(p.label, p.w.pct!, used, reset, now),
                    tip: meterTip(p.label, p.w.pct!, usageLevel(p.w.pct!), used, reset, now),
                };
            })
    );
}

function UsageMeters({ items }: { items: MeterItem[] }) {
    // no refresh button here: the poll keeps the reading current and an account switch asks at once
    // (claudequota.ts); the Usage surface keeps the manual one
    if (items.length === 0) {
        return null;
    }
    const tip = ["Token use by agent", "", ...items.map((m) => m.tip)].join("\n");
    return (
        <span data-usage-meters title={tipPlain(tip)} data-tip={tip} className="flex items-center gap-2.5">
            {items.map((m, i) => {
                const lvl = usageLevel(m.pct);
                return (
                    <Fragment key={m.key}>
                        {i > 0 ? <span className="h-3.5 w-px bg-edge-mid" /> : null}
                        {m.first ? (
                            <RuntimeMark
                                runtime={m.provider}
                                imageClassName="h-3 w-3 shrink-0"
                                className={cn("h-1.5 w-1.5 shrink-0 rounded-full", providerDot(m.provider))}
                            />
                        ) : null}
                        <span className="text-[10.5px] text-muted">{m.short}</span>
                        <span data-usage-bar className="relative">
                            <Meter pct={m.pct} fill={LEVEL_BAR[lvl]} height={5} radius={3} className="w-11" />
                            {m.elapsed != null ? (
                                <span
                                    data-usage-pace
                                    className="absolute -top-0.5 -ml-px h-[9px] w-0.5 rounded-[1px] bg-ink-hi"
                                    style={{ left: `${m.elapsed * 100}%` }}
                                />
                            ) : null}
                        </span>
                        <span className={cn("text-[11px] font-semibold tabular-nums", LEVEL_TXT[lvl])}>
                            {Math.round(m.pct)}%
                        </span>
                        {m.countdown != null ? (
                            <span className="whitespace-nowrap text-[10.5px] tabular-nums text-muted">
                                {m.countdown}
                            </span>
                        ) : null}
                    </Fragment>
                );
            })}
        </span>
    );
}
