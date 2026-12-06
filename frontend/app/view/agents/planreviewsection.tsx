// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The details rail's Plan to review: the chunks an agent proposed for its initiative, held out of every count until the
// person accepts them. On the rail each proposal is one line with Accept and Drop, and one row at a time is open (its
// whole title, note, level, Rename / Accept / Drop); Accept and continue, Accept (all) and Drop all under them. A decided row stays, with Undo, until the rail re-reads (planreviewstore.ts). Chat draws the same section
// as a card at the end of the conversation (`place="chat"`, chatplanreview.tsx), so a plan is seen where the person reads
// the reply that proposed it; both read and write the one store, so a decision in one shows in the other.

import { pushToast } from "@/app/cockpit/notificationstore";
import { springFoldHeight, springReveal } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { priorityBadge } from "@/app/view/jarvis/chunkorder";
import {
    acceptProposed,
    dropProposed,
    renameChunk,
    restoreProposed,
    setChunkPriority,
    unacceptProposed,
} from "@/app/view/jarvis/effortstore";
import { continueMessage } from "@/app/view/jarvis/proposedmodel";
import { chunkRef } from "@/app/view/jarvis/trackeredit";
import { cn } from "@/util/util";
import { Check, ChevronDown, ListChecks, Pencil, X } from "lucide-react";
import { AnimatePresence, motion, type TargetAndTransition, type Variants } from "motion/react";
import { useState } from "react";
import { sendToAgent } from "./agentsubmit";
import type { AgentVM } from "./agentsviewmodel";
import { canDrive } from "./consumers";
import {
    decisionsFor,
    openPlanRow,
    planEditChunks,
    planFoot,
    priorityMenuItems,
    restoreAt,
    type PlanRow,
} from "./planreviewmodel";
import { holdDecisions, releaseDecision, usePlanReview, type PlanReviewView } from "./planreviewstore";

const ICON_BTN =
    "inline-flex h-[24px] w-[24px] flex-none cursor-pointer items-center justify-center rounded-[6px] border border-transparent text-ink-mid hover:bg-surface-hover hover:text-primary disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent";
const FOOT_BTN =
    "inline-flex h-[26px] cursor-pointer items-center gap-[6px] whitespace-nowrap rounded-[7px] border px-[10px] text-[11.5px] font-semibold hover:border-edge-strong disabled:cursor-default disabled:opacity-50";
const FOOT_BTN_QUIET = "border-edge-mid bg-surface-raised text-secondary hover:bg-surface-hover";
const FOOT_BTN_MAIN = "border-edge-strong bg-surface-selected text-primary hover:bg-surface-hover";

// a rail row swapping between its line, open and decided forms: the form folding away takes no clicks while it goes
const ROW_SWAP: Variants = {
    ...springReveal,
    exit: { ...(springReveal.exit as TargetAndTransition), pointerEvents: "none" },
};

// a word-only button: an open row's Rename / Accept / Drop and the footer's Drop all
const TEXT_BTN =
    "flex-none cursor-pointer rounded-[5px] px-[5px] py-[2px] text-[11px] text-ink-mid hover:bg-surface-hover hover:text-primary disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent";

