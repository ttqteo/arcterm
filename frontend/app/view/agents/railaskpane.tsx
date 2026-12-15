// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Agent panel's Ask tab (Ask privately and /btw; docs/superpowers/specs/2026-12-08-ask-in-side-chat-design.md and
// 2026-12-15-btw-side-chat-design.md, canvas rail-ask-side-chat): questions the agent is never sent, asked about a passage
// of Chat or typed as a /btw. wavesrv answers each one (the arc mod's fork of the live session, else a sonnet call) and
// keeps the chats (pkg/sidechat); the store (sidechatstore.ts) folds its events in, and this pane only draws the open
// chat and sends the next question. A block holds one chat per question: a row of chips in the head switches between
// them, newest first, and sideways when they overflow. Each question is shown under its own quote, a turn that failed is
// one red line with no Retry (asking again is typing again), and the box at the bottom ("Follow up…") adds to the open
// chat and is locked while that chat runs a turn (a turn of another chat does not lock it). With a passage staged the
// pane is in "new chat" mode instead: no chip is marked, and the question starts a chat.
//
// Who answered is said twice: the head names the open chat's engine (its latest message's: "session fork", "sonnet",
// "resumed session", with why sonnet answered on its tooltip), and an answer by another engine wears a small label. A
// session fork does not stream, so its turn shows "Answering · N s" and nothing else until the answer lands. A sonnet
// answer given because the agent sleeps offers "Ask the whole session", which asks the same question again in the same
// chat on a headless fork of the session file.
//
// An answer carries no button. Selecting any of it raises the same floating bar Chat has (QuoteMenu, as the council's
// chat mounts it): Reply (q) puts the passage in the agent's own chat box as a draft you edit and send, Copy (c) takes
// it. Nothing here ever sends to the agent by itself. A passage staged above the box
// leaves by being sent, or by Esc in the empty box (escTakesQuoteBack). A passage is folded to three lines and opens
// in place when pressed (Quote), never into a tooltip. A wide tab: it widens with File's grip and
// shares its remembered width (wideTabOf), because an answer reads long in 300px.
//
// A finished answer is drawn as markdown (MarkdownMessage, no mentions, commands or diagrams: a side chat's reply
// names nothing in the cockpit). A streaming one stays plain text, so a half-written fence or list does not reflow the
// pane on every delta, and so the caret keeps sitting on the last line.

import { KeyCap } from "@/app/element/keycap";
import { foldX, MOTION, springFoldHeight, springReveal } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { globalStore } from "@/app/store/jotaiStore";
import { cn } from "@/util/util";
import { atom, useAtom, useAtomValue, type PrimitiveAtom } from "jotai";
import { atomFamily } from "jotai/utils";
import { ChevronDown, ChevronUp, CircleAlert } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { AgentVM } from "./agentsviewmodel";
import { chatBoxText, focusChatBox, hasChatBox, replaceChatBox } from "./chatinsert";
import { withChatQuote } from "./chatquote";
import { QuoteMenu, type QuoteTarget } from "./chatquotemenu";
import { entriesAtomFor } from "./livetranscriptatoms";
import { MarkdownMessage } from "./markdownmessage";
import {
    canAskWholeSession,
    chatBusy,
    chipTitle,
    engineLabel,
    escTakesQuoteBack,
    fallbackText,
    quoteText,
    stateLine,
    turnLines,
} from "./sidechatmodel";
import {
    askSideChat,
    clearPendingQuote,
    openSideChat,
    useOpenSideChat,
    usePendingQuote,
    useSideChats,
} from "./sidechatstore";

// how close to the end the list counts as read to the end, so new text scrolls it on (RailCouncilPane's)
const NEAR_END_PX = 48;
// how much of the neighbouring chip stays in view when the row scrolls the open chip into it
const CHIP_PEEK_PX = 12;
// the engine a turn is answered by while it waits on the mod's fork (wshrpc.SideChatEngine_Session): it does not stream
const ENGINE_SESSION = "session";

// What a failed turn says. The raw error (a timeout, an exit code) is in the line's tooltip; what the person can do about
// it is this: asking again is typing in the box below, and a call that keeps failing is the agent's account out of quota,
// since the call runs on it.
const FAILED_LINE =
    "claude exited before it answered. Ask again in the box below; if it keeps failing, this agent is out of quota.";

// The box's draft, per agent block: the rail's panes unmount when the person switches tabs, and the words they were
// typing should still be there when they come back.
const draftFamily = atomFamily((_blockId: string) => atom("") as PrimitiveAtom<string>);

