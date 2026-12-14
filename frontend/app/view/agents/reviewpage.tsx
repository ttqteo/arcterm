// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Review the sidebar, the page (the Agent surface's `review` centre mode; docs/superpowers/specs/2026-12-14-sidebar-review-design.md,
// canvas B-review-page). Every agent of the sidebar is a row with the summary wavesrv's small model wrote and a Close / Keep
// switch, in the group of its suggestion; the footer says what Close N will do, and warns for an agent that is busy. The
// decisions are reviewmodel.ts's and the state is reviewstore.ts's: this file draws.
//
// Motion (spec "Motion"): opening the page shows it at once. A summary that arrives fades in on the Fluid ease at durMicro,
// and its row moves to its group on the layout spring. Closed rows and Kept earlier fold on the spring (springFoldHeight, the
// springReveal that clips while it moves); the page leaves once the closed rows have folded away. Under reduced motion each
// of these shows its end state at once.

import { MOTION, springFoldHeight, turnTransition } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { globalStore } from "@/app/store/jotaiStore";
import { cn, fireAndForget } from "@/util/util";
import { useAtomValue } from "jotai";
import { ChevronRight } from "lucide-react";
import {
    AnimatePresence,
    motion,
    MotionConfig,
    useReducedMotion,
    type TargetAndTransition,
    type Variants,
} from "motion/react";
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { AgentsViewModel } from "./agents";
import { selectAgentRow } from "./agenttree";
import type { ReviewGlyph, ReviewRow, ReviewView } from "./reviewmodel";
import {
    cancelReview,
    closeReviewed,
    finishReview,
    readAgain,
    reviewSessionAtom,
    reviewStateAtom,
    setReviewPick,
    toggleKeptEarlier,
    type ReviewState,
} from "./reviewstore";

const FOCUS_RING = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-300";

const GLYPH: Record<ReviewGlyph, { mark: string; tone: string }> = {
    idle: { mark: "·", tone: "text-ink-faint" },
    working: { mark: "✳", tone: "text-working" },
    asking: { mark: "?", tone: "text-asking" },
};

// a row that left the page for another group leaves at once (its new place animates in by the layout spring); one that left
// the page for good folds away
const STAY: TargetAndTransition = { opacity: 1, transition: { duration: 0 } };
function rowVariants(id: string): Variants {
    return {
        animate: springFoldHeight.animate,
        exit: (live: ReadonlySet<string>) => (live.has(id) ? STAY : (springFoldHeight.exit as TargetAndTransition)),
    };
}

// which rows are drawn: the page ends a review that Close N closed all of once the last of them has folded away
interface Registry {
    mounted: (id: string) => void;
    gone: (id: string) => void;
}

