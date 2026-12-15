// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A pair's conversation, the centre column's `pair` mode (agentcenter.ts; board R1's centre, spec docs/superpowers/specs/
// 2026-11-25-agent-pair-judge-design.md): the working agent's messages lean left, a judge's right, the person's run across
// the width, in time order, every one in full. A message that answers another quotes its line at the top (a click scrolls
// there), Reply on hover answers that message, and a heavy command the hold refused is the dashed line in the message that
// held it, with Run now. A pause is a card (pairpausecard.tsx), whose chips, Resume and Judge again this holds the state of.
// One composer at the bottom talks to both, or to one with @worker / @judge, and takes the `@judge ` Judge again leaves.
// There are no rounds here: nothing counts them. The rows are pairmodel.ts's timelineRows; the words are pairpanemodel.ts's
// (the pause's, pairpause.ts's). It stands in the place of the focused agent's own view, under that agent's header, whose
// Pair button toggles it (agentsurface.tsx).
// The judges' and your messages pin to the top as they scroll away, as your prompts do in Chat (pinnedpromptbar.tsx), and
// the band's counter lists them to jump to: the worker's are left out, its own Chat lists the prompts it was sent.

import { springReveal } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { ArrowUp, Reply, X } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type KeyboardEvent,
    type RefObject,
} from "react";
import { pairSelAtom, showTerminal } from "./agentcenter";
import { shortTabId } from "./agentrowmodel";
import type { AgentsViewModel } from "./agents";
import { CouncilText } from "./councilchat";
import { useNow } from "./narrationtimeline";
import { composerTarget, liveName, timelineRows, withDraft, type PairRow } from "./pairmodel";
import { JUDGE_AGAIN_DRAFT } from "./pairopen";
import { judgeStatus, messageClock, pairControls, pairPromptItems, quoteLine } from "./pairpanemodel";
import { composerPlaceholder, newestPauseId, pauseActions } from "./pairpause";
import { PairPauseCard, type PauseLive } from "./pairpausecard";
import { markPairSeen, pairDraftAtom, pairScrollToAtom, resumePair, usePairView } from "./pairstore";
import { PROMPT_JUMP_EVENT } from "./pinnedprompt";
import { PinnedPromptBar, usePinnedPrompt } from "./pinnedpromptbar";
import { useChipAnswer } from "./raildecidedpane";

const ROOT = "flex min-h-0 min-w-0 flex-1 flex-col bg-background text-[14px] text-primary";
export const GHOST_BUTTON =
    "h-[26px] flex-none cursor-pointer rounded-[6px] border border-edge-mid bg-surface-raised px-[10px] text-[12.5px] text-secondary outline-none hover:border-edge-strong hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-50";
const PROSE = "text-[13.5px] leading-[1.55] text-ink-hi";

// the timeline keeps following new messages while the person is within this far of its end; scrolled up to read, it stays put
const STICK_PX = 80;
// how long the message a quote jumped to stays marked
const FLASH_MS = 1200;
const COMPOSER_MAX_PX = 168;

const errorText = (err: unknown): string => (err instanceof Error ? err.message : String(err));

// a held command is told apart by its message and its text: one message holds a command once
const heldKey = (msgId: string, command: string) => `${msgId}\n${command}`;

export function PairPane({ model }: { model: AgentsViewModel }) {
    const pairId = useAtomValue(pairSelAtom);
    const view = usePairView(pairId);
    if (view == null) {
        // nothing is read yet (or the pair is gone): the way back stays, so the centre is never a dead end
        return (
            <section data-pair-pane aria-label="Pair conversation" className={ROOT}>
                <header className="flex h-[44px] flex-none items-center gap-[10px] border-b border-border bg-surface px-4 text-[13px]">
                    <button type="button" data-pair-back onClick={showTerminal} className={GHOST_BUTTON}>
                        Back to chat
                    </button>
                </header>
                <div className="flex flex-1 items-center justify-center text-[13px] text-muted">
                    Loading the conversation…
                </div>
            </section>
        );
    }
    // keyed by the pair: another pair opens on a clean timeline and composer
    return <PairConversation key={view.id} model={model} view={view} />;
}

