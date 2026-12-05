// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The judge round's mark in the working agent's Chat (docs/superpowers/specs/2026-11-26-judge-on-reply-design.md, decision
// 3): a line under the reply the round started from, and a 2px bar on the left of the turns that belong to the round. What
// the marks are, and their words, is pairmark.ts's; this reads the agent's pairs, draws the line and gives the bar its class.
// chatconversation.tsx puts each line in a row of its own after its item's (never inside the item's cached element, as the
// choice judge's line is) and the bar class on every row the bar covers, and passes the line the owner of its item's bar
// (`bar`), since the line's row is one the bar runs beside too.
// The line is drawn like the choice judge's (chatjudgeline.tsx): a hairline rule, muted 12.5px text, no box, a spinner while
// the judge reads and the seconds ticking. Under a live round it ends in Open pair (the header's Pair button: the pair's
// conversation, through togglePairOf); an ended round's whole line is one button that opens the pair's page in Library.
// Folded (the chevron at the line's start, judgefold.ts), the round draws a card in the line's place: its head, the Decided
// items it settled and "Show N turns" ([data-chat-pair-fold-card], its button [data-chat-pair-mark-fold=folded]).
// Motion: the line opens under its message on the spring and fades in (`arrive`: it lands under a message already drawn),
// and a state change cross-fades its text on the micro ease, the line riding the spring if its height changes (CardSlot).
// The leaving state is popped out of flow (AnimatePresence popLayout), which only works on a state that hands the `ref` it
// is given to its motion element (MarkRow does). The bar's colour eases from accent to grey as its round ends. Under reduced
// motion both are at their end state at once.
// Markers for the scenarios: [data-chat-pair-mark=<pair id>] with data-state (reading | live | ended), its text
// [data-chat-pair-mark-text], the action [data-chat-pair-mark-open] (data-open pair | library) and the spinner
// [data-chat-pair-mark-spinner]; a covered row carries [data-chat-pair-bar=<pair id>] with data-chat-pair-bar-state.

import { MOTION, turnTransition } from "@/app/element/motiontokens";
import { pageHidden } from "@/app/element/pagehidden";
import { openTarget } from "@/app/view/jarvis/openref";
import { cn, fireAndForget } from "@/util/util";
import { atom, useAtomValue } from "jotai";
import { ArrowUpRight, Check, ChevronDown, ChevronRight, Circle, Loader2 } from "lucide-react";
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useState, type Ref } from "react";
import type { AgentsViewModel } from "./agents";
import type { AgentVM } from "./agentsviewmodel";
import { CardSlot, FOCUS_RING } from "./chatbrainstormparts";
import { toggleRoundFold } from "./judgefoldstore";
import {
    agentPairIds,
    foldCardWords,
    markWords,
    type FoldCardWords,
    type PairBar,
    type PairMarkLine,
} from "./pairmark";
import { togglePairOf } from "./pairopen";
import { ensurePair, loadPairHistory, pairHistoryAtom, pairViewAtom, usePairs } from "./pairstore";

/** The views of the pairs `agent` is the working agent of: the active ones (usePairs) and the project's ended ones
 *  (pairHistoryAtom, read while an agent is given), kept to this agent, each in full (pairViewAtom) and read once by id
 *  (ensurePair; `pair:update` keeps it right after that). A pair whose view is not read yet is left out until it is. With no
 *  agent (a conversation that has none: an ended session, a subagent's interior) it reads no history and returns none. */
export function useAgentPairViews(agent: Pick<AgentVM, "id"> | undefined, project: string): PairView[] {
    const agentId = agent?.id ?? "";
    const live = usePairs();
    const history = useAtomValue(pairHistoryAtom(project));
    useEffect(() => {
        if (agentId !== "") {
            void loadPairHistory(project);
        }
    }, [agentId, project]);
    // the ids as one string, so a list re-read with the same pairs in it changes nothing below
    const idsKey = useMemo(
        () => (agentId === "" ? "" : agentPairIds(agentId, live, history).join("\n")),
        [agentId, live, history]
    );
    const viewsAtom = useMemo(() => {
        const ids = idsKey === "" ? [] : idsKey.split("\n");
        return atom((get) => ids.map((id) => get(pairViewAtom(id))).filter((view): view is PairView => view != null));
    }, [idsKey]);
    useEffect(() => {
        for (const id of idsKey === "" ? [] : idsKey.split("\n")) {
            ensurePair(id);
        }
    }, [idsKey]);
    return useAtomValue(viewsAtom);
}

