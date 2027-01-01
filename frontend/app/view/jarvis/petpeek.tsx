// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The peek is a compact global hub anchored to the creature. Its shape follows its responsibility: a quiet
// card when nothing waits, and a queue when work arrives, at one 420px width so arriving work never resizes
// it. Both share one grammar: a title that
// carries the count, standing conditions as static lines under it, the body, the updates drawer, the
// composer, and the key hints last. What needs doing leads and carries its actions inline; the quiet card
// leads with the latest update and keeps the rest under Earlier. Everything actionable carries its own
// remedy; everything else is one line.
//
// The derivations live in petpeekmodel.ts and petcondition.ts. This file is a renderer.

import {
    computeEntrances,
    initialEntranceState,
    MOTION,
    popoverReveal,
    springReveal,
} from "@/app/element/motiontokens";
import { PopoverReveal } from "@/app/element/popoverreveal";
import { shapeTransition, usePartMotion } from "@/app/element/springbatch";
import { globalStore } from "@/app/store/jotaiStore";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { askSentKey, type AgentVM } from "@/app/view/agents/agentsviewmodel";
import { AnswerBar } from "@/app/view/agents/answerbar";
import { attentionAtom } from "@/app/view/agents/attentionstore";
import { channelMessagesAtom } from "@/app/view/agents/channelsstore";
import { InlineMarkdown } from "@/app/view/agents/inlinemarkdown";
import { MarkdownMessage } from "@/app/view/agents/markdownmessage";
import { projectListAtom, rowsWithChannel } from "@/app/view/agents/projectsstore";
import { formatChordString } from "@/util/keysym";
import { cn, fireAndForget } from "@/util/util";
import {
    autoUpdate,
    flip,
    FloatingFocusManager,
    FloatingPortal,
    offset,
    shift,
    useFloating,
    type Placement,
} from "@floating-ui/react";
import { useAtomValue } from "jotai";
import { ArrowUpRight, Check, ChevronDown, ChevronRight, ChevronUp, PictureInPicture2, Pin, X } from "lucide-react";
import { AnimatePresence, motion, MotionConfig, useReducedMotion } from "motion/react";
import {
    useCallback,
    useEffect,
    useId,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type KeyboardEvent,
    type MouseEvent,
    type ReactElement,
    type ReactNode,
    type RefObject,
} from "react";
import { briefingStateAtom, loadBriefingIfNone } from "./briefingstore";
import { splitIdeas } from "./briefrows";
import { buildEffortCards } from "./effortmodel";
import { petForm } from "./hologrammodel";
import { setRouteModel } from "./jarvisroutestore";
import { peekAddress } from "./openref";
import { formKey, questionAfterPick, type FormKey } from "./peekanswer";
import { PeekItemView, runItemCommand, type ItemChrome } from "./peekitem";
import { itemHints, itemKeyCommand } from "./peekitemmodel";
import { backToHub, closePeek, peekFactsAtom, peekItemAtom, peekLandRowAtom, peekTargetKey } from "./peekstore";
import { actNavigates, runAct } from "./petactrun";
import { actsForEvent, type PetAct, type PetTarget } from "./petacts";
import { EventLabel, eventTone } from "./petbubble";
import { conditionLine, type PetExpression, type PetSignals } from "./petcondition";
import { PetErrand } from "./peterrand";
import { resolveDestination } from "./peterrandmodel";
import { PetHideButton } from "./pethidemenu";
import { PetIdeas } from "./petideas";
import type { PetCorner } from "./petledge";
import {
    dedupeUpdates,
    enterHintLabel,
    eventPeekTarget,
    peekActForCommand,
    peekAnswerAct,
    peekConditions,
    peekKeyCommand,
    queueRows,
    rowKindLabel,
    rowPeekTarget,
    type PeekRow,
} from "./petpeekmodel";
import { PET_STAY_CHOICES, shownStayChoice, stayUntilLabel, type PetStayChoice } from "./petstay";
import {
    petActStateAtom,
    petFormAtom,
    petPeekDestAtom,
    petPeekOpenAtom,
    petSaidAtom,
    petStayAtom,
    setPetStay,
} from "./petstore";
import { eventLabel, type PetEvent } from "./petvoice";
import { ageLabel } from "./recallderive";
import { reviewCards, reviewQueue, reviewSummary, reviewSummaryLine } from "./reviewmodel";
import { enterReview, reviewedAtom } from "./reviewstore";
import { reviewRows } from "./sessionideasmodel";
import { sessionIdeasAtom } from "./sessionideasstore";
import { waitsHere, waitsTitle } from "./waitsmodel";

// Where the peek opens from: the walking creature's corner, the float bar's top right (petfloatmark.tsx), where it
// drops down, or Sprout folded out of the float (cockpit/sprout-mini.tsx), whose placement prop says which way.
export type PeekCorner = PetCorner | "top-right" | "mini";

const PLACEMENT: Record<PeekCorner, Placement> = {
    "bottom-right": "top-end",
    "bottom-left": "top-start",
    "top-right": "bottom-end",
    mini: "top-end",
};

const ORIGIN: Record<PeekCorner, string> = {
    "bottom-right": "bottom right",
    "bottom-left": "bottom left",
    "top-right": "top right",
    mini: "bottom right",
};

// the corner a panel grows from: its edge on the anchor's side, at the aligned end
function originOf(placement: Placement): string {
    const [side, align] = placement.split("-");
    if (side === "left" || side === "right") {
        // beside the anchor: the aligned end is vertical
        const v = align === "end" ? "bottom" : align === "start" ? "top" : "center";
        return `${v} ${side === "right" ? "left" : "right"}`;
    }
    const v = side === "top" ? "bottom" : side === "bottom" ? "top" : "center";
    const h = align === "end" ? "right" : align === "start" ? "left" : "center";
    return `${v} ${h}`;
}

// A standing condition's dot. Tone is never the only carrier — the line states the fact in words, and an
// unremedied condition ends in "no action" rather than in nothing. A spent window reads red, not amber:
// the line already says "spent", and the dot must not understate it.
function conditionDot(expr: PetExpression): string {
    if (expr.kind === "ram-full") {
        return "bg-warning";
    }
    if (expr.kind === "tired") {
        return expr.pct >= 100 ? "bg-error" : "bg-warning";
    }
    return "bg-success";
}

// A waiting item's dot, by kind. Paired with the kind word (rowKindLabel), which is what keeps the kind
// legible without relying on colour.
const ROW_DOT: Record<string, string> = {
    gate: "bg-warning",
    "dag-gate": "bg-warning",
    escalation: "bg-error",
    "dag-blocked": "bg-error",
    ask: "bg-accent",
    "run-land-held": "bg-warning",
    "run-queue-blocked": "bg-warning",
    // waiting bug reports hold nothing up: a reminder's quiet dot
    "bug-reports": "bg-muted",
    // so do ideas waiting for a decision
    "session-ideas": "bg-muted",
    // a Clean Slate holds every run and agent it stopped until its Resume
    "clean-slate": "bg-warning",
    // an orphaned worker's answer only waits to be read and acknowledged
    "worker-orphan": "bg-muted",
    // a check-in or a pause holds the initiative's starts until you answer; a finished report only waits to be read, and so
    // does an initiative to review until its Merge: nothing is held up while it waits
    "initiative-checkin": "bg-warning",
    "initiative-paused": "bg-warning",
    "initiative-done": "bg-muted",
    "initiative-review": "bg-muted",
};

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

