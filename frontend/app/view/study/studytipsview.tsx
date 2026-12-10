// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Study surface's Tips tab (docs/superpowers/specs/2026-12-09-study-tips-design.md, decision 10): the five sections of the
// catalogue (studytips.ts) to read again, and under Common mistakes the person's own table, the kinds they repeat most first,
// each with the newest real slip of theirs or, for a kind with none yet, the catalogue's sample marked `example`. The log is
// wavesrv's (StudyWordsCommand, the same read the Words tab makes). A tip opened from elsewhere (openStudyTab("tips", id)) is
// scrolled into view and ringed once; the tab clears that request after taking it.

import { globalStore } from "@/app/store/jotaiStore";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { useReducedMotion } from "motion/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { startWordsFeed, studyWordsAtom } from "./studyrailstore";
import { studyTipFocusAtom } from "./studysurfacestore";
import {
    mistakeTable,
    TIP_SECTIONS,
    tipById,
    tipsOfSection,
    type MistakeRow,
    type Tip,
    type TipSection,
} from "./studytips";
import { startStudyTour } from "./studytourstore";

/** The line under the title on the Tips tab. */
export const TIPS_LINE = "Five habits that make English stick";

// how long the ring on a tip opened from elsewhere stays before it fades
const RING_MS = 2200;

const CARD = "rounded-[12px] border border-border px-[16px] py-[14px]";
// the ring fades in and out on box-shadow (not a keyframe), and is off under reduced motion
const RING_BASE = "transition-shadow duration-[360ms] motion-reduce:transition-none";
const RING_ON = "ring-2 ring-accent";
const RING_OFF = "ring-2 ring-transparent";
// the mistake table's columns: the kind, the wrong sentence, the right one, how often
const COLUMNS = "grid grid-cols-[minmax(0,1.1fr)_minmax(0,1.5fr)_minmax(0,1.5fr)_3.5rem] gap-x-[16px]";

// Brings the tip `id` into the middle of its scroll box by moving that box alone: scrollIntoView would also scroll every box
// around it. Smooth, except under reduced motion.
function revealTip(root: HTMLElement | null, id: string, reduced: boolean): void {
    const el = [...(root?.querySelectorAll<HTMLElement>("[data-study-tip]") ?? [])].find(
        (e) => e.getAttribute("data-study-tip") === id
    );
    const box = el?.closest<HTMLElement>('[role="tabpanel"]');
    if (el == null || box == null) {
        return;
    }
    const at = el.getBoundingClientRect();
    const view = box.getBoundingClientRect();
    const top = box.scrollTop + (at.top - view.top) - Math.max(0, (view.height - at.height) / 2);
    box.scrollTo({ top: Math.max(0, top), behavior: reduced ? "auto" : "smooth" });
}

function Section({ section, children }: { section: TipSection; children: ReactNode }) {
    return (
        <section data-study-tips-section={section.id} aria-label={section.heading} className="flex flex-col gap-[10px]">
            <div className="flex items-baseline gap-[8px]">
                <h2 className="m-0 text-[14px] font-medium">{section.heading}</h2>
                <span lang="vi" className="text-[12px] text-muted">
                    {section.title}
                </span>
            </div>
            {children}
        </section>
    );
}

function TipCard({ tip, lit }: { tip: Tip; lit: boolean }) {
    return (
        <article
            data-study-tip={tip.id}
            data-study-tip-lit={lit ? "true" : undefined}
            className={cn(CARD, RING_BASE, lit ? RING_ON : RING_OFF, "flex min-w-0 flex-col gap-[6px]")}
        >
            <h3 className="m-0 text-[13px] font-medium">{tip.title}</h3>
            <p lang="vi" className="m-0 text-[12.5px] leading-[1.6] text-secondary">
                {tip.body}
            </p>
            {tip.example ? (
                <p
                    data-study-tip-example
                    className="m-0 border-l-2 border-edge-mid pl-[8px] text-[12px] leading-[1.5] text-muted"
                >
                    {tip.example}
                </p>
            ) : null}
        </article>
    );
}