// ---- the bar ----

/** plain marker classes (no style of their own) on a row the bar covers and a row the band tints: a row reaches its bar or
 *  band over the gap under it only when its next sibling carries the same marker */
const BAR_ROW = "chat-pair-bar-row";
const BAND_ROW = "chat-pair-band-row";

/** The class of a row the round's bar covers (undefined for a row it does not): a 2px bar hanging in the left gutter, 12px
 *  outside the column as the sketch draws it, drawn by the row's `::before`. It reaches down over the 16px gap under the
 *  row when the row after it carries the bar too (BAR_ROW), so the covered rows read as one bar; the last covered row's bar
 *  stops 4px under it, short of what follows (the Working line sits only the column's 8px under the last row). Accent while
 *  the round lives, grey once it ended, the colour easing between the two; reduced motion: no transition. This makes the
 *  row positioned, and the bar is clipped by any `overflow` the row sets: a row that clips (Arriving does while it opens)
 *  shows no bar until it stops. */
export function pairBarClass(owner: PairBar | undefined): string | undefined {
    if (owner == null) {
        return undefined;
    }
    return cn(
        BAR_ROW,
        "relative before:pointer-events-none before:absolute before:-left-3 before:top-0 before:-bottom-1 before:w-[2px]",
        "[&:has(+.chat-pair-bar-row)]:before:-bottom-4",
        "motion-safe:before:transition-colors motion-safe:before:duration-[360ms]",
        owner.ended ? "before:bg-ink-faint" : "before:bg-accent"
    );
}

/** The class of a row in a judge round's session (pairmark.ts `tinted`): the accent's soft fill behind the whole row, from
 *  the bar's line to as far out on the right and down over the 16px gap under it when the row after it is tinted too
 *  (BAND_ROW; the band's last row stops 4px under it, as the bar does), so the session's rows read as one band
 *  (the judge's asks and the agent's replies on it; your bubble keeps its own grey). The fill is the row's `::after` under its content (`isolate` keeps it above the page), and it is
 *  the row's class, never part of the item's kept element, so the session growing only recolours the rows it reaches.
 *  `underMessage`: the row is a ⚖ line, which sits UNDER_MESSAGE px under its message, inside the gap the message's row
 *  already fills, so its fill starts that far down. */
export function pairTintClass(tinted: boolean, underMessage = false): string | undefined {
    if (!tinted) {
        return undefined;
    }
    return cn(
        BAND_ROW,
        "relative isolate after:pointer-events-none after:absolute after:-inset-x-3 after:-bottom-1 after:-z-10 after:bg-accentbg",
        "[&:has(+.chat-pair-band-row)]:after:-bottom-4",
        underMessage ? "after:top-2" : "after:top-0"
    );
}

/** The markers the scenarios read on a covered row (see pairBarClass); nothing for a row the bar does not cover. */
export function pairBarAttrs(owner: PairBar | undefined): Record<string, string> | undefined {
    if (owner == null) {
        return undefined;
    }
    return { "data-chat-pair-bar": owner.pairId, "data-chat-pair-bar-state": owner.ended ? "ended" : "live" };
}

// ---- the line ----

/** how far under its message the line sits, whatever gap the column keeps between its rows */
const UNDER_MESSAGE = 8;

/** One round's line under the reply it started from. `vi` is the person writing Vietnamese; `agentId` is the working agent,
 *  whose view Open pair opens the conversation in; `gap` is the gap of the column the line sits in, which it takes back to
 *  sit close under its message; `arrive` is a line that comes in now, under a message already drawn, and opens on the
 *  spring. `bar` is the owner of the bar of the item the line sits under (pairMarks' `bars` for that item, whichever round
 *  the line is of): the line's row carries the bar too, so it runs unbroken beside the line. The row is clipped only while
 *  it opens (the bar hangs outside it, and reaches over the gap below it), so the bar shows once it has opened. */