// readOnly is Library's read view (pairreadpane.tsx): the thread alone, with none of pairControls' controls, and it marks
// nothing seen, which stays the live view's
export function PairConversation({
    model,
    view,
    readOnly = false,
}: {
    model: AgentsViewModel;
    view: PairView;
    readOnly?: boolean;
}) {
    const roster = useAtomValue(model.agentsAtom);
    // a string, so a roster tick that leaves the name alone does not redraw the timeline
    const workerName = liveName(view.worker, roster);
    const rows = useMemo(() => timelineRows(view, workerName), [view, workerName]);
    const byId = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
    // the judges' and your messages, which carry data-user-prompt in the same order (PairMessage's `pinned`)
    const promptItems = useMemo(() => pairPromptItems(rows), [rows]);
    const pinnedIds = useMemo(() => new Set(promptItems.map((p) => p.id)), [promptItems]);
    const promptTexts = useMemo(() => promptItems.map((p) => p.text), [promptItems]);
    const promptTags = useMemo(() => promptItems.map((p) => p.tag), [promptItems]);
    const reduced = useReducedMotion();
    const scroller = useRef<HTMLDivElement>(null);
    const content = useRef<HTMLDivElement>(null);
    // at the end of the conversation the band hides: the newest message gets the room (Chat's stays up)
    const pinned = usePinnedPrompt(content, "away-not-end");
    const input = useRef<HTMLTextAreaElement>(null);
    const stick = useRef(true);
    const [flash, setFlash] = useState<string | null>(null);
    const [reply, setReply] = useState<PairRow | null>(null);
    // the held commands Run now is sending, or has let through: the let-through mark is kept until wavesrv's own (`runts`)
    // arrives with the next pair:update
    const [heldNow, setHeldNow] = useState<ReadonlyMap<string, "pending" | "through">>(new Map());
    const [unpairing, setUnpairing] = useState(false);
    const [resuming, setResuming] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const controls = pairControls({ readOnly, ended: view.state === "ended" });
    // the pause card's controls: only the newest pause card of a stopped pair has them, and never the Library's read view
    const { sending, answer } = useChipAnswer(readOnly ? null : view.id);
    const newestPause = newestPauseId(view);
    const actions = useMemo(() => pauseActions(view, { local: true }), [view]);
    // the messages there when the conversation opened are drawn in place; one that arrives after it grows in
    const [openedWith] = useState(() => new Set(rows.map((r) => r.id)));
    const errorPart = usePartMotion(springReveal);

    // the person has it in front of them: what it holds counts as seen, and so does each message that arrives while it shows
    useEffect(() => {
        if (!readOnly) {
            markPairSeen(view.id);
        }
    }, [view.id, rows.length, readOnly]);

    // follows the end of the timeline while the person is there: a message that grows in (or a block that draws late) moves
    // the end, so it is the content's size that is watched, not the message count
    useLayoutEffect(() => {
        const el = scroller.current;
        const inner = content.current;
        if (el == null || inner == null) {
            return;
        }
        const follow = () => {
            if (stick.current) {
                el.scrollTop = el.scrollHeight;
            }
        };
        follow();
        const ro = new ResizeObserver(follow);
        ro.observe(inner);
        // a jump from the band starts a smooth scroll at the end: let go first, or a message arriving would snap it back
        const letGo = () => {
            stick.current = false;
        };
        inner.addEventListener(PROMPT_JUMP_EVENT, letGo);
        return () => {
            ro.disconnect();
            inner.removeEventListener(PROMPT_JUMP_EVENT, letGo);
        };
    }, []);

    useEffect(() => {
        if (flash == null) {
            return;
        }
        const t = setTimeout(() => setFlash(null), FLASH_MS);
        return () => clearTimeout(t);
    }, [flash]);

    const jumpTo = useCallback(
        (id: string) => {
            const el = scroller.current?.querySelector<HTMLElement>(`[data-pair-msg="${CSS.escape(id)}"]`);
            if (el == null) {
                return;
            }
            el.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
            setFlash(id);
        },
        [reduced]
    );

    // an agreed item's link (the rail) names the message it was settled in: scroll there, once
    const scrollTo = useAtomValue(pairScrollToAtom);
    useEffect(() => {
        if (scrollTo == null) {
            return;
        }
        jumpTo(scrollTo);
        globalStore.set(pairScrollToAtom, null);
    }, [scrollTo, jumpTo]);

    const onScroll = () => {
        const el = scroller.current;
        if (el != null) {
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
        }
    };

    const startReply = (row: PairRow) => {
        setReply(row);
        input.current?.focus();
    };

    const setHeld = (key: string, state: "pending" | "through" | null) =>
        setHeldNow((prev) => {
            const next = new Map(prev);
            if (state == null) {
                next.delete(key);
            } else {
                next.set(key, state);
            }
            return next;
        });

    const runNow = async (row: PairRow, command: string) => {
        const key = heldKey(row.id, command);
        if (heldNow.has(key)) {
            return;
        }
        setHeld(key, "pending");
        try {
            await RpcApi.PairRunNowCommand(TabRpcClient, { pairid: view.id, msgid: row.id, command });
            setHeld(key, "through");
            setError(null);
        } catch (err) {
            console.error("pair: run now failed", err);
            setHeld(key, null);
            setError(`Run now failed: ${errorText(err)}`);
        }
    };

    // a Resume that worked leaves its button waiting until the flipped view draws it away, so a second press cannot reach the
    // server while the pair is still read as stopped (it would be refused); a pair that stops again is a new card
    useEffect(() => {
        setResuming(false);
    }, [view.state, newestPause]);

    const resume = async () => {
        if (resuming) {
            return;
        }
        setResuming(true);
        try {
            await resumePair(view.id);
            setError(null);
        } catch (err) {
            setError(`Resume failed: ${errorText(err)}`);
            setResuming(false);
        }
    };

    // Judge again leaves `@judge ` for the composer to take once (its text set, focused, caret at the end)
    const judgeAgain = () => globalStore.set(pairDraftAtom(view.id), JUDGE_AGAIN_DRAFT);

    const pauseLive: PauseLive | null =
        !readOnly && view.state === "stopped"
            ? { actions, sending, resuming, onChip: answer, onResume: () => void resume(), onJudgeAgain: judgeAgain }
            : null;

    const unpair = async () => {
        if (unpairing) {
            return;
        }
        setUnpairing(true);
        try {
            await RpcApi.PairUnpairCommand(TabRpcClient, { pairid: view.id });
            showTerminal();
        } catch (err) {
            console.error("pair: unpair failed", err);
            setError(`Unpair failed: ${errorText(err)}`);
            setUnpairing(false);
        }
    };

    return (
        <section data-pair-pane={view.id} aria-label="Pair conversation" className={ROOT}>
            {controls.bar ? (
                <PairBar
                    model={model}
                    view={view}
                    busy={unpairing}
                    showUnpair={controls.unpair}
                    onUnpair={() => void unpair()}
                />
            ) : null}
            <div
                ref={scroller}
                data-pair-timeline
                onScroll={onScroll}
                className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-[18px]"
            >
                {/* the column Chat reads in (chatconversation.tsx, max-w-read), so switching from Chat to Pair keeps the
                    text where the eye was instead of spreading it over a wide centre */}
                <div ref={content} data-pair-column className="mx-auto flex w-full max-w-read flex-col gap-3">
                    {/* a zero-height sticky row in a gap-3 column: -mb-3 cancels the gap it would add */}
                    <PinnedPromptBar
                        rootRef={content}
                        index={pinned}
                        text={promptTexts[pinned]}
                        prompts={promptTexts}
                        tags={promptTags}
                        menuTitle="Judge & you"
                        itemWord="message"
                        bg="bg-background"
                        className="-mb-3"
                    />
                    {rows.length === 0 ? (
                        <div data-pair-empty className="py-6 text-center text-[13px] text-muted">
                            No messages yet.
                        </div>
                    ) : null}
                    {rows.map((row) =>
                        row.pause != null ? (
                            <PairPauseCard
                                key={row.id}
                                row={row}
                                view={view}
                                enters={!openedWith.has(row.id)}
                                live={row.id === newestPause ? pauseLive : null}
                            />
                        ) : (
                            <PairMessage
                                key={row.id}
                                row={row}
                                quotedWho={row.quoteId != null ? (byId.get(row.quoteId)?.who ?? "") : ""}
                                enters={!openedWith.has(row.id)}
                                flashing={flash === row.id}
                                pinned={pinnedIds.has(row.id)}
                                heldNow={heldNow}
                                canReply={controls.reply}
                                canRunNow={controls.runNow}
                                onQuote={jumpTo}
                                onReply={startReply}
                                onRunNow={(command) => void runNow(row, command)}
                            />
                        )
                    )}
                </div>
            </div>
            <AnimatePresence initial={false}>
                {error != null ? (
                    <motion.div key="error" {...errorPart} className="flex-none overflow-hidden">
                        <div
                            role="alert"
                            data-pair-error
                            className="mx-auto w-full max-w-read px-5 pb-1 text-[12.5px] text-error-soft"
                        >
                            {error}
                        </div>
                    </motion.div>
                ) : null}
            </AnimatePresence>
            {controls.endedFooter ? (
                <div data-pair-ended className="flex-none border-t border-border px-5 py-3 text-[13px] text-muted">
                    <div className="mx-auto w-full max-w-read">This pair has ended.</div>
                </div>
            ) : null}
            {controls.composer ? (
                <PairComposer
                    view={view}
                    reply={reply}
                    inputRef={input}
                    onClearReply={() => setReply(null)}
                    onError={setError}
                />
            ) : null}
        </section>
    );
}

