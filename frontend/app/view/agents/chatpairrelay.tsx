// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A pair's relayed prompt in Chat (docs/superpowers/specs/2026-11-26-chat-pair-relay-design.md; boards F and G of
// .superpowers/design/chat-pair-relay): each message the pair relayed is its sender's turn, a card on the right naming
// the sender (a press opens its conversation), its time, the line it answers and its text whole, its arc-judge or
// arc-pair fence drawn as Chat's card; your own words relayed are your bubble; arcterm's brief is one folded line and the
// end notice one line. What the prompt holds is the pure parser's (pairrelay.ts).

import { springReveal, turnTransition } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { openOrPeek } from "@/app/view/jarvis/openref";
import { cn, fireAndForget } from "@/util/util";
import { atom, useAtomValue } from "jotai";
import { ArrowLeftRight, ArrowUpRight, ChevronRight, CornerDownRight, Hammer, MailOpen, Scale } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { AgentsViewModel } from "./agents";
import { FOCUS_RING } from "./chatbrainstormparts";
import { StepsPart } from "./chatsteplistview";
import { CodeBlock } from "./codeblock";
import { CouncilText } from "./councilchat";
import { cardOpen, foldedPreview } from "./judgefold";
import { setCardChoice, useCardChoice } from "./judgefoldstore";
import { MarkdownMessage } from "./markdownmessage";
import type { WithheldReply } from "./pairmark";
import {
    briefJudges,
    clockOf,
    liveBriefJudges,
    liveSenderName,
    relayPartKey,
    relaySenderTab,
    relaySenderTabIn,
    type PairRelay,
    type RelayMessage,
} from "./pairrelay";
import {
    markPairSeenThrough,
    markPairUnreadFrom,
    markRelaySeen,
    markRelayUnread,
    usePairOf,
    useRelayPairs,
} from "./pairstore";

const NO_AGENTS = atom<{ id: string; name: string }[]>([]);

// the cockpit's roster, for the names its rows show now; none without a model
function useRoster(model: AgentsViewModel | undefined): readonly { id: string; name: string }[] {
    return useAtomValue(model?.agentsAtom ?? NO_AGENTS);
}

export function PairRelayView({
    relay,
    itemKey,
    model,
    agentTabId,
    proseClass,
    newestCard = null,
}: {
    relay: PairRelay;
    itemKey: string;
    model?: AgentsViewModel;
    agentTabId: string | null;
    proseClass: string;
    // the place of the conversation's newest reply card among this relay's messages (judgefold.ts newestReplyCard), null
    // when it is in another relay: that card is open by default and every other folded
    newestCard?: number | null;
}) {
    const pair = usePairOf(agentTabId)?.pair ?? null;
    // the pairs to name senders from: the live one, then the ended ones, as a relay outlives its pair
    const namePairs = useRelayPairs(agentTabId);
    const roster = useRoster(model);
    if (relay.kind === "ended") {
        return <EndedLine commands={relay.commands} />;
    }
    if (relay.kind === "judgeBrief") {
        return (
            <div data-chat-relay="judgeBrief" className="flex w-full flex-col items-end gap-[14px]">
                <BriefLine text={relay.brief} what={`arcterm made this agent the judge of ${relay.workerName}`} />
                {relay.reply != null ? (
                    <ReplyCard
                        msg={relay.reply}
                        partKey={relayPartKey(itemKey, 0)}
                        tabId={relay.workerTab}
                        model={model}
                        proseClass={proseClass}
                    />
                ) : null}
            </div>
        );
    }
    const first = relay.messages[0]?.time;
    return (
        <div data-chat-relay="relay" className="flex w-full flex-col items-end gap-[14px]">
            {relay.brief != null ? (
                <BriefLine
                    text={relay.brief}
                    what={`arcterm paired this agent with ${liveBriefJudges(briefJudges(relay.brief), namePairs, roster).join(", ")}${first != null ? ` · ${first}` : ""}`}
                />
            ) : null}
            {relay.messages.map((msg, n) =>
                msg.from === "person" ? (
                    <YouRow key={n} msg={msg} />
                ) : msg.from === "arcterm" ? (
                    <ArctermRow key={n} msg={msg} proseClass={proseClass} />
                ) : (
                    <ReplyCard
                        key={n}
                        msg={msg}
                        partKey={relayPartKey(itemKey, n)}
                        tabId={relaySenderTabIn(namePairs, msg)}
                        read={relayRead(pair?.id ?? null, relaySenderTab(pair, msg), msg)}
                        model={model}
                        proseClass={proseClass}
                        foldOpen={n === newestCard}
                    />
                )
            )}
        </div>
    );
}

