// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The page of an agent on the person's other machine, in the Agent surface's centre (`peer` mode, agentcenter.ts). Its
// terminal stays on that machine: the page shows the agent's last few prompts and answers (its last answer alone from a
// harness or build that sends none), read when the page opens (unless one read in the same state stands), when a
// machine that sends its changes says the agent moved on or is heard from after a read it did not answer, and on Read
// again (from a machine that does not send its changes, and after a read that failed). It reads the ones before them
// when the person scrolls up to the oldest, and sends it the person's prompt as typed there, then waits for its answer
// while the page stays open (peerblockstore.ts).

import { MOTION, sentRise, springFoldHeight } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { formatChordString } from "@/util/keysym";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { ArrowUp, ChevronUp, Loader2, Monitor, RotateCw } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { showTerminal } from "./agentcenter";
import type { AgentsViewModel } from "./agents";
import { formatAgo } from "./agentsviewmodel";
import { RuntimeGlyph, SleepGlyph } from "./agenttree";
import type { ShownState } from "./bgactivity";
import { TaskNotificationRow } from "./narrationtimeline";
import { PeerAsk } from "./peerask";
import {
    peerAgentName,
    peerConversation,
    peerGoneAfterMs,
    peerReadFailure,
    peerReadView,
    peerStateWord,
    peerWantsOlder,
    sentEndNote,
    sentNote,
} from "./peerblock";
import {
    notePeerPage,
    peerAnswerAtom,
    peerListAtom,
    peerSelAtom,
    readPeerAnswer,
    readPeerOlder,
    sendToPeer,
    stopPeerWait,
    waitPeerAnswer,
    type PeerAnswerState,
} from "./peerblockstore";
import { PeerMessagesHost, PeerPrompt, PeerProse, PeerReply } from "./peermessage";
import { peerMessages, peerStepLists } from "./peerparts";
import { PeerPermission } from "./peerperm";
import { PeerRail } from "./peerrail";
import { peerPlaceAt, peerPlaceTop, savedPeerPlace, savePeerPlace, type MessageBox } from "./peerscrollplace";
import { isSentPrompt, peerDoing, withPeerTurn, withPromptsAsWritten } from "./peerturn";
import { followPeerTurn, peerTurnAtom } from "./peerturnstore";
import { pinnedLabel } from "./pinnedlabel";
import { PinnedPromptBar, usePinnedPrompt } from "./pinnedpromptbar";

export function PeerPane({ model }: { model: AgentsViewModel }) {
    const shown = useAtomValue(model.surfaceAtom) === "agent";
    const sel = useAtomValue(peerSelAtom);
    const list = useAtomValue(peerListAtom(sel?.machine ?? ""));
    const listed = sel == null ? null : (list.agents.find((a) => a.tabid === sel.tab) ?? null);
    // the agent as it was last listed: a machine that went quiet lists nobody, and one waking an agent leaves it out
    // until it is up
    const last = useRef<AgentInfo | null>(null);
    if (listed != null) {
        last.current = listed;
    }
    const agent = listed ?? (last.current?.tabid === sel?.tab ? last.current : null);
    // an agent the machine no longer lists leaves the centre to the terminal after a while (peerGoneAfterMs), unless the
    // machine went quiet: then the page stays and says so
    const gone = sel == null || (listed == null && list.err === "" && !list.reading);
    const goneAfter = agent == null ? 0 : peerGoneAfterMs(agent.state);
    useEffect(() => {
        if (!gone) {
            return;
        }
        const timer = setTimeout(showTerminal, goneAfter);
        return () => clearTimeout(timer);
    }, [gone, goneAfter]);
    // the turns of the agent on screen are read: as the page opens, and as the window or the surface comes back to it
    useEffect(() => {
        const look = () => notePeerPage(shown);
        look();
        window.addEventListener("focus", look);
        return () => {
            window.removeEventListener("focus", look);
            notePeerPage(false);
        };
    }, [shown, sel]);
    if (sel == null || agent == null) {
        return null;
    }
    return (
        <div className="flex min-h-0 min-w-0 flex-1">
            <PeerBody
                key={`${sel.machine}:${sel.tab}`}
                machine={sel.machine}
                agent={agent}
                offline={list.err !== ""}
                live={list.live === true}
                shown={shown}
            />
            <PeerRail machine={sel.machine} agent={agent} shown={shown} offline={list.err !== ""} />
        </div>
    );
}