// ---- the pair's line, under the agent header ----

function PairBar({
    model,
    view,
    busy,
    showUnpair,
    onUnpair,
}: {
    model: AgentsViewModel;
    view: PairView;
    busy: boolean;
    showUnpair: boolean;
    onUnpair: () => void;
}) {
    const focusId = useAtomValue(model.focusIdAtom);
    const roster = useAtomValue(model.agentsAtom);
    const judges = view.judges ?? [];
    // the agent header above names the agent in focus and its Pair button is the way back (as is Esc), so this line only
    // says whom it is paired with and how the other side stands: a judge's names the working agent it judges, the working
    // agent's its judges
    const judging = judges.some((j) => j.tab === focusId);
    const others = judging ? [view.worker] : judges;
    return (
        <header
            data-pair-bar
            data-pair-bar-role={judging ? "judge" : "worker"}
            className="flex h-[34px] flex-none items-center gap-[10px] border-b border-border bg-surface px-4 text-[12.5px] text-muted"
        >
            <span data-pair-title className="min-w-0 truncate">
                {view.state === "ended" ? (
                    "Pair ended"
                ) : judging ? (
                    <>
                        Judging <span className="text-secondary">{liveName(view.worker, roster)}</span>{" "}
                        <span className="font-mono text-[11.5px]">{shortTabId(view.worker.tab)}</span>
                    </>
                ) : judges.length === 1 ? (
                    <>
                        Paired with judge <span className="font-mono text-[11.5px]">{shortTabId(judges[0].tab)}</span>
                    </>
                ) : (
                    `Paired with ${judges.length} judges`
                )}
            </span>
            <SideStates model={model} sides={others} word={judging ? "worker" : "judge"} />
            <div className="flex-1" />
            {showUnpair ? (
                <button
                    type="button"
                    data-pair-unpair
                    disabled={busy}
                    onClick={onUnpair}
                    className={cn(GHOST_BUTTON, "h-[24px] text-[12px]")}
                >
                    Unpair
                </button>
            ) : null}
        </header>
    );
}

