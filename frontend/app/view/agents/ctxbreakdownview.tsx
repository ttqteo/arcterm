// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What fills a Claude agent's context, drawn: the stacked bar, one row per group (with its fold, "+N more" and the rows
// beneath) and the cache line. The Agent details rail's Context part (sessionsection.tsx) and Chat's context popover
// (chatcontextpopover.tsx) both draw these same pieces; `layout` says which of the two places it is.
//
// - "rail": 300px wide. The tag sits under the name, the chevron is ChevronDown/ChevronUp, each group's share is of the
//   context in use (contextGroups' pct) and the bar fills to 100%. A memory file or agent with a path opens through
//   onOpenFile.
// - "popover": 360px wide. The tag sits inline, the chevron is a ChevronRight that turns 90° on open, Messages reads
//   "≈", the shares are of the whole window (ofWindow's pct) and the bar fills only as far as the context is used. Rows
//   are never buttons.
//
// The pure model is ctxbreakdown.ts.

import { StackedMeter } from "@/app/element/meter";
import { foldReveal } from "@/app/element/motiontokens";
import { cn } from "@/util/util";
import { ArrowUpRight, ChevronDown, ChevronRight, ChevronUp, Clock } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { cacheRewriteTitle } from "./agentrailmodel";
import { cacheMinutes, fmtTok, type CtxGroup, type CtxRow } from "./ctxbreakdown";
import { pctStr } from "./usagestats";

export type CtxLayout = "rail" | "popover";

const MESSAGES_TITLE = "context in use minus what loads every turn; includes what hooks added";

// CtxBar stacks the groups by their tokens. The rail's bar fills its whole track, each group a share of the context in
// use. The popover's fills only as far as the context is used: each group is its tokens over the window.
export function CtxBar({
    groups,
    layout,
    windowTokens,
}: {
    groups: CtxGroup[];
    layout: CtxLayout;
    windowTokens: number;
}) {
    return (
        <StackedMeter
            height={8}
            radius={4}
            track="bg-border"
            segs={groups.map((g) => ({ key: g.id, value: g.tokens, fill: g.fill }))}
            total={layout === "popover" ? windowTokens : undefined}
        />
    );
}

// one memory file, skill, custom agent or MCP server of an open group; in the rail a row with a file behind it opens
// that file
function CtxItemRow({
    row,
    layout,
    onOpen,
}: {
    row: CtxRow;
    layout: CtxLayout;
    onOpen: ((path: string) => void) | undefined;
}) {
    const popover = layout === "popover";
    const path = row.path;
    const openFile = popover ? undefined : onOpen;
    const open = openFile && path ? () => openFile(path) : null;
    const small = popover ? "text-[11px]" : "text-[10.5px]";
    const body = (
        <>
            <span
                className={cn(
                    "min-w-0 max-w-[60%] flex-none truncate text-[11.5px] font-medium",
                    open ? "text-primary" : "text-secondary"
                )}
            >
                {row.name}
            </span>
            <span className={cn("min-w-0 flex-1 truncate text-muted", small)}>{row.detail}</span>
            {row.tokens != null ? (
                <span className={cn("flex-none tabular-nums text-muted", small)}>{fmtTok(row.tokens)}</span>
            ) : null}
            {popover ? null : open ? (
                <ArrowUpRight size={11} aria-hidden className="flex-none text-accent-soft" />
            ) : (
                <span aria-hidden className="w-[11px] flex-none" />
            )}
        </>
    );
    return open ? (
        <button
            type="button"
            data-ctx-row
            data-ctx-open-file
            title={`Open ${path}`}
            onClick={open}
            className="-mx-[6px] flex w-[calc(100%+12px)] cursor-pointer items-center gap-[7px] rounded-[6px] px-[6px] py-[4px] text-left hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
        >
            {body}
        </button>
    ) : (
        <div data-ctx-row className={cn("flex items-center gap-[7px]", popover ? "py-[3px]" : "py-[4px]")}>
            {body}
        </div>
    );
}