// Prose cut by height, not by line clamp: a clamp cannot span the blocks markdown produces (a list, a code
// fence). The toggle appears only when the text actually overflows, so a short question never offers it.
function ClampedProse({ text, collapsed, className }: { text: string; collapsed: string; className?: string }) {
    const ref = useRef<HTMLDivElement | null>(null);
    const [overflows, setOverflows] = useState(false);
    const [expanded, setExpanded] = useState(false);
    useLayoutEffect(() => {
        const el = ref.current;
        if (el == null) {
            return;
        }
        const measure = () => setOverflows(el.scrollHeight > el.clientHeight + 1);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        return () => observer.disconnect();
    }, [text]);
    return (
        <div className={className}>
            {/* a height cut lands mid-line, so the cut edge fades rather than slicing a line in half. The code
                block's header goes while collapsed: in an 84px cut it took the room the first code lines
                needed, leaving an empty frame with a Copy button. Show all brings it back. */}
            <div
                ref={ref}
                className={cn(
                    "overflow-hidden [overflow-wrap:anywhere]",
                    !expanded && collapsed,
                    !expanded && "[&_[data-code-head]]:hidden",
                    !expanded && overflows && "[mask-image:linear-gradient(to_bottom,black_65%,transparent)]"
                )}
            >
                <MarkdownMessage text={text} />
            </div>
            {overflows || expanded ? (
                <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => setExpanded((prior) => !prior)}
                    className={cn("mt-[3px] text-[10.5px] font-semibold text-accent-soft hover:underline", FOCUS_RING)}
                >
                    {expanded ? "Show less" : "Show all"}
                </button>
            ) : null}
        </div>
    );
}

function ActButton({
    model,
    act,
    filled,
    onLeave,
}: {
    model: AgentsViewModel;
    act: PetAct;
    filled: boolean;
    onLeave: () => void;
}) {
    const state = useAtomValue(petActStateAtom);
    const running = state[act.id]?.status === "running";
    return (
        <button
            type="button"
            data-pet-act={act.id}
            data-peek={act.verb === "open" ? "" : undefined}
            disabled={running}
            aria-busy={running || undefined}
            onClick={(event) => {
                // an escort navigates, so the peek would cover the destination it just sent you to
                if (actNavigates(act, event)) {
                    onLeave();
                }
                fireAndForget(() => runAct(model, act, event));
            }}
            // only the cursor row's act is filled, so one button in the queue reads as "Enter does this"
            className={cn(
                "h-6 flex-none whitespace-nowrap rounded-[6px] px-2.5 text-[11px]",
                FOCUS_RING,
                "disabled:cursor-default disabled:border-transparent disabled:bg-surface-hover disabled:text-muted",
                filled
                    ? "bg-accent font-bold text-background hover:bg-accenthover"
                    : "border border-edge-strong font-semibold text-secondary hover:border-edge-mid hover:bg-surface-hover"
            )}
        >
            {/* an act mid-flight becomes its own progress in place: same box, same width, so the row does
                not move and nothing below it shifts */}
            {act.label}
            {running ? <span className="ml-1">▍</span> : null}
        </button>
    );
}

// Outcome text for a set of acts. Rendered on its own full-width line so a two-line error wraps downward
// instead of pushing the buttons around.
function ActOutcome({ acts, className }: { acts: PetAct[]; className?: string }) {
    const state = useAtomValue(petActStateAtom);
    const done = acts.map((act) => state[act.id]).find((entry) => entry?.text != null && entry.status !== "running");
    if (done?.text == null) {
        return null;
    }
    return (
        <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: MOTION.durMicro, ease: MOTION.easeFluid }}
            className={cn(
                "text-[10.5px] leading-[1.45]",
                done.status === "error" ? "text-error" : "text-muted",
                className
            )}
        >
            {done.text}
        </motion.p>
    );
}

function ActLinks({ model, acts, onLeave }: { model: AgentsViewModel; acts: PetAct[]; onLeave: () => void }) {
    return (
        <>
            {acts.map((act) => (
                <button
                    key={act.id}
                    type="button"
                    data-pet-act={act.id}
                    data-peek={act.verb === "open" ? "" : undefined}
                    // an Open carries its source's title, which can be a whole sentence: cut it at the panel's edge
                    title={act.label}
                    onClick={(event) => {
                        if (actNavigates(act, event)) {
                            onLeave();
                        }
                        fireAndForget(() => runAct(model, act, event));
                    }}
                    className={cn(
                        "min-w-0 max-w-full truncate text-left text-[11px] font-semibold text-accent-soft hover:text-accenthover hover:underline",
                        FOCUS_RING
                    )}
                >
                    {act.label}
                </button>
            ))}
        </>
    );
}

// A question's options, numbered by the digit that sends them from the keyboard. Once one is in flight or sent,
// all of them lock: an ask takes one answer.
function AnswerButtons({ model, acts }: { model: AgentsViewModel; acts: PetAct[] }) {
    const state = useAtomValue(petActStateAtom);
    const locked = acts.some((act) => state[act.id]?.status === "running" || state[act.id]?.status === "done");
    return (
        <div data-pet-answers className="mt-1.5 flex flex-wrap gap-1.5">
            {acts.map((act, i) => (
                <button
                    key={act.id}
                    type="button"
                    data-pet-act={act.id}
                    disabled={locked}
                    aria-busy={state[act.id]?.status === "running" || undefined}
                    onClick={() => fireAndForget(() => runAct(model, act))}
                    className={cn(
                        "flex h-6 min-w-0 max-w-full items-center gap-1.5 rounded-[6px] border border-edge-strong px-2 text-[11px] font-semibold text-secondary hover:border-edge-mid hover:bg-surface-hover",
                        FOCUS_RING,
                        "disabled:cursor-default disabled:border-transparent disabled:bg-surface-hover disabled:text-muted"
                    )}
                >
                    <kbd className="flex-none font-mono text-[10px] text-muted">{i + 1}</kbd>
                    <span className="truncate">{act.label}</span>
                </button>
            ))}
        </div>
    );
}

// The Cockpit's answer form for a question one key cannot answer (peekanswer.ts), on the model's shared answer
// state: a pick here is the same pick on the Cockpit's card, and one send locks both.
function AnswerForm({ model, agent, onSent }: { model: AgentsViewModel; agent: AgentVM; onSent: () => void }) {
    const selections = useAtomValue(model.answerSelAtom)[agent.id] ?? {};
    const texts = useAtomValue(model.answerTextAtom)[agent.id] ?? {};
    const active = useAtomValue(model.answerTabAtom)[agent.id] ?? 0;
    const sent = useAtomValue(model.sentIdsAtom).has(askSentKey(agent) ?? "");
    return (
        <div data-pet-answer-form-body className="col-span-2 mt-2">
            <AnswerBar
                model={model}
                agent={agent}
                selections={selections}
                texts={texts}
                sent={sent}
                numbered
                activeQuestion={active}
                onToggle={(qi, oi) => model.toggleAnswer(agent.id, qi, oi)}
                onText={(qi, value) => model.setAnswerText(agent.id, qi, value)}
                onSelectQuestion={(qi) => setAnswerTab(model, agent.id, qi)}
                onSubmit={() => {
                    model.submitAnswer(agent.id);
                    onSent();
                }}
                showHint={false}
            />
        </div>
    );
}

function setAnswerTab(model: AgentsViewModel, agentId: string, qi: number): void {
    globalStore.set(model.answerTabAtom, { ...globalStore.get(model.answerTabAtom), [agentId]: qi });
}

