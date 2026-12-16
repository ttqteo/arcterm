// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Decided so far: every question answered with all it offered, newest at the top, then the recon it all stood on. The
// center's Boards and Decided column (BrainstormRail, brainstormrail.tsx) draws it beside the design, and the right rail's
// Brainstorm tab draws it under the question it asks (docs/superpowers/specs/2026-12-14-brainstorm-in-right-rail-design.md).

import { cardVariants } from "@/app/element/motiontokens";
import { cn } from "@/util/util";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import type { HistoryRow } from "./brainstormmodel";
import { CheckMark, LINK } from "./brainstormui";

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

// every question answered with all it offered, newest at the top, then the recon it all stood on. The rail around it
// sizes and scrolls it; as a tab (heading false) the tab says what it is, so the heading line is left out
export function DecidedRail({
    rows,
    decided,
    working,
    goTo,
    heading,
}: {
    rows: HistoryRow[];
    decided: number;
    working: boolean;
    goTo: (id: string) => void;
    heading: boolean;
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
    return (
        <section
            ref={railRef}
            data-brainstorm-rail
            aria-label="Decided so far"
            className={cn("flex flex-col px-[24px]", heading ? "py-[22px]" : "pb-[22px] pt-[14px]")}
        >
            {heading ? (
                <div className="flex flex-wrap items-baseline gap-x-[8px] pb-[8px]">
                    <h2 className="m-0 flex-none text-[13px] font-semibold text-secondary">
                        Decided so far · {decided}
                    </h2>
                    <span className="text-[12px] text-muted">newest first</span>
                </div>
            ) : null}
            {rows.length === 0 ? (
                <p className="m-0 border-t border-border pt-[12px] text-[12.5px] leading-[1.5] text-muted">
                    Each answer lands here, with the options it was picked from.
                </p>
            ) : null}
            <div data-brainstorm-history className="relative flex flex-col">
                <AnimatePresence mode="popLayout" initial={false}>
                    {rows.map((h, i) => (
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
                                    className="flex flex-col gap-[5px] border-t border-border py-[12px]"
                                >
                                    <span className="text-[10.5px] text-muted">
                                        {h.label}
                                        {h.unseen ? <span className="text-accent-soft"> · new</span> : null}
                                    </span>
                                    <span className="text-[12.5px] leading-[1.5] text-ink-mid">{h.answer}</span>
                                    <IntoLinks into={h.into} goTo={goTo} />
                                </div>
                            ) : (
                                <RailQuestion h={h} justNow={i === 0 && working} goTo={goTo} />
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

// the picked answer keeps what it is; the toggle opens why it was asked and what the others were, when there is any
function RailQuestion({ h, justNow, goTo }: { h: HistoryRow; justNow: boolean; goTo: (id: string) => void }) {
    const [open, setOpen] = useState(false);
    return (
        <div
            data-brainstorm-rail-entry
            data-dropped={h.dropped ? "" : undefined}
            className="flex flex-col gap-[8px] border-t border-border py-[12px]"
        >
            <div className="flex items-baseline gap-[8px]">
                <span className="flex-none text-[10.5px] text-muted">
                    {h.label}
                    {h.dropped ? " · dropped" : justNow ? " · just now" : ""}
                </span>
                <span className={cn("text-[12.5px] leading-[1.45]", h.dropped ? "text-muted" : "text-ink-mid")}>
                    {h.q}
                </span>
            </div>
            {h.dropped ? (
                <div className="pl-[23px] text-[12px] leading-[1.5] text-muted">
                    Dropped after your pushback, unanswered: nothing was decided from it.
                </div>
            ) : null}
            {open && h.why != null ? (
                <div data-brainstorm-rail-why className="pl-[23px] text-[12px] leading-[1.5] text-muted">
                    Why: {h.why}
                </div>
            ) : null}
            <DecidedOptions h={h} details={open} />
            {h.reasons || h.into.length > 0 ? (
                <div className="flex items-baseline gap-[14px] pl-[23px]">
                    {h.reasons ? (
                        <button
                            type="button"
                            data-brainstorm-reasoning
                            aria-expanded={open}
                            onClick={() => setOpen(!open)}
                            className="flex-none cursor-pointer border-0 bg-transparent p-0 text-[11.5px] font-semibold text-accent-soft hover:underline"
                        >
                            {open ? "Hide the reasoning" : "Show the reasoning"}
                        </button>
                    ) : null}
                    <IntoLinks into={h.into} goTo={goTo} />
                </div>
            ) : null}
        </div>
    );
}