// one group of the context: its swatch, name, count, tag, tokens and share. A group with rows or a note folds open
function CtxGroupRow({
    g,
    layout,
    open,
    showAll,
    dim,
    onToggle,
    onShowAll,
    onOpenFile,
}: {
    g: CtxGroup;
    layout: CtxLayout;
    open: boolean;
    showAll: boolean;
    dim: boolean;
    onToggle: () => void;
    onShowAll: () => void;
    onOpenFile: ((path: string) => void) | undefined;
}) {
    const popover = layout === "popover";
    const expandable = g.rows.length > 0 || !!g.note;
    const muted = dim ? "opacity-60" : null;
    const swatch = <span className={cn("h-[9px] w-[9px] flex-none rounded-[3px]", g.fill, muted)} />;
    const chevron = (
        <span aria-hidden className="flex w-[12px] flex-none">
            {!expandable ? null : popover ? (
                <ChevronRight
                    size={12}
                    className={cn("text-muted transition-transform motion-reduce:transition-none", open && "rotate-90")}
                />
            ) : open ? (
                <ChevronUp size={12} className="text-accent-soft" />
            ) : (
                <ChevronDown size={12} className="text-accent-soft" />
            )}
        </span>
    );
    const head = popover ? (
        <>
            {swatch}
            <span className="min-w-0 flex-1 truncate text-[12.5px] text-secondary">
                {g.label}
                {g.estimate ? <span className="ml-[5px] text-[11px] text-muted">≈</span> : null}
                {g.count != null ? <span className="ml-[5px] text-[11px] text-muted">{g.count}</span> : null}
            </span>
            <span className="flex-none text-[10.5px] text-muted">{g.tag}</span>
            <span className={cn("w-[46px] flex-none text-right text-[12px] tabular-nums text-primary", muted)}>
                {fmtTok(g.tokens)}
            </span>
            <span className={cn("w-[40px] flex-none text-right text-[11px] tabular-nums text-muted", muted)}>
                {pctStr(g.pct)}
            </span>
            {chevron}
        </>
    ) : (
        <>
            {swatch}
            {/* the tag sits under the name: the rail is 300px wide, and beside the name it left room for one letter */}
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[12px] text-secondary">
                    {g.label}
                    {g.count != null ? <span className="ml-[5px] text-[10.5px] text-muted">{g.count}</span> : null}
                </span>
                <span className="truncate text-[10.5px] text-muted">{g.tag}</span>
            </span>
            <span className={cn("w-[48px] flex-none text-right text-[11.5px] tabular-nums text-secondary", muted)}>
                {fmtTok(g.tokens)}
            </span>
            <span className={cn("w-[40px] flex-none text-right text-[10.5px] tabular-nums text-muted", muted)}>
                {pctStr(g.pct)}
            </span>
            {chevron}
        </>
    );
    const rows = showAll ? g.rows.concat(g.more) : g.rows;
    return (
        <>
            {expandable ? (
                <button
                    type="button"
                    data-ctx-group={g.id}
                    aria-expanded={open}
                    onClick={onToggle}
                    className={cn(
                        "-mx-[6px] flex w-[calc(100%+12px)] cursor-pointer items-center gap-[9px] px-[6px] py-[6px] text-left hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
                        popover ? "rounded-[6px]" : "border-b border-edge-faint"
                    )}
                >
                    {head}
                </button>
            ) : (
                <div
                    data-ctx-group={g.id}
                    title={g.id === "messages" ? MESSAGES_TITLE : undefined}
                    className={cn("flex items-center gap-[9px] py-[6px]", !popover && "border-b border-edge-faint")}
                >
                    {head}
                </div>
            )}
            {/* the group's rows fold open and shut; padding, not margins, so the height animates from nothing */}
            <AnimatePresence initial={false}>
                {expandable && open ? (
                    <motion.div key="rows" variants={foldReveal} initial="initial" animate="animate" exit="exit">
                        <div data-ctx-rows={g.id} className="ml-[18px] flex flex-col pb-[6px] pt-[4px]">
                            {g.note ? <p className="mb-[4px] text-[11px] leading-[1.5] text-muted">{g.note}</p> : null}
                            {rows.map((r, i) => (
                                <CtxItemRow key={`${r.name}:${i}`} row={r} layout={layout} onOpen={onOpenFile} />
                            ))}
                            {!showAll && g.more.length > 0 ? (
                                <button
                                    type="button"
                                    data-ctx-more
                                    onClick={onShowAll}
                                    className={cn(
                                        "mt-[2px] w-fit cursor-pointer font-semibold text-accent-soft",
                                        popover ? "text-[11px]" : "text-[10.5px]"
                                    )}
                                >
                                    +{g.more.length} more
                                </button>
                            ) : null}
                        </div>
                    </motion.div>
                ) : null}
            </AnimatePresence>
        </>
    );
}

// CtxGroupList is one row per group, each a fold when it has rows or a note. It owns which groups are open and which
// list their "+N more", so a refresh that keeps the groups mounted keeps them as the person left them. Its rows sit
// straight in its parent, a flex column. dim mutes the figures (a sleeping agent's: they are the last turn's).
export function CtxGroupList({
    groups,
    layout,
    onOpenFile,
    dim,
}: {
    groups: CtxGroup[];
    layout: CtxLayout;
    onOpenFile?: (path: string) => void;
    dim?: boolean;
}) {
    const [open, setOpen] = useState<Record<string, boolean>>({});
    const [showAll, setShowAll] = useState<Record<string, boolean>>({});
    return (
        <>
            {groups.map((g) => (
                <CtxGroupRow
                    key={g.id}
                    g={g}
                    layout={layout}
                    open={!!open[g.id]}
                    showAll={!!showAll[g.id]}
                    dim={!!dim}
                    onToggle={() => setOpen((o) => ({ ...o, [g.id]: !o[g.id] }))}
                    onShowAll={() => setShowAll((o) => ({ ...o, [g.id]: true }))}
                    onOpenFile={onOpenFile}
                />
            ))}
        </>
    );
}

// CtxCacheLine says how long the prompt cache stays warm and what the next turn rewrites once it is gone. It needs only
// the countdown ("43m left") and the context in use, so it shows whatever state the breakdown is in; with no countdown
// ("expired", "—") it draws nothing. className adjusts its box (the rail's margin is the default).
export function CtxCacheLine({
    cache,
    liveTokens,
    windowTokens,
    className,
}: {
    cache: string;
    liveTokens: number;
    windowTokens: number;
    className?: string;
}) {
    if (cacheMinutes(cache) == null) {
        return null;
    }
    return (
        <div
            data-ctx-cache-line
            title={cacheRewriteTitle((liveTokens / windowTokens) * 100, windowTokens)}
            className={cn("mt-[10px] flex items-start gap-[6px] text-[11px] leading-[1.45] text-secondary", className)}
        >
            <Clock size={11} aria-hidden className="mt-[2px] flex-none text-muted" />
            <span className="flex-1">
                Cache warm <b className="font-semibold text-primary">{cache.replace(/ left$/, "")}</b> · after that the
                next turn rewrites these {fmtTok(liveTokens)}
            </span>
        </div>
    );
}
