// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A run's card in the cockpit grid: the lead's status, the run's tasks as rows, a worker's question or failed
// review answered inside its row, and the run's controls. The rows come from leadcardmodel.ts; this renders
// them and sends the actions.

import { springReveal } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { useDimensionsWithCallbackRef } from "@/app/hook/useDimensions";
import { globalStore } from "@/app/store/jotaiStore";
import { REGION_LABEL } from "@/app/view/jarvis/briefstyle";
import { sayIfOverCapacity } from "@/app/view/jarvis/petcapacity";
import { cn, fireAndForget } from "@/util/util";
import { atom, useAtomValue, type Atom, type PrimitiveAtom } from "jotai";
import { ArrowRight, Check, ChevronDown, ChevronRight, Network, SquareTerminal, Workflow } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type Ref } from "react";
import { dagButtonLabel, dagPendingAtom, dagPendingKey } from "../orchestrate/dagsend";
import { AgentComposer } from "./agentcomposer";
import { entriesToShow } from "./agentrowmodel";
import type { AgentsViewModel } from "./agents";
import {
    askSentKey,
    displayAgeMs,
    formatAge,
    formatAgeShort,
    latestMessageText,
    type AgentEntry,
    type AgentVM,
    type DiffStats,
} from "./agentsviewmodel";
import { AnswerBar, DocReviewSummary, TerminalAskNote } from "./answerbar";
import { AttentionBanner } from "./attentioncard";
import { CapacityWarn } from "./capacitywarn";
import { diffStatsByIdAtom } from "./cardgitstore";
import { gridCardVariants, gridPartLayout, type CardShare, type GridCardMotion } from "./cardgridlayout";
import {
    dagAction,
    rowAction,
    runCardAction,
    runCardErrorAtom,
    setRunParallelism,
    tellingRowAtom,
} from "./leadcardactions";
import {
    foldOpen,
    LEAD_MARK_CLASS,
    leadMark,
    REVIEW_ACTIONS,
    reviewFindings,
    ROW_ACTION_LABEL,
    rowDiffStat,
    runAdjustable,
    runFlowing,
    runningCount,
    type LeadCardVM,
    type RowAction,
    type RowTone,
    type TaskRowVM,
} from "./leadcardmodel";
import { entriesAtomFor } from "./livetranscriptatoms";
import { NarrationTimeline } from "./narrationtimeline";
import { AgentPathLinks } from "./pathlinkcontext";
import { clampParallelism } from "./runconfig";
import type { RunInfo } from "./runlineage";
import { RunMenu } from "./runmenu";
import { openRunDag } from "./runrailsections";
import { SEG_FILL, type TaskStrip } from "./runstrip";
import { SubLabel } from "./sectionlabel";
import { parseDocReview } from "./docreview";
import { StatusLine } from "./statusline";
import { JumpToLatestPill, useStickToBottom } from "./sticktobottom";
import { extraWorkers, overCapacity } from "./workercapacity";
import { useWorkerCapacity } from "./workercapacitystore";

const CTL_BOX =
    "flex h-[23px] w-[25px] shrink-0 cursor-pointer items-center justify-center rounded-sm border border-edge-mid text-secondary hover:border-edge-strong hover:bg-surface-hover";
const BTN =
    "h-[23px] shrink-0 cursor-pointer rounded-[6px] border border-edge-mid bg-transparent px-[9px] text-[11.5px] font-medium text-secondary hover:border-edge-strong";
const ROW_BTN =
    "flex h-6 cursor-pointer items-center gap-1.5 rounded-[6px] border border-edge-strong bg-transparent pl-1.5 pr-2.5 text-[11.5px] font-semibold text-secondary hover:bg-surface-hover";
// a task's buttons while one of its actions is on its way
const WAITING = "disabled:cursor-default disabled:opacity-60";
const PULSE = "pulse-dot";

// below this body height the lead's pane would squeeze the tasks, so a card that small starts it collapsed
const LEAD_PANE_MIN_BODY_PX = 320;

// the lead pane's open state per run id, set only once you toggle it; the card unmounts on a surface switch
const leadPaneOpenAtom = atom<Record<string, boolean>>({}) as PrimitiveAtom<Record<string, boolean>>;