function useFold(): [boolean, () => void] {
    const [open, setOpen] = useState(false);
    return [open, () => setOpen((o) => !o)];
}

// opens and folds on the no-bounce spring, as every Chat part that changes shape
function Reveal({ open, className, children }: { open: boolean; className?: string; children: ReactNode }) {
    const reveal = usePartMotion(springReveal);
    return (
        <AnimatePresence initial={false}>
            {open ? (
                // -clip, not -hidden: a code block inside (the relayed text, the brief) pins its head to Chat's scroller,
                // not to this box (codeblock.tsx)
                <motion.div key="open" {...reveal} className={cn("overflow-clip", className)}>
                    {children}
                </motion.div>
            ) : null}
        </AnimatePresence>
    );
}

function Chevron({ open }: { open: boolean }) {
    return (
        <ChevronRight
            size={12}
            strokeWidth={2}
            aria-hidden
            style={turnTransition}
            className={cn("flex-none transition-transform motion-reduce:transition-none", open && "rotate-90")}
        />
    );
}

function QuoteRow({ text }: { text: string }) {
    return (
        <div
            data-chat-relay-quote
            className="flex min-w-0 items-start gap-[6px] text-[12.5px] leading-[1.45] text-muted"
        >
            <CornerDownRight size={12} strokeWidth={2} aria-hidden className="mt-[3px] flex-none" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{text}</span>
        </div>
    );
}

