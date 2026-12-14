// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Chat's context popover: what the footer's ring opens (chatfooter.tsx ContextChip; docs/superpowers/specs/
// 2026-12-14-chat-context-popover-design.md). Head ("20% used", "200k of 1M"), the stacked bar, one row per group
// (Messages, Memory files, System tools, …), the cache line, the free space, then Compact and the read time with Refresh.
// The bar, the group rows and the cache line are ctxbreakdownview.tsx's, which the Agent details rail draws too, in the
// popover's layout: each group's share is of the whole window and the bar fills only as far as the context is used. The
// breakdown comes from Claude Code's /context (ctxbreakdownstore.ts, one read per folder, shared with the rail), read when
// the popover opens on a folder nothing has read; Messages stays live, recomputed every render from the turn's percent.
// A Claude agent with no folder or no window to read /context against shows the head and a plain bar. The
// choices are chatcontextmodel.ts's. The body lives only while the popover is open, so its effects run on open and its
// minute tick stops on close.

import { StackedMeter } from "@/app/element/meter";
import { microFade } from "@/app/element/motiontokens";
import { SkeletonLine } from "@/app/element/skeleton";
import { usePartMotion } from "@/app/element/springbatch";
import { globalStore } from "@/app/store/jotaiStore";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { resolveCwd } from "./agentcwdresolve";
import type { AgentVM } from "./agentsviewmodel";
import { agentCacheStatusAtom, agentCacheStatusIdAtom, formatCacheCountdown } from "./cachestatusstore";
import { contextPopover, readOnOpen } from "./chatcontextmodel";
import { compactBuffer, contextGroups, fmtTok, freeTokens, ofWindow, readAgo } from "./ctxbreakdown";
import { ctxBreakdownAtom, readCtxBreakdown } from "./ctxbreakdownstore";
import { CtxBar, CtxCacheLine, CtxGroupList } from "./ctxbreakdownview";
import { railCwdsAtom } from "./railstore";

// the cache countdown and "Read N min ago" are minutes: one redraw a minute while the popover is open
const TICK_MS = 60_000;

// the board's text buttons (Compact, Refresh, Try again): accent words, a faint ground on hover; -ml / -mr put the words
// level with the popover's padding
const TEXT_BTN =
    "flex-none cursor-pointer rounded-[6px] px-[8px] py-[3px] text-[12px] font-semibold text-accent-soft hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:text-muted disabled:hover:bg-transparent";

// The bar of a popover with no groups to draw: the context in use as one fill of the track
function PlainBar({ pct, fill }: { pct: number; fill: string }) {
    return (
        <div data-ctx-bar-plain>
            <StackedMeter
                height={8}
                radius={4}
                track="bg-border"
                segs={[{ key: "used", value: pct, fill }]}
                total={100}
            />
        </div>
    );
}

type Region = "data" | "skeleton" | "failed" | "plain";