export function ChatPairMarkLine({
    line,
    vi,
    model,
    agentId,
    gap,
    arrive,
    bar,
    tinted = false,
    foldable = 0,
    folded = false,
    embedded = false,
}: {
    line: PairMarkLine;
    vi: boolean;
    model: AgentsViewModel;
    agentId: string;
    gap: number;
    arrive: boolean;
    /** the line sits in the foot of the judge card under the same message (chatjudgeline.tsx `pair`): one judge card for
     *  both judges. It draws its rule across the card and carries no bar or band, which the card's row has; never a
     *  folded round, whose card stands on its own */
    embedded?: boolean;
    bar?: PairBar;
    /** the line sits in its round's session (pairmark.ts `tinted`): it carries the session's band */
    tinted?: boolean;
    /** how many rows folding the round would hide (judgefold.ts roundFolds); 0, the line offers no fold */
    foldable?: number;
    /** the person folded the round: its rows are out of sight, and its card (FoldedRoundCard) stands in for the line */
    folded?: boolean;
}) {
    const reduce = useReducedMotion();
    // a line that arrives while the window is hidden is drawn open: no frame would run its spring (pagehidden.ts)
    const opens = arrive && !reduce && !pageHidden();
    const [settled, setSettled] = useState(!opens);
    // the seconds a reading round has run tick once a second, and only then
    const reading = line.state === "reading";
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!reading) {
            return;
        }
        setNow(Date.now());
        const t = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(t);
    }, [reading]);
    const shut = folded && foldable > 0;
    const words = markWords(line, vi, now);
    const fold = foldable > 0 ? { folded: shut, toggle: () => toggleRoundFold(line.pairId) } : null;
    // a folded round draws its card: who judges and what the round settled, read from the pair's view
    const view = useAtomValue(pairViewAtom(line.pairId));
    const card = shut
        ? foldCardWords(
              line,
              vi,
              now,
              foldable,
              (view?.judges ?? []).map((j) => j.name),
              view?.decided
          )
        : null;
    // the text cross-fades when the round's state changes and when it folds or opens
    const swap = `${line.state}:${shut ? "folded" : "open"}`;
    // in a card's foot the line takes back no gap: it grows from the card's last row
    const atRest = embedded ? 0 : UNDER_MESSAGE - gap;
    const closed = { opacity: 0, height: 0, marginTop: embedded ? 0 : -gap };
    const spring = reduce
        ? { duration: 0 }
        : {
              height: MOTION.spring,
              marginTop: MOTION.spring,
              opacity: { duration: MOTION.durMicro, ease: MOTION.easeFluid },
          };
    return (
        // the line's own presence scope: Chat's layer is an AnimatePresence with initial={false} (chatpane.tsx ChatLayer), and
        // its presence context reaches every motion element below it that has no scope of its own and makes motion draw that
        // element at its `animate` values, whatever its `initial` says. Without this a line arriving under a drawn reply was
        // never closed, so it never opened (ChatJudgeLine's AnimatePresence is the same scope)
        <AnimatePresence>
            <motion.div
                key="line"
                initial={opens ? closed : false}
                animate={{ opacity: 1, height: "auto", marginTop: atRest, transition: spring }}
                onAnimationComplete={() => setSettled(true)}
                // the line is one row under its message, and its focus ring is drawn inside the button, so a row at rest
                // needs no clip
                className={cn(
                    "min-w-0",
                    settled ? undefined : "overflow-hidden",
                    // in a card's foot its wrapper (chatjudgeline.tsx FootRound) spans the card's padding
                    embedded ? undefined : [pairBarClass(bar), pairTintClass(tinted, true)]
                )}
                {...(embedded ? {} : pairBarAttrs(bar))}
            >
                <div
                    data-chat-pair-mark={line.pairId}
                    data-state={line.state}
                    data-folded={shut ? "" : undefined}
                    data-embedded={embedded ? "" : undefined}
                    className={cn(
                        "text-[12.5px] leading-[1.5] text-muted",
                        embedded && "mt-[10px] border-t border-edge-mid px-3 pt-[7px]"
                    )}
                >
                    <CardSlot swap={swap}>
                        <div className="relative">
                            <AnimatePresence mode="popLayout" initial={false}>
                                {card != null && fold != null ? (
                                    <FoldedRoundCard
                                        key={swap}
                                        line={line}
                                        words={card}
                                        unfold={fold.toggle}
                                        model={model}
                                        agentId={agentId}
                                        reduce={!!reduce}
                                    />
                                ) : (
                                    <MarkRow
                                        key={swap}
                                        line={line}
                                        words={words}
                                        fold={fold}
                                        model={model}
                                        agentId={agentId}
                                        reduce={!!reduce}
                                        rule={!embedded}
                                    />
                                )}
                            </AnimatePresence>
                        </div>
                    </CardSlot>
                </div>
            </motion.div>
        </AnimatePresence>
    );
}

/** One state of the line's text, which cross-fades with the next on the micro ease (at once under reduced motion). While
 *  it fades out it takes no presses and is hidden from assistive tech: the line's one live row is the new one. `ref` is the
 *  element AnimatePresence pops out of flow while the state leaves, so it goes on the motion element. */