export const TONE_DOT: Record<RowTone, string> = {
    run: "bg-working pulse-dot",
    ask: "bg-warning",
    soft: "bg-accent-soft",
    warn: "shadow-[inset_0_0_0_1.5px_var(--color-warning)]",
    err: "bg-error",
    ok: "bg-success",
    muted: "bg-muted",
    wait: "shadow-[inset_0_0_0_1.5px_var(--color-muted)]",
};
export interface LeadCardProps {
    model: AgentsViewModel;
    cardId: string;
    run: RunInfo;
    lead?: AgentVM;
    vm: LeadCardVM;
    events: RunEvent[];
    leadDown: boolean;
    share: CardShare;
    isCursor: boolean;
    cursorKey?: string;
    pulse: boolean;
    composerOpen: boolean;
    onComposerEscape: () => void;
    onCursor: (key: string) => void;
    onOpen: (id: string) => void;
    onOpenDiff: (id: string) => void;
    onBackground?: () => void;
    // the Office's dialog box opened this card from its Adjust: start with the Adjust panel open
    initialPanel?: "adjust";
    // the grid's own call passes it: the card slides on the spring by its layoutId (the Office panel's card takes none)
    grid?: GridCardMotion;
    // the card's box: AnimatePresence pops a card that leaves out of its column by measuring it
    ref?: Ref<HTMLDivElement>;
}