// a judge's or the working agent's reply: its turn, on the right since it comes in, wide enough for its fence card
function ReplyCard({
    msg,
    partKey,
    tabId,
    model,
    proseClass,
    read = null,
    withheld = false,
    foldOpen = null,
}: {
    msg: RelayMessage;
    partKey: string;
    tabId: string | null;
    model?: AgentsViewModel;
    proseClass: string;
    // the card folds to its head and one line of its text (judgefold.ts): open by default or not; null, it never folds
    foldOpen?: boolean | null;
    // a judge's reply of a live pair: on screen it counts as read there, and Mark unread counts it new again
    read?: PairRead | null;
    // a reply the pair kept from the working agent: drawn from the pair, it says so and has no relayed text to show
    withheld?: boolean;
}) {
    const [raw, toggleRaw] = useFold();
    const choice = useCardChoice(partKey);
    const foldable = foldOpen != null && msg.text !== "";
    const open = !foldable || cardOpen(choice, foldOpen);
    const toggleOpen = () => setCardChoice(partKey, !open);
    const shown = liveSenderName(msg.name, tabId, useRoster(model));
    const headRef = useRef<HTMLDivElement>(null);
    useSeenOnScreen(headRef, read);
    const role = msg.from === "judge" ? "judge" : "working agent";
    const Icon = msg.from === "judge" ? Scale : Hammer;
    const name = (
        <span data-chat-relay-name title={shown} className="min-w-0 truncate font-medium text-primary">
            {shown}
        </span>
    );
    return (
        <section
            data-chat-relay-msg={msg.from}
            aria-label={`Reply from the ${role} ${shown}`}
            data-chat-relay-withheld={withheld ? "" : undefined}
            // a judge's reply pins and lists in the working agent's Chat beside your prompts (chatconversation.tsx)
            data-user-prompt={msg.from === "judge" && msg.text !== "" ? "" : undefined}
            // a judge's card is tinted blue, with a blue ⚖, wherever it is: its round's session sits on the same tint
            // (pairmark.ts `tinted`)
            className={cn(
                "group/relay flex w-[88%] min-w-0 flex-col gap-[10px] rounded-[12px] border border-edge-mid px-[14px] pb-[14px] pt-[10px]",
                msg.from === "judge" && "bg-accentbg"
            )}
        >
            <div ref={headRef} className="flex min-w-0 items-center gap-2 text-[12.5px]">
                <span
                    aria-hidden
                    className={cn(
                        "flex h-[22px] w-[22px] flex-none items-center justify-center rounded-[6px] bg-surface-raised",
                        msg.from === "judge" ? "text-accent" : "text-secondary"
                    )}
                >
                    <Icon size={13} strokeWidth={1.8} />
                </span>
                {tabId != null && model != null ? (
                    <button
                        type="button"
                        data-chat-relay-open
                        title={`Open ${shown}'s conversation`}
                        onClick={(e) => fireAndForget(() => openOrPeek(model, { kind: "agent", tabId }, e))}
                        className={cn(
                            FOCUS_RING,
                            "group flex min-w-0 cursor-pointer items-center gap-[6px] rounded-[4px] border-0 bg-transparent p-0 text-left"
                        )}
                    >
                        {name}
                        <ArrowUpRight
                            size={12}
                            strokeWidth={2}
                            aria-hidden
                            className="flex-none text-muted group-hover:text-primary"
                        />
                    </button>
                ) : (
                    name
                )}
                <span className="flex-none text-[11.5px] text-muted">
                    {role} · {withheld ? "not sent to the agent" : "replied"}
                </span>
                <span className="ml-auto flex flex-none items-center gap-2">
                    {read != null ? <UnreadButton read={read} /> : null}
                    {msg.time != null ? (
                        <span className="text-[11.5px] tabular-nums text-muted">{msg.time}</span>
                    ) : null}
                    {foldable ? (
                        <button
                            type="button"
                            data-chat-relay-fold
                            aria-expanded={open}
                            aria-label={open ? "Fold this reply" : "Open this reply"}
                            title={open ? "Fold this reply" : "Open this reply"}
                            onClick={toggleOpen}
                            className={cn(
                                FOCUS_RING,
                                "flex size-[20px] flex-none cursor-pointer items-center justify-center rounded-[4px] border-0 bg-transparent p-0 text-muted hover:bg-surface-hover hover:text-primary"
                            )}
                        >
                            <Chevron open={open} />
                        </button>
                    ) : null}
                </span>
            </div>
            {foldable ? (
                // folded, one line of the text stands in for it, and a press on it opens the card
                <Reveal open={!open}>
                    <button
                        type="button"
                        data-chat-relay-preview
                        onClick={toggleOpen}
                        className={cn(
                            FOCUS_RING,
                            "block w-full min-w-0 cursor-pointer truncate rounded-[4px] border-0 bg-transparent p-0 text-left text-[12.5px] leading-[1.5] text-muted hover:text-secondary"
                        )}
                    >
                        {foldedPreview(msg.text) || "…"}
                    </button>
                </Reveal>
            ) : null}
            <FoldBody foldable={foldable} open={open}>
                {msg.quote != null ? <QuoteRow text={msg.quote} /> : null}
                {msg.text !== "" ? (
                    // the prose part a fence card in it finds its place by (placePairLists keys it the same)
                    <StepsPart partKey={partKey}>
                        <CouncilText text={msg.text} className={proseClass} refs commands sections />
                    </StepsPart>
                ) : null}
                {withheld ? (
                    <div data-chat-relay-withheld-note className="text-[11.5px] leading-[1.45] text-muted">
                        The pair paused on this reply, so arcterm kept it from the agent: a new turn would only restart
                        the exchange.
                    </div>
                ) : (
                    <div className="flex flex-col">
                        <button
                            type="button"
                            data-chat-relay-raw-toggle
                            aria-expanded={raw}
                            onClick={toggleRaw}
                            className="flex cursor-pointer items-center gap-[4px] self-start rounded-[4px] border-0 bg-transparent p-0 text-[11.5px] text-muted outline-none hover:text-secondary focus-visible:ring-2 focus-visible:ring-accent"
                        >
                            <Chevron open={raw} />
                            <span>Text as relayed</span>
                        </button>
                        <Reveal open={raw}>
                            <div data-chat-relay-raw className="pt-[8px]">
                                <CodeBlock code={msg.raw} lang="text" />
                            </div>
                        </Reveal>
                    </div>
                )}
            </FoldBody>
        </section>
    );
}