// `place`: the rail's tinted section (row buttons fold until hover, to keep the rail's width) or Chat's card (the buttons
// always show: the column is wide, and a card whose buttons hide reads as a notice). `exited`: Chat's agent has exited,
// so the card waits on no one (no amber dot); its writes still work, since they need no agent. `view`: what to draw in
// place of the store's live view. Chat passes the view it last showed, so a card folding away keeps its rows: the element
// AnimatePresence holds for the exit keeps that prop, while the live view has already emptied.
export function PlanReviewSection({
    agent,
    place = "rail",
    exited = false,
    view,
}: {
    agent: AgentVM;
    place?: "rail" | "chat";
    exited?: boolean;
    view?: PlanReviewView;
}) {
    const live = usePlanReview(agent.effortId);
    const { oref, effort, rows, decisions, proposed } = view ?? live;
    const chat = place === "chat";
    const footMotion = usePartMotion(springFoldHeight);
    const rowMotion = usePartMotion(ROW_SWAP);
    // the rail's opened row as the person left it: undefined until they open or fold one (openPlanRow)
    const [pick, setPick] = useState<string | null | undefined>(undefined);
    const [renaming, setRenaming] = useState<{ label: string; draft: string } | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    if (effort == null) {
        return null;
    }
    const chunks = effort.chunks ?? [];
    const plan = planEditChunks(chunks);
    // an all-digit label would be read as a position, so each call names a chunk the way chunkRef says
    const refOf = (label: string) => chunkRef(plan, label);
    const waiting = rows.filter((r) => r.state === "proposed").map((r) => r.label);
    // the continue types into its terminal: not while it sleeps (a dead PTY); Accept all still works
    const canContinue = canDrive(agent) && waiting.length > 0;

    // true when it went through; a failure leaves the rows as they were and says why under the buttons
    const run = async (send: () => Promise<void>, undoHold?: () => void): Promise<boolean> => {
        setError(null);
        setBusy(true);
        try {
            await send();
            return true;
        } catch (e) {
            undoHold?.();
            setError(e instanceof Error ? e.message : String(e));
            return false;
        } finally {
            setBusy(false);
        }
    };
    // the decision is held before it is sent: the last chunk decided empties the proposed list, which would drop
    // this section, and its Undo, for the moment between the reply and the hold
    const decide = (labels: string[], kind: "accepted" | "dropped", send: () => Promise<void>) => {
        const held = decisionsFor(chunks, labels, kind);
        holdDecisions(oref, held);
        return run(send, () => held.forEach((d) => releaseDecision(oref, d.label)));
    };
    const accept = (labels: string[]) =>
        decide(labels, "accepted", () =>
            acceptProposed(
                oref,
                labels.map((l) => refOf(l))
            )
        );
    const drop = (labels: string[]) => decide(labels, "dropped", () => dropProposed(oref, plan, labels));
    // the accept has landed by the time the message is typed, so a write that fails says so in a toast: the last
    // chunk accepted can drop this section, and its error line with it
    const acceptAndContinue = async () => {
        const first = waiting[0];
        if (!(await accept(waiting)) || !agent.blockId) {
            return;
        }
        try {
            await sendToAgent(agent.blockId, continueMessage(first));
        } catch (e) {
            pushToast({
                title: `Plan accepted, but ${agent.name} was not told to start`,
                message: e instanceof Error ? e.message : String(e),
                level: "error",
            });
        }
    };
    const undo = (label: string) => {
        const d = decisions.find((x) => x.label === label);
        if (d == null) {
            return;
        }
        void run(async () => {
            if (d.kind === "accepted") {
                await unacceptProposed(oref, refOf(label));
            } else {
                await restoreProposed(
                    oref,
                    label,
                    d.stage,
                    restoreAt(
                        d.before,
                        chunks.map((c) => c.label)
                    )
                );
            }
            releaseDecision(oref, label);
        });
    };
    // a proposal's level, set before it is accepted: the same scale and words as the initiative's own Priority menu
    const openPriority = (e: React.MouseEvent, r: PlanRow) => {
        const pick = (next: string) => {
            if (next !== (r.priority ?? "")) {
                void run(() => setChunkPriority(oref, refOf(r.label), next));
            }
        };
        ContextMenuModel.getInstance().showContextMenu(
            [
                { type: "header", label: "Priority" },
                ...priorityMenuItems(r.priority, pick).map((item) => ({
                    label: item.label,
                    type: "radio" as const,
                    checked: item.checked,
                    click: item.pick,
                    attrs: { "data-plan-row-priority-pick": item.value === "" ? "none" : item.value } as Record<
                        `data-${string}`,
                        string
                    >,
                })),
            ],
            e
        );
    };
    const saveRename = () => {
        if (renaming == null) {
            return;
        }
        const next = renaming.draft.trim();
        if (next === "" || next === renaming.label) {
            setRenaming(null);
            return;
        }
        void run(async () => {
            await renameChunk(oref, plan, renaming.label, next);
            setRenaming(null);
        });
    };

    const count = proposed > 0 ? `${proposed} proposed` : "all decided";
    const foot = planFoot(waiting.length);
    // a bulk drop is a quiet word at the right of the Continue hint, away from the accept the eye lands on; with no
    // Continue (and so no hint) it ends the button row
    const dropAll =
        foot.drop != null ? (
            <button
                type="button"
                disabled={busy}
                onClick={() => void drop(waiting)}
                className={cn(TEXT_BTN, "ml-auto")}
            >
                {foot.drop}
            </button>
        ) : null;
    const openLabel = chat ? null : openPlanRow(rows, pick);

    const renameInput = (r: PlanRow) => (
        <input
            autoFocus
            value={renaming?.draft ?? r.label}
            aria-label={`Rename ${r.label}`}
            onChange={(e) => setRenaming({ label: r.label, draft: e.target.value })}
            onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    saveRename();
                } else if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    setRenaming(null);
                }
            }}
            onBlur={() => setRenaming(null)}
            className="min-w-0 flex-1 rounded-[5px] border border-edge-strong bg-surface-code px-[6px] py-[2px] text-[12px] font-medium text-primary outline-none focus:border-accent"
        />
    );
    const iconButton = (name: "Accept" | "Rename" | "Drop", onClick: () => void) => (
        <button
            type="button"
            aria-label={name}
            title={name}
            disabled={busy}
            onClick={onClick}
            className={cn(ICON_BTN, name === "Accept" && "text-success hover:text-success")}
        >
            {name === "Accept" ? (
                <Check size={12} strokeWidth={2.4} aria-hidden />
            ) : name === "Rename" ? (
                <Pencil size={12} aria-hidden />
            ) : (
                <X size={12} strokeWidth={2.2} aria-hidden />
            )}
        </button>
    );
    const undoButton = (label: string) => (
        <button
            type="button"
            disabled={busy}
            onClick={() => undo(label)}
            className="flex-none cursor-pointer text-[10.5px] text-accent-soft hover:underline disabled:cursor-default disabled:opacity-50"
        >
            Undo
        </button>
    );
    const priority = (r: PlanRow) => <PriorityChip row={r} busy={busy} onPriority={(e) => openPriority(e, r)} />;

    // Chat's row: the column is wide, so the whole title and its buttons always show
    const chatRow = (r: PlanRow) => (
        <div
            key={r.label}
            data-plan-row={r.state}
            className="flex min-h-[40px] items-center gap-[9px] border-t border-edge-faint py-[5px]"
        >
            <RowMark state={r.state} />
            <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
                {renaming?.label === r.label ? (
                    renameInput(r)
                ) : (
                    // the whole title, over as many lines as it takes: a chunk is decided on what it says
                    <span
                        data-plan-row-label
                        className={cn(
                            "break-words text-[12.5px] font-medium leading-[1.45]",
                            r.state === "dropped" ? "text-ink-faint line-through" : "text-primary"
                        )}
                    >
                        {r.label}
                    </span>
                )}
                <PlanRowMeta
                    row={r}
                    busy={busy}
                    onPriority={r.state === "proposed" ? (e) => openPriority(e, r) : undefined}
                />
            </div>
            {r.state === "proposed" ? (
                <span hidden={renaming?.label === r.label} className="flex flex-none items-center">
                    {iconButton("Accept", () => void accept([r.label]))}
                    {iconButton("Rename", () => setRenaming({ label: r.label, draft: r.label }))}
                    {iconButton("Drop", () => void drop([r.label]))}
                </span>
            ) : (
                undoButton(r.label)
            )}
        </div>
    );

    // The rail's row: one line each, so a plan of eight fits the rail's width; the open one shows its whole title, its
    // note, its level and Rename / Accept / Drop. Line, open and decided swap on the spring, one folding as the other opens.
    const railRow = (r: PlanRow) => {
        const isOpen = r.label === openLabel;
        const kind = r.state !== "proposed" ? "done" : isOpen ? "open" : "line";
        return (
            <div
                key={r.label}
                data-plan-row={r.state}
                data-plan-row-open={isOpen ? "true" : undefined}
                className="border-t border-asking/15"
            >
                <AnimatePresence initial={false}>
                    <motion.div key={kind} {...rowMotion} className="overflow-hidden">
                        {kind === "open" ? (
                            <div className="flex flex-col gap-[8px] py-[8px]">
                                <div className="flex items-start gap-[9px]">
                                    <RowMark state={r.state} className="mt-[4px]" />
                                    {renaming?.label === r.label ? (
                                        renameInput(r)
                                    ) : (
                                        <button
                                            type="button"
                                            aria-expanded
                                            onClick={() => setPick(null)}
                                            className="min-w-0 flex-1 cursor-pointer break-words text-left text-[12px] leading-[1.45] text-primary rounded-[4px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                                        >
                                            <span data-plan-row-label>{r.label}</span>
                                        </button>
                                    )}
                                </div>
                                <div className="flex flex-col gap-[6px] pl-[20px]">
                                    {r.meta ? (
                                        <div className="break-words text-[11px] leading-[1.45] text-ink-mid">
                                            {r.meta}
                                        </div>
                                    ) : null}
                                    <div className="flex items-center gap-[2px]">
                                        {priority(r)}
                                        <span className="flex-1" />
                                        <button
                                            type="button"
                                            aria-label="Rename"
                                            disabled={busy}
                                            onClick={() => setRenaming({ label: r.label, draft: r.label })}
                                            className={TEXT_BTN}
                                        >
                                            Rename
                                        </button>
                                        <button
                                            type="button"
                                            aria-label="Accept"
                                            disabled={busy}
                                            onClick={() => void accept([r.label])}
                                            className={cn(TEXT_BTN, "font-semibold text-success hover:text-success")}
                                        >
                                            Accept
                                        </button>
                                        <button
                                            type="button"
                                            aria-label="Drop"
                                            disabled={busy}
                                            onClick={() => void drop([r.label])}
                                            className={TEXT_BTN}
                                        >
                                            Drop
                                        </button>
                                    </div>
                                </div>
                            </div>
                        ) : kind === "line" ? (
                            <div className="flex min-h-[32px] items-center gap-[9px]">
                                <RowMark state={r.state} />
                                <button
                                    type="button"
                                    aria-expanded={false}
                                    onClick={() => setPick(r.label)}
                                    className="min-w-0 flex-1 cursor-pointer truncate text-left text-[12px] text-secondary hover:text-primary rounded-[4px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                                >
                                    <span data-plan-row-label>{r.label}</span>
                                </button>
                                <span className="flex flex-none items-center">
                                    {iconButton("Accept", () => void accept([r.label]))}
                                    {iconButton("Drop", () => void drop([r.label]))}
                                </span>
                            </div>
                        ) : (
                            <div className="flex min-h-[32px] items-center gap-[9px]">
                                <RowMark state={r.state} />
                                <span
                                    data-plan-row-label
                                    className={cn(
                                        "min-w-0 flex-1 truncate text-[12px]",
                                        r.state === "dropped" ? "text-ink-faint line-through" : "text-muted"
                                    )}
                                >
                                    {r.label}
                                </span>
                                <span className="flex-none text-[10.5px] text-ink-faint">{r.meta}</span>
                                {undoButton(r.label)}
                            </div>
                        )}
                    </motion.div>
                </AnimatePresence>
            </div>
        );
    };

    return (
        <section
            data-rail-section={chat ? undefined : "plan"}
            data-chat-plan={chat ? (proposed > 0 ? "waiting" : "decided") : undefined}
            aria-label="Plan to review"
            className={chat ? undefined : "pb-[14px]"}
        >
            <div
                className={
                    chat
                        ? "flex flex-col gap-[10px] rounded-[12px] border border-edge-strong bg-surface-raised px-[16px] py-[14px]"
                        : "flex flex-col gap-[8px] rounded-[8px] border border-asking/30 bg-askingbg px-[12px] pb-[12px] pt-[10px]"
                }
                // a press keeps the keyboard where it was, as the Initiative tab's own rows do: focus coming into the tab
                // opens its cursor row (railinitiativepane.tsx), which pushes this section down under the pointer between
                // the press and the release, and the click lands on whatever is there then. The rename input still focuses.
                onMouseDown={
                    chat
                        ? undefined
                        : (e) => {
                              if (!(e.target instanceof HTMLInputElement)) {
                                  e.preventDefault();
                              }
                          }
                }
            >
                {chat ? (
                    // the header of Chat's other cards (chatinitiativecard.tsx): a glyph, what the card is, and the amber
                    // "Waiting on you" while a chunk is undecided
                    <div className="flex items-center gap-[8px] text-[12px] text-muted">
                        <ListChecks size={14} strokeWidth={2} className="flex-none" aria-hidden />
                        <span className="min-w-0 truncate">
                            Plan to review · <span className="tabular-nums">{count}</span>
                        </span>
                        {proposed > 0 && !exited ? (
                            <span className="ml-[6px] flex flex-none items-center gap-[6px] text-warning">
                                <span
                                    data-chat-plan-waiting
                                    aria-hidden="true"
                                    className="h-[6px] w-[6px] flex-none rounded-full bg-asking pulse-dot"
                                />
                                Waiting on you
                            </span>
                        ) : exited ? (
                            <span className="ml-[6px] flex-none text-muted">Agent exited</span>
                        ) : null}
                    </div>
                ) : null}
                {/* the rail's section header already says what this is and counts it, and the rail is this agent's: only
                    what accepting changes. Chat names the initiative, which nothing else in the conversation does */}
                <div className={cn("leading-[1.45] text-muted", chat ? "text-[12px]" : "text-[11px]")}>
                    {chat ? (
                        <>
                            <span className="text-secondary">{effort.title}</span> · not counted until you accept.
                        </>
                    ) : (
                        "Not counted until you accept."
                    )}
                </div>
                <div className="flex flex-col">{rows.map((r) => (chat ? chatRow(r) : railRow(r)))}</div>
                {/* the footer folds away on the spring once nothing waits, so the card does not jump shorter. The column's
                    gap is taken back by the wrapper's margin and given to its inner padding, so a closed footer holds
                    none of it */}
                <AnimatePresence initial={false}>
                    {waiting.length > 0 ? (
                        <motion.div key="foot" {...footMotion} className={chat ? "-mt-[10px]" : "-mt-[8px]"}>
                            <div className={cn("flex flex-col", chat ? "gap-[10px] pt-[10px]" : "gap-[8px] pt-[8px]")}>
                                <div className="mt-[2px] flex flex-wrap items-center gap-[6px]">
                                    {canContinue ? (
                                        <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() => void acceptAndContinue()}
                                            title={`Sends “${continueMessage(waiting[0]).trim()}” to ${agent.name}`}
                                            className={cn(FOOT_BTN, FOOT_BTN_MAIN)}
                                        >
                                            {foot.cont}
                                        </button>
                                    ) : null}
                                    <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() => void accept(waiting)}
                                        className={cn(FOOT_BTN, FOOT_BTN_QUIET)}
                                    >
                                        {foot.accept}
                                    </button>
                                    {canContinue ? null : dropAll}
                                </div>
                                {canContinue ? (
                                    <div className="flex items-center gap-[6px]">
                                        <div className="min-w-0 flex-1 text-[10.5px] text-ink-mid">{foot.hint}</div>
                                        {dropAll}
                                    </div>
                                ) : null}
                            </div>
                        </motion.div>
                    ) : null}
                </AnimatePresence>
                {error != null ? (
                    <div role="alert" className="break-words text-[11px] text-error">
                        {error}
                    </div>
                ) : null}
            </div>
        </section>
    );
}

