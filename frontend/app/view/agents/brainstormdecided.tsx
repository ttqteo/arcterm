// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Decided so far: every question answered as a short row that opens to all it offered, newest at the top, then the recon it
// all stood on. The center's Boards and Decided column (BrainstormRail, brainstormrail.tsx) draws it beside the design, and
// the right rail's Brainstorm tab draws it as its Decided view (docs/superpowers/specs/2026-12-17-decided-in-rail-design.md).

import { cardVariants, foldReveal } from "@/app/element/motiontokens";
import { cn } from "@/util/util";
import { atom, useAtom, type PrimitiveAtom } from "jotai";
import { atomFamily } from "jotai/utils";
import { ChevronRight } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import type { HistoryRow } from "./brainstormmodel";
import { CheckMark, LINK } from "./brainstormui";
import {
    decidedRowOpen,
    justNowKey,
    pickedLines,
    recordJustNowOpen,
    toggleDecidedRow,
    type DecidedOpen,
} from "./decidedrows";

function EmptyMark() {
    return (
        <svg
            width="13"
            height="13"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
            className="mt-[3px] flex-none text-ink-faint"
        >
            <circle cx="8" cy="8" r="4.5" stroke="currentColor" strokeWidth="1.5" />
        </svg>
    );
}

function IntoLinks({
    into,
    goTo,
    className,
}: {
    into: HistoryRow["into"];
    goTo: (id: string) => void;
    className?: string;
}) {
    if (into.length === 0) {
        return null;
    }
    return (
        <div className={cn("text-[11.5px] text-muted", className)}>
            Went into{" "}
            {into.map((p, j) => (
                <span key={p.id}>
                    {j > 0 ? ", " : ""}
                    <button type="button" onClick={() => goTo(p.id)} className={LINK}>
                        {p.title}
                    </button>
                </span>
            ))}
        </div>
    );
}

// the nearest ancestor that scrolls: the rail's own aside when this is the whole rail, the tab's container when a tab
// strip sits above it
function scrollParent(el: HTMLElement | null): HTMLElement | null {
    for (let p = el?.parentElement ?? null; p != null; p = p.parentElement) {
        const overflow = getComputedStyle(p).overflowY;
        if (overflow === "auto" || overflow === "scroll") {
            return p;
        }
    }
    return null;
}

// which decided rows are open, per brainstorm (by its path): shared by the rail's Decided view and the design's column in
// the center, which draw the same rows, and kept while the views unmount (decidedrows.ts)
const decidedOpenAtom = atomFamily((_path: string) => atom<DecidedOpen>({}) as PrimitiveAtom<DecidedOpen>);

// The side inset of the rows: the rail's tab lines them up with its switch and question (16px), the design's column in
// the center with its own sides (24px)
const INSET = { rail: "px-[16px]", column: "px-[24px]" } as const;

// Every question answered, newest at the top, one short row each (the question on one line, the picked answer under it),
// then the recon it all stood on (docs/superpowers/specs/2026-12-17-decided-in-rail-design.md). A row opens to all the
// question offered. The latest answered question is marked "just now" and starts open; every other row starts closed. The
// rail around it sizes and scrolls it; as a tab (heading false) the tab says what it is, so the heading line gives way to
// a hint. `path` is the brainstorm's, which keeps the rows' open state
export function DecidedRail({
    rows,
    decided,
    goTo,
    heading,
    path,
    inset,
}: {
    rows: HistoryRow[];
    decided: number;
    goTo: (id: string) => void;
    heading: boolean;
    path: string;
    inset: keyof typeof INSET;
}) {
    const railRef = useRef<HTMLElement>(null);
    const shown = useRef(0);
    // a new entry lands at the top, so follow it
    useEffect(() => {
        if (shown.current > 0 && rows.length > shown.current) {
            scrollParent(railRef.current)?.scrollTo({ top: 0, behavior: "smooth" });
        }
        shown.current = rows.length;
    }, [rows.length]);
    const [open, setOpen] = useAtom(decidedOpenAtom(path));
    const justNow = justNowKey(rows);
    // the just-now row opened by itself is recorded open, so it stays open once the mark moves on (decidedRowOpen reads it
    // open meanwhile, so it never draws closed first)
    useEffect(() => {
        const next = recordJustNowOpen(open, justNow);
        if (next !== open) {
            setOpen(next);
        }
    }, [open, justNow]);
    const side = INSET[inset];
    return (
        <section
            ref={railRef}
            data-brainstorm-rail
            data-inset={inset}
            aria-label="Decided so far"
            className={cn("flex flex-col", heading ? "py-[22px]" : "pb-[22px] pt-[6px]")}
        >
            {heading ? (
                <div className={cn("flex flex-wrap items-baseline gap-x-[8px] pb-[8px]", side)}>
                    <h2 className="m-0 flex-none text-[13px] font-semibold text-secondary">
                        Decided so far · {decided}
                    </h2>
                    <span className="text-[12px] text-muted">newest first</span>
                </div>
            ) : rows.length > 0 ? (
                <div data-brainstorm-rail-hint className={cn("pb-[6px] pt-[4px] text-[11.5px] text-muted", side)}>
                    Newest first · click a decision for its options
                </div>
            ) : null}
            {rows.length === 0 ? (
                <p className={cn("m-0 pt-[12px] text-[12.5px] leading-[1.5] text-muted", side)}>
                    Each answer lands here, with the options it was picked from.
                </p>
            ) : null}
            <div data-brainstorm-history className="relative flex flex-col">
                <AnimatePresence mode="popLayout" initial={false}>
                    {rows.map((h) => (
                        <motion.div
                            key={h.key}
                            layout="position"
                            variants={cardVariants}
                            initial="initial"
                            animate="animate"
                            exit="exit"
                        >
                            {h.kind === "recon" ? (
                                <div
                                    data-unseen={h.unseen ? "" : undefined}
                                    className={cn("flex flex-col gap-[5px] border-t border-border py-[12px]", side)}
                                >
                                    <span className="text-[10.5px] text-muted">
                                        {h.label}
                                        {h.unseen ? <span className="text-accent-soft"> · new</span> : null}
                                    </span>
                                    <span className="text-[12.5px] leading-[1.5] text-ink-mid">{h.answer}</span>
                                    <IntoLinks into={h.into} goTo={goTo} />
                                </div>
                            ) : (
                                <DecidedRow
                                    h={h}
                                    justNow={h.key === justNow}
                                    open={decidedRowOpen(open, h.key, justNow)}
                                    onToggle={() => setOpen((cur) => toggleDecidedRow(cur, h.key, justNow))}
                                    goTo={goTo}
                                    side={side}
                                />
                            )}
                        </motion.div>
                    ))}
                </AnimatePresence>
            </div>
        </section>
    );
}