export function ChatContextPopover({
    agent,
    pct,
    asleep,
    dozing,
    onCompact,
}: {
    agent: AgentVM;
    /** the context in use now, as the ring shows it */
    pct: number;
    asleep: boolean;
    dozing: boolean;
    onCompact: () => void;
}) {
    const max = agent.usage?.contextmax;
    // the folder the breakdown is read in and kept under: the rail's key, so the two share one read. An agent the rail has
    // not shown has none yet: the first open resolves it from the agent's terminal and transcript (as shipstore.ts does)
    const known = useAtomValue(railCwdsAtom)[agent.id] ?? agent.cwd ?? null;
    const claude = (agent.agent || "claude") === "claude";
    const [resolved, setResolved] = useState<string | null>(null);
    useEffect(() => {
        if (known != null || !claude || !max) {
            return;
        }
        let live = true;
        void resolveCwd(agent.transcriptPath, agent.blockId).then((c) => {
            if (live) {
                setResolved(c);
            }
        });
        return () => {
            live = false;
        };
    }, [known, claude, max, agent.transcriptPath, agent.blockId]);
    const cwd = known ?? resolved;

    const pop = contextPopover({ runtime: agent.agent, cwd, pct, max, asleep, dozing });
    const readable = pop.view === "breakdown" && cwd != null;
    const st = useAtomValue(ctxBreakdownAtom(readable ? cwd : ""));
    // opening reads a folder nothing has read; the store's own state is asked, not this render's, so a second effect run
    // cannot start a second read
    useEffect(() => {
        if (readable && readOnOpen(pop.view, globalStore.get(ctxBreakdownAtom(cwd)).state)) {
            void readCtxBreakdown(cwd, false);
        }
    }, [readable, cwd]);

    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const tick = setInterval(() => setNow(Date.now()), TICK_MS);
        return () => clearInterval(tick);
    }, []);
    // the cache countdown is the rail's, kept for the agent it loaded last: only this agent's own shows here
    const cacheStatus = useAtomValue(agentCacheStatusAtom);
    const cacheId = useAtomValue(agentCacheStatusIdAtom);
    const cache = cacheId === agent.id ? formatCacheCountdown(cacheStatus, now) : "—";

    const data = readable ? (st.state === "ready" ? st.data : st.state === "reading" ? st.prev : undefined) : undefined;
    const live = pop.liveTokens ?? 0;
    const windowTokens = max ?? 0;
    // Messages is the live context minus what every turn loads, so it moves with every turn while the rest is the read's
    const groups = useMemo(
        () => (data ? ofWindow(contextGroups(data, live), windowTokens) : []),
        [data, live, windowTokens]
    );
    const reading = readable && (st.state === "reading" || st.state === "idle");
    const failed = readable && !data && st.state === "failed";
    const region: Region = !readable ? "plain" : data ? "data" : failed ? "failed" : "skeleton";
    const swap = usePartMotion(microFade);

    let body: ReactNode;
    if (region === "data") {
        body = (
            <>
                <div data-ctx-bar className={cn(pop.dim && "opacity-60")}>
                    <CtxBar groups={groups} layout="popover" windowTokens={windowTokens} />
                </div>
                <div className="mt-[6px] flex flex-col">
                    <CtxGroupList groups={groups} layout="popover" dim={pop.dim} />
                </div>
            </>
        );
    } else if (region === "skeleton") {
        body = (
            <>
                <div data-ctx-skeleton>
                    <SkeletonLine className="h-[8px] w-full rounded-[4px]" />
                </div>
                <div className="mt-[10px] flex flex-col gap-[9px]">
                    <SkeletonLine className="h-[10px] w-[86%] rounded-[4px]" />
                    <SkeletonLine className="h-[10px] w-[72%] rounded-[4px]" />
                    <SkeletonLine className="h-[10px] w-[78%] rounded-[4px]" />
                </div>
                <p data-ctx-reading-note className="mt-[10px] text-[11.5px] leading-[1.5] text-muted">
                    {`Reading what fills the ${fmtTok(live)} from Claude Code's /context… about 30 s. It runs beside the agent and adds nothing to the conversation.`}
                </p>
            </>
        );
    } else if (region === "failed") {
        body = (
            <>
                <PlainBar pct={pct} fill="bg-edge-strong" />
                <div data-ctx-failed className="mt-[10px] flex items-start gap-[7px]">
                    <span aria-hidden className="mt-[5px] h-[6px] w-[6px] flex-none rounded-full bg-error" />
                    <p className="text-[11.5px] leading-[1.5] text-secondary">
                        {`Couldn't read /context: ${st.state === "failed" ? st.error.replace(/\.+$/, "") : ""}.`}
                    </p>
                </div>
            </>
        );
    } else {
        body = <PlainBar pct={pct} fill="bg-muted" />;
    }

    // the right end of the bottom row: the read time and Refresh over the groups, Try again after a failure, and while a
    // first read runs, the word for it
    const readNote = region === "data" ? (reading ? "Reading…" : `Read ${readAgo(data!.readat, now)}`) : null;

    return (
        <div
            data-ctx-popover
            data-ctx-region={region}
            data-ctx-asleep={asleep ? "" : undefined}
            className="flex flex-col"
        >
            <div data-ctx-head className="flex items-baseline gap-[8px]">
                <span className="text-[13px] font-semibold text-primary">Context</span>
                <span className="flex-1" />
                <span data-ctx-used className={cn("text-[12px]", pop.dim ? "text-muted" : "text-secondary")}>
                    <b className={cn("font-semibold", pop.dim ? "text-secondary" : "text-primary")}>{pop.head.pct}</b>{" "}
                    {pop.head.tail}
                </span>
                {pop.head.figure != null ? (
                    <span data-ctx-figure className="text-[12px] text-muted">
                        {pop.head.figure}
                    </span>
                ) : null}
            </div>

            {/* the skeleton, the failure, the plain bar and the groups trade places in one grid cell, so they crossfade
            where they stand; the groups keep the one key through a refresh, so an open group stays open */}
            <div className="mt-[9px] grid">
                <AnimatePresence initial={false}>
                    <motion.div
                        key={region}
                        {...swap}
                        data-ctx-layer={region}
                        className="col-start-1 row-start-1 min-w-0"
                    >
                        {body}
                    </motion.div>
                </AnimatePresence>
            </div>

            {pop.cacheLine && pop.liveTokens != null ? (
                <CtxCacheLine
                    cache={cache}
                    liveTokens={pop.liveTokens}
                    windowTokens={windowTokens}
                    className="mt-[8px] border-t border-edge-faint pt-[9px] text-[11.5px] text-secondary"
                />
            ) : null}
            {data ? (
                <div data-ctx-free className="mt-[6px] text-[11px] text-muted">
                    Free {fmtTok(freeTokens(windowTokens, live))} · autocompact keeps {fmtTok(compactBuffer(data))}
                </div>
            ) : null}

            <div className="mt-[8px] flex items-center gap-[6px]">
                {pop.compact ? (
                    <button
                        type="button"
                        data-ctx-compact
                        title="Send /compact: Claude summarizes the conversation so far to free context"
                        onClick={onCompact}
                        className={cn(TEXT_BTN, "-ml-[6px]")}
                    >
                        Compact
                    </button>
                ) : null}
                <span className="flex-1" />
                {readNote != null ? (
                    <span data-ctx-read-ago className="text-[11px] text-muted">
                        {readNote}
                    </span>
                ) : null}
                {region === "skeleton" ? (
                    <span data-ctx-reading className="text-[11px] text-muted">
                        Reading…
                    </span>
                ) : null}
                {region === "data" ? (
                    <button
                        type="button"
                        data-ctx-refresh
                        disabled={reading}
                        title="Read the context again (runs /context between turns, about 30 s)"
                        onClick={() => void readCtxBreakdown(cwd!, true)}
                        className={cn(TEXT_BTN, "-mr-[6px]")}
                    >
                        Refresh
                    </button>
                ) : null}
                {region === "failed" ? (
                    <button
                        type="button"
                        data-ctx-retry
                        title="Read the context again (runs /context between turns, about 30 s)"
                        onClick={() => void readCtxBreakdown(cwd!, true)}
                        className={cn(TEXT_BTN, "-mr-[6px]")}
                    >
                        Try again
                    </button>
                ) : null}
            </div>
        </div>
    );
}
