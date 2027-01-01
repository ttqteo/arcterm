// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Waiting on you as one strip at the top of the Brief's main column (spec 2026-11-05-jarvis-revamp-design.md decision 2,
// board Main.dc.html): `● Waiting on you N`, the most urgent item's kind chip and title on one line, that item's own
// action, and Show all N, which opens every item under the strip as today's queue rows. Not drawn with nothing waiting.
// Under it, AwayStrip: what waits on your other machine, one quiet line that opens the same rows.
// Presentational: the lines come in the queue's order (briefingmodel.ts buildAttentionQueue), every act is a prop.

import { usePartMotion } from "@/app/element/springbatch";
import { cn } from "@/util/util";
import { ChevronDown, ChevronUp } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import type { QueueAct } from "./briefingmodel";
import type { BriefLine } from "./briefrows";
import { RevealRows, rowReveal, WaitingRow } from "./briefrowviews";
import { CURSOR_RING, cursorAttrs } from "./briefstyle";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

// the kind chip's fill by the tone queueLine gives it, as the queue row draws it (briefrowviews.tsx WaitingRow)
const KIND_CHIP: Partial<Record<BriefLine["kindTone"], string>> = {
    asking: "bg-askingbg text-asking",
    error: "bg-error/12 text-error",
};

// what the rows need, the same for the strip's and the other machine's
type RowsProps = {
    // what chose the lines (the Brief's search): a new one shows the rows at once instead of one by one
    filter?: string;
    // every button an item carries: one for most, Unblock and Done for a blocked chunk
    actsOf: (line: BriefLine) => QueueAct[];
    onAct: (line: BriefLine, act: QueueAct) => void;
    onOpen: (line: BriefLine, e?: React.MouseEvent) => void;
    cursor?: string | null;
};

export type WaitingStripProps = RowsProps & {
    // every item waiting, in the queue's order; the first is the strip's
    lines: BriefLine[];
    // the whole queue's size, which a filter may make larger than `lines`
    total: number;
    open: boolean;
    onToggle: () => void;
    // Accept N unverified: the runs to accept are in this queue
    ack?: React.ReactNode;
    // what the queue holds in one line (briefingmodel.ts summarizeAttentionQueue), read as the rows open and on the count
    summary?: string;
};

// The rows under a head, opening and folding with it. The reveal is its own box, with no border or padding: those would
// hold it open at height 0.
function RowsReveal({
    id,
    open,
    summary,
    lines,
    filter,
    actsOf,
    onAct,
    onOpen,
    cursor,
}: RowsProps & { id: string; open: boolean; summary?: string; lines: BriefLine[] }) {
    const reveal = usePartMotion(rowReveal);
    return (
        <AnimatePresence initial={false}>
            {open ? (
                <motion.div key="rows" {...reveal} data-jarvis-waiting-reveal>
                    <div
                        id={id}
                        data-jarvis-waiting-rows
                        className="mt-1.5 flex flex-col rounded-[10px] border border-edge-mid bg-surface p-1"
                    >
                        {summary ? (
                            <span data-jarvis-waiting-summary className="px-2 pb-1 pt-0.5 text-[11px] text-ink-mid">
                                {summary}
                            </span>
                        ) : null}
                        <RevealRows
                            rows={lines}
                            rowKey={(l) => l.id}
                            filter={filter}
                            render={(l) => (
                                <WaitingRow
                                    line={l}
                                    focused={cursor === l.id}
                                    acts={actsOf(l)}
                                    onOpen={l.target != null ? (e) => onOpen(l, e) : undefined}
                                    onAct={(act) => onAct(l, act)}
                                />
                            )}
                        />
                    </div>
                </motion.div>
            ) : null}
        </AnimatePresence>
    );
}

export type AwayStripProps = RowsProps & {
    // what waits on your other machine, in the queue's order, after the filter
    lines: BriefLine[];
    open: boolean;
    onToggle: () => void;
    summary?: string;
};

/** What waits on your other machine, as one quiet line under the strip: no amber, no pulse, and in no count, since nothing
 *  here can clear it. Each row names its machine. Not drawn with none. */
export function AwayStrip({ lines, open, onToggle, summary, ...rows }: AwayStripProps) {
    if (lines.length === 0) {
        return null;
    }
    const Chevron = open ? ChevronUp : ChevronDown;
    return (
        <section data-jarvis-brief-region="waiting-away" data-jarvis-away-strip className="flex min-w-0 flex-col">
            <button
                type="button"
                data-jarvis-away-toggle={open ? "open" : "shut"}
                aria-expanded={open}
                aria-controls="jarvis-attention-away"
                title={summary || undefined}
                onClick={onToggle}
                className={cn(
                    "flex h-[26px] cursor-pointer items-center gap-1 self-start whitespace-nowrap rounded-[6px] px-2 text-[11.5px] tabular-nums text-ink-mid hover:text-ink-hi",
                    FOCUS
                )}
            >
                {lines.length} on your other machine
                <Chevron size={12} aria-hidden />
            </button>
            <RowsReveal id="jarvis-attention-away" open={open} summary={summary} lines={lines} {...rows} />
        </section>
    );
}