export function LeadCard(p: LeadCardProps) {
    const { model, run, lead, vm } = p;
    // springPop in and out, and out at once for a card that is only re-dealt to the other column (gridCardVariants)
    const cardVariants = useMemo(() => gridCardVariants(p.cardId), [p.cardId]);
    const cardPart = usePartMotion(cardVariants);
    // the composer and the Adjust / Cancel panels open and fold on springReveal
    const revealPart = usePartMotion(springReveal);
    // the card's direct parts are counter-scaled while the card slides or resizes, so nothing in it is squashed
    const part = (name: string, layout: true | "position" = true) =>
        gridPartLayout(p.grid, `${p.cardId}:${name}`, layout);
    // the body is what the card's resize changes the size of, so it keeps its size and slides (gridPartLayout)
    const bodyPart = part("body", "position");
    const answerSel = useAtomValue(model.answerSelAtom);
    const answerText = useAtomValue(model.answerTextAtom);
    const answerTab = useAtomValue(model.answerTabAtom);
    const sentIds = useAtomValue(model.sentIdsAtom);
    const diffs = useAtomValue(diffStatsByIdAtom);
    const diff = diffs[lead?.id ?? ""];
    const error = useAtomValue(runCardErrorAtom)[run.runId];
    const dagPending = useAtomValue(dagPendingAtom);
    const pendingOf = (taskId: string) => dagPending[dagPendingKey(run.runId, taskId)];
    const [panel, setPanel] = useState<"adjust" | "cancel" | null>(p.initialPanel ?? null);
    const [par, setPar] = useState<number | null>(null);
    const [doneOpen, setDoneOpen] = useState(false);
    const [bodyRef, , bodyRect] = useDimensionsWithCallbackRef<HTMLDivElement>(null);
    const paneOpen =
        useAtomValue(leadPaneOpenAtom)[run.runId] ?? (bodyRect == null || bodyRect.height >= LEAD_PANE_MIN_BODY_PX);
    const telling = useAtomValue(tellingRowAtom);
    const cap = useWorkerCapacity();
    const [guide, setGuide] = useState<Record<string, string>>({});

    // one path for every engine action, shared with the keyboard: a refusal is shown on the card, never swallowed
    const act = (label: string, fn: () => Promise<unknown>) => fireAndForget(() => runCardAction(run.runId, label, fn));
    const dag = (taskId: string, action: string, notes?: string) =>
        fireAndForget(() => dagAction(run, taskId, action, notes));

    const answerBarFor = (agent: AgentVM, className: string) => (
        <AnswerBar
            model={model}
            agent={agent}
            selections={answerSel[agent.id] ?? {}}
            texts={answerText[agent.id] ?? {}}
            sent={sentIds.has(askSentKey(agent) ?? "")}
            numbered
            hideQuestion
            activeQuestion={answerTab[agent.id] ?? 0}
            onSelectQuestion={(qi) => globalStore.set(model.answerTabAtom, (prev) => ({ ...prev, [agent.id]: qi }))}
            onToggle={(qi, oi) => model.toggleAnswer(agent.id, qi, oi)}
            onText={(qi, v) => model.setAnswerText(agent.id, qi, v)}
            onSubmit={() => model.submitAnswer(agent.id)}
            className={className}
        />
    );

    const leadAsking = lead?.state === "asking";
    const review = leadAsking ? parseDocReview(lead.ask) : null;
    const question = lead?.ask?.questions?.[answerTab[lead.id] ?? 0]?.question;
    const parValue = par ?? run.dag?.parallelism ?? 1;
    // a live run's new width only adds the workers above the tasks already running
    const parExtra = extraWorkers(parValue, runningCount(vm.rows));
    const mark = leadMark(run, lead);
    const leadIcon = (
        <Workflow size={13} aria-hidden className={cn("shrink-0", LEAD_MARK_CLASS[mark.tone], mark.pulse && PULSE)} />
    );

    return (
        <motion.div
            // the variants pop it in (a new card) and out (a card that is gone); in the grid it also slides to a new
            // place or size on the layout spring, and one re-dealt to the other column arrives by its layoutId
            {...cardPart}
            initial={p.grid?.still ? false : cardPart.initial}
            {...(p.grid
                ? {
                      layout: true,
                      layoutId: p.cardId,
                      layoutDependency: p.grid.dep,
                      layoutCrossfade: false,
                      transition: { layout: p.grid.layout },
                  }
                : {})}
            ref={p.ref}
            style={{ flex: `${p.share.grow} 0 0px`, minHeight: p.share.minPx }}
            data-agent-id={p.cardId}
            onClick={() => p.onCursor(p.cardId)}
            className={cn(
                "group relative flex cursor-pointer flex-col overflow-hidden rounded-[13px] border bg-lane",
                vm.needsYou ? "border-warning/40" : "border-edge-mid",
                p.isCursor &&
                    (vm.needsYou
                        ? "shadow-[0_0_0_1.5px_var(--color-warning)]"
                        : "shadow-[0_0_0_1.5px_var(--color-accent)]"),
                p.pulse && "ring-2 ring-warning ring-inset"
            )}
        >
            <motion.div
                {...part("header")}
                className="flex shrink-0 items-center gap-2 border-b border-edge-mid bg-surface px-3 py-1.5"
            >
                {lead ? (
                    <StatusLine agent={lead} nowAtom={model.nowAtom} mark={leadIcon} className="min-w-0 flex-1" />
                ) : (
                    <>
                        {leadIcon}
                        <b className="min-w-0 truncate font-sans text-[13.5px] font-semibold text-primary">
                            {run.title}
                        </b>
                        <span
                            title="A lead starts at the run's first judgment event"
                            className="shrink-0 text-[10.5px] text-muted"
                        >
                            no lead
                        </span>
                        <div className="flex-1" />
                    </>
                )}
                {vm.askCount > 0 ? (
                    <span
                        title="Questions answered in this card; n cycles them"
                        className="shrink-0 rounded-[5px] bg-askingbg px-[7px] py-px text-[10.5px] font-semibold tabular-nums text-warning"
                    >
                        {vm.askCount} asking you
                    </span>
                ) : null}
                {vm.turn ? (
                    // whose turn the run's oldest wait is: yours (warning), or the session that started the run has it
                    <span
                        data-run-turn={vm.turn.tone === "warning" ? "you" : "origin"}
                        title={vm.turn.title}
                        className={cn(
                            "min-w-0 max-w-[220px] shrink truncate rounded-[5px] px-[7px] py-px text-[10.5px] tabular-nums",
                            vm.turn.tone === "warning"
                                ? "bg-askingbg font-semibold text-warning"
                                : "border border-edge-mid font-medium text-muted"
                        )}
                    >
                        {vm.turn.text}
                        {vm.turn.more > 0 ? ` +${vm.turn.more}` : ""}
                    </span>
                ) : null}
                {diff && lead ? (
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            p.onOpenDiff(lead.id);
                        }}
                        title="Review changes in Diff"
                        className="flex h-5 shrink-0 cursor-pointer items-center gap-1 rounded-[5px] border border-edge-mid px-[7px] text-[10.5px] font-semibold tabular-nums hover:border-accent hover:bg-accent/10"
                    >
                        <span className="text-diff-added">+{diff.adds}</span>
                        <span className="text-diff-removed">−{diff.dels}</span>
                    </button>
                ) : null}
                {run.dag ? (
                    <button
                        type="button"
                        data-peek
                        onClick={(e) => {
                            e.stopPropagation();
                            openRunDag(model, run, undefined, e);
                        }}
                        title="Open the DAG"
                        aria-label="Open the DAG"
                        className={CTL_BOX}
                    >
                        <Network size={13} aria-hidden />
                    </button>
                ) : null}
                {lead ? (
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            model.openTerminal(lead.id);
                        }}
                        title="Open the lead's terminal (T)"
                        className={CTL_BOX}
                    >
                        <SquareTerminal size={13} aria-hidden />
                    </button>
                ) : null}
                {p.onBackground ? (
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            p.onBackground!();
                        }}
                        title="Move to background (B)"
                        className={CTL_BOX}
                    >
                        <svg
                            viewBox="0 0 16 16"
                            width="12"
                            height="12"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth={1.6}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        >
                            <path d="M4 5 L8 9 L12 5" />
                            <path d="M4 11.5 H12" />
                        </svg>
                    </button>
                ) : null}
                <RunMenu channelId={run.channelId} runId={run.runId} run={run} className="rounded-sm" />
            </motion.div>

            {runFlowing(run, lead) ? (
                <motion.div {...part("flow")} className="h-[2px] shrink-0 overflow-hidden bg-lane">
                    <div className="h-full w-[26%] bg-gradient-to-r from-transparent via-accent to-transparent animate-[flowBar_1.9s_linear_infinite] motion-reduce:animate-none" />
                </motion.div>
            ) : null}

            {leadAsking ? (
                <motion.div {...part("banner")} className="shrink-0">
                    <AttentionBanner glyph="dot" pulse label="Waiting on you" meta={formatAge(displayAgeMs(lead))} />
                </motion.div>
            ) : null}

            <motion.div {...part("strip")} className="flex shrink-0 flex-col gap-2 px-[18px] pb-2 pt-2.5">
                {vm.bar ? <LeadBar strip={vm.bar.strip} label={vm.bar.label} /> : null}
                <div className="flex items-center gap-2 text-[11.5px] text-muted">
                    {vm.complete ? <Check size={12} aria-hidden className="shrink-0 text-success" /> : null}
                    <span
                        className={cn(
                            "min-w-0 flex-1 truncate first-letter:uppercase",
                            vm.complete ? "text-success" : "text-accent-soft"
                        )}
                    >
                        {vm.activity}
                    </span>
                    <span
                        title={[vm.settings, vm.settingsTitle].filter(Boolean).join("\n")}
                        className="shrink-0 text-[10.5px] tabular-nums"
                    >
                        {[vm.progress.total > 0 ? `${vm.progress.done}/${vm.progress.total}` : "", vm.elapsed, vm.cost]
                            .filter(Boolean)
                            .join(" · ")}
                    </span>
                </div>
            </motion.div>

            <motion.div {...bodyPart} ref={bodyRef} className="flex min-h-0 flex-1 flex-col">
                <div
                    className={cn(
                        "min-h-0 overflow-y-auto overflow-x-hidden px-2.5 pb-3",
                        lead && paneOpen ? "max-h-[50%]" : "flex-1"
                    )}
                >
                    {p.leadDown ? (
                        <div className="mb-1.5 mt-0.5 flex flex-wrap items-center gap-2.5 rounded-[7px] border border-error/35 bg-error/[0.08] px-2.5 py-2">
                            <div className="min-w-[180px] flex-1">
                                <div className="text-[11.5px] font-semibold text-error">Lead wake failed</div>
                                <div className="text-[11.5px] leading-[1.45] text-secondary">
                                    Its judgment events and held questions come to you until you relaunch it.
                                </div>
                            </div>
                            <button
                                type="button"
                                disabled={pendingOf("") != null}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    dag("", "relaunch-lead");
                                }}
                                className={cn(
                                    "h-[23px] cursor-pointer rounded-[6px] border-0 bg-error px-[11px] text-[11.5px] font-bold text-background",
                                    WAITING
                                )}
                            >
                                {dagButtonLabel("relaunch-lead", "Relaunch lead", pendingOf(""))}
                            </button>
                        </div>
                    ) : null}

                    {vm.planning ? (
                        <div className="mb-2 mt-0.5 rounded-[7px] bg-background px-[11px] py-[9px] text-[12px] leading-[1.5] text-muted">
                            <b className="font-semibold text-secondary">Planning · no plan submitted yet.</b> The lead
                            works the goal with you in its terminal. Tasks appear here when it submits a plan.
                        </div>
                    ) : null}

                    {leadAsking && lead ? (
                        <div onClick={(e) => e.stopPropagation()} className="mb-2 flex flex-col gap-2">
                            {review ? (
                                <DocReviewSummary model={model} agentId={lead.id} review={review} />
                            ) : question ? (
                                <p className="m-0 whitespace-pre-line text-[14px] font-semibold leading-[1.45] text-primary">
                                    {question}
                                </p>
                            ) : null}
                            {answerBarFor(lead, "px-0 py-0")}
                            <TerminalAskNote agent={lead} onOpenTerminal={() => model.openTerminal(lead.id)} />
                        </div>
                    ) : null}

                    <div className="flex flex-col gap-0.5">
                        {vm.rows.map((row) => (
                            <TaskRow
                                key={row.key}
                                row={row}
                                pending={pendingOf(row.taskId)}
                                focused={p.cursorKey === row.key}
                                onFocus={() => p.onCursor(row.key)}
                                onOpen={() => row.openId && p.onOpen(row.openId)}
                                onAction={(a) => fireAndForget(() => rowAction(run, row, a))}
                                diff={rowDiffStat(row, diffs)}
                                onOpenDiff={() => row.worker && p.onOpenDiff(row.worker.id)}
                                tell={
                                    telling === row.key ? (
                                        <TellInput
                                            taskId={row.taskId}
                                            onSend={(text) => dag(row.taskId, "tell", text)}
                                        />
                                    ) : null
                                }
                            >
                                {row.inline === "ask" && row.worker ? (
                                    <InlineBlock>
                                        <p className="m-0 text-[13px] font-semibold leading-[1.45] text-primary">
                                            {row.worker.ask?.questions?.[answerTab[row.worker.id] ?? 0]?.question}
                                        </p>
                                        {answerBarFor(row.worker, "px-0 py-0")}
                                    </InlineBlock>
                                ) : null}
                                {row.inline === "review" ? (
                                    <InlineBlock>
                                        {reviewFindings(p.events, row.taskId).map((f) => (
                                            <div
                                                key={f.round}
                                                className="grid grid-cols-[58px_minmax(0,1fr)] items-baseline gap-x-2"
                                            >
                                                <span className="text-[10.5px] font-semibold tabular-nums text-error">
                                                    Round {f.round}
                                                </span>
                                                <span className="text-[12px] leading-[1.45] text-secondary">
                                                    {f.note}
                                                </span>
                                            </div>
                                        ))}
                                        <div className="flex flex-wrap gap-1.5">
                                            {REVIEW_ACTIONS.map(([action, label], i) => (
                                                <button
                                                    key={action}
                                                    type="button"
                                                    disabled={pendingOf(row.taskId) != null}
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        dag(
                                                            row.taskId,
                                                            action,
                                                            action === "sendback"
                                                                ? guide[row.taskId]?.trim()
                                                                : undefined
                                                        );
                                                    }}
                                                    className={cn(
                                                        "flex cursor-pointer items-center gap-[7px] rounded-[6px] border border-edge-mid bg-transparent py-1 pl-1.5 pr-2.5 enabled:hover:border-warning",
                                                        WAITING
                                                    )}
                                                >
                                                    <span className="inline-flex h-4 w-4 items-center justify-center rounded-[4px] bg-surface-code font-mono text-[10.5px] text-secondary">
                                                        {i + 1}
                                                    </span>
                                                    <span className="text-[12px] font-semibold text-primary">
                                                        {dagButtonLabel(action, label, pendingOf(row.taskId))}
                                                    </span>
                                                </button>
                                            ))}
                                        </div>
                                        <input
                                            value={guide[row.taskId] ?? ""}
                                            onClick={(e) => e.stopPropagation()}
                                            onChange={(e) => setGuide((g) => ({ ...g, [row.taskId]: e.target.value }))}
                                            onKeyDown={(e) => {
                                                e.stopPropagation();
                                                if (e.key === "Enter" && guide[row.taskId]?.trim()) {
                                                    dag(row.taskId, "sendback", guide[row.taskId].trim());
                                                }
                                            }}
                                            placeholder="guidance for the next round… (Enter sends back)"
                                            className="w-full rounded-[6px] border border-edge-mid bg-surface-code px-[9px] py-[5px] text-[12px] text-primary outline-none"
                                        />
                                    </InlineBlock>
                                ) : null}
                            </TaskRow>
                        ))}
                        {vm.waiting.length > 0 ? (
                            <SubLabel className="block px-2.5 pb-1 pt-3">Waiting · {vm.waiting.length}</SubLabel>
                        ) : null}
                        {vm.waiting.map((row) => (
                            <TaskRow
                                key={row.key}
                                row={row}
                                focused={p.cursorKey === row.key}
                                onFocus={() => p.onCursor(row.key)}
                                onOpen={() => {}}
                                onAction={() => {}}
                            />
                        ))}
                        <Fold
                            label={`Done · ${vm.done.length}`}
                            open={foldOpen(doneOpen, vm.done, p.cursorKey)}
                            onToggle={() => setDoneOpen((v) => !v)}
                            hidden={vm.done.length === 0}
                        >
                            {vm.done.map((row) => (
                                <TaskRow
                                    key={row.key}
                                    row={row}
                                    focused={p.cursorKey === row.key}
                                    onFocus={() => p.onCursor(row.key)}
                                    onOpen={() => row.openId && p.onOpen(row.openId)}
                                    onAction={() => {}}
                                />
                            ))}
                        </Fold>
                    </div>
                </div>
                {lead ? (
                    <LeadPane
                        lead={lead}
                        open={paneOpen}
                        onToggle={() =>
                            globalStore.set(leadPaneOpenAtom, (prev) => ({ ...prev, [run.runId]: !paneOpen }))
                        }
                        nowAtom={model.structuralNowAtom}
                    />
                ) : null}
            </motion.div>

            <AnimatePresence initial={false}>
                {p.composerOpen && lead ? (
                    // the folding box has no padding or border of its own: a box folds to its padding and no further,
                    // then vanishes in one frame, and opens from that height instead of from nothing
                    <motion.div
                        key="composer"
                        {...revealPart}
                        onClick={(e) => e.stopPropagation()}
                        className="shrink-0 overflow-hidden"
                    >
                        <div className="flex flex-col border-t border-edge-mid px-3 py-2">
                            <AgentComposer
                                blockId={lead.blockId}
                                placeholder={`message ${lead.name}…`}
                                onEscape={p.onComposerEscape}
                                className="border-t-0 px-0 py-0"
                            />
                        </div>
                    </motion.div>
                ) : null}
            </AnimatePresence>

            {runAdjustable(run) || panel != null || error ? (
                <motion.div
                    {...part("bar")}
                    onClick={(e) => e.stopPropagation()}
                    className="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-edge-mid py-[7px] pl-3.5 pr-3"
                >
                    <span
                        title={vm.settingsTitle}
                        className="min-w-[120px] flex-1 truncate text-[10.5px] tabular-nums text-muted"
                    >
                        {vm.settings}
                    </span>
                    {runAdjustable(run) ? (
                        <button
                            type="button"
                            onClick={() => setPanel((v) => (v === "adjust" ? null : "adjust"))}
                            className={BTN}
                        >
                            Adjust
                        </button>
                    ) : null}
                    {run.dag && !vm.finished ? (
                        <button
                            type="button"
                            onClick={() => setPanel((v) => (v === "cancel" ? null : "cancel"))}
                            className={cn(BTN, "text-error hover:border-error/45")}
                        >
                            Cancel run
                        </button>
                    ) : null}
                    <AnimatePresence initial={false}>
                        {panel === "adjust" ? (
                            <motion.div key="adjust" {...revealPart} className="w-full overflow-hidden">
                                <div className="flex w-full flex-wrap items-center gap-2 rounded-[7px] bg-background px-2.5 py-[7px]">
                                    <span className="text-[11.5px] text-muted">Worker parallelism</span>
                                    <button
                                        type="button"
                                        onClick={() => setPar(clampParallelism(parValue - 1))}
                                        className={cn(BTN, "w-[23px] px-0")}
                                    >
                                        −
                                    </button>
                                    <span
                                        className={cn(
                                            "min-w-[14px] text-center text-[12px] font-semibold tabular-nums",
                                            overCapacity(cap, parExtra) ? "text-warning" : "text-primary"
                                        )}
                                    >
                                        {parValue}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setPar(clampParallelism(parValue + 1))}
                                        className={cn(BTN, "w-[23px] px-0")}
                                    >
                                        +
                                    </button>
                                    <CapacityWarn cap={cap} extra={parExtra} />
                                    <span className="min-w-0 flex-1 text-[11px] text-muted">
                                        applies to new dispatches
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            act("Parallelism", async () => {
                                                await setRunParallelism(run, parValue);
                                                sayIfOverCapacity({ picked: parValue, extra: parExtra, live: true });
                                            });
                                            setPanel(null);
                                        }}
                                        className="h-[23px] cursor-pointer rounded-[6px] border-0 bg-accent px-[11px] text-[11.5px] font-semibold text-background"
                                    >
                                        Save
                                    </button>
                                </div>
                            </motion.div>
                        ) : null}
                        {panel === "cancel" ? (
                            <motion.div key="cancel" {...revealPart} className="w-full overflow-hidden">
                                <div className="flex w-full flex-wrap items-center gap-2 rounded-[7px] bg-error/[0.08] px-2.5 py-2">
                                    <span className="min-w-[200px] flex-1 text-[11.5px] leading-[1.45] text-primary">
                                        Stop {runningCount(vm.rows)} running tasks and cancel this run? Landed tasks,
                                        transcripts and artifacts are kept.
                                    </span>
                                    <button type="button" onClick={() => setPanel(null)} className={BTN}>
                                        Keep running
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            dag("", "cancel");
                                            setPanel(null);
                                        }}
                                        className="h-[23px] cursor-pointer rounded-[6px] border-0 bg-error px-[11px] text-[11.5px] font-bold text-background"
                                    >
                                        Cancel run
                                    </button>
                                </div>
                            </motion.div>
                        ) : null}
                    </AnimatePresence>
                    {error ? <div className="w-full text-[11px] text-error">{error}</div> : null}
                </motion.div>
            ) : null}
        </motion.div>
    );
}