function MistakeRowView({ row, lit }: { row: MistakeRow; lit: boolean }) {
    const tip = tipById(row.tipId);
    return (
        <div
            role="row"
            data-study-tip={row.tipId}
            data-study-tip-lit={lit ? "true" : undefined}
            data-study-mistake-kind={row.kind}
            className={cn(
                COLUMNS,
                RING_BASE,
                lit ? RING_ON : RING_OFF,
                "gap-y-[6px] rounded-[8px] border-t border-border px-[10px] py-[9px] text-[12.5px]"
            )}
        >
            <div role="cell" className="min-w-0 text-primary">
                <span data-study-mistake-label>{row.label}</span>
                {row.sample ? (
                    <span
                        data-study-example
                        className="ml-[6px] rounded-[4px] border border-border px-[5px] py-px align-middle text-[10.5px] text-muted"
                    >
                        example
                    </span>
                ) : null}
            </div>
            <div
                role="cell"
                data-study-wrong
                className={cn("min-w-0 break-words", row.sample ? "text-muted" : "text-secondary")}
            >
                {row.wrong}
            </div>
            <div
                role="cell"
                data-study-right
                className={cn("min-w-0 break-words", row.sample ? "text-muted" : "text-primary")}
            >
                {row.right}
            </div>
            <div role="cell" data-study-total className="text-right tabular-nums text-secondary">
                {row.total}
            </div>
            {tip != null ? (
                <p lang="vi" data-study-tip-body className="col-span-4 m-0 text-[12px] leading-[1.6] text-muted">
                    {tip.body}
                </p>
            ) : null}
        </div>
    );
}

function MistakesTable({ rows, lit }: { rows: MistakeRow[]; lit: string | null }) {
    return (
        <div className="flex flex-col gap-[8px]">
            <div className="text-[12px] text-muted">
                The ones you make most come first. A row marked example has no slip of yours in the log yet.
            </div>
            <div
                role="table"
                aria-label="Mistakes you repeat"
                data-study-mistake-table
                className={cn(CARD, "flex min-w-0 flex-col px-[6px] py-[8px]")}
            >
                <div role="row" className={cn(COLUMNS, "px-[10px] pb-[6px] text-[11.5px] text-muted")}>
                    <div role="columnheader">Mistake</div>
                    <div role="columnheader">Wrong</div>
                    <div role="columnheader">Right</div>
                    <div role="columnheader" className="text-right">
                        Times
                    </div>
                </div>
                {rows.map((row) => (
                    <MistakeRowView key={row.kind} row={row} lit={lit === row.tipId} />
                ))}
            </div>
        </div>
    );
}

export function StudyTipsView() {
    // the log the table is built from: the same read as the Words tab's
    useEffect(() => startWordsFeed(), []);
    const words = useAtomValue(studyWordsAtom);
    const focus = useAtomValue(studyTipFocusAtom);
    const reduced = useReducedMotion() === true;
    const root = useRef<HTMLDivElement>(null);
    // the tip being shown off: a new object for each request, so asking for the same tip again rings it again
    const [lit, setLit] = useState<{ id: string; at: number } | null>(null);
    const rows = useMemo(() => mistakeTable(words?.mistakes), [words]);
    // the table can reorder when the log arrives, which moves the row being shown off
    const order = rows.map((r) => r.kind).join();

    // takes the request the router left (openStudyTab) and clears it, so a later visit to Tips rings nothing
    useEffect(() => {
        if (focus != null) {
            setLit({ id: focus, at: Date.now() });
            globalStore.set(studyTipFocusAtom, null);
        }
    }, [focus]);

    useLayoutEffect(() => {
        if (lit != null) {
            revealTip(root.current, lit.id, reduced);
        }
    }, [lit, order, reduced]);

    useEffect(() => {
        if (lit == null) {
            return;
        }
        const timer = setTimeout(() => setLit(null), RING_MS);
        return () => clearTimeout(timer);
    }, [lit]);

    return (
        <div ref={root} data-study-tips className="flex flex-col gap-[26px]">
            <div className="-mb-[8px] flex justify-end">
                <button
                    type="button"
                    data-study-tour-again
                    onClick={startStudyTour}
                    className="cursor-pointer rounded-[6px] border-0 bg-transparent px-[4px] py-[2px] text-[12.5px] text-muted underline decoration-edge-mid underline-offset-[3px] hover:text-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                    Take the tour again
                </button>
            </div>
            {TIP_SECTIONS.map((section) => (
                <Section key={section.id} section={section}>
                    {section.id === "mistakes" ? (
                        <MistakesTable rows={rows} lit={lit?.id ?? null} />
                    ) : (
                        <div className="grid grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-[12px]">
                            {tipsOfSection(section.id).map((tip) => (
                                <TipCard key={tip.id} tip={tip} lit={lit?.id === tip.id} />
                            ))}
                        </div>
                    )}
                </Section>
            ))}
        </div>
    );
}