function QueueRow({
    model,
    row,
    now,
    focused,
    formAgent,
    onToggleForm,
    onFormSent,
    onLeave,
}: {
    model: AgentsViewModel;
    row: PeekRow;
    now: number;
    focused: boolean;
    // the agent whose ask the row's open form answers; undefined while the form is folded
    formAgent: AgentVM | undefined;
    onToggleForm: () => void;
    onFormSent: () => void;
    onLeave: () => void;
}) {
    const acts = [row.primary, ...row.links, ...row.answers].filter((act) => act != null);
    return (
        <div data-pet-row={row.key} className="border-b border-border last:border-b-0">
            <div
                data-pet-cursor={focused ? "true" : undefined}
                className={cn(
                    "grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 pb-2.5 pl-3.5 pr-2.5 pt-[9px]",
                    focused ? "bg-surface-selected ring-1 ring-inset ring-accent/70" : "hover:bg-surface-hover"
                )}
            >
                <div className="min-w-0">
                    <div title={row.source} className="truncate text-[12px] font-semibold text-primary">
                        <InlineMarkdown text={row.source} />
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[10px] tabular-nums text-muted">
                        <span
                            className={cn("h-1.5 w-1.5 flex-none rounded-full", ROW_DOT[row.kind] ?? "bg-edge-strong")}
                        />
                        {rowKindLabel(row.kind)} · {ageLabel(Math.max(0, now - row.waitingsince))}
                    </div>
                    {/* only kinds whose text is the payload get a detail — see DETAIL_KINDS. An escalation IS
                        its question, so it shows rather than hiding behind a click; a long one is cut by
                        height and opens in place. */}
                    {/* an open form asks its questions itself */}
                    {row.detail != null && formAgent == null ? (
                        <ClampedProse
                            text={row.detail}
                            collapsed="max-h-[66px]"
                            className="mt-[5px] text-[11.5px] leading-[1.45] text-ink-mid"
                        />
                    ) : null}
                    {row.answers.length > 0 ? <AnswerButtons model={model} acts={row.answers} /> : null}
                    <ActOutcome acts={acts} className="mt-1.5" />
                </div>
                {row.form != null ? (
                    // the form carries the answer, so the escort steps aside to a link
                    <div className="flex flex-none items-center gap-2.5">
                        <ActLinks
                            model={model}
                            acts={[...row.links, ...(row.primary != null ? [row.primary] : [])]}
                            onLeave={onLeave}
                        />
                        <button
                            type="button"
                            data-pet-answer-form={row.key}
                            aria-expanded={formAgent != null}
                            onClick={onToggleForm}
                            className={cn(
                                "h-6 flex-none whitespace-nowrap rounded-[6px] px-2.5 text-[11px]",
                                FOCUS_RING,
                                focused
                                    ? "bg-accent font-bold text-background hover:bg-accenthover"
                                    : "border border-edge-strong font-semibold text-secondary hover:border-edge-mid hover:bg-surface-hover"
                            )}
                        >
                            Answer
                        </button>
                    </div>
                ) : row.primary != null ? (
                    <div className="flex flex-none items-center gap-2.5">
                        <ActLinks model={model} acts={row.links} onLeave={onLeave} />
                        <ActButton model={model} act={row.primary} filled={focused} onLeave={onLeave} />
                    </div>
                ) : null}
                {formAgent != null ? <AnswerForm model={model} agent={formAgent} onSent={onFormSent} /> : null}
            </div>
        </div>
    );
}

// The register and age on one mono line. A notification's level keeps its tone; everything else is muted.
function EventMeta({ event, now, className }: { event: PetEvent; now: number; className?: string }) {
    const tone = eventTone(event);
    return (
        <span className={cn("flex items-center gap-1.5 text-[10px] tabular-nums text-muted", className)}>
            {tone.dot != null ? <span className={cn("h-1.5 w-1.5 flex-none rounded-full", tone.dot)} /> : null}
            <span className={event.kind === "notify" ? tone.label : undefined}>{eventLabel(event)}</span>
            <span>· {ageLabel(Math.max(0, now - event.at))}</span>
        </span>
    );
}

// A click on an update peeks what it is about. Its own controls (the Open links, Show all) keep their meaning,
// so a click that lands on one of them is theirs, not the row's.
function peekOnClick(target: PetTarget | null, onPeek: (target: PetTarget) => void) {
    if (target == null) {
        return undefined;
    }
    return (event: MouseEvent<HTMLDivElement>) => {
        if ((event.target as HTMLElement).closest("button, a") != null) {
            return;
        }
        onPeek(target);
    };
}

function UpdateRow({
    model,
    event,
    now,
    onLeave,
    onPeek,
}: {
    model: AgentsViewModel;
    event: PetEvent;
    now: number;
    onLeave: () => void;
    onPeek: (target: PetTarget) => void;
}) {
    const acts = actsForEvent(event);
    const onClick = peekOnClick(eventPeekTarget(event), onPeek);
    return (
        <div
            data-pet-update-peekable={onClick != null ? "true" : undefined}
            onClick={onClick}
            className={cn(
                "border-b border-border px-3.5 pb-2.5 pt-2 last:border-b-0",
                onClick != null && "cursor-pointer hover:bg-surface-hover"
            )}
        >
            <div className="text-[11.5px] leading-[1.45] text-secondary [overflow-wrap:anywhere]">
                <InlineMarkdown text={event.text} />
            </div>
            {event.detail != null ? (
                <ClampedProse
                    text={event.detail}
                    collapsed="max-h-[84px]"
                    className="mt-0.5 text-[11px] leading-[1.45] text-ink-mid"
                />
            ) : null}
            <div className="mt-1 flex flex-wrap items-center gap-2.5">
                <EventMeta event={event} now={now} />
                <ActLinks model={model} acts={acts} onLeave={onLeave} />
            </div>
            <ActOutcome acts={acts} className="mt-1" />
        </div>
    );
}

function LatestUpdate({
    model,
    event,
    now,
    onLeave,
    onPeek,
}: {
    model: AgentsViewModel;
    event: PetEvent;
    now: number;
    onLeave: () => void;
    onPeek: (target: PetTarget) => void;
}) {
    const acts = actsForEvent(event);
    const onClick = peekOnClick(eventPeekTarget(event), onPeek);
    return (
        <div
            data-pet-latest-update
            onClick={onClick}
            className={cn("px-3.5 pb-3 pt-2.5", onClick != null && "cursor-pointer hover:bg-surface-hover")}
        >
            <div className="mb-1 flex items-center gap-1.5 text-[9.5px] tabular-nums text-muted">
                <EventLabel event={event} />
                <span>· {ageLabel(Math.max(0, now - event.at))}</span>
            </div>
            <div className="line-clamp-3 text-[12px] leading-[1.45] text-secondary [overflow-wrap:anywhere]">
                <InlineMarkdown text={event.text} />
            </div>
            {/* the message body renders dimmed, under the title the bubble already said */}
            {event.detail != null ? (
                <ClampedProse
                    text={event.detail}
                    collapsed="max-h-[84px]"
                    className="mt-1 text-[11px] leading-[1.45] text-ink-mid"
                />
            ) : null}
            {acts.length > 0 ? (
                <div className="mt-1.5 flex flex-wrap gap-3">
                    <ActLinks model={model} acts={acts} onLeave={onLeave} />
                </div>
            ) : null}
            <ActOutcome acts={acts} className="mt-1" />
        </div>
    );
}