export function WaitingStrip({ lines, total, open, onToggle, ack, summary, ...rows }: WaitingStripProps) {
    const { actsOf, onAct, onOpen, cursor } = rows;
    if (total === 0) {
        return null;
    }
    const head = lines[0] ?? null;
    const acts = head != null ? actsOf(head) : [];
    // with the rows open the strip's own line is the first row too, so the cursor rides the rows instead
    const focused = !open && head != null && cursor === head.id;
    return (
        // no gap: the rows' own top margin is the space under the head, so it opens and folds with them
        <section data-jarvis-brief-region="waiting" data-jarvis-waiting-strip className="flex min-w-0 flex-col">
            <div
                data-jarvis-waiting-head
                data-jarvis-waiting-item={head?.id}
                {...cursorAttrs(focused)}
                className={cn(
                    "flex h-11 min-w-0 flex-none items-center gap-3 rounded-[8px] border border-asking/35 bg-asking/6 pl-3.5 pr-2",
                    focused && CURSOR_RING
                )}
            >
                <span className="flex flex-none items-center gap-1.5 text-[12px] font-semibold text-asking">
                    <span aria-hidden className="h-1.5 w-1.5 flex-none pulse-dot-slow rounded-full bg-asking" />
                    Waiting on you
                    <span title={summary || undefined} className="tabular-nums">
                        {total}
                    </span>
                </span>
                {head != null ? (
                    <>
                        <span
                            data-jarvis-waiting-kind
                            className={cn(
                                "flex-none rounded-[4px] px-1.5 py-0.5 text-[10.5px] font-semibold",
                                KIND_CHIP[head.kindTone] ?? "bg-pill text-ink-mid"
                            )}
                        >
                            {head.kind}
                        </span>
                        <button
                            type="button"
                            data-jarvis-waiting-title
                            data-peek={head.target != null ? "" : undefined}
                            title={head.title}
                            onClick={head.target != null ? (e) => onOpen(head, e) : undefined}
                            className={cn(
                                "min-w-0 flex-1 truncate text-left text-[12.5px] text-primary",
                                head.target != null ? "cursor-pointer hover:text-ink-hi" : "cursor-default",
                                FOCUS
                            )}
                        >
                            {head.title}
                        </button>
                        {acts.map((act) => {
                            const go = act.label === "Go to agent";
                            return (
                                <button
                                    key={act.kind}
                                    type="button"
                                    data-jarvis-queue-act={act.kind}
                                    disabled={act.waiting === true}
                                    title={go ? "Go to the agent open on this initiative" : undefined}
                                    onClick={() => onAct(head, act)}
                                    className={cn(
                                        "h-[26px] flex-none cursor-pointer whitespace-nowrap rounded-[6px] border px-2.5 text-[11.5px] font-semibold hover:border-edge-strong hover:text-ink-hi disabled:pointer-events-none disabled:opacity-60",
                                        act.label === "Approve" || go
                                            ? "border-success/35 bg-success/12 text-success"
                                            : "border-edge-strong bg-surface-raised text-primary",
                                        FOCUS
                                    )}
                                >
                                    {act.says ?? act.label}
                                </button>
                            );
                        })}
                    </>
                ) : (
                    <span className="min-w-0 flex-1 truncate text-[12px] text-ink-faint">
                        Nothing waiting matches the filter.
                    </span>
                )}
                {ack}
                {lines.length > 1 || open ? (
                    <button
                        type="button"
                        data-jarvis-strip-show-all={open ? "open" : "shut"}
                        aria-expanded={open}
                        aria-controls="jarvis-attention-details"
                        onClick={onToggle}
                        className={cn(
                            "flex h-[26px] flex-none cursor-pointer items-center gap-1 whitespace-nowrap rounded-[6px] px-2 text-[11.5px] text-secondary hover:text-ink-hi",
                            FOCUS
                        )}
                    >
                        {open ? "Show less" : `Show all ${lines.length}`}
                        {open ? <ChevronUp size={12} aria-hidden /> : <ChevronDown size={12} aria-hidden />}
                    </button>
                ) : null}
            </div>
            <RowsReveal id="jarvis-attention-details" open={open} summary={summary} lines={lines} {...rows} />
        </section>
    );
}