function MarkRow({
    line,
    words,
    model,
    agentId,
    reduce,
    fold,
    rule,
    ref,
}: {
    line: PairMarkLine;
    words: { text: string; action: string };
    /** the hairline over the row; a line in a judge card's foot has the card's rule instead */
    rule: boolean;
    model: AgentsViewModel;
    agentId: string;
    reduce: boolean;
    fold: { folded: boolean; toggle: () => void } | null;
    ref?: Ref<HTMLDivElement>;
}) {
    const present = useIsPresent();
    const ended = line.state === "ended";
    const text = (
        <span data-chat-pair-mark-text="" className="min-w-0 tabular-nums [overflow-wrap:anywhere]">
            {words.text}
        </span>
    );
    return (
        // the rule above the row fades with it: the old and the new state's rule lie on one another while they cross
        <motion.div
            ref={ref}
            {...rowFade(reduce)}
            aria-hidden={present ? undefined : true}
            className={cn(
                "flex items-start gap-2",
                rule && "border-t border-edge-mid pt-[6px]",
                !present && "pointer-events-none"
            )}
        >
            {fold != null ? (
                // folds the round: the rows its bar covers go out of sight (judgefold.ts), the line stays
                <button
                    type="button"
                    data-chat-pair-mark-fold={fold.folded ? "folded" : "open"}
                    aria-expanded={!fold.folded}
                    aria-label={fold.folded ? "Show this judge round" : "Fold this judge round"}
                    title={fold.folded ? "Show this judge round" : "Fold this judge round"}
                    onClick={fold.toggle}
                    className={cn(
                        "-ml-[2px] mt-[2px] flex size-[16px] flex-none cursor-pointer items-center justify-center rounded-[3px] border-0 bg-transparent p-0 text-ink-faint hover:text-primary",
                        FOCUS_RING,
                        "focus-visible:ring-inset"
                    )}
                >
                    <ChevronRight
                        size={12}
                        strokeWidth={2}
                        aria-hidden
                        style={turnTransition}
                        className={cn(
                            "transition-transform motion-reduce:transition-none",
                            !fold.folded && "rotate-90"
                        )}
                    />
                </button>
            ) : null}
            {line.state === "reading" ? (
                <Loader2
                    data-chat-pair-mark-spinner=""
                    size={13}
                    strokeWidth={1.8}
                    aria-hidden
                    className="mt-[3px] flex-none animate-spin motion-reduce:animate-none"
                />
            ) : null}
            {ended ? (
                // an ended round's whole line opens its page in Library
                <button
                    type="button"
                    data-chat-pair-mark-open="library"
                    title="Open this judge round in Library"
                    onClick={() => fireAndForget(() => openTarget(model, { kind: "pair", pairId: line.pairId }))}
                    className={cn(
                        "group flex min-w-0 flex-1 cursor-pointer items-start gap-2 rounded-[3px] border-0 bg-transparent p-0 text-left text-inherit hover:text-secondary",
                        FOCUS_RING,
                        "focus-visible:ring-inset"
                    )}
                >
                    {text}
                    <span className="min-w-0 flex-1" />
                    <ArrowUpRight
                        size={12}
                        strokeWidth={2}
                        aria-hidden
                        className="mt-[3px] flex-none text-ink-faint group-hover:text-primary"
                    />
                </button>
            ) : (
                <>
                    {text}
                    <span className="min-w-0 flex-1" />
                    {words.action !== "" ? (
                        <button
                            type="button"
                            data-chat-pair-mark-open="pair"
                            title="Open the conversation with the judge"
                            onClick={() => togglePairOf(model, agentId, line.pairId)}
                            className={cn(
                                "flex-none cursor-pointer whitespace-nowrap rounded-[3px] border-0 bg-transparent p-0 text-accent hover:text-accenthover",
                                FOCUS_RING,
                                "focus-visible:ring-inset"
                            )}
                        >
                            {words.action}
                        </button>
                    ) : null}
                </>
            )}
        </motion.div>
    );
}

/** A folded round, in place of its line and its turns: a card that heads the round (who judges, since when, how many turns
 *  are folded, the counts), lists what it settled (still open first, then the newest agreed: foldCardWords) and ends in
 *  the button that shows the turns again. Under a live round the head ends in Open pair; an ended round's head has the
 *  arrow that opens its page in Library. It cross-fades with the line as MarkRow does, so it takes MarkRow's `ref` too. */
