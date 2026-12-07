// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Agent panel's Ask tab (Ask privately; docs/superpowers/specs/2026-12-08-ask-in-side-chat-design.md, canvas
// rail-ask-side-chat): questions about a passage of Chat that the agent is never sent. wavesrv runs each one as a
// fresh sonnet call and keeps the thread (pkg/sidechat); the store (sidechatstore.ts) folds its events in, and this
// pane only draws the thread and sends the next question. Each question is shown under its own quote, the answer
// streams in as plain text with its one button (Into the chat box), a turn that failed is one red line with no Retry
// (asking again is typing again), and the box at the bottom is locked while a turn runs. A passage staged above the box
// leaves by being sent, or by Esc in the empty box (escTakesQuoteBack). Not a wide tab: the rail keeps its own 300px.

import { KeyCap } from "@/app/element/keycap";
import { globalStore } from "@/app/store/jotaiStore";
import { cn } from "@/util/util";
import { atom, useAtom, useAtomValue, type PrimitiveAtom } from "jotai";
import { atomFamily } from "jotai/utils";
import { CircleAlert, CornerDownRight } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { AgentVM } from "./agentsviewmodel";
import { appendToChatBox, hasChatBox } from "./chatinsert";
import { entriesAtomFor } from "./livetranscriptatoms";
import { canInsert, escTakesQuoteBack, quotePill, stateLine, threadBusy, turnLines } from "./sidechatmodel";
import { askSideChat, clearPendingQuote, usePendingQuote, useSideChatThread } from "./sidechatstore";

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

/** Whether a question of this block's side chat is on its way to wavesrv (no thread holds it yet). */
export function useAskSending(blockId: string | null | undefined): boolean {
    return useAtomValue(sendingFamily(blockId ?? ""));
}

export function RailAskPane({ agent }: { agent: AgentVM }) {
    const blockId = agent.blockId ?? "";
    const thread = useSideChatThread(blockId);
    const quote = usePendingQuote(blockId);
    const messages = thread?.messages ?? [];
    const busy = threadBusy(thread);
    const [draft, setDraft] = useAtom(draftFamily(blockId));
    const [sending, setSending] = useAtom(sendingFamily(blockId));
    // the ask itself failed (wavesrv unreachable, no block): no message was made for it, so this is the line for it
    const [askError, setAskError] = useState<string | null>(null);
    const locked = busy || sending;
    const box = useRef<HTMLTextAreaElement>(null);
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
            await askSideChat(blockId, text, turnLines(globalStore.get(entriesAtomFor(agent.id))));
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
    const hasBox = hasChatBox(agent.id);
    return (
        <div data-rail-ask={blockId} className="flex min-h-0 flex-1 flex-col">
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
                    <Turn key={m.id} msg={m} now={now} hasBox={hasBox} agentId={agent.id} />
                ))}
            </div>
            <div className="flex flex-none flex-col gap-[6px] border-t border-edge-faint px-[10px] pb-[10px] pt-[8px]">
                {quote != null && (
                    <div
                        data-rail-ask-quote
                        title={quote}
                        className="line-clamp-3 min-w-0 border-l-2 border-edge-strong pl-[8px] text-[11.5px] leading-[16px] text-muted"
                    >
                        {quotePill(quote)}
                    </div>
                )}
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

// one question: its quote, the question in an accent bubble on the right, and what answered it
function Turn({ msg, now, hasBox, agentId }: { msg: SideChatMessage; now: number; hasBox: boolean; agentId: string }) {
    const failed = msg.state === "failed";
    const answer = msg.answer ?? "";
    const line = stateLine(msg, now);
    const streaming = msg.state === "answering";
    const insertable = msg.state === "done" && answer.trim() !== "";
    return (
        <div data-rail-ask-turn={msg.id} data-state={msg.state} className="flex min-w-0 flex-col gap-[6px]">
            {msg.quote != null && msg.quote !== "" && (
                <div
                    data-rail-ask-turn-quote
                    title={msg.quote}
                    className="line-clamp-3 border-l-2 border-edge-strong pl-[8px] text-[11.5px] leading-[16px] text-muted"
                >
                    {quotePill(msg.quote)}
                </div>
            )}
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
                    {(answer !== "" || streaming) && (
                        <div
                            data-rail-ask-text
                            className="min-w-0 whitespace-pre-wrap break-words text-[12.5px] leading-[18px] text-primary"
                        >
                            {answer}
                            {streaming && (
                                <span
                                    aria-hidden
                                    data-rail-ask-caret
                                    className="pulse-dot-slow ml-[2px] inline-block h-[13px] w-[2px] translate-y-[2px] rounded-[1px] bg-working"
                                />
                            )}
                        </div>
                    )}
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
                    {insertable && <InsertButton msg={msg} hasBox={hasBox} agentId={agentId} />}
                </div>
            )}
        </div>
    );
}

// The answer's one button: its text goes into the agent's chat box, after what is there, as a draft the person edits and
// sends themselves. Inert (not disabled: a disabled button shows no tooltip) while the agent has no chat box.
function InsertButton({ msg, hasBox, agentId }: { msg: SideChatMessage; hasBox: boolean; agentId: string }) {
    const on = canInsert(msg, hasBox);
    return (
        <button
            type="button"
            data-rail-ask-insert={msg.id}
            aria-disabled={!on}
            title={on ? "Put this answer in the chat box as a draft" : "This agent has no chat box open"}
            onClick={() => {
                if (on) {
                    appendToChatBox(agentId, msg.answer ?? "");
                }
            }}
            className={cn(
                "flex h-[24px] items-center gap-[5px] self-start rounded-[6px] border border-edge-mid bg-transparent px-[9px] text-[11.5px] outline-none focus-visible:ring-2 focus-visible:ring-accent",
                on
                    ? "cursor-pointer text-secondary hover:bg-surface-hover hover:text-primary"
                    : "cursor-default text-ink-faint"
            )}
        >
            <CornerDownRight size={13} aria-hidden className="flex-none" />
            Into the chat box
        </button>
    );
}