function UpdatesDrawer({
    label,
    updates,
    open,
    onToggle,
    opening,
    children,
}: {
    label: string;
    updates: PetEvent[];
    open: boolean;
    onToggle: () => void;
    opening: boolean;
    children: ReactNode;
}) {
    const Chevron = open ? ChevronDown : ChevronRight;
    const part = usePartMotion(springReveal);
    return (
        <div data-pet-updates className="flex-none border-t border-border">
            <button
                type="button"
                aria-expanded={open}
                onClick={onToggle}
                className="flex min-h-8 w-full items-center gap-2 pl-3.5 pr-3 text-left hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
            >
                <span className="flex-none text-[9.5px] font-semibold uppercase tracking-[0.09em] text-muted">
                    {label}
                </span>
                <span className="flex-none rounded-full border border-edge-mid px-1.5 text-[9.5px] font-semibold leading-[15px] tabular-nums text-ink-mid">
                    {updates.length}
                </span>
                {/* the newest update stands in for the drawer while it is shut. Open, it would be the very
                    next line — the same fact twice, which is the one rule this panel exists to keep. */}
                <span className="min-w-0 flex-1 truncate text-[11px] text-muted">
                    {open ? null : <InlineMarkdown text={updates[0].text} />}
                </span>
                <Chevron aria-hidden="true" size={12} strokeWidth={2.2} className="flex-none text-muted" />
            </button>
            {/* the scroll container moves to an inner div: springReveal animates the outer height and needs
                overflow-hidden, which on the same element would fight overflow-y-auto and clip the scrollbar
                mid-tween. */}
            <AnimatePresence initial={false}>
                {open ? (
                    <motion.div
                        key="updates"
                        {...part}
                        initial={opening ? false : part.initial}
                        className="overflow-hidden border-t border-border"
                    >
                        <div className="max-h-[170px] overflow-y-auto">{children}</div>
                    </motion.div>
                ) : null}
            </AnimatePresence>
        </div>
    );
}

function KeyHints({ hints }: { hints: { keys: string[]; label: string }[] }) {
    return (
        <div className="flex flex-none flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-3.5 py-[7px] text-[10.5px] text-muted">
            {hints.map((hint) => (
                <span key={hint.label} className="inline-flex items-center gap-1">
                    {hint.keys.map((key) => (
                        <kbd
                            key={key}
                            className="rounded-[4px] border border-edge-mid bg-surface px-1 font-mono text-[10px] leading-[15px] text-ink-mid"
                        >
                            {formatChordString(key)}
                        </kbd>
                    ))}
                    {hint.label}
                </span>
            ))}
        </div>
    );
}

// The pin menu lists the three stays, then Roam again last; PET_STAY_CHOICES is in the Settings order (Roam first).
const STAY_MENU = [
    ...PET_STAY_CHOICES.filter((choice) => choice.id !== "roam"),
    ...PET_STAY_CHOICES.filter((choice) => choice.id === "roam"),
];

// The header's pin: tells the pet to stay at its home for an hour, four hours or until turned off (pet stay put spec §2),
// and is lit while it does. It reads the stay through shownStayChoice, never the raw atom, so a timed stay that has just
// ended already reads Roam here before the expiry timer clears it.
//
// The menu is portaled, as the harness picker's is: the panel's overflow-hidden would clip it on a short quiet card,
// and a portal nests in the peek's own portal node, which the focus manager counts as inside the dialog. That puts it
// outside the panel's data-mini-hit, so it carries its own for the folded click-through poll. It has its own
// transparent backdrop rather than useDismiss's outside press: that closes on pointerdown, and the click which
// follows would then land on the peek's backdrop and close the peek with it. Escape is stopped here too, or the panel's
// own Escape would close the peek over an open menu.
function PetStayPin({ folded }: { folded: boolean }) {
    const stay = useAtomValue(petStayAtom);
    const shown = shownStayChoice(stay, Date.now());
    const staying = shown !== "roam";
    // a stay's end time belongs to the stay in force: an ended one reads Roam and has no time to show
    const until = staying ? stayUntilLabel(stay) : null;
    const [open, setOpen] = useState(false);
    const menuRef = useRef<HTMLDivElement | null>(null);
    const triggerId = useId();
    const { refs, floatingStyles } = useFloating({
        open,
        placement: "bottom-end",
        strategy: "fixed",
        // flip and shift keep it in the viewport, which in the folded float is the whole of the window
        middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8 })],
        // only while open: the shut menu stays mounted (its exit plays), and the pin moves on every frame the peek resizes,
        // so an always-on autoUpdate re-rendered this pin (flushSync) on each of them
        whileElementsMounted: open ? autoUpdate : undefined,
    });
    const focusTrigger = () => (refs.domReference.current as HTMLElement | null)?.focus();
    const close = () => {
        setOpen(false);
        // the menu unmounts with its focus in it: put it back in the dialog, or it falls to the body
        focusTrigger();
    };
    const pick = (choice: PetStayChoice) => {
        setPetStay(choice);
        close();
    };

    useEffect(() => {
        if (open) {
            const menu = menuRef.current;
            // preventScroll: the menu is still being placed on its first frame, and nothing here should scroll for it
            (
                menu?.querySelector<HTMLElement>('[aria-checked="true"]') ??
                menu?.querySelector<HTMLElement>('[role="menuitemradio"]')
            )?.focus({ preventScroll: true });
        }
    }, [open]);

    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (!open) {
            return;
        }
        if (event.key === "Escape" || event.key === "Tab") {
            event.preventDefault();
            event.stopPropagation();
            close();
            return;
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
            event.preventDefault();
            event.stopPropagation();
            const rows = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? []);
            if (rows.length === 0) {
                return;
            }
            const at = rows.indexOf(document.activeElement as HTMLElement);
            const next =
                event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? rows.length - 1
                      : (at + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
            rows[next].focus();
        }
    };

    return (
        <div className="flex flex-none" onKeyDown={onKeyDown}>
            <button
                ref={refs.setReference}
                id={triggerId}
                type="button"
                data-pet-stay-pin
                data-staying={staying ? "true" : undefined}
                aria-label="Pet stays put"
                aria-haspopup="menu"
                aria-expanded={open}
                onClick={() => setOpen((prior) => !prior)}
                className={cn(
                    "flex h-7 w-7 flex-none items-center justify-center rounded-[7px]",
                    FOCUS_RING,
                    staying
                        ? "bg-accentbg text-accent"
                        : cn(
                              "text-muted hover:bg-surface-hover hover:text-primary",
                              open && "bg-surface-hover text-primary"
                          )
                )}
            >
                {/* upright while it stays, tilted while it roams: the float bar's pin reads the same way, so the
                    state is not carried by colour alone */}
                <Pin aria-hidden="true" size={14} strokeWidth={2} className={staying ? undefined : "rotate-45"} />
            </button>
            <FloatingPortal>
                {/* the backdrop is hit too: folded, a click outside the menu would otherwise fall through the window */}
                {open ? (
                    <div
                        data-pet-stay-backdrop
                        data-mini-hit="chat"
                        className="fixed inset-0 z-[80]"
                        onClick={() => close()}
                    />
                ) : null}
                {/* above the peek's z-[65]; rendered always and driven by `open` so PopoverReveal's exit plays */}
                <div
                    ref={refs.setFloating}
                    style={floatingStyles}
                    data-mini-hit={open ? "chat" : undefined}
                    className="z-[81]"
                >
                    <PopoverReveal
                        open={open}
                        origin="top right"
                        className={cn(
                            "min-w-[212px] rounded-[10px] border p-[4px]",
                            // folded: no drop shadow, which smears the app behind the see-through window, and a solid fill,
                            // since a frost has nothing to blur there
                            folded ? "border-edge-strong bg-surface-raised" : "frost border-edge-mid shadow-popover-md"
                        )}
                    >
                        <div ref={menuRef} role="menu" aria-labelledby={triggerId} data-pet-stay-menu>
                            {STAY_MENU.map((choice) => {
                                const checked = choice.id === shown;
                                return (
                                    <button
                                        key={choice.id}
                                        type="button"
                                        role="menuitemradio"
                                        aria-checked={checked}
                                        data-pet-stay-choice={choice.id}
                                        onClick={() => pick(choice.id)}
                                        className="flex h-7 w-full cursor-pointer items-center gap-2 rounded-[6px] px-2 text-left text-[12px] text-primary outline-none hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent"
                                    >
                                        <span className="flex w-3 flex-none items-center justify-center text-accent">
                                            {checked ? <Check aria-hidden="true" size={12} strokeWidth={2.4} /> : null}
                                        </span>
                                        <span className="min-w-0 flex-1 truncate">{choice.menuLabel}</span>
                                        {checked && until != null ? (
                                            <span className="flex-none text-[10.5px] tabular-nums text-muted">
                                                {until}
                                            </span>
                                        ) : null}
                                    </button>
                                );
                            })}
                        </div>
                    </PopoverReveal>
                </div>
            </FloatingPortal>
        </div>
    );
}