// the other side's states, read from the roster and ticking: its own component, so the second's tick redraws these words
// and not the conversation. `word` names the side ("judge", "worker"); several judges are told apart by their short ids
function SideStates({ model, sides, word }: { model: AgentsViewModel; sides: PairSide[]; word: string }) {
    const roster = useAtomValue(model.agentsAtom);
    const now = useNow(sides.length > 0);
    const several = sides.length > 1;
    return (
        <span data-pair-judge-states className="flex min-w-0 items-center gap-3 overflow-hidden tabular-nums">
            {sides.map((s) => (
                <span key={s.tab} className="flex min-w-0 items-center gap-[10px]">
                    <span aria-hidden className="flex-none text-ink-faint">
                        ·
                    </span>
                    <span data-pair-judge-state={s.tab} className="truncate">
                        {several ? `${word} ${shortTabId(s.tab)} ` : `${word} `}
                        {judgeStatus(
                            roster.find((a) => a.id === s.tab),
                            s,
                            now
                        )}
                    </span>
                </span>
            ))}
        </span>
    );
}

// ---- one message ----

type MessageProps = {
    row: PairRow;
    quotedWho: string;
    // it arrived after the conversation opened: it grows in on springReveal instead of being drawn in place
    enters: boolean;
    flashing: boolean;
    // a judge's or your message: the pinned band and its list hold it (data-user-prompt)
    pinned: boolean;
    heldNow: ReadonlyMap<string, "pending" | "through">;
    // pairControls: the read-only view has neither Reply on a message nor Run now on a held command
    canReply: boolean;
    canRunNow: boolean;
    onQuote: (id: string) => void;
    onReply: (row: PairRow) => void;
    onRunNow: (command: string) => void;
};