// TellInput sends one message to a row's worker. Closing it hands the keyboard back to the cockpit.
function TellInput({ taskId, onSend }: { taskId: string; onSend: (text: string) => void }) {
    const [draft, setDraft] = useState("");
    const close = (e: KeyboardEvent<HTMLInputElement>) => {
        (e.currentTarget.closest('[tabindex="0"]') as HTMLElement | null)?.focus();
        globalStore.set(tellingRowAtom, null);
    };
    return (
        <input
            autoFocus
            value={draft}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Escape") {
                    close(e);
                } else if (e.key === "Enter" && draft.trim()) {
                    onSend(draft.trim());
                    close(e);
                }
            }}
            placeholder={`tell ${taskId}… (Enter sends, Esc cancels)`}
            className="mt-1 w-full rounded-[6px] border border-accent/60 bg-surface-code px-[9px] py-[5px] text-[12px] text-primary outline-none"
        />
    );
}

// One line per task; the cursor's row opens to what it is doing and what you can do about it.
function TaskRow({
    row,
    pending,
    focused,
    onFocus,
    onOpen,
    onAction,
    diff,
    onOpenDiff,
    tell,
    children,
}: {
    row: TaskRowVM;
    // the action the engine has not answered yet (dagsend.ts)
    pending?: string;
    focused: boolean;
    onFocus: () => void;
    onOpen: () => void;
    onAction: (a: RowAction) => void;
    // a live row's worker's changes (rowDiffStat), drawn at the row's end; its press opens that worker's diff
    diff?: DiffStats;
    onOpenDiff?: () => void;
    tell?: ReactNode;
    children?: ReactNode;
}) {
    const wait = row.kind === "wait";
    const canOpen = row.openId != null && !wait;
    return (
        <div
            data-row-key={row.key}
            data-agent-id={row.worker?.id}
            onClick={(e) => {
                e.stopPropagation();
                onFocus();
            }}
            onDoubleClick={onOpen}
            className={cn(
                "rounded-[8px]",
                focused ? "bg-surface-selected" : row.needsYou ? "bg-warning/[0.06]" : "hover:bg-surface-hover"
            )}
        >
            <div
                className={cn(
                    "grid select-none items-center gap-x-3 px-2.5 py-[9px]",
                    diff ? "grid-cols-[8px_minmax(0,1fr)_auto_auto]" : "grid-cols-[8px_minmax(0,1fr)_auto]"
                )}
            >
                <span className={cn("h-[7px] w-[7px] rounded-full", TONE_DOT[row.tone])} />
                <span className={cn("truncate text-[13px]", wait ? "text-ink-mid" : "font-medium text-primary")}>
                    {row.label}
                </span>
                <span
                    className={cn(
                        "inline-flex items-center whitespace-nowrap text-[10.5px] tabular-nums",
                        row.needsYou ? "text-warning" : row.tone === "err" ? "text-error" : "text-muted"
                    )}
                >
                    {row.toLead ? (
                        <>
                            <ArrowRight size={11} aria-hidden className="mr-[3px]" />
                            lead{row.tag ? ` · ${row.tag}` : ""}
                        </>
                    ) : (
                        (row.tag ?? row.age)
                    )}
                </span>
                {diff ? (
                    // the shape of the lead's chip in the header; its own press, so the row is not focused by it
                    <button
                        type="button"
                        data-row-diff
                        onClick={(e) => {
                            e.stopPropagation();
                            onOpenDiff?.();
                        }}
                        // the row opens its worker on a double-click
                        onDoubleClick={(e) => e.stopPropagation()}
                        title="Review this worker's changes in Diff"
                        className="flex h-5 shrink-0 cursor-pointer items-center gap-1 rounded-[5px] border border-edge-mid px-[7px] text-[10.5px] font-semibold tabular-nums hover:border-accent hover:bg-accent/10"
                    >
                        <span className="text-diff-added">+{diff.adds}</span>
                        <span className="text-diff-removed">−{diff.dels}</span>
                    </button>
                ) : null}
            </div>
            {focused || tell ? (
                <div className="flex flex-col gap-[9px] pb-[11px] pl-[30px] pr-2.5">
                    <div className={cn("truncate text-[11.5px]", row.tone === "warn" ? "text-warning" : "text-muted")}>
                        {row.sub}
                    </div>
                    {tell ??
                        (row.actions.length > 0 || canOpen ? (
                            <div className="flex flex-wrap gap-1.5">
                                {row.actions.map((a, i) => (
                                    <button
                                        key={a}
                                        type="button"
                                        data-row-action={a}
                                        disabled={pending != null}
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onAction(a);
                                        }}
                                        className={cn(ROW_BTN, WAITING)}
                                    >
                                        <span className="rounded-[3px] bg-surface-code px-1 font-mono text-[10.5px] text-ink-mid">
                                            {i + 1}
                                        </span>
                                        {dagButtonLabel(a, ROW_ACTION_LABEL[a], pending)}
                                    </button>
                                ))}
                                {canOpen ? (
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            onOpen();
                                        }}
                                        className={cn(ROW_BTN, "pl-2.5")}
                                    >
                                        {row.kind === "done" ? "Open transcript" : "Open worker"}
                                    </button>
                                ) : null}
                            </div>
                        ) : null)}
                </div>
            ) : null}
            {children}
        </div>
    );
}

