// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Agent panel's Ask tab (Ask privately and /btw; docs/superpowers/specs/2026-12-08-ask-in-side-chat-design.md and
// 2026-12-15-btw-side-chat-design.md, canvas rail-ask-side-chat): questions the agent is never sent, asked about a passage
// of Chat or typed as a /btw. wavesrv answers each one (the arc mod's fork of the live session, else a sonnet call) and
// keeps the chats (pkg/sidechat); the store (sidechatstore.ts) folds its events in, and this pane only draws them and
// sends the next question. A block holds one chat per question (each /btw, each passage), and the pane shows one at a time,
// with a tab for each (railasktabs.tsx). Chats stay apart underneath too, so each fork's prompt carries only its own chat's
// questions. Each question is shown under its own quote, a turn that failed is one red line with no Retry (asking again is
// typing again), and the box at the bottom ("Follow up…") adds to the chat shown and is locked only while that chat runs a
// turn, so a question can run in one tab while another is asked. The New side chat tab (the +, or a passage staged) has no
// chat yet: its question starts one. Each tab keeps its own draft and its own place in the scroll.
//
// Who answered is said twice: the head names the shown chat's engine (its latest message's: "session fork", "sonnet",
// "resumed session", with why sonnet answered on its tooltip), and an answer by another engine wears a small label. A
// session fork does not stream, so its turn shows "Answering · N s" and nothing else until the answer lands. A sonnet
// answer given because the agent sleeps offers "Ask the whole session", which asks the same question again in that
// answer's own chat on a headless fork of the session file.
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
//
// It reads as Chat does: an answer takes Chat's prose (CHAT_PROSE), a question Chat's own bubble (youBubbleBox), and the
// box is Chat's box in small (the same fill, radius, shadow and Send), growing with its lines on the spring.

import { MOTION, springReveal } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { globalStore } from "@/app/store/jotaiStore";
import { cn } from "@/util/util";
import { atom, useAtom, useAtomValue, type PrimitiveAtom } from "jotai";
import { atomFamily } from "jotai/utils";
import { ChevronDown, ChevronUp, CircleAlert, CornerDownLeft, MessageCircle } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { AgentVM } from "./agentsviewmodel";
import { CHAT_PROSE, youBubbleBox } from "./chatconversation";
import { chatBoxText, focusChatBox, hasChatBox, replaceChatBox } from "./chatinsert";
import { withChatQuote } from "./chatquote";
import { QuoteMenu, type QuoteTarget } from "./chatquotemenu";
import { entriesAtomFor } from "./livetranscriptatoms";
import { MarkdownMessage } from "./markdownmessage";
import { RailAskTabs } from "./railasktabs";
import {
    canAskWholeSession,
    chatBusy,
    chatTitle,
    engineLabel,
    escTakesQuoteBack,
    fallbackText,
    lastClosed,
    quoteText,
    stateLine,
    turnLines,
    withTab,
} from "./sidechatmodel";
import {
    askSideChat,
    clearPendingQuote,
    openSideChat,
    useClosedChats,
    useNewTab,
    useOpenSideChat,
    usePendingQuote,
    useSideChats,
} from "./sidechatstore";

// how close to the end the list counts as read to the end, so new text scrolls it on (RailCouncilPane's)
const NEAR_END_PX = 48;
// the engine a turn is answered by while it waits on the mod's fork (wshrpc.SideChatEngine_Session): it does not stream
const ENGINE_SESSION = "session";

// What a failed turn says. The raw error (a timeout, an exit code) is in the line's tooltip; what the person can do about
// it is this: asking again is typing in the box below, and a call that keeps failing is the agent's account out of quota,
// since the call runs on it.
const FAILED_LINE =
    "claude exited before it answered. Ask again in the box below; if it keeps failing, this agent is out of quota.";

// The box's draft, per tab (`<block>:<chat id>`, `<block>:new`): the rail's panes unmount when the person switches tabs, and
// the words they were typing should still be there when they come back.
const draftFamily = atomFamily((_tab: string) => atom("") as PrimitiveAtom<string>);

// Where each tab's scroll was left, by the same key; a tab with none, or left at its end, opens at its end.
const places = new Map<string, number>();