// the worker's block is the page's own surface, a judge's the raised one, the person's a stronger edge across the width
const BLOCK: Record<Exclude<PairRow["side"], "system">, string> = {
    left: "w-[70%] max-w-[760px] border-edge-mid bg-surface",
    right: "w-[70%] max-w-[760px] border-edge-mid bg-surface-raised",
    wide: "w-full border-edge-strong bg-pill",
};

function PairMessage({
    row,
    quotedWho,
    enters,
    flashing,
    pinned,
    heldNow,
    canReply,
    canRunNow,
    onQuote,
    onReply,
    onRunNow,
}: MessageProps) {
    const part = usePartMotion(springReveal);
    const arrive = { ...part, initial: enters ? part.initial : (false as const) };
    if (row.side === "system") {
        return (
            <motion.div
                data-pair-msg={row.id}
                data-side="system"
                {...arrive}
                className="self-center overflow-hidden text-center text-[12px] leading-[1.5] text-muted"
            >
                {row.text}
                <span className="ml-2 tabular-nums text-ink-faint">{messageClock(row.ts)}</span>
            </motion.div>
        );
    }
    return (
        <motion.div
            data-pair-msg={row.id}
            data-side={row.side}
            data-user-prompt={pinned ? "" : undefined}
            {...arrive}
            // overflow-clip, not -hidden: -hidden makes the row a scroller, and a code block's sticky head in the message
            // (codeblock.tsx) then pins below the pinned prompt's height inside the row, over the block's first line
            className={cn("flex overflow-clip", row.side === "right" ? "justify-end" : "justify-start")}
        >
            <article
                className={cn(
                    "group flex min-w-0 flex-col gap-[6px] rounded-[10px] border px-[13px] py-[11px] transition-colors duration-300 motion-reduce:transition-none",
                    BLOCK[row.side],
                    // the message a quote jumped to: its edge, which the wrapper's clip leaves whole (a ring would be cut)
                    flashing && "border-accent/60"
                )}
            >
                <div className="flex items-center gap-2 text-[12px] text-muted">
                    <span className="min-w-0 truncate font-semibold text-primary" title={row.who}>
                        {row.who}
                    </span>
                    {row.judge != null ? (
                        <span data-pair-judge-name className="flex-none font-mono text-[11px]">
                            {row.judge}
                        </span>
                    ) : null}
                    {row.toLabel !== "" ? <span className="flex-none whitespace-nowrap">to {row.toLabel}</span> : null}
                    <span className="flex-none tabular-nums">{messageClock(row.ts)}</span>
                    {row.side === "wide" || !canReply ? null : (
                        <button
                            type="button"
                            data-pair-reply
                            title="Reply to this message"
                            onClick={() => onReply(row)}
                            className="ml-auto flex cursor-pointer items-center gap-1 rounded-[5px] px-[6px] py-[2px] text-[12px] text-muted opacity-0 outline-none transition-opacity hover:bg-hover hover:text-primary focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-accent group-hover:opacity-100 motion-reduce:transition-none"
                        >
                            <Reply size={12} strokeWidth={2} aria-hidden />
                            Reply
                        </button>
                    )}
                </div>
                {row.quote != null ? <Quote row={row} who={quotedWho} onQuote={onQuote} /> : null}
                <CouncilText text={row.text} className={PROSE} refs commands sections />
                {row.held.map((h) => {
                    const sending = heldNow.get(heldKey(row.id, h.command));
                    const through = h.runts != null || sending === "through";
                    return (
                        <div
                            key={h.command}
                            data-pair-held={through ? "through" : "held"}
                            className="flex items-center gap-2 rounded-[7px] border border-dashed border-edge-strong px-[9px] py-[6px] text-[12px] text-secondary"
                        >
                            <span className="min-w-0 flex-1 truncate" title={h.command}>
                                Held for the judge:{" "}
                                <span className="font-mono text-[11px] text-code-inline">{h.command}</span>
                            </span>
                            {through ? (
                                <span data-pair-through className="flex-none text-muted">
                                    let through
                                </span>
                            ) : !canRunNow ? null : (
                                <button
                                    type="button"
                                    data-pair-run-now
                                    disabled={sending === "pending"}
                                    onClick={() => onRunNow(h.command)}
                                    className="flex-none cursor-pointer rounded-[4px] text-accent outline-none hover:text-accenthover focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-default disabled:opacity-50"
                                >
                                    Run now
                                </button>
                            )}
                        </div>
                    );
                })}
            </article>
        </motion.div>
    );
}