function FoldedRoundCard({
    line,
    words,
    unfold,
    model,
    agentId,
    reduce,
    ref,
}: {
    line: PairMarkLine;
    words: FoldCardWords;
    unfold: () => void;
    model: AgentsViewModel;
    agentId: string;
    reduce: boolean;
    ref?: Ref<HTMLDivElement>;
}) {
    const present = useIsPresent();
    const ended = line.state === "ended";
    return (
        <motion.div
            ref={ref}
            {...rowFade(reduce)}
            data-chat-pair-fold-card=""
            aria-hidden={present ? undefined : true}
            className={cn(
                "flex flex-col overflow-hidden rounded-[10px] border border-edge-mid bg-surface",
                !present && "pointer-events-none"
            )}
        >
            <div className="flex items-start gap-2 px-3 pt-[8px] pb-[6px] text-secondary">
                {line.state === "reading" ? (
                    <Loader2
                        data-chat-pair-mark-spinner=""
                        size={13}
                        strokeWidth={1.8}
                        aria-hidden
                        className="mt-[3px] flex-none animate-spin motion-reduce:animate-none"
                    />
                ) : null}
                <span data-chat-pair-mark-text="" className="min-w-0 flex-1 tabular-nums [overflow-wrap:anywhere]">
                    {words.head}
                </span>
                {ended ? (
                    <button
                        type="button"
                        data-chat-pair-mark-open="library"
                        aria-label="Open this judge round in Library"
                        title="Open this judge round in Library"
                        onClick={() => fireAndForget(() => openTarget(model, { kind: "pair", pairId: line.pairId }))}
                        className={cn(
                            "mt-[2px] flex size-[16px] flex-none cursor-pointer items-center justify-center rounded-[3px] border-0 bg-transparent p-0 text-ink-faint hover:text-primary",
                            FOCUS_RING,
                            "focus-visible:ring-inset"
                        )}
                    >
                        <ArrowUpRight size={12} strokeWidth={2} aria-hidden />
                    </button>
                ) : words.action !== "" ? (
                    <button
                        type="button"
                        data-chat-pair-mark-open="pair"
                        title="Open the conversation with the judge"
                        onClick={() => togglePairOf(model, agentId, line.pairId)}
                        className={cn(
                            "flex-none cursor-pointer whitespace-nowrap rounded-[3px] border-0 bg-transparent p-0 text-accent hover:text-accenthover",
                            FOCUS_RING,
                            "focus-visible:ring-inset"
                        )}
                    >
                        {words.action}
                    </button>
                ) : null}
            </div>
            {words.items.length > 0 ? (
                <ul className="m-0 flex list-none flex-col gap-[3px] py-0 pr-3 pb-[8px] pl-[30px] text-muted">
                    {words.items.map((item, i) => (
                        <li key={i} data-chat-pair-fold-item={item.kind} className="flex min-w-0 items-start gap-2">
                            {item.kind === "agreed" ? (
                                <Check
                                    size={12}
                                    strokeWidth={2.2}
                                    aria-label="agreed"
                                    className="mt-[3px] flex-none text-success"
                                />
                            ) : (
                                <Circle
                                    size={10}
                                    strokeWidth={2.2}
                                    aria-label="open"
                                    className="mt-[4px] flex-none text-warning"
                                />
                            )}
                            <span className="min-w-0 [overflow-wrap:anywhere]">{item.text}</span>
                        </li>
                    ))}
                    {words.more !== "" ? <li className="pl-5 text-ink-faint">{words.more}</li> : null}
                </ul>
            ) : null}
            <button
                type="button"
                data-chat-pair-mark-fold="folded"
                aria-expanded={false}
                onClick={unfold}
                className={cn(
                    "flex cursor-pointer items-center gap-[6px] border-0 border-t border-solid border-edge-mid bg-transparent px-3 py-[6px] text-left text-muted hover:bg-surface-hover hover:text-secondary",
                    FOCUS_RING,
                    "focus-visible:ring-inset"
                )}
            >
                <ChevronDown size={12} strokeWidth={2} aria-hidden className="flex-none" />
                <span>{words.show}</span>
            </button>
        </motion.div>
    );
}

/** one state's fade in and out, on the micro ease (at once under reduced motion) */
function rowFade(reduce: boolean) {
    const fade = reduce ? { duration: 0 } : { duration: MOTION.durMicro, ease: MOTION.easeFluid };
    return {
        initial: reduce ? false : { opacity: 0 },
        animate: { opacity: 1, transition: fade },
        exit: { opacity: 0, transition: fade },
    } as const;
}