export function PetPeek({
    model,
    anchor,
    corner,
    signals,
    placement,
    onRestore,
}: {
    model: AgentsViewModel;
    anchor: HTMLElement | null;
    corner: PeekCorner;
    signals: PetSignals;
    // the mini corner's way out of Sprout (toward the middle of the screen)
    placement?: Placement;
    // folded float only: the header gives the float window back instead of opening the full Jarvis view
    onRestore?: () => void;
}) {
    const open = useAtomValue(petPeekOpenAtom);
    // the queue's rows open and fold on the spring (snapped under reduced motion); the panel's own resize springs too
    const rowMotion = usePartMotion(springReveal);
    const reduce = useReducedMotion();
    const peekItem = useAtomValue(peekItemAtom);
    const facts = useAtomValue(peekFactsAtom);
    const said = useAtomValue(petSaidAtom);
    const items = useAtomValue(attentionAtom);
    const agents = useAtomValue(model.agentsAtom);
    const sessionIdeas = useAtomValue(sessionIdeasAtom);
    // The initiatives to review, read off the briefing the Brief last loaded (nothing to say until it has): the same
    // queue the Brief's Review · N holds, so "Review in Jarvis" lands on the pass the line counts. It never adds to the
    // badge: review is not urgent.
    const briefing = useAtomValue(briefingStateAtom);
    const reviewed = useAtomValue(reviewedAtom);
    // on a fresh launch nothing has loaded the briefing until Jarvis opens: the peek loads it the first time it opens
    useEffect(() => {
        if (open) {
            loadBriefingIfNone();
        }
    }, [open]);
    const review = useMemo(() => {
        const snapshot = briefing.snapshot;
        if (snapshot == null) {
            return null;
        }
        const efforts = snapshot.state.efforts ?? [];
        const trackers = splitIdeas(
            buildEffortCards(efforts.filter((e) => e.status !== "archived").sort((a, b) => b.updatedts - a.updatedts))
        ).trackers;
        const queue = reviewQueue(
            reviewCards(trackers, efforts, items, agents),
            reviewed,
            snapshot.actualCursor,
            Date.now()
        );
        return queue.length > 0
            ? { orefs: queue.map((q) => q.oref), line: reviewSummaryLine(reviewSummary(queue)) }
            : null;
    }, [briefing, reviewed, items, agents]);
    // an escalation finds the agent it waits in through its card (petpeekmodel.ts)
    const channelMessages = useAtomValue(channelMessagesAtom);
    // one channel per project in the shared list: the reply goes to a project, never a leftover channel
    const projectRows = useAtomValue(projectListAtom);
    const channels = useMemo(() => rowsWithChannel(projectRows).map((r) => r.channel), [projectRows]);
    const picked = useAtomValue(petPeekDestAtom);
    const now = useAtomValue(model.nowAtom);
    const titleId = useId();
    const panelRef = useRef<HTMLDivElement | null>(null);
    const returnFocusRef = useRef<HTMLElement | null>(anchor);
    const [returnFocusEnabled, setReturnFocusEnabled] = useState(true);
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [cursor, setCursor] = useState(0);
    // the row whose answer form is open; it shows while that row holds the cursor
    const [formRow, setFormRow] = useState<string | null>(null);
    const landRow = useAtomValue(peekLandRowAtom);
    const answerTab = useAtomValue(model.answerTabAtom);
    const entranceRef = useRef(initialEntranceState());

    // folded into Sprout the chat is for looking, not asking: no field, only a reply already under way
    const folded = onRestore != null;
    const hologramShown = petForm(useAtomValue(petFormAtom)) === "hologram" && !folded;
    const close = useCallback(() => {
        returnFocusRef.current = anchor;
        setReturnFocusEnabled(true);
        closePeek();
    }, [anchor]);
    const leavePeek = () => {
        setReturnFocusEnabled(false);
    };
    const item = open ? peekItem : null;
    const itemKey = peekTargetKey(item?.target);
    const itemChrome: ItemChrome = {
        close,
        back: () => {
            backToHub();
            panelRef.current?.focus();
        },
        leave: leavePeek,
    };
    const peekAt = (target: PetTarget) => {
        fireAndForget(() => peekAddress(model, target.ref, { anchor: target.anchor }));
    };

    // the pet lives in window chrome with no model of its own: the route store (an Ask at No folder, the "Wrong project?"
    // band, the DEV hook the CDP scenario drives) takes the cockpit's from here
    useEffect(() => {
        setRouteModel(model);
    }, [model]);

    useEffect(() => {
        if (open) {
            returnFocusRef.current = anchor;
            setReturnFocusEnabled(true);
        } else {
            // reset on close, not on open, so a reopened peek never paints the last look's state first. A
            // kept cursor index points at whatever row now sits there, and a kept drawer carries quiet's
            // Earlier into busy's Since you looked.
            setCursor(0);
            setDrawerOpen(false);
            setFormRow(null);
        }
    }, [anchor, open]);

    useEffect(() => {
        if (!open) {
            return;
        }
        // FloatingFocusManager's return-focus cleanup can fire while the peek is still
        // open (its effect re-runs on floating-ui-internal state) and yank focus back
        // to the anchor; while open, the dialog must hold focus, so steal it back.
        const onFocusIn = (event: FocusEvent) => {
            if (event.target === anchor && panelRef.current != null) {
                panelRef.current.focus();
            }
        };
        document.addEventListener("focusin", onFocusIn);
        return () => document.removeEventListener("focusin", onFocusIn);
    }, [open, anchor]);

    // the control that asked for the item (an update's Show all, an Open link) unmounts with the hub, which would
    // drop focus out of the dialog and take its keys with it
    useEffect(() => {
        if (open) {
            panelRef.current?.focus();
        }
    }, [itemKey]);

    // only the rows scroll, so j/k has to bring the cursor row into view itself
    useEffect(() => {
        panelRef.current?.querySelector('[data-pet-cursor="true"]')?.scrollIntoView({ block: "nearest" });
    }, [cursor]);

    const conditions = peekConditions(signals);
    // this machine's, the urgent ones first; another machine's are on the Brief (waitsmodel.ts)
    const waits = waitsHere(items);
    const rows = queueRows([...waits.urgent, ...waits.slow], agents, channelMessages);
    const updates = dedupeUpdates(said, items);
    const quiet = rows.length === 0;
    // the ideas line and its chips want the busy card's width even when nothing else waits: at the quiet card's 364px the four
    // chips would stack on four lines. Read here (not only in PetIdeas) because the panel's width is this component's.
    const ideasWaiting = reviewRows(sessionIdeas).length > 0;
    const focusedRow = rows[Math.min(cursor, Math.max(0, rows.length - 1))];
    const formAgent = focusedRow?.form != null ? agents.find((agent) => agent.id === focusedRow.form) : undefined;
    const formOpen = formAgent != null && focusedRow?.key === formRow;

    // opened from a question's bubble: the cursor lands on that question, its form open when it has one. Taken once;
    // a row not in the queue yet leaves the cursor where it was.
    useEffect(() => {
        if (!open || landRow == null) {
            return;
        }
        globalStore.set(peekLandRowAtom, null);
        const index = rows.findIndex((row) => row.key === landRow);
        if (index >= 0) {
            setCursor(index);
            setFormRow(rows[index].form != null ? rows[index].key : null);
        }
    }, [open, landRow]);

    // a form opens below its row, so it brings itself into view the way the cursor row does
    useEffect(() => {
        if (formOpen) {
            panelRef.current?.querySelector("[data-pet-answer-form-body]")?.scrollIntoView({ block: "nearest" });
        }
    }, [formOpen]);
    // the quiet card's Enter opens what its headline offers, the way a busy row's Enter opens that row
    const latestAct = quiet && updates[0] != null ? (actsForEvent(updates[0])[0] ?? null) : null;
    const enterAct = quiet ? latestAct : peekActForCommand(focusedRow, "open");
    // Space shows what Enter would open, without going there
    const spaceTarget = quiet ? eventPeekTarget(updates[0]) : rowPeekTarget(focusedRow);
    // quiet: the headline is the newest update and Earlier holds the rest. busy: every update is news that
    // arrived since you looked, behind the queue.
    const drawerUpdates = quiet ? updates.slice(1) : updates;
    const entranceIds = rows.map((row) => `row:${row.key}`);
    const entranceKey = open ? "open" : undefined;
    const opening = open && entranceRef.current.key !== entranceKey;
    const { animate: entering } = computeEntrances(entranceRef.current, entranceKey, entranceIds);
    const entranceIdsKey = entranceIds.join(",");
    useLayoutEffect(() => {
        entranceRef.current = computeEntrances(entranceRef.current, entranceKey, entranceIds).state;
    }, [entranceIdsKey, entranceKey]);
    const dest = resolveDestination({ picked, channels });

    const openJarvis = () => {
        leavePeek();
        globalStore.set(model.surfaceAtom, "jarvis");
        closePeek();
    };
    // Jarvis, with the review pass already begun over the initiatives the line counts
    const reviewInJarvis = () => {
        if (review != null) {
            enterReview(review.orefs, Date.now());
        }
        if (onRestore != null) {
            // folded into Sprout there is no Jarvis view to open: the window comes back on it
            leavePeek();
            globalStore.set(model.surfaceAtom, "jarvis");
            onRestore();
            return;
        }
        openJarvis();
    };

    const runKeyboardAct = (act: PetAct | null | undefined) => {
        if (act == null) {
            return false;
        }
        if (actNavigates(act)) {
            leavePeek();
        }
        fireAndForget(() => runAct(model, act));
        return true;
    };

    // Escape closes from anywhere in the item; its other keys belong to whatever control holds focus, and a
    // modified key (Ctrl+F) is not the bare one
    const onItemKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const command = itemKeyCommand(event.key);
        if (command == null) {
            return;
        }
        const own = event.target === event.currentTarget && !event.repeat;
        const bare = !event.ctrlKey && !event.metaKey && !event.altKey;
        if (command !== "close" && !(own && bare)) {
            return;
        }
        if (runItemCommand(model, item, facts, command, itemChrome)) {
            event.preventDefault();
        }
    };

    const runFormKey = (agent: AgentVM, key: FormKey) => {
        switch (key.kind) {
            case "toggle": {
                model.toggleAnswer(agent.id, key.qi, key.oi);
                const selections = globalStore.get(model.answerSelAtom)[agent.id] ?? {};
                const texts = globalStore.get(model.answerTextAtom)[agent.id] ?? {};
                setAnswerTab(model, agent.id, questionAfterPick(agent.ask?.questions ?? [], key.qi, selections, texts));
                return;
            }
            case "question":
                setAnswerTab(model, agent.id, key.qi);
                return;
            case "submit":
                model.submitAnswer(agent.id);
                return;
            case "collapse":
                setFormRow(null);
                return;
        }
    };

    // The focused row's answer form: Enter or a digit opens it, and while open its keys come first (peekanswer.ts).
    // Escape folds it from anywhere inside, its text field included, before a second one closes the popup. True when
    // the key was the form's.
    const onFormKeyDown = (event: KeyboardEvent<HTMLDivElement>): boolean => {
        if (formAgent == null || focusedRow == null) {
            return false;
        }
        if (formOpen && event.key === "Escape") {
            event.preventDefault();
            setFormRow(null);
            panelRef.current?.focus();
            return true;
        }
        const bare = !event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat;
        if (!bare || event.target !== event.currentTarget) {
            return false;
        }
        if (!formOpen && event.key === "Enter") {
            event.preventDefault();
            setFormRow(focusedRow.key);
            return true;
        }
        const selections = globalStore.get(model.answerSelAtom)[formAgent.id] ?? {};
        const texts = globalStore.get(model.answerTextAtom)[formAgent.id] ?? {};
        const active = globalStore.get(model.answerTabAtom)[formAgent.id] ?? 0;
        const key = formKey(event.key, formAgent.ask?.questions ?? [], active, selections, texts);
        // folded, only a digit reaches the form, and it opens it on the way
        if (key == null || (!formOpen && key.kind !== "toggle")) {
            return false;
        }
        event.preventDefault();
        setFormRow(focusedRow.key);
        runFormKey(formAgent, key);
        return true;
    };

    const onPanelKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        if (item != null) {
            onItemKeyDown(event);
            return;
        }
        if (onFormKeyDown(event)) {
            return;
        }
        // a bare digit sends the focused row's option, as on the Cockpit's answer bar
        const bareKey = !event.ctrlKey && !event.metaKey && !event.altKey && !event.repeat;
        const answerAct = bareKey && event.target === event.currentTarget ? peekAnswerAct(focusedRow, event.key) : null;
        if (answerAct != null) {
            event.preventDefault();
            runKeyboardAct(answerAct);
            return;
        }
        const command = peekKeyCommand(event.key);
        if (command === "close") {
            event.preventDefault();
            close();
            return;
        }
        if (command == null || event.target !== event.currentTarget) {
            return;
        }
        if (event.repeat && command !== "next" && command !== "previous") {
            return;
        }
        if (command === "next" || command === "previous") {
            if (rows.length === 0) {
                return;
            }
            event.preventDefault();
            const delta = command === "next" ? 1 : -1;
            setCursor((prior) => (prior + delta + rows.length) % rows.length);
            return;
        }
        if (command === "composer") {
            event.preventDefault();
            panelRef.current?.querySelector<HTMLInputElement>("[data-pet-errand-input]")?.focus();
            return;
        }
        if (command === "peek") {
            if (spaceTarget != null) {
                event.preventDefault();
                peekAt(spaceTarget);
            }
            return;
        }
        if (runKeyboardAct(enterAct)) {
            event.preventDefault();
        }
    };

    const formQuestions = formAgent?.ask?.questions ?? [];
    const formOptions = formQuestions[answerTab[formAgent?.id ?? ""] ?? 0]?.options?.length ?? 0;
    const hints =
        item != null
            ? itemHints(item.target.kind)
            : formOpen
              ? [
                    ...(formOptions > 0
                        ? [{ keys: [formOptions === 1 ? "1" : `1–${Math.min(formOptions, 9)}`], label: "pick" }]
                        : []),
                    ...(formQuestions.length > 1 ? [{ keys: ["←", "→"], label: "question" }] : []),
                    { keys: ["Enter"], label: "send" },
                    { keys: ["Escape"], label: "fold" },
                ]
              : [
                    ...(quiet ? [] : [{ keys: ["j", "k"], label: "move" }]),
                    ...(spaceTarget != null ? [{ keys: ["Space"], label: "peek" }] : []),
                    ...(!quiet || latestAct != null
                        ? [{ keys: ["Enter"], label: formAgent != null ? "answer" : enterHintLabel(enterAct) }]
                        : []),
                    ...(focusedRow != null && focusedRow.answers.length > 0
                        ? [
                              {
                                  keys: [focusedRow.answers.length === 1 ? "1" : `1–${focusedRow.answers.length}`],
                                  label: "answer",
                              },
                          ]
                        : []),
                    ...(folded ? [] : [{ keys: ["/"], label: "ask" }]),
                    { keys: ["Escape"], label: "close" },
                ];

    // portaled, so a menu a control in here portals (the harness picker) nests in this portal node, which the focus
    // manager counts as inside the dialog: it is not hidden from assistive tech, and focus in it is not outside
    return (
        <FloatingPortal>
            {open ? <div data-pet-peek-backdrop className="fixed inset-0 z-[64]" onClick={close} /> : null}
            <PeekFloat
                open={open}
                anchor={anchor}
                placement={placement ?? PLACEMENT[corner]}
                initialFocus={panelRef}
                returnFocus={returnFocusEnabled ? returnFocusRef : false}
            >
                <MotionConfig reducedMotion="user">
                    <AnimatePresence>
                        {open ? (
                            <motion.div
                                layout="size"
                                variants={popoverReveal}
                                initial="initial"
                                animate="animate"
                                exit="exit"
                                transition={{ layout: shapeTransition("animate", reduce) }}
                                data-mini-hit="chat"
                                style={{
                                    transformOrigin: placement != null ? originOf(placement) : ORIGIN[corner],
                                }}
                                className={cn(
                                    "flex w-[calc(100vw-16px)] flex-col overflow-hidden rounded-[12px] border",
                                    // folded: no drop shadow, which smears the app behind the see-through window;
                                    // a stronger edge parts the panel from it instead, and a solid fill, since a frost
                                    // has nothing to blur there
                                    corner === "mini"
                                        ? "border-edge-strong bg-surface-raised"
                                        : "frost border-border shadow-popover",
                                    // folded: Sprout's 80px box and the offset share the window with the panel
                                    corner === "mini" ? "max-h-[calc(100vh-104px)]" : "max-h-[calc(100vh-16px)]",
                                    // quiet: 300px, the width its title once had beside Full view and close, plus the stay
                                    // pin's and the Hide button's 28px each and the 4px gap before each (364px), so "Nothing
                                    // waiting on you" reads whole docked; folded draws no Hide button (Terminal and the fold
                                    // chevron take the place of Hide, Full view and close), so it has room to spare
                                    item != null
                                        ? "max-w-[560px]"
                                        : quiet && !ideasWaiting
                                          ? "max-w-[364px]"
                                          : "max-w-[420px]"
                                )}
                            >
                                {/* mark the dialog as the focus-managed element: without it FloatingFocusManager
                                        resolves its focus element to the harness picker's always-mounted
                                        data-floating-ui-focusable wrapper inside this tree, and the tab trap
                                        silently empties (tabbable() of an empty 0x0 div is []) */}
                                <div
                                    ref={panelRef}
                                    data-pet-peek="1"
                                    data-pet-peek-shape={item != null ? "item" : quiet ? "quiet" : "busy"}
                                    data-pet-peek-item={item?.target.kind}
                                    data-pet-peek-status={item?.status}
                                    data-floating-ui-focusable
                                    role="dialog"
                                    aria-modal="true"
                                    aria-labelledby={titleId}
                                    tabIndex={-1}
                                    onKeyDown={onPanelKeyDown}
                                    className="flex min-h-0 flex-1 flex-col focus:outline-none"
                                >
                                    {item != null ? (
                                        <PeekItemView
                                            model={model}
                                            item={item}
                                            facts={facts}
                                            titleId={titleId}
                                            onCommand={(command) =>
                                                runItemCommand(model, item, facts, command, itemChrome)
                                            }
                                        />
                                    ) : (
                                        <>
                                            {/* sections draw their own top border, so an absent one leaves no
                                            doubled line behind */}
                                            <div
                                                data-pet-peek-header
                                                className="flex min-h-11 flex-none items-center gap-1 pl-3.5 pr-2"
                                            >
                                                <h2
                                                    id={titleId}
                                                    className="min-w-0 flex-1 truncate text-[13px] font-bold text-primary"
                                                >
                                                    {waitsTitle(waits.urgent.length, waits.slow.length)}
                                                </h2>
                                                {/* before Full view, and before Terminal folded; only for Sprout: the
                                                hologram never walks, so there is no stay to pin (folded always draws
                                                Sprout) */}
                                                {hologramShown ? null : <PetStayPin folded={folded} />}
                                                {onRestore != null ? (
                                                    // no titles: over the see-through folded window, the tooltip
                                                    // chip's popover shadow smears the app behind
                                                    <>
                                                        <button
                                                            type="button"
                                                            data-mini-restore
                                                            aria-label="Restore the float window"
                                                            onClick={() => {
                                                                leavePeek();
                                                                onRestore();
                                                            }}
                                                            className={cn(
                                                                "flex h-7 flex-none items-center gap-1 whitespace-nowrap rounded-[7px] px-2 text-[11px] font-medium text-muted hover:bg-surface-hover hover:text-primary",
                                                                FOCUS_RING
                                                            )}
                                                        >
                                                            <PictureInPicture2
                                                                aria-hidden="true"
                                                                size={12}
                                                                strokeWidth={2}
                                                            />
                                                            Terminal
                                                        </button>
                                                        <button
                                                            type="button"
                                                            aria-label="Collapse into Sprout"
                                                            onClick={close}
                                                            className={cn(
                                                                "flex h-7 w-7 flex-none items-center justify-center rounded-[7px] text-muted hover:bg-surface-hover hover:text-primary",
                                                                FOCUS_RING
                                                            )}
                                                        >
                                                            {placement?.startsWith("bottom") ? (
                                                                <ChevronUp
                                                                    aria-hidden="true"
                                                                    size={14}
                                                                    strokeWidth={2}
                                                                />
                                                            ) : (
                                                                <ChevronDown
                                                                    aria-hidden="true"
                                                                    size={14}
                                                                    strokeWidth={2}
                                                                />
                                                            )}
                                                        </button>
                                                    </>
                                                ) : (
                                                    <>
                                                        <PetHideButton onHidden={close} />
                                                        <button
                                                            type="button"
                                                            aria-label="Open full Jarvis view"
                                                            onClick={openJarvis}
                                                            className={cn(
                                                                "flex h-7 flex-none items-center gap-1 whitespace-nowrap rounded-[7px] px-2 text-[11px] font-medium text-muted hover:bg-surface-hover hover:text-primary",
                                                                FOCUS_RING
                                                            )}
                                                        >
                                                            Full view
                                                            <ArrowUpRight
                                                                aria-hidden="true"
                                                                size={11}
                                                                strokeWidth={2}
                                                            />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            aria-label="Close Jarvis panel"
                                                            onClick={close}
                                                            className={cn(
                                                                "flex h-7 w-7 flex-none items-center justify-center rounded-[7px] text-muted hover:bg-surface-hover hover:text-primary",
                                                                FOCUS_RING
                                                            )}
                                                        >
                                                            <X aria-hidden="true" size={14} strokeWidth={2} />
                                                        </button>
                                                    </>
                                                )}
                                            </div>

                                            {conditions.map((condition) => (
                                                <div
                                                    key={condition.expr.kind}
                                                    data-pet-condition={condition.expr.kind}
                                                    className="flex flex-none items-start gap-2 border-t border-border px-3.5 py-[9px]"
                                                >
                                                    <span
                                                        className={cn(
                                                            "mt-[5px] h-1.5 w-1.5 flex-none rounded-full",
                                                            conditionDot(condition.expr)
                                                        )}
                                                    />
                                                    <span className="min-w-0 flex-1 text-[11.5px] leading-[1.4] text-secondary">
                                                        {conditionLine(condition.expr, now)}
                                                    </span>
                                                    {condition.readout ? (
                                                        <span
                                                            title="this condition has no remedy, it is a readout"
                                                            className="mt-px flex-none text-[9.5px] text-muted"
                                                        >
                                                            no action
                                                        </span>
                                                    ) : null}
                                                </div>
                                            ))}

                                            <div
                                                data-pet-peek-body
                                                data-pet-queue
                                                className={cn(
                                                    "min-h-0 flex-1 overflow-y-auto overflow-x-hidden",
                                                    (!quiet || updates[0] != null) && "border-t border-border"
                                                )}
                                            >
                                                {quiet ? (
                                                    updates[0] != null ? (
                                                        <LatestUpdate
                                                            model={model}
                                                            event={updates[0]}
                                                            now={now}
                                                            onLeave={leavePeek}
                                                            onPeek={peekAt}
                                                        />
                                                    ) : null
                                                ) : (
                                                    <AnimatePresence initial={false}>
                                                        {/* no `layout` on rows: the panel is pinned by its bottom edge, so
                                                        a drawer opening below grows it upward and moves every row on
                                                        screen. layout reads that as a move and drags the rows back
                                                        down. Collapsing height on enter/exit reflows siblings without
                                                        measuring anything. */}
                                                        {rows.map((row, index) => (
                                                            <motion.div
                                                                key={row.key}
                                                                {...rowMotion}
                                                                initial={
                                                                    entering.has(`row:${row.key}`)
                                                                        ? rowMotion.initial
                                                                        : false
                                                                }
                                                                className="overflow-hidden"
                                                            >
                                                                <QueueRow
                                                                    model={model}
                                                                    row={row}
                                                                    now={now}
                                                                    focused={
                                                                        index === Math.min(cursor, rows.length - 1)
                                                                    }
                                                                    formAgent={
                                                                        formOpen && row.key === formRow
                                                                            ? formAgent
                                                                            : undefined
                                                                    }
                                                                    onToggleForm={() => {
                                                                        setCursor(index);
                                                                        setFormRow((prior) =>
                                                                            prior === row.key && formOpen
                                                                                ? null
                                                                                : row.key
                                                                        );
                                                                        panelRef.current?.focus();
                                                                    }}
                                                                    onFormSent={() => panelRef.current?.focus()}
                                                                    onLeave={leavePeek}
                                                                />
                                                            </motion.div>
                                                        ))}
                                                    </AnimatePresence>
                                                )}
                                            </div>

                                            {review != null ? (
                                                <div
                                                    data-pet-review-line
                                                    className="flex flex-none flex-wrap items-center gap-x-2 gap-y-1 border-t border-border px-3.5 py-[9px] text-[11px] text-ink-mid"
                                                >
                                                    <span className="min-w-0 flex-1">{review.line}</span>
                                                    <button
                                                        type="button"
                                                        data-pet-review-link
                                                        onClick={reviewInJarvis}
                                                        className={cn(
                                                            "flex-none cursor-pointer whitespace-nowrap rounded-[6px] border border-border px-2 py-[3px] text-[10.5px] font-medium text-accent-soft hover:border-edge-strong hover:text-primary",
                                                            FOCUS_RING
                                                        )}
                                                    >
                                                        Review in Jarvis
                                                    </button>
                                                </div>
                                            ) : null}

                                            {drawerUpdates.length > 0 ? (
                                                <UpdatesDrawer
                                                    label={quiet ? "Earlier" : "Since you looked"}
                                                    updates={drawerUpdates}
                                                    open={drawerOpen}
                                                    onToggle={() => setDrawerOpen((prior) => !prior)}
                                                    opening={opening}
                                                >
                                                    {drawerUpdates.map((event) => (
                                                        <UpdateRow
                                                            key={event.id}
                                                            model={model}
                                                            event={event}
                                                            now={now}
                                                            onLeave={leavePeek}
                                                            onPeek={peekAt}
                                                        />
                                                    ))}
                                                </UpdatesDrawer>
                                            ) : null}

                                            <PetIdeas model={model} now={now} folded={folded} onLeave={leavePeek} />

                                            <PetErrand
                                                model={model}
                                                dest={dest}
                                                channels={channels}
                                                compact={quiet}
                                                showPrompt={folded}
                                                askable={!folded}
                                                onPick={(value) => globalStore.set(petPeekDestAtom, value)}
                                            />
                                        </>
                                    )}

                                    <KeyHints hints={hints} />
                                </div>
                            </motion.div>
                        ) : null}
                    </AnimatePresence>
                </MotionConfig>
            </PeekFloat>
        </FloatingPortal>
    );
}