// the line a message answers, at its top: a button to that message when it is in the conversation, plain text when not
function Quote({ row, who, onQuote }: { row: PairRow; who: string; onQuote: (id: string) => void }) {
    const body = (
        <>
            {who !== "" ? (
                <>
                    <span className="text-secondary">{who}</span>{" "}
                </>
            ) : null}
            {row.quote}
        </>
    );
    const base =
        "block w-full truncate rounded-[6px] bg-background px-[9px] py-[5px] text-left text-[12.5px] text-muted";
    return row.quoteId != null ? (
        <button
            type="button"
            data-pair-quote={row.quoteId}
            title="Go to the message this answers"
            onClick={() => onQuote(row.quoteId!)}
            className={cn(
                base,
                "cursor-pointer outline-none hover:bg-surface-hover hover:text-secondary focus-visible:ring-2 focus-visible:ring-accent"
            )}
        >
            {body}
        </button>
    ) : (
        <div data-pair-quote="" className={base}>
            {body}
        </div>
    );
}

// ---- composer ----

type ComposerProps = {
    view: PairView;
    reply: PairRow | null;
    // the conversation holds the field's ref: a Reply on a message focuses it
    inputRef: RefObject<HTMLTextAreaElement | null>;
    onClearReply: () => void;
    onError: (message: string | null) => void;
};