// waiting: the page is looking for its answer
type Sent = { text: string; note: string; waiting: boolean; midTurn?: boolean };

function PeerBody({
    machine,
    agent,
    offline,
    live,
    shown,
}: {
    machine: string;
    agent: AgentInfo;
    offline: boolean;
    live: boolean;
    shown: boolean;
}) {
    const answer = useAtomValue(peerAnswerAtom(`${machine}:${agent.tabid}`));
    const [draft, setDraft] = useState("");
    const [sending, setSending] = useState(false);
    const [sent, setSent] = useState<Sent | null>(null);
    const [sendErr, setSendErr] = useState("");
    const boxRef = useRef<HTMLTextAreaElement>(null);
    const sentMotion = usePartMotion(sentRise);
    const alertMotion = usePartMotion(springFoldHeight);
    const errMotion = usePartMotion(springFoldHeight);
    const name = peerAgentName(agent);
    const asleep = agent.state === "sleeping";
    // the page takes the keyboard when it opens: the box is what it is for
    useEffect(() => boxRef.current?.focus({ preventScroll: true }), []);
    // a wait for an answer ends with the page
    useEffect(() => () => stopPeerWait(machine, agent.tabid), [machine, agent.tabid]);

    const canSend = !offline && !sending && draft.trim() !== "";
    const send = async () => {
        if (!canSend) {
            return;
        }
        const text = draft.trim();
        setSending(true);
        setSendErr("");
        try {
            const rtn = await sendToPeer(machine, agent.tabid, text);
            const midTurn = rtn?.midturn === true;
            setSent({ text, note: sentNote(midTurn), waiting: true, midTurn });
            setDraft("");
            setSending(false);
            if (rtn == null) {
                return;
            }
            const end = await waitPeerAnswer(machine, agent, rtn);
            if (end == null) {
                return;
            }
            // an answer is drawn in the conversation, read again with the prompt in it
            setSent((cur) =>
                cur?.text !== text
                    ? cur
                    : end === "answered"
                      ? null
                      : { text, note: sentEndNote(end, machine), waiting: false }
            );
        } catch (e) {
            setSendErr(String(e).replace(/^Error:\s*/, ""));
        } finally {
            setSending(false);
        }
    };
    const reading = answer == null || answer.reading;
    const { failed, canReread, knowsAnswer } = peerReadView({ err: answer?.err ?? "", reading, live, offline });
    const read = peerConversation(answer?.messages ?? [], answer?.answer ?? "");
    // its turn as it goes, from a machine that sends its changes; it stands until the read of the finished turn lands
    const inTurn = agent.state === "working" || agent.state === "asking";
    const follows = live && shown && !offline && inTurn && agent.harness === "claude";
    useEffect(() => (follows ? followPeerTurn(machine, agent.tabid) : undefined), [follows, machine, agent.tabid]);
    const followed = useAtomValue(peerTurnAtom(`${machine}:${agent.tabid}`));
    const turn = live && (inTurn || reading) ? followed : null;
    const convo = withPromptsAsWritten(withPeerTurn(read, turn));
    const doing = turn != null && agent.state === "working" && !offline ? peerDoing(turn) : null;
    // once a read brought the prompt just sent, the conversation draws it and only its note stays under it
    const sentRead = sent != null && isSentPrompt(convo.filter((m) => m.role === "user").at(-1)?.text, sent.text);
    // what the agent does says that it got the prompt: one line, not two. A prompt sent mid-turn still says it waits
    const noted = sent != null && !(sent.waiting && doing != null && (sentRead || !sent.midTurn));
    const scrollRef = useRef<HTMLDivElement>(null);
    const loadOlder = () => void readPeerOlder(machine, agent.tabid);
    const placeId = `${machine}:${agent.tabid}`;
    usePeerScroll(scrollRef, placeId, shown, answer, convo);
    // the prompt of the turn being read stays pinned to the top, as in Chat. `pins` is the text of each data-user-prompt
    // bubble, in document order; the bar gets no list of them, so it draws no counter: only the last messages are read
    const columnRef = useRef<HTMLDivElement>(null);
    const pinned = usePinnedPrompt(columnRef, "always");
    const messages = peerMessages(convo);
    const steps = peerStepLists(messages, agent.state);
    const labels = convo.map((m) => (m.role === "user" ? pinnedLabel(m.text) : null));
    const pins = labels.filter((l) => l != null);

    return (
        <div data-peer-pane={`${machine}:${agent.tabid}`} className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="flex h-[40px] flex-none items-center gap-[10px] border-b border-border px-[18px]">
                <span className="flex w-[14px] flex-none justify-center">
                    {asleep ? (
                        <SleepGlyph id={agent.tabid} runtime={agent.harness} />
                    ) : (
                        <RuntimeGlyph runtime={agent.harness} state={agent.state as ShownState} />
                    )}
                </span>
                <span title={name} className="min-w-0 truncate text-[14px] font-semibold text-primary">
                    {name}
                </span>
                <span className="min-w-0 shrink-[2] truncate text-[12px] text-muted">
                    {machine} · {offline ? "offline" : peerStateWord(agent.state)}
                </span>
                <span className="flex-1" />
                {canReread ? (
                    <button
                        type="button"
                        data-peer-reread
                        disabled={answer?.reading === true}
                        onClick={() => void readPeerAnswer(machine, agent, true)}
                        title="Read its last answer again"
                        className="flex h-[26px] flex-none cursor-pointer items-center gap-[6px] rounded-[6px] border border-edge-mid bg-surface-raised px-[10px] text-[12px] text-muted outline-none hover:border-edge-strong hover:bg-surface-hover focus-visible:ring-1 focus-visible:ring-accent disabled:cursor-default disabled:opacity-60"
                    >
                        <RotateCw size={12} strokeWidth={1.8} aria-hidden />
                        Read again
                    </button>
                ) : null}
            </div>

            <div
                ref={scrollRef}
                data-peer-scroll
                onScroll={(e) => {
                    keepPeerPlace(e.currentTarget, placeId);
                    if (
                        answer?.messages != null &&
                        peerWantsOlder(
                            e.currentTarget.scrollTop,
                            answer.before,
                            answer.older || answer.reading,
                            answer.olderErr !== ""
                        )
                    ) {
                        loadOlder();
                    }
                }}
                className="min-h-0 flex-1 overflow-y-auto px-[22px] [overflow-anchor:none]"
            >
                <div ref={columnRef} className="mx-auto flex w-full max-w-read flex-col gap-[14px] pt-[24px] pb-4">
                    {/* -mb cancels the gap the zero-height sticky row would add to the column */}
                    <PinnedPromptBar
                        rootRef={columnRef}
                        index={pinned}
                        text={pins[pinned]}
                        bg="bg-background"
                        className="-mb-[14px]"
                    />
                    {reading && !(answer?.answer ?? "") && convo.length === 0 ? (
                        <div className="flex flex-col gap-[10px]">
                            <div role="status" className="text-[12px] text-muted">
                                Reading from {machine}…
                            </div>
                            <div className="h-[10px] w-[86%] rounded-[4px] bg-surface-raised" />
                            <div className="h-[10px] w-[72%] rounded-[4px] bg-surface-raised" />
                            <div className="h-[10px] w-[64%] rounded-[4px] bg-surface-raised" />
                        </div>
                    ) : (
                        <>
                            <div className="flex items-center gap-[8px] text-[12px] text-muted">
                                <span>Last answer</span>
                                {answer?.answerTs ? (
                                    <>
                                        <span aria-hidden className="text-ink-faint">
                                            ·
                                        </span>
                                        <span className="tabular-nums">{formatAgo(Date.now() - answer.answerTs)}</span>
                                    </>
                                ) : null}
                                <span aria-hidden className="text-ink-faint">
                                    ·
                                </span>
                                <span className="font-mono text-[11px] text-ink-faint">{agent.tabid.slice(0, 8)}</span>
                            </div>
                            <motion.div
                                data-peer-answer
                                initial={{ opacity: 0 }}
                                animate={{
                                    opacity: 1,
                                    transition: { duration: MOTION.durMicro, ease: MOTION.easeFluid },
                                }}
                            >
                                <PeerMessagesHost machine={machine} steps={steps}>
                                    {convo.length > 0 ? (
                                        <div className="flex flex-col gap-[14px]">
                                            {answer?.messages != null ? (
                                                <OlderRow answer={answer} onLoad={loadOlder} />
                                            ) : null}
                                            {messages.map((message, i) => {
                                                const m = message.msg;
                                                if (m.role === "task") {
                                                    return (
                                                        <div
                                                            key={message.key}
                                                            data-peer-msg="task"
                                                            data-peer-msg-key={`${m.ts}:${m.role}`}
                                                        >
                                                            <TaskNotificationRow summary={m.text} status={m.status} />
                                                        </div>
                                                    );
                                                }
                                                return m.role === "user" ? (
                                                    <div
                                                        key={message.key}
                                                        data-peer-msg="user"
                                                        data-user-prompt={labels[i] != null ? "" : undefined}
                                                        data-peer-msg-key={`${m.ts}:${m.role}`}
                                                        className="flex max-w-[75%] flex-col items-end self-end"
                                                    >
                                                        <PeerPrompt text={m.text} machine={machine} />
                                                    </div>
                                                ) : (
                                                    <div
                                                        key={message.key}
                                                        data-peer-msg="assistant"
                                                        data-peer-msg-key={`${m.ts}:${m.role}`}
                                                    >
                                                        <PeerReply message={message} />
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ) : (answer?.answer ?? "") !== "" ? (
                                        <PeerProse text={answer?.answer ?? ""} />
                                    ) : knowsAnswer ? (
                                        <div className="text-[13px] text-muted">It has not answered yet.</div>
                                    ) : null}
                                </PeerMessagesHost>
                            </motion.div>
                        </>
                    )}
                    <AnimatePresence initial={false}>
                        {failed || offline ? (
                            <motion.div key="alert" {...alertMotion}>
                                <div
                                    role="alert"
                                    data-peer-alert
                                    className="flex flex-col gap-[8px] rounded-[8px] bg-errorbg px-[12px] py-[10px] text-[12px] leading-[1.5] text-primary"
                                >
                                    <span>
                                        {offline
                                            ? `${machine} stopped answering. Its turn may still be running there.`
                                            : peerReadFailure(machine, answer?.err ?? "", live)}
                                    </span>
                                </div>
                            </motion.div>
                        ) : null}
                    </AnimatePresence>
                    {agent.ask != null && !offline ? (
                        <PeerAsk key={agent.ask.askid} machine={machine} agent={agent} ask={agent.ask} />
                    ) : agent.perm != null && !offline ? (
                        <PeerPermission key={agent.perm.id} machine={machine} agent={agent} perm={agent.perm} />
                    ) : agent.state === "asking" && !offline ? (
                        <div data-peer-ask="terminal" className="text-[12px] text-warning">
                            It waits on you in its terminal on {machine}.
                        </div>
                    ) : null}
                    <AnimatePresence initial={false}>
                        {sent != null && (noted || !sentRead) ? (
                            <motion.div
                                key={sent.text}
                                {...sentMotion}
                                data-peer-sent
                                className="flex origin-bottom-right flex-col items-end gap-[6px] self-end"
                            >
                                {sentRead ? null : <PeerPrompt text={sent.text} machine={machine} />}
                                {noted ? (
                                    <div role="status" className="flex items-center gap-[6px] text-[11px] text-muted">
                                        {sent.waiting && doing == null ? (
                                            <Loader2
                                                size={11}
                                                strokeWidth={1.8}
                                                aria-hidden
                                                className="animate-spin motion-reduce:animate-none"
                                            />
                                        ) : null}
                                        {sent.note}
                                    </div>
                                ) : null}
                            </motion.div>
                        ) : null}
                    </AnimatePresence>
                    {doing != null ? (
                        <div
                            role="status"
                            data-peer-doing
                            className="flex min-w-0 items-center gap-[7px] text-[12px] text-muted"
                        >
                            <Loader2
                                size={12}
                                strokeWidth={1.8}
                                aria-hidden
                                className="flex-none animate-spin motion-reduce:animate-none"
                            />
                            <span className={cn("min-w-0 truncate", doing.mono && "font-mono text-[11.5px]")}>
                                {doing.text}
                            </span>
                        </div>
                    ) : null}
                    <div className="mt-[8px] flex items-center gap-[6px] text-[11px] text-ink-faint">
                        <Monitor size={12} strokeWidth={1.8} aria-hidden className="flex-none" />
                        <span>
                            Runs on {machine}: its terminal stays there. This page shows its last messages and sends it
                            prompts.
                        </span>
                    </div>
                </div>
            </div>

            <div className="flex-none px-[20px] pb-[18px]">
                <div className="mx-auto w-full max-w-read">
                    <AnimatePresence initial={false}>
                        {sendErr !== "" ? (
                            <motion.div key="send-err" {...errMotion}>
                                <div
                                    role="alert"
                                    data-peer-send-err
                                    className="px-[14px] pb-[6px] text-[12px] text-error"
                                >
                                    {sendErr}
                                </div>
                            </motion.div>
                        ) : null}
                    </AnimatePresence>
                    <div
                        className={cn(
                            "flex items-end gap-[8px] rounded-[22px] border py-[8px] pl-[16px] pr-[8px] shadow-popover-soft transition-colors duration-[140ms]",
                            offline ? "border-border bg-surface" : "border-edge-mid bg-surface-raised"
                        )}
                    >
                        <label htmlFor="peer-send-box" className="sr-only">
                            Prompt for {name} on {machine}
                        </label>
                        <textarea
                            id="peer-send-box"
                            ref={boxRef}
                            data-peer-send-box
                            rows={1}
                            value={draft}
                            disabled={offline}
                            onChange={(e) => setDraft(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                                    e.preventDefault();
                                    void send();
                                }
                            }}
                            placeholder={
                                offline ? `Cannot send while ${machine} is offline` : `Send to ${name} on ${machine}`
                            }
                            className="max-h-[160px] min-h-[30px] min-w-0 flex-1 resize-none bg-transparent py-[5px] text-[14px] leading-[20px] text-primary outline-none placeholder:text-ink-faint [field-sizing:content] disabled:cursor-default"
                        />
                        <button
                            type="button"
                            data-peer-send
                            disabled={!canSend}
                            onClick={() => void send()}
                            aria-label={sending ? `Sending to ${name}` : `Send to ${name} on ${machine}`}
                            title={`Send (${formatChordString("Enter")})`}
                            className={cn(
                                "flex h-[30px] w-[30px] flex-none items-center justify-center rounded-full outline-none focus-visible:ring-1 focus-visible:ring-accent",
                                canSend
                                    ? "cursor-pointer bg-accent text-background hover:bg-accenthover"
                                    : "cursor-default bg-surface-hover text-ink-faint"
                            )}
                        >
                            {sending ? (
                                <Loader2
                                    size={14}
                                    strokeWidth={2}
                                    aria-hidden
                                    className="animate-spin motion-reduce:animate-none"
                                />
                            ) : (
                                <ArrowUp size={14} strokeWidth={2} aria-hidden />
                            )}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}

// how far from the end still counts as reading the newest message
const NEAR_END_PX = 160;

function messageBoxes(el: HTMLElement): MessageBox[] {
    const top = el.getBoundingClientRect().top;
    return [...el.querySelectorAll<HTMLElement>("[data-peer-msg-key]")].map((m) => {
        const r = m.getBoundingClientRect();
        return { key: m.dataset.peerMsgKey, top: r.top - top, bottom: r.bottom - top };
    });
}

/** Keeps where the reader is on the page (peerscrollplace.ts). */
function keepPeerPlace(el: HTMLElement, id: string): void {
    // a hidden scroller has no height and reads as the top: not the reader's place
    if (el.clientHeight > 0) {
        savePeerPlace(id, peerPlaceAt(messageBoxes(el), el));
    }
}

// back to where the person left the page, or to its end when they left it there or what they read is gone
function toPeerPlace(el: HTMLElement, id: string): void {
    const place = savedPeerPlace(id);
    const top = place == null ? null : peerPlaceTop(place, messageBoxes(el), el.scrollTop);
    el.scrollTop = top ?? el.scrollHeight;
}

/** The page's scroll: it opens where the person left it, else at the end of the conversation, and follows the newest
 *  message while they are at the end; what they are reading stays in place when messages come after it or go in front. */
function usePeerScroll(
    ref: React.RefObject<HTMLDivElement | null>,
    id: string,
    shown: boolean,
    answer: PeerAnswerState | null,
    convo: readonly SessionPeekMessage[]
) {
    const prev = useRef<{ end: string; first: string; oldest: number; height: number } | null>(null);
    // the newest message and the oldest: a new newest is a fresh read, a new oldest with the same newest is an older page
    // (its length too: a reply being written grows)
    const end = `${answer?.answerTs ?? 0}:${answer?.messages == null ? "-" : "m"}:${convo.at(-1)?.ts ?? 0}:${convo.length}:${convo.at(-1)?.text.length ?? 0}`;
    const oldest = convo[0]?.ts ?? 0;
    const first = convo.length > 0 ? `${oldest}:${convo.length}` : "";
    useLayoutEffect(() => {
        const el = ref.current;
        // laid out again when the surface comes back
        if (el == null || !shown) {
            prev.current = null;
            return;
        }
        const was = prev.current;
        if (was == null || was.first === "") {
            toPeerPlace(el, id);
        } else if (was.end !== end) {
            if (was.height - el.scrollTop - el.clientHeight < NEAR_END_PX) {
                el.scrollTop = el.scrollHeight;
            } else if (was.oldest !== oldest) {
                // more was said than one read holds, so the messages were replaced
                toPeerPlace(el, id);
            }
        } else if (was.first !== first) {
            el.scrollTop += el.scrollHeight - was.height;
        }
        prev.current = { end, first, oldest, height: el.scrollHeight };
    }, [ref, id, shown, end, first, oldest]);
}

/** The row above the oldest message shown: the way to the messages before it (scrolling up to it reads them too), the
 *  read on its way, why it failed, or the start of the conversation. One height in every state, so nothing under it
 *  moves when it changes. */
function OlderRow({ answer, onLoad }: { answer: PeerAnswerState; onLoad: () => void }) {
    const row = "flex h-[26px] items-center justify-center gap-[6px] text-[12px]";
    if (answer.older) {
        return (
            <div role="status" data-peer-older="reading" className={cn(row, "text-muted")}>
                <Loader2 size={12} strokeWidth={1.8} aria-hidden className="animate-spin motion-reduce:animate-none" />
                Reading earlier messages…
            </div>
        );
    }
    if (answer.olderErr !== "") {
        return (
            <div role="alert" data-peer-older="failed" className={cn(row, "text-error")}>
                <span className="min-w-0 truncate" title={answer.olderErr}>
                    Could not read earlier messages: {answer.olderErr}
                </span>
                <button
                    type="button"
                    onClick={onLoad}
                    className="flex-none cursor-pointer rounded-[4px] px-[4px] text-muted underline outline-none hover:text-primary focus-visible:ring-1 focus-visible:ring-accent"
                >
                    Try again
                </button>
            </div>
        );
    }
    if (answer.before > 0) {
        return (
            <div className={row}>
                <button
                    type="button"
                    data-peer-older="more"
                    onClick={onLoad}
                    className="flex h-[26px] cursor-pointer items-center gap-[6px] rounded-[6px] px-[10px] text-muted outline-none hover:bg-surface-hover hover:text-primary focus-visible:ring-1 focus-visible:ring-accent"
                >
                    <ChevronUp size={12} strokeWidth={1.8} aria-hidden />
                    Earlier messages
                </button>
            </div>
        );
    }
    return (
        <div data-peer-older="start" className={cn(row, "text-ink-faint")}>
            Start of the conversation
        </div>
    );
}