// The peek's position, in a component of its own. floating-ui commits each new position with flushSync, and the peek
// moves on every frame it resizes: it stands above the pet with its bottom edge held, so its top follows its height. Held
// in PetPeek, that re-rendered the whole peek synchronously on every frame of a resize, ~300 renders in 5 s of its drawer
// opening and shutting and a 26.8 ms p95 frame (overlays-frost-frames). Here a new position re-renders this wrapper and the
// focus manager only: the panel is `children`, elements PetPeek made, which React skips when they are unchanged.
function PeekFloat({
    open,
    anchor,
    placement,
    initialFocus,
    returnFocus,
    children,
}: {
    open: boolean;
    anchor: HTMLElement | null;
    placement: Placement;
    initialFocus: RefObject<HTMLElement | null>;
    returnFocus: RefObject<HTMLElement | null> | false;
    children: ReactElement;
}) {
    const { refs, floatingStyles, context } = useFloating({
        open,
        placement,
        strategy: "fixed",
        middleware: [offset(12), shift({ padding: 8, crossAxis: true })],
        // only while open: closed, it re-placed an unseen peek on every step of a window resize (PetBubble's reason)
        whileElementsMounted: open ? autoUpdate : undefined,
    });
    useEffect(() => {
        refs.setPositionReference(anchor);
    }, [anchor, refs]);
    return (
        <div ref={refs.setFloating} style={floatingStyles} className="z-[65]">
            <FloatingFocusManager
                context={context}
                disabled={!open}
                initialFocus={initialFocus}
                returnFocus={returnFocus}
                modal
            >
                {children}
            </FloatingFocusManager>
        </div>
    );
}