// the run's task strip, the one the agent tree and the rail draw: a segment per task, or one done/total bar
export function LeadBar({ strip, label }: { strip: TaskStrip; label: string }) {
    if (strip.kind === "bar") {
        return (
            <div role="img" aria-label={label} className="flex h-[3px] overflow-hidden rounded-[2px]">
                <span className="h-full bg-success" style={{ flex: strip.done }} />
                <span className="h-full bg-edge-strong" style={{ flex: strip.total - strip.done }} />
            </div>
        );
    }
    return (
        <div role="img" aria-label={label} className="flex h-[3px] gap-[3px]">
            {strip.states.map((st, i) => (
                <span key={i} className={cn("h-full flex-1 rounded-[2px]", SEG_FILL[st])} />
            ))}
        </div>
    );
}

function InlineBlock({ children }: { children: ReactNode }) {
    return (
        <div
            onClick={(e) => e.stopPropagation()}
            className="mb-2 ml-[30px] mr-2.5 flex flex-col gap-2 rounded-[8px] border border-edge-mid bg-surface-raised px-[11px] py-[9px]"
        >
            {children}
        </div>
    );
}

function Fold({
    label,
    open,
    onToggle,
    hidden,
    children,
}: {
    label: string;
    open: boolean;
    onToggle: () => void;
    hidden: boolean;
    children: ReactNode;
}) {
    const part = usePartMotion(springReveal);
    if (hidden) {
        return null;
    }
    return (
        <>
            <div
                onClick={(e) => {
                    e.stopPropagation();
                    onToggle();
                }}
                className={cn(
                    REGION_LABEL,
                    "flex cursor-pointer items-center gap-2 px-2.5 pb-1 pt-3 text-muted hover:text-secondary"
                )}
            >
                {label}
                {open ? (
                    <ChevronDown size={10} aria-hidden className="ml-auto" />
                ) : (
                    <ChevronRight size={10} aria-hidden className="ml-auto" />
                )}
            </div>
            <AnimatePresence initial={false}>
                {open ? (
                    <motion.div key="rows" {...part} className="overflow-hidden">
                        {children}
                    </motion.div>
                ) : null}
            </AnimatePresence>
        </>
    );
}

