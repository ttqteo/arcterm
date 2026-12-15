// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Agent panel's Ask tab (Ask privately; docs/superpowers/specs/2026-12-08-ask-in-side-chat-design.md, canvas
// rail-ask-side-chat): questions about a passage of Chat that the agent is never sent. wavesrv runs each one as a
// fresh sonnet call and keeps the thread (pkg/sidechat); the store (sidechatstore.ts) folds its events in, and this
// pane only draws the thread and sends the next question. Each question is shown under its own quote, a turn that
// failed is one red line with no Retry (asking again is typing again), and the box at the bottom is locked while a
// turn runs.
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
import { MOTION } from "@/app/element/motiontokens";
import { globalStore } from "@/app/store/jotaiStore";
import { cn } from "@/util/util";
import { atom, useAtom, useAtomValue, type PrimitiveAtom } from "jotai";
import { atomFamily } from "jotai/utils";
import { ChevronDown, ChevronUp, CircleAlert } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { AgentVM } from "./agentsviewmodel";
import { chatBoxText, hasChatBox, replaceChatBox } from "./chatinsert";
import { withChatQuote } from "./chatquote";
import { QuoteMenu, type QuoteTarget } from "./chatquotemenu";
import { entriesAtomFor } from "./livetranscriptatoms";
import { MarkdownMessage } from "./markdownmessage";
import { chatBusy, escTakesQuoteBack, quoteText, stateLine, turnLines } from "./sidechatmodel";
import { askSideChat, clearPendingQuote, useOpenSideChat, usePendingQuote } from "./sidechatstore";

// how close to the end the list counts as read to the end, so new text scrolls it on (RailCouncilPane's)
const NEAR_END_PX = 48;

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
    // the open chat: none while a passage is staged (the question then starts a chat), else the chat opened or the newest
    const chat = useOpenSideChat(blockId);
    const quote = usePendingQuote(blockId);
    const messages = chat?.messages ?? [];
    const busy = chatBusy(chat);
    const [draft, setDraft] = useAtom(draftFamily(blockId));
    const [sending, setSending] = useAtom(sendingFamily(blockId));
    // the ask itself failed (wavesrv unreachable, no block): no message was made for it, so this is the line for it
    const [askError, setAskError] = useState<string | null>(null);
    const locked = busy || sending;
    const box = useRef<HTMLTextAreaElement>(null);
    const root = useRef<HTMLDivElement>(null);
    const scroller = useRef<HTMLDivElement>(null);
    const atEnd = useRef(true);
    const last = messages[messages.length - 1];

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

    // the caret is the pane's: in the box when the pane opens, when a passage is staged (the quote menu's `a`), and again
    // when the box unlocks after a turn
    useEffect(() => {
        if (!locked) {
            box.current?.focus({ preventScroll: true });
        }
    }, [locked, quote]);

    // opens at the newest message, and follows new text while the reader is at the end
    useLayoutEffect(() => {
        const el = scroller.current;
        if (el != null && atEnd.current) {
            el.scrollTop = el.scrollHeight;
        }
    }, [messages.length, last?.id, last?.state, last?.answer?.length, quote]);

    const send = async () => {
        const text = draft.trim();
        if (blockId === "" || text === "" || locked) {
            return;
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
            });
            setDraft("");
            atEnd.current = true;
        } catch (e) {
            // the store has put the passage back; the typed words stay in the box
            setAskError(String((e as Error)?.message ?? e));
        } finally {
            setSending(false);
        }
    };
    const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void send();
        } else if (e.key === "Escape" && !e.nativeEvent.isComposing && escTakesQuoteBack(quote, draft, locked)) {
            // the staged passage has no other way out: Esc in the empty box takes it back. The key stops here (the surface's
            // own Esc must not also act on it); with no thread the tab goes with the passage, and the rail's own fallback
            // takes the panel to Overview, so nothing else is touched. With words typed this branch is not taken at all and
            // the key travels as it always did.
            e.preventDefault();
            e.stopPropagation();
            clearPendingQuote(blockId);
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
            <div className="flex flex-none flex-col gap-[3px] border-b border-edge-faint px-[12px] pb-[8px] pt-[10px]">
                <div className="flex min-w-0 items-center gap-[6px]">
                    <span
                        id="rail-ask-title"
                        className="min-w-0 flex-1 truncate text-[13px] font-semibold text-primary"
                    >
                        Ask
                    </span>
                    <span data-rail-ask-model className="flex-none text-[11.5px] text-muted">
                        sonnet
                    </span>
                </div>
                <div className="text-[11.5px] text-muted">Nothing is sent to the agent</div>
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
                {messages.length === 0 && (
                    <div data-rail-ask-empty className="px-[6px] pt-[6px] text-[12px] leading-[17px] text-muted">
                        Ask about the passage below. Your question and the answer stay here, apart from the agent.
                    </div>
                )}
                {messages.map((m) => (
                    <Turn key={m.id} msg={m} now={now} blockId={blockId} />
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
                        aria-labelledby="rail-ask-title"
                        rows={2}
                        value={draft}
                        disabled={locked}
                        placeholder={locked ? "Waiting for the answer…" : "Ask about this passage…"}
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

// one question: its quote, the question in an accent bubble on the right, and what answered it
function Turn({ msg, now, blockId }: { msg: SideChatMessage; now: number; blockId: string }) {
    const failed = msg.state === "failed";
    const answer = msg.answer ?? "";
    const line = stateLine(msg, now);
    const streaming = msg.state === "answering";
    return (
        <div data-rail-ask-turn={msg.id} data-state={msg.state} className="flex min-w-0 flex-col gap-[6px]">
            {msg.quote != null && msg.quote !== "" && <Quote text={msg.quote} openKey={`${blockId}:${msg.id}`} />}
            <div
                data-rail-ask-question
                className="max-w-[88%] self-end whitespace-pre-wrap break-words rounded-[12px_4px_12px_12px] border border-accent/30 bg-accent/10 px-[10px] py-[7px] text-[12.5px] leading-[18px] text-primary"
            >
                {msg.question}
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
                                />
                            </div>
                        ))}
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