// A row's mark: amber dot while it waits, a green tick once accepted, a faint cross once dropped. Solid, so a proposal
// does not read as something loading (a dashed ring did)
function RowMark({ state, className }: { state: PlanRow["state"]; className?: string }) {
    return (
        <span aria-hidden className={cn("flex h-[11px] w-[11px] flex-none items-center justify-center", className)}>
            {state === "proposed" ? (
                <span className="h-[6px] w-[6px] rounded-full bg-asking" />
            ) : state === "accepted" ? (
                <Check size={11} strokeWidth={2.4} className="text-success" />
            ) : (
                <X size={11} strokeWidth={2.2} className="text-ink-faint" />
            )}
        </span>
    );
}

// A proposal's level as a chip with a caret, so it reads as the menu it opens; dashed and dim with none set
function PriorityChip({
    row,
    busy,
    onPriority,
}: {
    row: PlanRow;
    busy: boolean;
    onPriority: (e: React.MouseEvent) => void;
}) {
    const badge = priorityBadge(row.priority);
    return (
        <button
            type="button"
            data-plan-row-priority={badge?.text ?? "none"}
            aria-haspopup="menu"
            title={badge != null ? `Priority: ${badge.text}. Change it` : "Give it a priority before you accept it"}
            disabled={busy}
            onClick={(e) => {
                e.stopPropagation();
                onPriority(menuAnchor(e));
            }}
            className={cn(
                "inline-flex h-[18px] flex-none cursor-pointer items-center gap-[3px] rounded-[4px] border px-[5px] text-[10.5px] hover:border-edge-strong disabled:cursor-default disabled:opacity-50",
                badge != null
                    ? cn("border-edge-mid", badge.className)
                    : "border-dashed border-edge-mid text-ink-faint hover:text-ink-mid"
            )}
        >
            {badge?.text ?? "Set priority"}
            <ChevronDown size={9} strokeWidth={2.4} aria-hidden />
        </button>
    );
}