function RowView({
    row,
    model,
    live,
    busy,
    before,
    registry,
}: {
    row: ReviewRow;
    model: AgentsViewModel;
    live: ReadonlySet<string>;
    busy: boolean;
    before: string | undefined;
    registry: Registry;
}) {
    const reduce = useReducedMotion() === true;
    const variants = useMemo(() => rowVariants(row.id), [row.id]);
    const part = usePartMotion(variants);
    useEffect(() => {
        registry.mounted(row.id);
        return () => registry.gone(row.id);
    }, [registry, row.id]);
    const glyph = GLYPH[row.glyph];
    // the answer that replaces another line (Reading…, a failed read) fades in; a row drawn with its answer does not
    const fade = !reduce && before !== undefined && before !== row.summary;
    const layout = reduce
        ? {}
        : ({
              layout: "position",
              layoutId: `review-${row.id}`,
              layoutCrossfade: false,
              transition: { layout: MOTION.spring },
          } as const);
    return (
        <motion.div
            data-review-row={row.id}
            data-review-pick={row.pick}
            {...part}
            initial={false}
            custom={live}
            {...layout}
        >
            <div className="pb-[6px]">
                <div className="flex items-start gap-[14px] rounded-[8px] border border-edge-mid bg-surface-raised px-[14px] py-3">
                    <span aria-hidden className={cn("mt-px w-3 flex-none text-center text-[13px]", glyph.tone)}>
                        {glyph.mark}
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <div className="flex items-baseline gap-2">
                            <button
                                type="button"
                                data-review-open
                                title="Open this agent"
                                onClick={() => selectAgentRow(model, row.id, true)}
                                className={cn(
                                    "min-w-0 cursor-pointer truncate rounded-[3px] border-0 bg-transparent p-0 text-left text-[13.5px] font-medium hover:underline",
                                    FOCUS_RING
                                )}
                            >
                                <span
                                    data-review-title
                                    className={cn(
                                        "transition-colors motion-reduce:transition-none",
                                        row.pick === "close" ? "text-secondary" : "text-primary"
                                    )}
                                >
                                    {row.title}
                                </span>
                            </button>
                            <span className="flex-none text-[11.5px] text-muted">{row.meta}</span>
                        </div>
                        <motion.div
                            key={row.summary}
                            data-review-summary
                            data-faint={row.summaryFaint ? "" : undefined}
                            initial={fade ? { opacity: 0 } : false}
                            animate={{ opacity: 1 }}
                            transition={{ duration: MOTION.durMicro, ease: MOTION.easeFluid }}
                            className={cn(
                                "text-[13px] leading-[1.45]",
                                row.summaryFaint ? "text-ink-faint" : "text-secondary"
                            )}
                        >
                            {row.summary}
                        </motion.div>
                        {row.error ? (
                            <div data-review-row-error className="text-[12px] leading-[1.4] text-error">
                                {row.error}
                            </div>
                        ) : null}
                    </div>
                    <div
                        role="group"
                        aria-label="Archive or keep"
                        className="flex flex-none gap-0.5 rounded-[6px] bg-background p-0.5"
                    >
                        {(["close", "keep"] as const).map((pick) => (
                            <button
                                key={pick}
                                type="button"
                                data-review-switch={pick}
                                aria-pressed={row.pick === pick}
                                disabled={busy}
                                onClick={() => setReviewPick(row.id, pick)}
                                className={cn(
                                    "h-6 cursor-pointer rounded-[4px] border-0 px-2.5 text-[12px] font-medium disabled:cursor-default",
                                    FOCUS_RING,
                                    row.pick === pick
                                        ? "bg-surface-selected text-primary"
                                        : "bg-transparent text-muted hover:text-secondary"
                                )}
                            >
                                {pick === "close" ? "Archive" : "Keep"}
                            </button>
                        ))}
                    </div>
                </div>
            </div>
        </motion.div>
    );
}

function GroupHead({ label, count }: { label: string; count: number }) {
    return (
        <>
            <span className="text-[12px] font-medium text-secondary">{label}</span>
            <span data-review-group-count className="text-[12px] tabular-nums text-muted">
                {count}
            </span>
            <span aria-hidden className="h-px flex-1 bg-edge-mid" />
        </>
    );
}

type RowProps = Omit<Parameters<typeof RowView>[0], "row" | "before"> & {
    summaries: ReadonlyMap<string, string>;
};

function Rows({ rows, summaries, ...rest }: RowProps & { rows: ReviewRow[] }) {
    return (
        <AnimatePresence initial={false} custom={rest.live}>
            {rows.map((row) => (
                <RowView key={row.id} row={row} before={summaries.get(row.id)} {...rest} />
            ))}
        </AnimatePresence>
    );
}

const GROUPS = [
    { key: "close", label: "Suggested to archive" },
    { key: "keep", label: "Suggested to keep" },
    { key: "reading", label: "Still reading" },
] as const;