// a card's body: as it is for a card that never folds, else opening and folding on the spring (Reveal), its parts kept
// apart by the card's own gap
function FoldBody({ foldable, open, children }: { foldable: boolean; open: boolean; children: ReactNode }) {
    if (!foldable) {
        return <>{children}</>;
    }
    return (
        <Reveal open={open} className="flex flex-col gap-[10px]">
            {children}
        </Reveal>
    );
}

/** What a judge reply in the working agent's Chat does to its pair's new-message count: `key` names it (the hook re-arms
 *  when it changes), `seen` counts it read, `unread` counts it and everything after it new again. */
export type PairRead = { key: string; seen: () => Promise<void> | void; unread: () => Promise<void> | void };

// a relayed judge reply's read handle: none without its pair or its judge's tab
function relayRead(pairId: string | null, judgeTab: string | null, msg: RelayMessage): PairRead | null {
    if (msg.from !== "judge" || pairId == null || judgeTab == null) {
        return null;
    }
    const { time, raw } = msg;
    return {
        key: `${pairId}:${judgeTab}:${time ?? ""}:${raw.length}`,
        seen: () => markRelaySeen(pairId, judgeTab, time, raw),
        unread: () => markRelayUnread(pairId, judgeTab, time, raw),
    };
}

// A judge's reply in the working agent's Chat is read once its head comes on screen, with the window in front: the pair's
// new-message count drops by it as the person scrolls. Another surface hides the Agent one (display: none), so its cards
// never intersect there. Once is enough: the seen count only rises (Mark unread holds it down, pairstore.ts).
function useSeenOnScreen(ref: RefObject<HTMLElement | null>, read: PairRead | null): void {
    const latest = useRef(read);
    latest.current = read;
    const key = read?.key ?? null;
    useEffect(() => {
        const el = ref.current;
        if (el == null || key == null || typeof IntersectionObserver === "undefined") {
            return;
        }
        let onScreen = false;
        const mark = () => {
            const now = latest.current;
            if (onScreen && document.visibilityState === "visible" && now != null) {
                stop();
                fireAndForget(async () => {
                    await now.seen();
                });
            }
        };
        const observer = new IntersectionObserver((seen) => {
            onScreen = seen.some((s) => s.isIntersecting);
            mark();
        });
        // a card already on screen while the window was in the back is read when the window comes to the front
        const stop = () => {
            observer.disconnect();
            document.removeEventListener("visibilitychange", mark);
        };
        observer.observe(el);
        document.addEventListener("visibilitychange", mark);
        return stop;
    }, [ref, key]);
}

// Mark unread: this reply and every later message of the pair count new again on the ⚖ line. Shown on the card's hover or
// focus inside it, as the other quiet actions of a Chat card
function UnreadButton({ read }: { read: PairRead }) {
    return (
        <button
            type="button"
            data-chat-relay-unread
            title="Mark unread from here"
            aria-label="Mark unread from here"
            onClick={() =>
                fireAndForget(async () => {
                    await read.unread();
                })
            }
            className={cn(
                FOCUS_RING,
                "flex h-[20px] w-[20px] cursor-pointer items-center justify-center rounded-[5px] border-0 bg-transparent p-0 text-muted",
                "opacity-0 transition-opacity hover:bg-hover hover:text-primary focus-visible:opacity-100 group-hover/relay:opacity-100 motion-reduce:transition-none"
            )}
        >
            <MailOpen size={13} strokeWidth={1.8} aria-hidden />
        </button>
    );
}

/** A judge reply the pair kept from the working agent, drawn in that agent's Chat under the reply it answers, as the
 *  relayed ones are: on the right, inside the round's bar. `seenThrough` and `index` are its place in the pair's
 *  messages (pairmark.ts WithheldReply). */