// Where the Priority menu opens: at the pointer, or under the button for a press from the keyboard, whose click
// carries no pointer (clientX and clientY are 0, which would open the menu in the window's corner)
function menuAnchor(e: React.MouseEvent<HTMLButtonElement>): React.MouseEvent {
    if (e.detail !== 0) {
        return e;
    }
    const r = e.currentTarget.getBoundingClientRect();
    return {
        clientX: r.left,
        clientY: r.bottom,
        preventDefault: () => e.preventDefault(),
        stopPropagation: () => e.stopPropagation(),
    } as unknown as React.MouseEvent;
}

// Chat's line under a row's title: its level, then its meta (the stage, its newest note). A proposed row's level is
// the Priority chip; a decided row shows its level as words only.
function PlanRowMeta({
    row,
    busy,
    onPriority,
}: {
    row: PlanRow;
    busy: boolean;
    onPriority?: (e: React.MouseEvent) => void;
}) {
    const badge = priorityBadge(row.priority);
    if (badge == null && onPriority == null && !row.meta) {
        return null;
    }
    const level =
        onPriority != null ? (
            <PriorityChip row={row} busy={busy} onPriority={onPriority} />
        ) : badge != null ? (
            <span data-plan-row-priority={badge.text} className={cn("flex-none text-[10.5px]", badge.className)}>
                {badge.text}
            </span>
        ) : null;
    return (
        <span className="flex min-w-0 items-center gap-[6px] text-[10.5px] text-ink-mid">
            {level}
            {level != null && row.meta ? (
                <span aria-hidden className="flex-none text-ink-faint">
                    ·
                </span>
            ) : null}
            {row.meta ? (
                <span title={row.meta} className="min-w-0 truncate">
                    {row.meta}
                </span>
            ) : null}
        </span>
    );
}