// The tabs of a block with an ask out, from Enter until the ask's own answer: wavesrv has not put the question in the chat
// yet, and a second Enter would send it twice (a staged passage stays staged until the answer, so the box would still take
// it). It is an atom, not the pane's state, because the rail reads it too (useAskSending) and keeps the Ask tab while an
// ask is out.
const sendingFamily = atomFamily((_blockId: string) => atom<string[]>([]) as PrimitiveAtom<string[]>);

// Whether one quote is open, per quote (`<block>:staged`, `<block>:<message id>`). An atom for the draft's reason and
// one more: the pane is remounted under the person by a tab switch and by the rail's own re-renders, and a passage they
// opened must stay open — in component state it folded itself back within the second.
const quoteOpenFamily = atomFamily((_key: string) => atom(false) as PrimitiveAtom<boolean>);

/** Whether a question of this block's side chat is on its way to wavesrv (no thread holds it yet). */
export function useAskSending(blockId: string | null | undefined): boolean {
    return useAtomValue(sendingFamily(blockId ?? "")).length > 0;
}

export function RailAskPane({ agent }: { agent: AgentVM }) {
    const blockId = agent.blockId ?? "";
    // the block's chats, newest first as the store keeps them, and the ones with a tab
    const chats = useSideChats(blockId);
    const closed = useClosedChats();
    const tabs = useMemo(() => withTab(chats, closed), [chats, closed]);
    // the chat shown, undefined in the New side chat tab
    const chat = useOpenSideChat(blockId);
    // with every tab closed the pane still has somewhere to ask: the new tab
    const newTab = useNewTab(blockId) != null || tabs.length === 0;
    const tabKey = `${blockId}:${chat?.id ?? "new"}`;
    // the passage waits in the new tab, and only that tab draws it
    const staged = usePendingQuote(blockId);
    const quote = chat == null ? staged : undefined;
    const busy = chatBusy(chat);
    const [draft, setDraft] = useAtom(draftFamily(tabKey));
    const [sending, setSending] = useAtom(sendingFamily(blockId));
    // the ask itself failed (wavesrv unreachable, no block): no message was made for it, so this is the line for it, in the
    // tab it was asked in
    const [askError, setAskError] = useState<{ tab: string; text: string } | null>(null);
    const locked = busy || sending.includes(tabKey);
    const box = useRef<HTMLTextAreaElement>(null);
    // the textarea sizes itself to its lines (field-sizing); the frame around it follows that height on the spring
    const [boxH, setBoxH] = useState<number | null>(null);
    const reduce = useReducedMotion();
    useLayoutEffect(() => {
        const el = box.current;
        if (el == null) {
            return;
        }
        const measure = () => setBoxH(el.offsetHeight);
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    const root = useRef<HTMLDivElement>(null);
    const scroller = useRef<HTMLDivElement>(null);
    const atEnd = useRef(true);
    const messages = chat?.messages ?? [];
    const last = messages[messages.length - 1];
    // who answers the chat shown, as the head says it: its latest message's engine, and why when that was a fallback
    const headModel = last?.model ?? "";
    const headEngine = engineLabel(headModel);
    const headWhy = fallbackText(last?.fallback);
    // what changes the scroll's height: the chat's message count and its last message's state and answer
    const grown = `${messages.length}:${last?.state ?? ""}:${last?.answer?.length ?? 0}`;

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

    // the caret is the pane's: in the box when the pane opens, when a passage is staged (the quote menu's `a`), when another
    // tab is shown, and again when the box unlocks after a turn
    useEffect(() => {
        if (!locked) {
            box.current?.focus({ preventScroll: true });
        }
    }, [locked, quote, tabKey]);

    // Where the scroll goes: a tab opens where it was left, its end the first time, and while the reader stays at the end it
    // follows new text. (The feed is keyed by the tab, so each tab shown is a fresh scroll.)
    const shownTab = useRef<string | null>(null);
    useLayoutEffect(() => {
        const el = scroller.current;
        if (el == null) {
            return;
        }
        if (shownTab.current !== tabKey) {
            shownTab.current = tabKey;
            const place = places.get(tabKey);
            atEnd.current = place == null;
            if (place != null) {
                el.scrollTop = place;
            }
        }
        if (atEnd.current) {
            el.scrollTop = el.scrollHeight;
        }
    }, [tabKey, grown, quote]);

    // the feed also grows with no change in the store: the label or "Ask the whole session" opening under an answer on
    // its spring, a passage opened in place. While the reader is at the end, the scroll follows that growth too, and the
    // feed getting shorter as the box grows.
    useEffect(() => {
        const el = scroller.current;
        if (el == null || typeof ResizeObserver === "undefined") {
            return;
        }
        const follow = new ResizeObserver(() => {
            if (atEnd.current) {
                el.scrollTop = el.scrollHeight;
            }
        });
        follow.observe(el);
        for (const c of Array.from(el.children)) {
            follow.observe(c);
        }
        return () => follow.disconnect();
    }, [tabKey, quote]);

    // One question into the chat shown, or a new chat from the new tab: the box's, or an answer's "Ask the whole session".
    // True when wavesrv took it. Both share it, so both lock the box for the same gap and show a failed ask in the same line.
    const submit = async (text: string, engine?: string): Promise<boolean> => {
        if (blockId === "" || text === "" || locked) {
            return false;
        }
        setSending((s) => [...s, tabKey]);
        setAskError(null);
        try {
            // the agent's turns as they are now: it may have worked since the last question
            await askSideChat(blockId, {
                question: text,
                turns: turnLines(globalStore.get(entriesAtomFor(agent.id))),
                // none in the new tab: the question starts a chat
                chatId: chat?.id,
                engine,
            });
            // the question just asked is at the end, whatever tab the person went to meanwhile
            places.delete(tabKey);
            if (shownTab.current === tabKey) {
                atEnd.current = true;
            }
            return true;
        } catch (e) {
            // a staged passage stays staged (the store clears it only when the ask returns); the typed words stay in the box
            setAskError({ tab: tabKey, text: String((e as Error)?.message ?? e) });
            return false;
        } finally {
            setSending((s) => s.filter((t) => t !== tabKey));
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
                // surface's own Esc must not also act on it) and the new tab goes with it; with no chat the Ask tab goes too, and
                // the rail's own fallback takes the panel to Overview, so nothing else is touched.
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
            {/* the first question of an agent has no chat to switch from: the strip comes with the first chat */}
            {chats.length > 0 && (
                <RailAskTabs blockId={blockId} chats={chats} tabs={tabs} openId={chat?.id} newTab={newTab} />
            )}
            <div
                data-rail-ask-head
                className="flex flex-none flex-col border-b border-edge-faint px-[10px] pb-[8px] pt-[8px]"
            >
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
                key={tabKey}
                ref={scroller}
                data-rail-ask-feed
                onScroll={(e) => {
                    const el = e.currentTarget;
                    atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_END_PX;
                    if (atEnd.current) {
                        places.delete(tabKey);
                    } else {
                        places.set(tabKey, el.scrollTop);
                    }
                }}
                className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-[12px] pb-[10px] pt-[12px] tracking-[-0.01em] [scrollbar-gutter:stable]"
            >
                {chat == null &&
                    (quote != null ? (
                        <div data-rail-ask-empty className="text-[12px] leading-[17px] text-muted">
                            Ask about the passage below. Your question and the answer stay here, apart from the agent.
                        </div>
                    ) : (
                        <NoMessages blockId={blockId} reopen={lastClosed(chats, closed)} />
                    ))}
                {chat != null && (
                    <div data-rail-ask-chat={chat.id} className="flex min-w-0 flex-col gap-4">
                        {chat.messages.map((m, i) => (
                            <Turn
                                key={m.id}
                                msg={m}
                                now={now}
                                blockId={blockId}
                                // the first question of a /btw chat is the /btw the person typed in Chat
                                btw={i === 0 && chat.btw === true}
                                headModel={headModel}
                                whole={canAskWholeSession(chat, m, agent.agent)}
                                locked={locked}
                                onWhole={() => void submit(m.question, "resumed")}
                            />
                        ))}
                    </div>
                )}
            </div>
            <div className="flex flex-none flex-col gap-[6px] px-[10px] pb-[10px] pt-[8px]">
                {quote != null && <Quote text={quote} openKey={`${blockId}:staged`} staged />}
                {askError != null && askError.tab === tabKey && (
                    <div
                        data-rail-ask-callerror
                        role="alert"
                        className="rounded-[8px] border border-error/40 bg-error/10 px-[9px] py-[6px] text-[11.5px] leading-[16px] text-error-soft"
                    >
                        Could not ask: {askError.text}
                    </div>
                )}
                <div
                    data-rail-ask-box
                    // a press on the frame around the words is a press on the box
                    onMouseDown={(e) => {
                        if (e.target === e.currentTarget && !locked) {
                            e.preventDefault();
                            box.current?.focus({ preventScroll: true });
                        }
                    }}
                    className="flex cursor-text items-end gap-2 rounded-[14px] border border-edge-mid bg-surface-raised py-[7px] pl-[12px] pr-[8px] shadow-popover-soft transition-colors duration-[140ms] focus-within:border-edge-strong motion-reduce:transition-none"
                >
                    <motion.div
                        initial={false}
                        animate={{ height: boxH ?? "auto" }}
                        transition={reduce ? { duration: 0 } : MOTION.spring}
                        className="flex min-w-0 flex-1 flex-col justify-end overflow-hidden"
                    >
                        <textarea
                            ref={box}
                            data-rail-ask-input
                            aria-label="Side chat"
                            rows={1}
                            value={draft}
                            disabled={locked}
                            placeholder={
                                locked
                                    ? "Waiting for the answer…"
                                    : quote != null
                                      ? "Ask about this passage…"
                                      : chat == null
                                        ? "Ask a quick question…"
                                        : "Follow up…"
                            }
                            onChange={(e) => setDraft(e.target.value)}
                            onKeyDown={onKeyDown}
                            className="block max-h-[140px] min-h-[28px] w-full flex-none resize-none bg-transparent py-[4px] text-[14px] leading-[20px] text-primary outline-none [scrollbar-width:thin] field-sizing-content placeholder:text-muted disabled:cursor-default disabled:opacity-60"
                        />
                    </motion.div>
                    <button
                        type="button"
                        data-rail-ask-send
                        title="Ask (Enter)"
                        aria-label="Ask"
                        disabled={locked || draft.trim() === ""}
                        onClick={() => void send()}
                        className="flex h-[28px] w-[28px] flex-none cursor-pointer items-center justify-center rounded-[8px] bg-accent text-background shadow-inset-highlight transition-opacity duration-[140ms] hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised disabled:cursor-default disabled:opacity-40 disabled:hover:opacity-40 motion-reduce:transition-none"
                    >
                        <CornerDownLeft size={16} strokeWidth={2} aria-hidden />
                    </button>
                </div>
            </div>
        </div>
    );
}

// the new tab before its first question, and the way back to the tab closed last
function NoMessages({ blockId, reopen }: { blockId: string; reopen: SideChatThread | undefined }) {
    return (
        <div
            data-rail-ask-none
            className="m-auto flex min-w-0 max-w-full flex-col items-center gap-[10px] text-[13px] text-muted"
        >
            <MessageCircle size={22} strokeWidth={1.6} aria-hidden />
            <span>No messages yet</span>
            {reopen != null && (
                <button
                    type="button"
                    data-rail-ask-reopen
                    title={chatTitle(reopen)}
                    onClick={() => openSideChat(blockId, reopen.id)}
                    className="h-[28px] max-w-[min(280px,100%)] cursor-pointer truncate rounded-[8px] border border-edge-mid px-[10px] text-[12px] text-secondary outline-none hover:bg-surface-hover hover:text-primary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                >
                    Reopen “{chatTitle(reopen)}”
                </button>
            )}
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

// one question: its quote, the question in Chat's bubble on the right (a /btw chat's first wears the /btw tag over it),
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
        <div data-rail-ask-turn={msg.id} data-state={msg.state} className="flex min-w-0 flex-col gap-[8px]">
            {msg.quote != null && msg.quote !== "" && <Quote text={msg.quote} openKey={`${blockId}:${msg.id}`} />}
            <div className="flex min-w-0 max-w-[88%] flex-col items-end gap-[3px] self-end">
                {btw && (
                    <span data-rail-ask-btw className="font-mono text-[10.5px] leading-[14px] text-muted">
                        /btw
                    </span>
                )}
                <div
                    data-rail-ask-question
                    className={cn(youBubbleBox(), "min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]")}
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
                                className={cn("min-w-0 whitespace-pre-wrap break-words", CHAT_PROSE)}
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
                                    className={cn("min-w-0 break-words [&_p]:whitespace-pre-wrap", CHAT_PROSE)}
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