/** A question's answers as Decided so far lists them: every option it offered, the picked one ✓ and bold, the agent's
 *  (or the judge's) recommendation marked, then the answer in the user's own words when it was none of them. The picked
 *  option always says what it is; the others do too with `details`. Chat's ✓ row opens into this list as well. */
export function DecidedOptions({ h, details }: { h: HistoryRow; details: boolean }) {
    return (
        <ul aria-label={`${h.label} answers`} className="m-0 flex list-none flex-col gap-[6px] p-0 pl-[2px]">
            {h.options.map((o, j) => (
                <li key={j} data-picked={o.picked ? "" : undefined} className="flex items-start gap-[8px]">
                    {o.picked ? <CheckMark /> : <EmptyMark />}
                    <span className="flex min-w-0 flex-col gap-[2px]">
                        <span className="flex flex-wrap items-baseline gap-x-[8px]">
                            <span
                                className={
                                    o.picked
                                        ? "text-[14px] font-semibold leading-[1.45] text-primary"
                                        : "text-[13px] leading-[1.45] text-muted"
                                }
                            >
                                {o.label}
                            </span>
                            {o.agentPick ? (
                                <span className="text-[11px] font-semibold text-accent-soft">
                                    {h.judged ? "Judge’s pick" : "Agent’s pick"}
                                </span>
                            ) : null}
                        </span>
                        {o.detail && (o.picked || details) ? (
                            <span
                                className={
                                    o.picked
                                        ? "text-[12.5px] leading-[1.5] text-ink-mid"
                                        : "text-[12px] leading-[1.5] text-muted"
                                }
                            >
                                {o.detail}
                            </span>
                        ) : null}
                    </span>
                </li>
            ))}
            {h.answer != null ? (
                <li data-picked="" className="flex items-start gap-[8px]">
                    <CheckMark />
                    <span className="flex flex-col gap-[1px]">
                        {h.ownWords ? <span className="text-[11px] text-success">In your words</span> : null}
                        <span className="text-[14px] font-semibold leading-[1.45] text-primary">{h.answer}</span>
                    </span>
                </li>
            ) : null}
        </ul>
    );
}