// From Enter until the ask's own answer: wavesrv has not put the question in the thread yet, and a second Enter would send
// it twice. It is an atom, not the pane's state, because the rail reads it too (useAskSending): the staged passage is gone
// from the moment Enter is pressed and the first thread arrives only with the answer, so for that gap nothing else says the
// agent has a side chat, and the tab (and this pane) must not blink out.
const sendingFamily = atomFamily((_blockId: string) => atom(false) as PrimitiveAtom<boolean>);

// Whether one quote is open, per quote (`<block>:staged`, `<block>:<message id>`). An atom for the draft's reason and
// one more: the pane is remounted under the person by a tab switch and by the rail's own re-renders, and a passage they
// opened must stay open — in component state it folded itself back within the second.
const quoteOpenFamily = atomFamily((_key: string) => atom(false) as PrimitiveAtom<boolean>);

/** Whether a question of this block's side chat is on its way to wavesrv (no thread holds it yet). */
export function useAskSending(blockId: string | null | undefined): boolean {
    return useAtomValue(sendingFamily(blockId ?? ""));
}

export function RailAskPane({ agent }: { agent: AgentVM }) {
    const blockId = agent.blockId ?? "";
    // the block's chats, newest first (the chips), and the one open: none while a passage is staged (the question then
    // starts a chat), else the chat opened or the newest
    const chats = useSideChats(blockId);
    const chat = useOpenSideChat(blockId);
    const quote = usePendingQuote(blockId);
    const messages = chat?.messages ?? [];
    // busy is the open chat's: a turn running in another chat does not lock this box
    const busy = chatBusy(chat);
    const [draft, setDraft] = useAtom(draftFamily(blockId));
    const [sending, setSending] = useAtom(sendingFamily(blockId));
    // the ask itself failed (wavesrv unreachable, no block): no message was made for it, so this is the line for it
    const [askError, setAskError] = useState<string | null>(null);
    const locked = busy || sending;
    const box = useRef<HTMLTextAreaElement>(null);
    const root = useRef<HTMLDivElement>(null);
    const scroller = useRef<HTMLDivElement>(null);
    const chipRow = useRef<HTMLDivElement>(null);
    const chipsPlaced = useRef(false);
    const atEnd = useRef(true);
    const shownChat = useRef(chat?.id);
    const reduce = useReducedMotion();
    // the chip row opens on springFoldHeight when the first chat starts, and a chip a later chat adds folds open on foldX
    const rowPart = usePartMotion(springFoldHeight);
    const chipPart = usePartMotion(foldX);
    const last = messages[messages.length - 1];
    // who answers the open chat, as its head says it: its latest message's engine, and why when that was a fallback
    const headModel = last?.model ?? "";
    const headEngine = engineLabel(headModel);
    const headWhy = fallbackText(last?.fallback);

    // the store has no clock: "Answering · N s" is counted here, once a second, only while a turn runs
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!busy) {
            return;
        }
        setNow(Date.now());
        const tick = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(tick);
    }, [busy]);

    // the caret is the pane's: in the box when the pane opens, when a passage is staged (the quote menu's `a`), when the
    // open chat changes (a chip, a link in Chat, a question that started a chat), and again when the box unlocks after a turn
    useEffect(() => {
        if (!locked) {
            box.current?.focus({ preventScroll: true });
        }
    }, [locked, quote, chat?.id]);

    // the open chip stays in the row's view: the row scrolls sideways when the chips overflow, and the chat just opened (a
    // link in Chat, a new question) may be out past either end. The first placing is instant, so a pane that mounts does
    // not scroll; a later change slides, unless the person asked for less motion.
    useLayoutEffect(() => {
        const row = chipRow.current;
        const openId = chat?.id;
        if (row == null || openId == null) {
            return;
        }
        const el = (Array.from(row.children) as HTMLElement[]).find((c) => c.dataset.railAskChip === openId);
        if (el == null) {
            return;
        }
        const r = el.getBoundingClientRect();
        const p = row.getBoundingClientRect();
        let left = row.scrollLeft;
        if (r.left < p.left + CHIP_PEEK_PX) {
            left += r.left - p.left - CHIP_PEEK_PX;
        } else if (r.right > p.right - CHIP_PEEK_PX) {
            left += r.right - p.right + CHIP_PEEK_PX;
        }
        left = Math.max(0, left);
        if (left !== row.scrollLeft) {
            row.scrollTo({ left, behavior: chipsPlaced.current && !reduce ? "smooth" : "auto" });
        }
        chipsPlaced.current = true;
    }, [chat?.id, chats.length, reduce]);

    // opens at the newest message, and follows new text while the reader is at the end; another chat opens at its end
    useLayoutEffect(() => {
        const el = scroller.current;
        if (shownChat.current !== chat?.id) {
            shownChat.current = chat?.id;
            atEnd.current = true;
        }
        if (el != null && atEnd.current) {
            el.scrollTop = el.scrollHeight;
        }
    }, [chat?.id, messages.length, last?.id, last?.state, last?.answer?.length, quote]);

    // One question into the open chat (or a new chat, with a passage staged). True when wavesrv took it. The box's send and
    // "Ask the whole session" share it, so both lock the box for the same gap and show a failed ask in the same line.
    const submit = async (text: string, engine?: string): Promise<boolean> => {
        if (blockId === "" || text === "" || locked) {
            return false;
        }
        setSending(true);
        setAskError(null);
        try {
            // the agent's turns as they are now: it may have worked since the last question
            await askSideChat(blockId, {
                question: text,
                turns: turnLines(globalStore.get(entriesAtomFor(agent.id))),
                // a follow-up goes into the open chat; with a passage staged there is none, and the question starts one
                chatId: chat?.id,
                engine,
            });
            atEnd.current = true;
            return true;
        } catch (e) {
            // the store has put the passage back; the typed words stay in the box
            setAskError(String((e as Error)?.message ?? e));
            return false;
        } finally {
            setSending(false);
        }
    };
    const send = async () => {
        if (await submit(draft.trim())) {
            setDraft("");
        }
    };
    const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void send();
        } else if (e.key === "Escape" && !e.nativeEvent.isComposing) {
            if (escTakesQuoteBack(quote, draft, locked)) {
                // the staged passage has no other way out: Esc in the empty box takes it back. The key stops here (the
                // surface's own Esc must not also act on it); with no chat the tab goes with the passage, and the rail's own
                // fallback takes the panel to Overview, so nothing else is touched.
                e.preventDefault();
                e.stopPropagation();
                clearPendingQuote(blockId);
            } else if (quote == null && draft.trim() === "" && focusChatBox(agent.id)) {
                // nothing typed and nothing staged: Esc is the way back to Chat, the caret in its box. With no Chat box
                // mounted (the agent shows its terminal) focusChatBox says no and the key travels on as it always did.
                // With words typed neither branch is taken, and the key is the box's own.
                e.preventDefault();
                e.stopPropagation();
            }
        }
    };
    // Reply and Copy over anything drawn in this pane: a passage of an answer goes into the agent's own chat box as a
    // draft, exactly as Chat's own bar puts one there. The pane's box is not a target: a follow-up is typed in it.
    const quoteTarget = useMemo<QuoteTarget>(
        () => ({
            ready: () => hasChatBox(agent.id),
            read: () => chatBoxText(agent.id),
            write: (text) => replaceChatBox(agent.id, text),
            quote: withChatQuote,
        }),
        [agent.id]
    );
    return (
        <div ref={root} data-rail-ask={blockId} className="flex min-h-0 flex-1 flex-col">
            <QuoteMenu rootRef={root} target={quoteTarget} />
            <div
                data-rail-ask-head
                className="flex flex-none flex-col border-b border-edge-faint px-[10px] pb-[8px] pt-[8px]"
            >
                {/* The first chat opens the chip row on springFoldHeight, so the feed below slides down instead of jumping;
                    a pane that mounts with chats already there draws it at once (initial={false}). The row's gap to the note
                    under it is the fold's inner padding, so the folding box has no padding of its own. */}
                <AnimatePresence initial={false}>
                    {chats.length > 0 && (
                        <motion.div key="chips" {...rowPart}>
                            <div className="pb-[7px]">
                                {/* one chip per chat, newest first, the open one marked; in new-chat mode (a passage staged)
                                    none is. A vertical wheel turn scrolls the row sideways when the chips overflow, since a
                                    mouse has no other way to. A chip a new chat adds folds open on foldX, the older ones
                                    sliding across. */}
                                <div
                                    ref={chipRow}
                                    role="tablist"
                                    aria-label="Side chats"
                                    data-rail-ask-chips
                                    onWheel={(e) => {
                                        const row = e.currentTarget;
                                        if (e.deltaX === 0 && row.scrollWidth > row.clientWidth) {
                                            row.scrollLeft += e.deltaY;
                                        }
                                    }}
                                    className="flex min-w-0 items-center gap-[4px] overflow-x-auto [scrollbar-width:none]"
                                >
                                    <AnimatePresence initial={false}>
                                        {chats.map((c) => {
                                            const open = c.id === chat?.id;
                                            return (
                                                <motion.button
                                                    key={c.id}
                                                    {...chipPart}
                                                    type="button"
                                                    role="tab"
                                                    aria-selected={open}
                                                    data-rail-ask-chip={c.id}
                                                    data-open={open ? "" : undefined}
                                                    title={chipTitle(c)}
                                                    onClick={() => openSideChat(blockId, c.id)}
                                                    // the ring is inset: the row clips what lies outside the chips
                                                    className={cn(
                                                        "flex h-[26px] max-w-[170px] flex-none items-center overflow-hidden rounded-full border px-[10px] text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
                                                        open
                                                            ? "border-edge-mid bg-hover text-primary"
                                                            : "border-transparent text-muted hover:bg-surface-hover hover:text-primary"
                                                    )}
                                                >
                                                    <span className="block min-w-0 truncate">{chipTitle(c)}</span>
                                                </motion.button>
                                            );
                                        })}
                                    </AnimatePresence>
                                </div>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
                <div className="flex min-w-0 items-center gap-[6px] px-[2px]">
                    <span className="min-w-0 flex-1 truncate text-[11.5px] text-muted">
                        Nothing is sent to the agent
                    </span>
                    {headEngine !== "" && (
                        <span
                            data-rail-ask-model
                            title={headWhy === "" ? undefined : headWhy}
                            className="flex-none text-[11.5px] text-muted"
                        >
                            {headEngine}
                        </span>
                    )}
                </div>
            </div>
            <div
                ref={scroller}
                data-rail-ask-feed
                onScroll={(e) => {
                    const el = e.currentTarget;
                    atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_END_PX;
                }}
                className="flex min-h-0 flex-1 flex-col gap-[14px] overflow-y-auto px-[10px] pb-[10px] pt-[10px] [scrollbar-gutter:stable]"
            >
                {messages.length === 0 && quote != null && (
                    <div data-rail-ask-empty className="px-[6px] pt-[6px] text-[12px] leading-[17px] text-muted">
                        Ask about the passage below. Your question and the answer stay here, apart from the agent.
                    </div>
                )}
                {messages.map((m, i) => (
                    <Turn
                        key={m.id}
                        msg={m}
                        now={now}
                        blockId={blockId}
                        // the first question of a /btw chat is the /btw the person typed in Chat
                        btw={i === 0 && chat?.btw === true}
                        headModel={headModel}
                        whole={canAskWholeSession(chat, m, agent.agent)}
                        locked={locked}
                        onWhole={() => void submit(m.question, "resumed")}
                    />
                ))}
            </div>
            <div className="flex flex-none flex-col gap-[6px] border-t border-edge-faint px-[10px] pb-[10px] pt-[8px]">
                {quote != null && <Quote text={quote} openKey={`${blockId}:staged`} staged />}
                {askError != null && (
                    <div
                        data-rail-ask-callerror
                        role="alert"
                        className="rounded-[8px] border border-error/40 bg-error/10 px-[9px] py-[6px] text-[11.5px] leading-[16px] text-error-soft"
                    >
                        Could not ask: {askError}
                    </div>
                )}
                <div className="relative">
                    <textarea
                        ref={box}
                        data-rail-ask-input
                        aria-label="Side chat"
                        rows={2}
                        value={draft}
                        disabled={locked}
                        placeholder={
                            locked
                                ? "Waiting for the answer…"
                                : quote != null
                                  ? "Ask about this passage…"
                                  : "Follow up…"
                        }
                        onChange={(e) => setDraft(e.target.value)}
                        onKeyDown={onKeyDown}
                        className={cn(
                            "block max-h-[140px] min-h-[56px] w-full resize-none rounded-[10px] border border-edge-mid bg-surface py-[8px] pl-[10px] pr-[54px] text-[12.5px] leading-[18px] text-primary outline-none [scrollbar-width:thin]",
                            "placeholder:text-muted focus-visible:border-accent/60 disabled:cursor-default disabled:opacity-60"
                        )}
                    />
                    <span
                        data-rail-ask-enter
                        aria-hidden
                        className="pointer-events-none absolute bottom-[8px] right-[8px]"
                    >
                        <KeyCap chord="Enter" variant="inline" />
                    </span>
                </div>
            </div>
        </div>
    );
}

// A passage in the pane, staged above the box or at the head of a turn: its own line breaks kept, folded to three
// lines, and the whole block is the control that opens it in place. There is no tooltip: a title chip is the wrong
// container for a passage of several paragraphs, and the rail widens now, so the passage is read where it sits. The
// chevron carries no text, so the passage stays the block's whole textContent (the scenario reads it). It shows only
// when the fold really hides something, which a ResizeObserver re-measures as the rail is dragged wider.
// the fold: three of the quote's own 16px lines. A height, not line-clamp, so opening and folding is one box changing
// shape, which DESIGN.md puts on the spring
const QUOTE_LINE_PX = 16;
const QUOTE_FOLD_PX = QUOTE_LINE_PX * 3;

function Quote({ text, openKey, staged }: { text: string; openKey: string; staged?: boolean }) {
    const [open, setOpen] = useAtom(quoteOpenFamily(openKey));
    // true until the measure says otherwise, so the first painted frame of a long passage is already the folded three
    // lines: starting at false drew it whole and then shrank it, and the pane is remounted often enough (a tab switch,
    // the rail's own re-renders) that the box visibly pulsed and moved under the pointer.
    const [over, setOver] = useState(true);
    // only the person's press springs. A correction after a mount (a short passage that needs no fold) is instant: on a
    // pane that remounts, an animated correction is a wobble, not a state change made legible.
    const [touched, setTouched] = useState(false);
    const body = useRef<HTMLSpanElement>(null);
    const reduce = useReducedMotion();
    // the passage's own height, which the fold does not change: measured in both states, and again as the rail is
    // dragged wider, so the chevron is there exactly while the fold hides something
    useLayoutEffect(() => {
        const node = body.current;
        if (node == null) {
            return;
        }
        const measure = () => setOver(node.scrollHeight > QUOTE_FOLD_PX + 1);
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(node);
        return () => ro.disconnect();
    }, [text]);
    const Chevron = open ? ChevronUp : ChevronDown;
    const mark = staged ? { "data-rail-ask-quote": "" } : { "data-rail-ask-turn-quote": "" };
    return (
        <div {...mark} className="min-w-0 border-l-2 border-edge-strong pl-[8px]">
            <button
                type="button"
                data-rail-ask-quote-toggle
                aria-expanded={open}
                title={open ? "Fold the passage" : "Show the whole passage"}
                onClick={() => {
                    // a drag that selected words inside the passage is not a press on it
                    const sel = window.getSelection();
                    if (sel != null && !sel.isCollapsed && body.current?.contains(sel.anchorNode ?? null) === true) {
                        return;
                    }
                    setTouched(true);
                    setOpen((o) => !o);
                }}
                className="block w-full cursor-pointer rounded-[4px] text-left outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
                <motion.span
                    data-rail-ask-quote-body
                    className="block overflow-hidden"
                    initial={false}
                    animate={{ height: open || !over ? "auto" : QUOTE_FOLD_PX }}
                    transition={reduce || !touched ? { duration: 0 } : MOTION.spring}
                >
                    <span
                        ref={body}
                        className="block whitespace-pre-wrap break-words text-[11.5px] leading-[16px] text-muted"
                    >
                        {quoteText(text)}
                    </span>
                </motion.span>
                {over && <Chevron size={12} aria-hidden className="mt-[1px] text-ink-faint" />}
            </button>
        </div>
    );
}

// one question: its quote, the question in an accent bubble on the right (a /btw chat's first wears the /btw tag over it),
// and what answered it
function Turn({
    msg,
    now,
    blockId,
    btw,
    headModel,
    whole,
    locked,
    onWhole,
}: {
    msg: SideChatMessage;
    now: number;
    blockId: string;
    btw: boolean;
    headModel: string;
    whole: boolean;
    locked: boolean;
    onWhole: () => void;
}) {
    const failed = msg.state === "failed";
    const answer = msg.answer ?? "";
    const line = stateLine(msg, now);
    // only a call that streams has text and a caret while it answers: the session fork hands its answer back whole, so its
    // turn shows the "Answering · N s" line alone until the answer lands
    const streaming = msg.state === "answering" && msg.model !== ENGINE_SESSION;
    // who answered, when that is not who the head names (the chat's latest message's engine): a small label, with why
    // sonnet answered on its tooltip
    const label =
        msg.state === "done" && msg.model != null && msg.model !== "" && msg.model !== headModel
            ? engineLabel(msg.model)
            : "";
    const why = fallbackText(msg.fallback);
    // the label and the button open under the answer on springReveal: an earlier answer gains its label when a later one
    // is by another engine, and a button leaves when the chat goes on. A pane that mounts with them there draws them at once.
    const footPart = usePartMotion(springReveal);
    return (
        <div data-rail-ask-turn={msg.id} data-state={msg.state} className="flex min-w-0 flex-col gap-[6px]">
            {msg.quote != null && msg.quote !== "" && <Quote text={msg.quote} openKey={`${blockId}:${msg.id}`} />}
            <div className="flex min-w-0 max-w-[88%] flex-col items-end gap-[3px] self-end">
                {btw && (
                    <span data-rail-ask-btw className="font-mono text-[10.5px] leading-[14px] text-muted">
                        /btw
                    </span>
                )}
                <div
                    data-rail-ask-question
                    className="min-w-0 whitespace-pre-wrap break-words rounded-[12px_4px_12px_12px] border border-accent/30 bg-accent/10 px-[10px] py-[7px] text-[12.5px] leading-[18px] text-primary"
                >
                    {msg.question}
                </div>
            </div>
            {failed ? (
                <div
                    data-rail-ask-error
                    role="alert"
                    title={msg.error}
                    className="flex items-start gap-[7px] rounded-[10px] border border-error/40 bg-error/10 px-[10px] py-[8px] text-[12px] leading-[17px] text-error-soft"
                >
                    <CircleAlert size={14} aria-hidden className="mt-[2px] flex-none text-error" />
                    <span className="min-w-0">{FAILED_LINE}</span>
                </div>
            ) : (
                <div data-rail-ask-answer className="flex min-w-0 flex-col gap-[5px]">
                    {(answer !== "" || streaming) &&
                        (streaming ? (
                            <div
                                data-rail-ask-text
                                className="min-w-0 whitespace-pre-wrap break-words text-[12.5px] leading-[18px] text-primary"
                            >
                                {answer}
                                <span
                                    aria-hidden
                                    data-rail-ask-caret
                                    className="pulse-dot-slow ml-[2px] inline-block h-[13px] w-[2px] translate-y-[2px] rounded-[1px] bg-working"
                                />
                            </div>
                        ) : (
                            <div data-rail-ask-text className="min-w-0">
                                <MarkdownMessage
                                    text={answer}
                                    className="min-w-0 break-words text-[12.5px] leading-[18px] text-primary [&_p]:whitespace-pre-wrap"
                                    sections
                                />
                            </div>
                        ))}
                    <AnimatePresence initial={false}>
                        {(label !== "" || whole) && (
                            // the folding box has no padding of its own; its ring is inset, since it clips
                            <motion.div key="foot" {...footPart} className="overflow-hidden">
                                <div className="flex min-w-0 flex-wrap items-center gap-[8px]">
                                    {label !== "" && (
                                        <span
                                            data-rail-ask-turn-model
                                            title={why === "" ? undefined : why}
                                            className="rounded-full border border-edge-mid px-[7px] text-[10.5px] leading-[16px] text-muted"
                                        >
                                            {label}
                                        </span>
                                    )}
                                    {whole && (
                                        <button
                                            type="button"
                                            data-rail-ask-whole
                                            disabled={locked}
                                            title="Ask this again on a fork of the agent's whole session file. The agent stays asleep."
                                            onClick={onWhole}
                                            className="h-[24px] rounded-full border border-edge-mid px-[10px] text-[11.5px] text-muted outline-none hover:bg-surface-hover hover:text-primary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:opacity-60"
                                        >
                                            Ask the whole session
                                        </button>
                                    )}
                                </div>
                            </motion.div>
                        )}
                    </AnimatePresence>
                    {line != null && (
                        // not a live region: the clock in it ticks every second
                        <div
                            data-rail-ask-state
                            className="flex min-w-0 items-center gap-[6px] text-[11.5px] text-muted"
                        >
                            {line.dot && (
                                <span
                                    aria-hidden
                                    className="pulse-dot-slow h-[6px] w-[6px] flex-none rounded-full bg-working"
                                />
                            )}
                            <span className="min-w-0 truncate">{line.text}</span>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