// The lead's own transcript under the tasks. Hidden, it stays as one line holding its newest message.
function LeadPane({
    lead,
    open,
    onToggle,
    nowAtom,
}: {
    lead: AgentVM;
    open: boolean;
    onToggle: () => void;
    nowAtom: Atom<number>;
}) {
    const live = useAtomValue(entriesAtomFor(lead.id));
    const entries = entriesToShow(live, lead.previousInfo);
    const now = useAtomValue(nowAtom);
    const toggle = (e: MouseEvent) => {
        e.stopPropagation();
        onToggle();
    };
    if (open) {
        return <LeadTranscript lead={lead} entries={entries} onHide={toggle} />;
    }
    // an idle lead's newest message is from when it went idle; a busy lead's has no time of its own
    const age = lead.state === "idle" && lead.idleSince != null ? formatAgeShort(now - lead.idleSince) : "";
    return (
        <button
            type="button"
            onClick={toggle}
            aria-expanded={false}
            title="Show the lead's transcript"
            className="flex w-full shrink-0 cursor-pointer items-center gap-2.5 border-0 border-t border-edge-mid bg-surface py-[9px] pl-[18px] pr-3 text-left hover:bg-surface-hover"
        >
            <SubLabel>Lead</SubLabel>
            <span className="min-w-0 flex-1 truncate text-[12px] text-ink-mid">
                {latestMessageText(entries) ?? lead.activity ?? ""}
            </span>
            {age ? <span className="shrink-0 text-[10.5px] tabular-nums text-muted">{age}</span> : null}
            <span className="shrink-0 px-2 text-[11px] font-semibold text-ink-mid">Show</span>
        </button>
    );
}