// One decided question as a short row: its head (the question on one line, the picked answer bold under it) is the toggle
// (a click, or Enter / Space on it); open, it shows what the row used to: the picked answer's detail, the other options
// muted, Show the reasoning, and the agent's (or the judge's) pick with what it went into
function DecidedRow({
    h,
    justNow,
    open,
    onToggle,
    goTo,
    side,
}: {
    h: HistoryRow;
    justNow: boolean;
    open: boolean;
    onToggle: () => void;
    goTo: (id: string) => void;
    side: string;
}) {
    const [reasons, setReasons] = useState(false);
    const lines = pickedLines(h);
    const picked = h.options.filter((o) => o.picked);
    const others = h.options.filter((o) => !o.picked);
    const who = h.judged ? "Judge’s pick" : "Agent’s pick";
    const pickedIsAgents = picked.some((o) => o.agentPick);
    return (
        <div
            data-brainstorm-rail-entry
            data-dropped={h.dropped ? "" : undefined}
            data-just-now={justNow ? "" : undefined}
            data-open={open ? "" : undefined}
            className={cn("flex flex-col border-t border-border", open && "bg-surface-raised")}
        >
            <button
                type="button"
                data-brainstorm-rail-entry-toggle
                aria-expanded={open}
                onClick={onToggle}
                className={cn(
                    "flex w-full min-w-0 cursor-pointer flex-col gap-[4px] border-0 bg-transparent py-[10px] text-left outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
                    side
                )}
            >
                <span className="flex w-full min-w-0 items-baseline gap-[6px] text-[11.5px] text-muted">
                    <span data-brainstorm-rail-entry-label className="flex-none">
                        {h.label}
                        {h.dropped ? " · dropped" : justNow ? " · just now" : ""}
                    </span>
                    <span data-brainstorm-rail-entry-q title={h.q} className="min-w-0 flex-1 truncate">
                        {h.q}
                    </span>
                    <ChevronRight
                        size={13}
                        strokeWidth={1.9}
                        aria-hidden
                        className={cn("flex-none self-center transition-transform", open && "rotate-90")}
                    />
                </span>
                {lines.map((l, j) => (
                    <span key={j} data-brainstorm-rail-entry-answer className="flex items-start gap-[8px]">
                        <CheckMark />
                        <span className="min-w-0 text-[14px] font-semibold leading-[1.45] text-primary">{l}</span>
                    </span>
                ))}
                {h.dropped ? (
                    <span className="text-[12px] leading-[1.5] text-muted">
                        Dropped after your pushback, unanswered
                    </span>
                ) : null}
            </button>
            <AnimatePresence initial={false}>
                {open ? (
                    <motion.div key="body" variants={foldReveal} initial="initial" animate="animate" exit="exit">
                        <div
                            data-brainstorm-rail-entry-body
                            className={cn("flex flex-col gap-[8px] pb-[12px] pl-[23px]", side)}
                        >
                            {h.dropped ? (
                                <span className="text-[12px] leading-[1.5] text-muted">
                                    Nothing was decided from it.
                                </span>
                            ) : null}
                            {picked.map((o, j) =>
                                o.detail ? (
                                    <span key={j} className="text-[12.5px] leading-[1.5] text-ink-mid">
                                        {o.detail}
                                    </span>
                                ) : null
                            )}
                            {h.ownWords ? <span className="text-[11px] text-success">In your words</span> : null}
                            {reasons && h.why != null ? (
                                <span data-brainstorm-rail-why className="text-[12px] leading-[1.5] text-muted">
                                    Why: {h.why}
                                </span>
                            ) : null}
                            {others.length > 0 ? (
                                <ul
                                    aria-label={`${h.label} other options`}
                                    className="m-0 flex list-none flex-col gap-[4px] p-0"
                                >
                                    {others.map((o, j) => (
                                        <li key={j} className="flex items-start gap-[8px]">
                                            <EmptyMark />
                                            <span className="flex min-w-0 flex-col gap-[2px]">
                                                <span className="flex flex-wrap items-baseline gap-x-[8px]">
                                                    <span className="text-[12.5px] leading-[1.45] text-muted">
                                                        {o.label}
                                                    </span>
                                                    {o.agentPick ? (
                                                        <span className="text-[11px] font-semibold text-accent-soft">
                                                            {who}
                                                        </span>
                                                    ) : null}
                                                </span>
                                                {reasons && o.detail ? (
                                                    <span className="text-[12px] leading-[1.5] text-muted">
                                                        {o.detail}
                                                    </span>
                                                ) : null}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            ) : null}
                            {h.reasons || pickedIsAgents || h.into.length > 0 ? (
                                <div className="flex flex-wrap items-baseline gap-x-[14px] gap-y-[4px] text-[11.5px]">
                                    {h.reasons ? (
                                        <button
                                            type="button"
                                            data-brainstorm-reasoning
                                            aria-expanded={reasons}
                                            onClick={() => setReasons(!reasons)}
                                            className="flex-none cursor-pointer border-0 bg-transparent p-0 text-[11.5px] font-semibold text-accent-soft hover:underline"
                                        >
                                            {reasons ? "Hide the reasoning" : "Show the reasoning"}
                                        </button>
                                    ) : null}
                                    {pickedIsAgents ? <span className="text-muted">{who}</span> : null}
                                    <IntoLinks into={h.into} goTo={goTo} />
                                </div>
                            ) : null}
                        </div>
                    </motion.div>
                ) : null}
            </AnimatePresence>
        </div>
    );
}