function KeptEarlier({ rows, open, ...rest }: RowProps & { rows: ReviewRow[]; open: boolean }) {
    const part = usePartMotion(springFoldHeight);
    const any = rows.length > 0;
    // the section stays mounted while its last rows fold away (an unmounted section would take them with it); with no row it
    // has no head and no mark, so the page shows no group
    return (
        <section data-review-group={any ? "kept" : undefined} className={cn("flex flex-col", any && "mb-[22px]")}>
            {any ? (
                <button
                    type="button"
                    data-review-kept-toggle
                    aria-expanded={open}
                    onClick={toggleKeptEarlier}
                    className={cn(
                        "mb-[6px] flex w-full cursor-pointer items-center gap-[7px] rounded-[4px] border-0 bg-transparent px-1 text-left",
                        FOCUS_RING
                    )}
                >
                    <ChevronRight
                        size={10}
                        strokeWidth={2.2}
                        aria-hidden
                        className={cn(
                            "flex-none text-muted transition-transform motion-reduce:transition-none",
                            open && "rotate-90"
                        )}
                        style={turnTransition}
                    />
                    <GroupHead label="Kept earlier, no new turn" count={rows.length} />
                </button>
            ) : null}
            <AnimatePresence initial={false}>
                {open ? (
                    <motion.div key="rows" {...part} initial={false}>
                        <Rows rows={rows} {...rest} />
                    </motion.div>
                ) : null}
            </AnimatePresence>
        </section>
    );
}

function Warning({ text }: { text: string }) {
    return (
        <span data-review-warning className="flex items-center gap-[6px] text-[12px] text-warning-soft">
            <span aria-hidden className="h-[6px] w-[6px] flex-none rounded-full bg-asking" />
            {text}
        </span>
    );
}

function Footer({ view, busy, model }: { view: ReviewView; busy: boolean; model: AgentsViewModel }) {
    return (
        <div data-review-footer className="flex flex-none justify-center border-t border-edge-mid bg-surface-raised">
            <div className="flex w-full max-w-[760px] items-center gap-[10px] px-8 py-3">
                <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
                    <span data-review-footer-line className="text-[12.5px] text-secondary">
                        {view.footer.text}
                    </span>
                    {view.warnings.map((w, i) => (
                        <Warning key={`${i}:${w}`} text={w} />
                    ))}
                </div>
                <button
                    type="button"
                    data-review-cancel
                    onClick={cancelReview}
                    className={cn(
                        "h-[30px] flex-none cursor-pointer rounded-[8px] border border-edge-strong bg-surface-raised px-3 text-[12.5px] text-secondary hover:bg-surface-hover",
                        FOCUS_RING
                    )}
                >
                    Cancel
                </button>
                <button
                    type="button"
                    data-review-close
                    disabled={busy}
                    aria-busy={busy}
                    onClick={() => fireAndForget(() => closeReviewed(model))}
                    className={cn(
                        "h-[30px] flex-none cursor-pointer rounded-[8px] border-0 bg-accent px-[14px] text-[12.5px] font-semibold text-background hover:bg-accenthover disabled:cursor-default disabled:opacity-50 disabled:hover:bg-accent",
                        FOCUS_RING
                    )}
                >
                    {view.footer.button}
                </button>
            </div>
        </div>
    );
}

export function ReviewPage({ model }: { model: AgentsViewModel }) {
    const state = useAtomValue(reviewStateAtom(model));
    return state == null ? null : <ReviewBody model={model} state={state} />;
}