// its own component so the scroll region pins to the newest entry each time the pane opens
function LeadTranscript({
    lead,
    entries,
    onHide,
}: {
    lead: AgentVM;
    entries: AgentEntry[];
    onHide: (e: MouseEvent) => void;
}) {
    const { scrollRef, onScroll, atBottom, jumpToBottom } = useStickToBottom(entries);
    return (
        <div className="flex min-h-0 flex-1 flex-col border-t border-edge-mid bg-surface">
            <div className="flex shrink-0 items-center gap-2 pb-1 pl-[18px] pr-3 pt-[9px]">
                <SubLabel className="flex-1">Lead</SubLabel>
                <button
                    type="button"
                    onClick={onHide}
                    aria-expanded={true}
                    title="Hide the lead's transcript"
                    className="h-[22px] cursor-pointer rounded-[5px] border-0 bg-transparent px-2 text-[11px] font-semibold text-ink-mid hover:bg-surface-hover hover:text-secondary"
                >
                    Hide
                </button>
            </div>
            <div className="relative min-h-0 flex-1">
                <div
                    ref={scrollRef}
                    onScroll={onScroll}
                    className="h-full overflow-y-auto overflow-x-hidden px-5 pb-3.5"
                >
                    <AgentPathLinks agent={lead}>
                        <NarrationTimeline entries={entries} accentLatest active={lead.state !== "idle"} sections />
                    </AgentPathLinks>
                </div>
                <JumpToLatestPill show={!atBottom} onClick={jumpToBottom} />
            </div>
        </div>
    );
}
