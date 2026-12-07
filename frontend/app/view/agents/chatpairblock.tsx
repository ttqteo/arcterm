// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Chat's pair cards (docs/superpowers/specs/2026-11-25-chat-pair-blocks-design.md): a pair's ```arc-pair list and a
// judge's ```arc-judge marks, drawn as cards instead of code. The newest list of the conversation draws in full (Waits on
// you with the answer chips, Still open, Agreed folded), each earlier one as a folded row; a judge's marks draw as a card
// of its edits to the list (keep, change, drop, add), each with the claims it checked folded under it. Which list is the newest and what each card shows is the pure model's (pairblocks.ts); this
// file is the host Chat provides (the placed lists and the agent's pair) and the cards. Outside a host (a council's
// messages) a block stays code.

import { microFade, springReveal, turnTransition } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { cn } from "@/util/util";
import { Check, ChevronRight, CircleHelp, CircleX, ListChecks, Scale, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { showPair } from "./agentcenter";
import { CardShell } from "./chatbrainstormparts";
import { useChatPartKey } from "./chatsteplistview";
import { CodeBlock } from "./codeblock";
import {
    JUDGE_LANG,
    PAIR_LANG,
    allKept,
    claimCountParts,
    editStat,
    itemBadge,
    itemLabel,
    judgeEditRowsOf,
    judgeHasCard,
    newlyAgreed,
    olderCounts,
    pairBlockKey,
    pairCardOf,
    pairCounts,
    parseJudgeMarks,
    parsePairChange,
    sortClaims,
    splitKept,
    waitingCount,
    waitingLabel,
    type ClaimStatus,
    type EditKind,
    type ItemBadge,
    type JudgeClaim,
    type JudgeEditRow,
    type PairBlockItem,
    type PairChange,
    type PairKind,
    type PairRow,
    type PlacedPair,
} from "./pairblocks";
import { usePairOf, usePairView } from "./pairstore";
import { CHIP, useChipAnswer } from "./raildecidedpane";

interface PairHost {
    placed: ReadonlyMap<string, PlacedPair>;
    // the pair the conversation's agent is in, live; null when it is in none
    view: PairView | null;
}

const PairHostContext = createContext<PairHost | null>(null);

/** Chat's host for the pair cards: where each list draws (placePairLists) and the pair the agent (`tabId`) is in. */
export function ChatPairHost({
    placed,
    tabId,
    children,
}: {
    placed: ReadonlyMap<string, PlacedPair>;
    tabId: string | null;
    children: ReactNode;
}) {
    const pair = usePairOf(tabId);
    const view = usePairView(pair?.pair.id ?? null);
    const host = useMemo(() => ({ placed, view }), [placed, view]);
    return <PairHostContext.Provider value={host}>{children}</PairHostContext.Provider>;
}

/** A ```arc-pair block: the newest list in full, an earlier one folded, code outside a host or when nothing parses. A
 *  list writes only what changed, so each card shows the lists up to it folded (placePairLists). */
export function PairBlock({ raw }: { raw: string }) {
    const host = useContext(PairHostContext);
    const part = useChatPartKey();
    const change = useMemo(() => parsePairChange(raw), [raw]);
    if (host == null || change == null) {
        return <CodeBlock code={raw} lang={PAIR_LANG} />;
    }
    const placed = part != null ? host.placed.get(pairBlockKey(part, change)) : undefined;
    if (placed?.latest) {
        return <PairListCard items={placed.merged} change={change} previous={placed.previous} view={host.view} />;
    }
    return <OlderPairList items={placed?.merged ?? change.items} />;
}

/** A ```arc-judge block: its edits as a card, one ✓ row when it writes neither an edit nor a claim, code outside a host. */
export function JudgeBlock({ raw }: { raw: string }) {
    const host = useContext(PairHostContext);
    const marks = useMemo(() => parseJudgeMarks(raw), [raw]);
    if (host == null) {
        return <CodeBlock code={raw} lang={JUDGE_LANG} />;
    }
    if (!judgeHasCard(marks)) {
        return (
            <div
                data-chat-judge="none"
                className="my-3 flex items-center gap-[10px] rounded-[10px] border border-edge-mid bg-surface px-[14px] py-[9px] text-[12.5px] text-secondary"
            >
                <Check size={14} strokeWidth={2} className="flex-none text-success" aria-hidden />
                <span>Judge marks</span>
                <span className="text-primary">No new points</span>
            </div>
        );
    }
    const kept = allKept(marks);
    const rows = splitKept(judgeEditRowsOf(marks, host.view?.decided), kept);
    const stat = editStat(marks);
    return (
        <div className="my-3">
            <CardShell
                kind="judge"
                state="static"
                head="Judge's edits"
                icon={<Scale size={14} strokeWidth={1.8} className="flex-none" aria-hidden />}
                extra={{ "data-chat-judge": "marks" }}
                tag={
                    <span data-chat-judge-stat className="flex gap-[6px] tabular-nums">
                        {stat.length > 0 ? (
                            stat.map((p) => (
                                <span key={p.kind} className={STAT_TONE[p.kind]}>
                                    {p.text}
                                </span>
                            ))
                        ) : (
                            <span>No edits</span>
                        )}
                    </span>
                }
            >
                <div className="flex flex-col gap-[12px]">
                    {rows.shown.length + rows.kept.length > 0 ? (
                        <div
                            data-chat-judge-edits
                            className="overflow-hidden rounded-[8px] border border-edge-mid bg-surface-code"
                        >
                            {rows.shown.map((row, i) => (
                                <EditRow key={row.key} row={row} divided={i > 0} labelled={!kept} />
                            ))}
                            {rows.kept.length > 0 ? (
                                <KeptRows rows={rows.kept} divided={rows.shown.length > 0} />
                            ) : null}
                        </div>
                    ) : null}
                    {kept ? (
                        <div data-chat-judge-no-edits className="text-[12.5px] leading-[1.5] text-muted">
                            No edits: the judge keeps every item as it is.
                        </div>
                    ) : null}
                    {marks.claims.length > 0 ? (
                        <section
                            data-chat-judge-whole
                            aria-label="Under the whole reply"
                            className="flex flex-col gap-[8px]"
                        >
                            <div className="text-[11.5px] font-medium text-muted">Under the whole reply</div>
                            {sortClaims(marks.claims).map((c, i) => (
                                <ClaimRow key={i} claim={c} />
                            ))}
                        </section>
                    ) : null}
                </div>
            </CardShell>
        </div>
    );
}

const STAT_TONE: Record<"add" | "drop" | "change", string> = {
    add: "text-diff-added",
    drop: "text-diff-removed",
    change: "text-ink-mid",
};

// a drop's text is muted, never struck through: it stays readable
const EDIT_LOOK: Record<
    EditKind,
    { sign: string; action: string; actionClass: string; edgeClass: string; rowClass: string; textClass: string }
> = {
    add: {
        sign: "+",
        action: "Add",
        actionClass: "text-diff-added",
        edgeClass: "[box-shadow:var(--diff-added-edge)]",
        rowClass: "[background-color:var(--diff-added-tint)]",
        textClass: "text-ink-hi",
    },
    drop: {
        sign: "−",
        action: "Drop",
        actionClass: "text-diff-removed",
        edgeClass: "[box-shadow:var(--diff-removed-edge)]",
        rowClass: "[background-color:var(--diff-removed-tint)]",
        textClass: "text-ink-mid",
    },
    change: {
        sign: "~",
        action: "Change",
        actionClass: "text-warning",
        edgeClass: "[box-shadow:var(--diff-changed-edge)]",
        rowClass: "[background-color:var(--diff-changed-tint)]",
        textClass: "text-ink-hi",
    },
    keep: {
        sign: "",
        action: "Keep",
        actionClass: "text-muted",
        edgeClass: "",
        rowClass: "",
        textClass: "text-primary",
    },
};

const COUNT_TONE: Record<ClaimStatus, string> = { wrong: "text-error", unverified: "text-warning", held: "" };

const CLAIM_LOOK: Record<ClaimStatus, { label: string; className: string; icon: LucideIcon }> = {
    wrong: { label: "Wrong", className: "text-error", icon: CircleX },
    unverified: { label: "Unverified", className: "text-warning", icon: CircleHelp },
    held: { label: "Held", className: "text-success", icon: Check },
};

// a claim the judge checked: its status set in the first line so the words wrap under it, the evidence below; a claim with
// no words (the item itself is the claim) shows its evidence alone
function ClaimRow({ claim }: { claim: JudgeClaim }) {
    const look = CLAIM_LOOK[claim.status];
    const Icon = look.icon;
    return (
        <div data-chat-judge-claim={claim.status} className="flex min-w-0 flex-col gap-[2px]">
            <span className="text-[13px] leading-[1.5] text-primary [overflow-wrap:anywhere]">
                <span
                    className={cn(
                        "mr-[7px] inline-flex items-center gap-[4px] align-[-1px] text-[12px] font-semibold",
                        look.className
                    )}
                >
                    <Icon size={12} strokeWidth={2.5} aria-hidden />
                    {look.label}
                </span>
                {claim.claim !== "" ? claim.claim : <span className="text-muted">{claim.evidence}</span>}
            </span>
            {claim.claim !== "" && claim.evidence !== "" ? (
                <span className="text-[12.5px] leading-[1.5] text-muted [overflow-wrap:anywhere]">
                    {claim.evidence}
                </span>
            ) : null}
        </div>
    );
}

// one edit: its sign, the action and the item set in the text's first line (so the text wraps under them on a narrow
// card), then the words a change replaces, why, and the claims folded under a toggle (open at first when one is not held)
function EditRow({ row, divided, labelled }: { row: JudgeEditRow; divided: boolean; labelled: boolean }) {
    const [open, setOpen] = useState(row.openAtFirst);
    const reveal = usePartMotion(springReveal);
    const look = EDIT_LOOK[row.kind];
    const hasClaims = row.claims.length > 0;
    return (
        <div
            data-chat-judge-edit={row.kind}
            data-chat-judge-open={hasClaims && open ? "" : undefined}
            className={cn(divided && "border-t border-edge-faint", look.edgeClass)}
        >
            <div className={cn("flex items-start py-[6px] pl-[3px] pr-[12px]", look.rowClass)}>
                <span
                    aria-hidden
                    className="w-[22px] flex-none pr-[8px] text-right font-mono text-[12.5px] leading-[1.55] text-ink-faint"
                >
                    {look.sign}
                </span>
                <span
                    data-chat-judge-edit-text
                    className={cn(
                        "min-w-0 flex-1 text-[13.5px] leading-[1.55] [overflow-wrap:anywhere]",
                        look.textClass
                    )}
                >
                    {labelled ? (
                        <span
                            data-chat-judge-edit-action
                            className={cn("mr-[7px] text-[12px] font-semibold", look.actionClass)}
                        >
                            {look.action}
                        </span>
                    ) : null}
                    {row.label !== "" ? <span className="mr-[6px] text-[12px] text-muted">{row.label}</span> : null}
                    {row.text}
                </span>
            </div>
            {row.was !== "" || row.note !== "" || hasClaims ? (
                <div className="mt-[6px] flex min-w-0 flex-col gap-[3px] pb-[9px] pl-[25px] pr-[12px]">
                    {row.was !== "" ? (
                        <span
                            data-chat-judge-edit-was
                            className="text-[12px] leading-[1.45] text-muted [overflow-wrap:anywhere]"
                        >
                            The list says: {row.was}
                        </span>
                    ) : null}
                    {row.note !== "" ? (
                        <span className="text-[12.5px] leading-[1.5] text-ink-mid [overflow-wrap:anywhere]">
                            {row.note}
                        </span>
                    ) : null}
                    {hasClaims ? (
                        <>
                            <button
                                type="button"
                                aria-expanded={open}
                                data-chat-judge-claims-toggle
                                onClick={() => setOpen((o) => !o)}
                                className="mt-[3px] flex cursor-pointer items-center gap-[5px] self-start rounded-[4px] border-0 bg-transparent p-0 text-[12px] text-muted outline-none hover:text-secondary focus-visible:ring-2 focus-visible:ring-accent"
                            >
                                <Chevron open={open} size={11} />
                                <span className="tabular-nums">
                                    {claimCountParts(row.claims).map((p, i) => (
                                        <span key={p.status} className={COUNT_TONE[p.status]}>
                                            {i > 0 ? " · " : ""}
                                            {p.text}
                                        </span>
                                    ))}
                                </span>
                            </button>
                            <AnimatePresence initial={false}>
                                {open ? (
                                    <motion.div key="claims" {...reveal} className="overflow-hidden">
                                        <div className="flex flex-col gap-[8px] pb-[2px] pt-[6px]">
                                            {row.claims.map((c, i) => (
                                                <ClaimRow key={i} claim={c} />
                                            ))}
                                        </div>
                                    </motion.div>
                                ) : null}
                            </AnimatePresence>
                        </>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}

// the keeps folded under the edits: one row naming them, a press opens them as keep rows
function KeptRows({ rows, divided }: { rows: JudgeEditRow[]; divided: boolean }) {
    const [open, setOpen] = useState(false);
    const reveal = usePartMotion(springReveal);
    return (
        <div data-chat-judge-kept={open ? "open" : "folded"} className={cn(divided && "border-t border-edge-faint")}>
            <button
                type="button"
                aria-expanded={open}
                data-chat-judge-kept-toggle
                onClick={() => setOpen((o) => !o)}
                className="flex w-full cursor-pointer items-center gap-[6px] border-0 bg-transparent py-[8px] pl-[25px] pr-[12px] text-left text-[12px] text-muted outline-none hover:text-secondary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
            >
                <Chevron open={open} size={11} />
                <span className="min-w-0 [overflow-wrap:anywhere]">Kept · {rows.map((r) => r.label).join(", ")}</span>
            </button>
            <AnimatePresence initial={false}>
                {open ? (
                    <motion.div key="kept" {...reveal} className="overflow-hidden">
                        {rows.map((row) => (
                            <EditRow key={row.key} row={row} divided labelled />
                        ))}
                    </motion.div>
                ) : null}
            </AnimatePresence>
        </div>
    );
}

// ---- the newest list ----

const LIST_ICON = <ListChecks size={14} strokeWidth={1.8} className="flex-none" aria-hidden />;

function Chevron({ open, size }: { open: boolean; size: number }) {
    return (
        <ChevronRight
            size={size}
            strokeWidth={2}
            aria-hidden
            style={turnTransition}
            className={cn("flex-none transition-transform", open && "rotate-90")}
        />
    );
}

const BADGE_TONE: Record<ItemBadge["tone"], string> = {
    ask: "bg-askingbg text-asking",
    open: "bg-surface-selected text-secondary",
    agreed: "bg-surface-selected text-success",
    judge: "bg-surface-selected text-primary",
};

// an item's badge (`Ask 27`, `Open 3`, `Agreed 4`), set in the text's first line so the text wraps under it
function ItemBadgeTag({ label, section }: { label: string; section: PairKind }) {
    const badge = itemBadge(label, section);
    return (
        <span
            data-chat-pair-badge={badge.tone}
            className={cn(
                "mr-[7px] inline-block whitespace-nowrap rounded-[5px] px-[6px] align-[1px] text-[11px] font-medium leading-[18px] tabular-nums",
                BADGE_TONE[badge.tone]
            )}
        >
            {badge.text}
        </span>
    );
}

// a row's badge and its text, with the note under the text
function NumberedRow({ row, section, textClass }: { row: PairRow; section: PairKind; textClass: string }) {
    return (
        <div data-chat-pair-item={row.label || "new"} className="flex min-w-0 flex-col gap-[2px]">
            <span className={cn("text-[13.5px] leading-[1.45] [overflow-wrap:anywhere]", textClass)}>
                <ItemBadgeTag label={row.label} section={section} />
                {row.text}
            </span>
            {row.note !== "" ? (
                <span className="text-[12px] leading-[1.4] text-muted [overflow-wrap:anywhere]">{row.note}</span>
            ) : null}
        </div>
    );
}

function Section({ id, label, children }: { id: "asks" | "open"; label: string; children: ReactNode }) {
    return (
        <section data-chat-pair-section={id} aria-label={label} className="flex flex-col gap-[8px]">
            <div className="text-[11.5px] font-medium text-muted">{label}</div>
            {children}
        </section>
    );
}

function PairListCard({
    items,
    change,
    previous,
    view,
}: {
    items: PairBlockItem[];
    change: PairChange;
    previous: PairBlockItem[] | null;
    view: PairView | null;
}) {
    const card = useMemo(() => pairCardOf(items, change, view), [items, change, view]);
    const { sending, answer } = useChipAnswer(card.current ? (view?.id ?? null) : null);
    const waiting = waitingCount(card);
    const shownAgreed = new Set(card.agreed.map((r) => r.label));
    const newly = newlyAgreed(previous, items).filter((l) => shownAgreed.has(l));
    return (
        <div className="my-3">
            <CardShell
                kind="pair"
                state="static"
                head="Pair list"
                icon={LIST_ICON}
                extra={{ "data-chat-pair": "latest", "data-chat-pair-current": card.current }}
                chip={
                    <span className="flex-none tabular-nums">{pairCounts(card.agreed.length, card.open.length)}</span>
                }
                tag={
                    waiting > 0 ? (
                        <span data-chat-pair-waiting className="flex items-center gap-[6px] text-asking">
                            <span aria-hidden className="h-[6px] w-[6px] flex-none rounded-full bg-asking" />
                            {waitingLabel(waiting)}
                        </span>
                    ) : (
                        <span>Nothing waits on you</span>
                    )
                }
            >
                <div className="flex flex-col gap-[16px]">
                    {card.asks.length > 0 ? (
                        <Section id="asks" label="Waits on you">
                            {card.asks.map((row) => (
                                <AskBox
                                    key={row.key}
                                    row={row}
                                    pairId={card.current ? (view?.id ?? null) : null}
                                    sending={sending === row.num}
                                    onChip={(chip) => row.item != null && answer(row.item, chip)}
                                />
                            ))}
                        </Section>
                    ) : null}
                    {card.open.length > 0 ? (
                        <Section id="open" label="Still open">
                            {card.open.map((row) => (
                                <div key={row.key} className="px-[12px]">
                                    <NumberedRow row={row} section="open" textClass="text-secondary" />
                                </div>
                            ))}
                        </Section>
                    ) : null}
                    {card.agreed.length > 0 ? <AgreedFold rows={card.agreed} newly={newly} /> : null}
                </div>
            </CardShell>
        </div>
    );
}

// an A item in its box: the chips that answer it while the card is the pair's current list (or the answer once given), the
// item alone on a read-only card
function AskBox({
    row,
    pairId,
    sending,
    onChip,
}: {
    row: PairRow;
    pairId: string | null;
    sending: boolean;
    onChip: (chip: string) => void;
}) {
    const fade = usePartMotion(microFade);
    const answered = row.answer !== "";
    return (
        <div
            data-chat-pair-item={row.label}
            data-chat-pair-answered={answered ? "" : undefined}
            className="flex flex-col gap-[8px] rounded-[10px] border border-edge-mid bg-surface px-[12px] py-[10px]"
        >
            <NumberedRow row={row} section="asks" textClass="text-ink-hi" />
            {pairId != null ? (
                // the chips row and the answer share one cell and crossfade, as tall as each other, so the box never resizes
                <div className="grid">
                    <AnimatePresence initial={false}>
                        {answered ? (
                            <motion.div
                                key="answer"
                                {...fade}
                                data-chat-pair-answer
                                className="flex min-h-[26px] items-center text-[12px] text-secondary [grid-area:1/1]"
                            >
                                <span className="[overflow-wrap:anywhere]">
                                    <span className="text-muted">You answered </span>
                                    {row.answer}
                                </span>
                            </motion.div>
                        ) : (
                            <motion.div key="chips" {...fade} className="flex flex-wrap gap-[6px] [grid-area:1/1]">
                                {row.chips.map((chip) => (
                                    <button
                                        key={chip}
                                        type="button"
                                        title={`Answer both sides: ${chip}`}
                                        data-chat-pair-chip={chip}
                                        disabled={sending}
                                        onClick={() => onChip(chip)}
                                        className={cn(CHIP, "border-edge-strong text-primary")}
                                    >
                                        {chip}
                                    </button>
                                ))}
                                <button
                                    type="button"
                                    data-chat-pair-other
                                    title="Open the pair conversation to type an answer"
                                    onClick={() => showPair(pairId)}
                                    className={cn(CHIP, "border-edge-mid text-secondary")}
                                >
                                    other…
                                </button>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </div>
            ) : null}
        </div>
    );
}

// Agreed, folded to one row by default; the open state is the card's own (a glance, not kept)
function AgreedFold({ rows, newly }: { rows: PairRow[]; newly: string[] }) {
    const [open, setOpen] = useState(false);
    const reveal = usePartMotion(springReveal);
    return (
        <section
            data-chat-pair-section="agreed"
            data-chat-pair-open={open ? "" : undefined}
            aria-label="Agreed"
            className="flex flex-col border-t border-edge-mid pt-[10px]"
        >
            <button
                type="button"
                aria-expanded={open}
                data-chat-pair-agreed-toggle
                onClick={() => setOpen((o) => !o)}
                className="flex cursor-pointer items-center gap-[6px] self-start rounded-[4px] border-0 bg-transparent px-0 py-[4px] text-[11.5px] font-medium text-muted outline-none hover:text-secondary focus-visible:ring-2 focus-visible:ring-accent"
            >
                <Chevron open={open} size={13} />
                <span>Agreed</span>
                <span className="tabular-nums">{rows.length}</span>
                {newly.length > 0 ? (
                    <span className="font-normal text-ink-faint">· {newly.join(", ")} agreed in this reply</span>
                ) : null}
            </button>
            <AnimatePresence initial={false}>
                {open ? (
                    <motion.div key="agreed" {...reveal} className="overflow-hidden">
                        <div className="flex flex-col gap-[10px] px-[12px] pb-[2px] pt-[8px]">
                            {rows.map((row) => (
                                <NumberedRow key={row.key} row={row} section="agreed" textClass="text-ink-hi" />
                            ))}
                        </div>
                    </motion.div>
                ) : null}
            </AnimatePresence>
        </section>
    );
}

// ---- an earlier list ----

// a list a newer one replaced: one row with its own counts, opening into its lines as written
function OlderPairList({ items }: { items: PairBlockItem[] }) {
    const [open, setOpen] = useState(false);
    const reveal = usePartMotion(springReveal);
    return (
        <div data-chat-pair="older" data-chat-pair-open={open ? "" : undefined} className="my-3 flex flex-col">
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen((o) => !o)}
                className="flex w-full cursor-pointer items-center gap-[10px] rounded-[10px] border border-edge-mid bg-surface px-[14px] py-[9px] text-left text-[12.5px] text-muted outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent"
            >
                {LIST_ICON}
                <span className="flex-none text-secondary">Pair list</span>
                <span className="min-w-0 truncate tabular-nums">{olderCounts(items)}</span>
                <span className="ml-auto flex-none text-ink-faint">a newer list replaced it</span>
                <Chevron open={open} size={14} />
            </button>
            <AnimatePresence initial={false}>
                {open ? (
                    <motion.div key="lines" {...reveal} className="overflow-hidden">
                        <div className="flex flex-col gap-[5px] px-[14px] pb-[2px] pt-[10px] text-[12.5px] leading-[1.45] text-muted">
                            {items.map((item, i) => (
                                <div key={i} className="[overflow-wrap:anywhere]">
                                    <ItemBadgeTag label={itemLabel(item.kind, item.num)} section={item.kind} />
                                    {item.text}
                                </div>
                            ))}
                        </div>
                    </motion.div>
                ) : null}
            </AnimatePresence>
        </div>
    );
}