export function WithheldReplyCard({
    reply,
    judgeName,
    model,
    proseClass,
}: {
    reply: WithheldReply;
    judgeName: string;
    model?: AgentsViewModel;
    proseClass: string;
}) {
    const { pairId, message: m, index, seenThrough } = reply;
    const msg: RelayMessage = {
        from: "judge",
        name: judgeName,
        time: clockOf(m.ts),
        quote: m.quote !== "" ? m.quote : null,
        answers: null,
        text: m.text,
        raw: m.text,
    };
    const read: PairRead = {
        key: `${pairId}:${m.id}`,
        seen: () => markPairSeenThrough(pairId, seenThrough),
        unread: () => markPairUnreadFrom(pairId, index),
    };
    return (
        <div data-chat-relay="withheld" className="flex w-full flex-col items-end">
            <ReplyCard
                msg={msg}
                partKey={`withheld:${pairId}:${m.id}`}
                tabId={m.tab || null}
                model={model}
                proseClass={proseClass}
                read={read}
                withheld
                foldOpen
            />
        </div>
    );
}

// your own words the pair relayed: your bubble, saying where they went
function YouRow({ msg }: { msg: RelayMessage }) {
    const where = msg.answers != null ? `answered A${msg.answers} in the pair` : "in the pair";
    return (
        <div data-chat-relay-msg="person" className="flex max-w-[75%] flex-col items-end gap-[4px]">
            {msg.quote != null ? <QuoteRow text={msg.quote} /> : null}
            <div className="rounded-[16px] bg-surface-raised px-[14px] py-[9px] text-[13.5px] leading-[1.55] text-primary [overflow-wrap:anywhere]">
                {msg.text}
            </div>
            <div className="text-[11.5px] tabular-nums text-muted">
                You, {where}
                {msg.time != null ? ` · ${msg.time}` : ""}
            </div>
        </div>
    );
}

// a part arcterm itself relayed: its text whole, as a sent card draws one
function ArctermRow({ msg, proseClass }: { msg: RelayMessage; proseClass: string }) {
    return (
        <div
            data-chat-relay-msg="arcterm"
            className="flex max-w-[75%] flex-col gap-[6px] rounded-[12px] border border-edge-mid px-[14px] py-[9px]"
        >
            <span className="text-[12.5px] font-medium text-primary">arcterm</span>
            <CouncilText text={msg.text} className={proseClass} />
        </div>
    );
}

// a brief arcterm wrote for the agent, not a message: one line, the brief behind it. Drawn without the fence cards, so
// its arc-pair or arc-judge example stays an example
function BriefLine({ text, what }: { text: string; what: string }) {
    const [open, toggle] = useFold();
    return (
        <div
            data-chat-relay-brief
            data-chat-relay-brief-open={open ? "" : undefined}
            className="flex w-full flex-col items-end"
        >
            <button
                type="button"
                data-chat-relay-brief-toggle
                aria-expanded={open}
                onClick={toggle}
                className="flex max-w-full cursor-pointer items-center gap-[6px] rounded-[4px] border-0 bg-transparent p-0 text-[12px] text-muted outline-none hover:text-secondary focus-visible:ring-2 focus-visible:ring-accent"
            >
                <ArrowLeftRight size={12} strokeWidth={2} aria-hidden className="flex-none" />
                <span className="min-w-0 [overflow-wrap:anywhere]">{what} ·</span>
                <span className="text-secondary">{open ? "Hide the brief" : "Brief"}</span>
                <Chevron open={open} />
            </button>
            <Reveal open={open} className="w-full">
                <div
                    data-chat-relay-brief-text
                    className="ml-auto mt-[8px] max-w-[88%] rounded-[10px] bg-surface px-[14px] py-[12px]"
                >
                    <MarkdownMessage
                        text={text}
                        className="min-w-0 break-words text-[13px] leading-[1.6] text-ink-mid"
                    />
                </div>
            </Reveal>
        </div>
    );
}

function EndedLine({ commands }: { commands: string[] }) {
    return (
        <div data-chat-relay="ended" className="flex flex-col items-end gap-[4px] text-[12px] text-muted">
            <span className="flex items-center gap-[6px]">
                <ArrowLeftRight size={12} strokeWidth={2} aria-hidden className="flex-none" />
                The pair ended
            </span>
            {commands.map((c) => (
                <span key={c} className="[overflow-wrap:anywhere]">
                    <code className="font-mono text-[11.5px] text-code-inline">{c}</code> may run now
                </span>
            ))}
        </div>
    );
}