function ReviewBody({ model, state }: { model: AgentsViewModel; state: ReviewState }) {
    const { session, view } = state;
    const rootRef = useRef<HTMLDivElement>(null);
    // the page takes focus when it opens, off the terminal under it: a key typed with the hidden terminal's textarea focused
    // is a key typed into a field, and Esc would never leave
    useEffect(() => rootRef.current?.focus({ preventScroll: true }), []);

    // how many of each row are drawn now (a row that moves to another group is drawn twice for a frame), so the page can tell
    // when the closed ones have folded away and leave
    const drawn = useRef(new Map<string, number>());
    const maybeLeave = useCallback(() => {
        const s = globalStore.get(reviewSessionAtom);
        if (s != null && s.leaving && !s.closed.some((id) => (drawn.current.get(id) ?? 0) > 0)) {
            finishReview();
        }
    }, []);
    const registry = useMemo<Registry>(
        () => ({
            mounted: (id) => void drawn.current.set(id, (drawn.current.get(id) ?? 0) + 1),
            gone: (id) => {
                const left = (drawn.current.get(id) ?? 0) - 1;
                if (left > 0) {
                    drawn.current.set(id, left);
                } else {
                    drawn.current.delete(id);
                }
                maybeLeave();
            },
        }),
        [maybeLeave]
    );
    // Close N went through with no row left to fold (they folded before it returned, or reduced motion showed them gone)
    useEffect(() => {
        if (session.leaving) {
            maybeLeave();
        }
    }, [session.leaving, maybeLeave]);

    // each row's summary as the last render left it: a new one replacing it fades in
    const summaries = useRef(new Map<string, string>());
    const seen = new Map(summaries.current);
    const rows = [...view.groups.close, ...view.groups.keep, ...view.groups.reading, ...view.groups.kept];
    useEffect(() => {
        summaries.current = new Map(rows.map((r) => [r.id, r.summary]));
    });

    // the rows still on the page, whatever their group: an exiting row that is among them has only moved
    const idsKey = rows.map((r) => r.id).join("\n");
    const live = useMemo<ReadonlySet<string>>(() => new Set(idsKey === "" ? [] : idsKey.split("\n")), [idsKey]);
    const busy = session.closing;
    const empty = rows.length === 0 && !session.leaving;
    const common = { model, live, busy, registry, summaries: seen };

    return (
        <MotionConfig reducedMotion="user">
            <div
                ref={rootRef}
                data-review-page
                tabIndex={-1}
                className="flex min-h-0 min-w-0 flex-1 flex-col outline-none"
            >
                <div className="min-h-0 flex-1 overflow-y-auto">
                    {/* no gap between the blocks: a group with no row is still mounted (for the rows folding away in it) and
                        must take no room, so each block carries its own space below */}
                    <div className="mx-auto flex w-full max-w-[760px] flex-col px-8 pb-[6px] pt-7">
                        <div className="mb-[22px] flex items-baseline gap-[10px]">
                            <h1 className="m-0 min-w-0 flex-1 text-[18px] font-semibold text-primary">
                                Review the sidebar
                            </h1>
                            {rows.length > 0 ? (
                                <span data-review-header-line className="flex-none text-[12px] text-muted">
                                    {view.header}
                                </span>
                            ) : null}
                            <button
                                type="button"
                                data-review-read-again
                                disabled={busy}
                                onClick={() => readAgain(model)}
                                className={cn(
                                    "h-[26px] flex-none cursor-pointer rounded-[6px] border border-edge-strong bg-surface-raised px-[10px] text-[12px] text-secondary hover:bg-surface-hover disabled:cursor-default disabled:opacity-50",
                                    FOCUS_RING
                                )}
                            >
                                Read again
                            </button>
                        </div>
                        {empty ? (
                            <div data-review-empty className="py-16 text-center text-[13px] text-muted">
                                No agents to review.
                            </div>
                        ) : null}
                        {GROUPS.map((g) => {
                            const rowsOf = view.groups[g.key];
                            // mounted while empty too, for the rows still folding away in it; it shows a head and a mark only
                            // while it holds rows
                            return (
                                <section
                                    key={g.key}
                                    data-review-group={rowsOf.length > 0 ? g.key : undefined}
                                    className={cn("flex flex-col", rowsOf.length > 0 && "mb-[22px]")}
                                >
                                    {rowsOf.length > 0 ? (
                                        <div className="mb-[6px] flex items-center gap-[7px] px-1">
                                            <GroupHead label={g.label} count={rowsOf.length} />
                                        </div>
                                    ) : null}
                                    <Rows rows={rowsOf} {...common} />
                                </section>
                            );
                        })}
                        <KeptEarlier rows={view.groups.kept} open={session.keptOpen} {...common} />
                    </div>
                </div>
                <Footer view={view} busy={busy} model={model} />
            </div>
        </MotionConfig>
    );
}