function PairComposer({ view, reply, inputRef, onClearReply, onError }: ComposerProps) {
    const [text, setText] = useState("");
    const [busy, setBusy] = useState(false);
    const chipPart = usePartMotion(springReveal);
    // a bare @worker names a target and says nothing: nothing to send
    const target = composerTarget(text, view);
    const canSend = target.text !== "" && !busy;

    // Judge again's `@judge `, taken once: read, cleared at once so it is never typed twice, put in the box, and the box
    // focused with the caret at the end (once the text is drawn, which is where the caret has somewhere to go)
    const draft = useAtomValue(pairDraftAtom(view.id));
    const focusAtEnd = useRef(false);
    // a draft the box already holds changes no text, so the take itself asks for the layout effect below to run
    const [taken, setTaken] = useState(0);
    useEffect(() => {
        if (draft == null) {
            return;
        }
        globalStore.set(pairDraftAtom(view.id), null);
        focusAtEnd.current = true;
        setText((current) => withDraft(current, draft));
        setTaken((n) => n + 1);
    }, [draft, view.id]);

    useLayoutEffect(() => {
        const el = inputRef.current;
        if (el != null) {
            el.style.height = "auto";
            el.style.height = `${Math.min(el.scrollHeight, COMPOSER_MAX_PX)}px`;
            if (focusAtEnd.current) {
                focusAtEnd.current = false;
                el.focus();
                el.setSelectionRange(el.value.length, el.value.length);
            }
        }
    }, [text, taken, inputRef]);

    const send = async () => {
        if (!canSend) {
            return;
        }
        setBusy(true);
        try {
            await RpcApi.PairSayCommand(TabRpcClient, {
                pairid: view.id,
                text: target.text,
                to: target.to,
                replyto: reply?.id ?? "",
            });
            setText("");
            onClearReply();
            onError(null);
        } catch (err) {
            console.error("pair: say failed", err);
            onError(`Not sent: ${errorText(err)}`);
        } finally {
            setBusy(false);
        }
    };

    const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.nativeEvent.isComposing) {
            return;
        }
        if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void send();
        } else if (e.key === "Escape" && reply != null) {
            e.preventDefault();
            e.stopPropagation();
            onClearReply();
        }
    };

    return (
        <div className="flex-none border-t border-border px-4 py-3">
            {/* as wide as Chat's box (chatpane.tsx, max-w-readbox), centred under the column */}
            <div
                data-pair-composer-box
                className="mx-auto flex w-full max-w-readbox flex-col rounded-[18px] border border-edge-mid bg-surface-raised py-[9px] pl-4 pr-[9px] focus-within:border-edge-strong"
            >
                {/* the chip opens and folds on springReveal, so the box grows by it instead of jumping; its gap to the field is
                    inside it, or it would be left behind when it folds */}
                <AnimatePresence initial={false}>
                    {reply != null ? (
                        <motion.div key="reply" {...chipPart} className="overflow-hidden">
                            <div
                                data-pair-reply-chip
                                className="flex items-center gap-2 pr-1 pb-[6px] text-[12px] text-muted"
                            >
                                <Reply size={12} strokeWidth={2} aria-hidden className="flex-none" />
                                <span className="min-w-0 flex-1 truncate">
                                    Replying to <span className="text-secondary">{reply.who}</span>:{" "}
                                    {quoteLine(reply.text)}
                                </span>
                                <button
                                    type="button"
                                    data-pair-reply-cancel
                                    aria-label="Cancel reply"
                                    onClick={onClearReply}
                                    className="flex size-[18px] flex-none cursor-pointer items-center justify-center rounded-[4px] outline-none hover:bg-hover hover:text-primary focus-visible:ring-2 focus-visible:ring-accent"
                                >
                                    <X size={12} strokeWidth={2} aria-hidden />
                                </button>
                            </div>
                        </motion.div>
                    ) : null}
                </AnimatePresence>
                <div className="flex items-end gap-2">
                    <textarea
                        ref={inputRef}
                        data-pair-composer
                        rows={1}
                        value={text}
                        placeholder={composerPlaceholder(view)}
                        aria-label="Message the pair"
                        onChange={(e) => setText(e.target.value)}
                        onKeyDown={onKeyDown}
                        className="min-h-[24px] min-w-0 flex-1 resize-none bg-transparent py-[2px] text-[13.5px] leading-[1.5] text-primary outline-none placeholder:truncate placeholder:text-muted"
                    />
                    <button
                        type="button"
                        data-pair-send
                        aria-label="Send"
                        disabled={!canSend}
                        onClick={() => void send()}
                        className="flex size-[28px] flex-none cursor-pointer items-center justify-center rounded-full bg-primary text-background outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised disabled:cursor-default disabled:opacity-30"
                    >
                        <ArrowUp size={15} strokeWidth={2.4} aria-hidden />
                    </button>
                </div>
            </div>
        </div>
    );
}
