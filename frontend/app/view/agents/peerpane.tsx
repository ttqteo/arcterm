// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The page of an agent on the person's other machine, in the Agent surface's centre (`peer` mode, agentcenter.ts). Its
// terminal stays on that machine: the page shows the agent's last answer, read when the page opens (unless one read in
// the same state stands) and on Read again, and sends it the person's prompt as typed there (peerblockstore.ts).

import { MOTION, sentRise, springFoldHeight } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { formatChordString } from "@/util/keysym";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { ArrowUp, Loader2, Monitor, RotateCw } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { showTerminal } from "./agentcenter";
import { formatAgo } from "./agentsviewmodel";
import { RuntimeGlyph, SleepGlyph } from "./agenttree";
import type { ShownState } from "./bgactivity";
import { youBubbleBox } from "./chatconversation";
import { MarkdownMessage } from "./markdownmessage";
import { peerAgentName, peerStateWord, sentNote } from "./peerblock";
import { peerAnswerAtom, peerListAtom, peerSelAtom, readPeerAnswer, sendToPeer } from "./peerblockstore";

export function PeerPane() {
    const sel = useAtomValue(peerSelAtom);
    const list = useAtomValue(peerListAtom(sel?.machine ?? ""));
    const agent = sel == null ? null : (list.agents.find((a) => a.tabid === sel.tab) ?? null);
    // an agent the machine no longer lists (closed there) leaves the centre to the terminal, unless the machine went
    // quiet: then the page stays and says so
    const gone = sel == null || (agent == null && list.err === "" && !list.reading);
    useEffect(() => {
        if (gone) {
            showTerminal();
        }
    }, [gone]);
    if (sel == null || agent == null) {
        return null;
    }
    return <PeerBody key={`${sel.machine}:${sel.tab}`} machine={sel.machine} agent={agent} offline={list.err !== ""} />;
}

type Sent = { text: string; note: string };

function PeerBody({ machine, agent, offline }: { machine: string; agent: AgentInfo; offline: boolean }) {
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
            setSent({ text, note: sentNote(rtn?.midturn === true) });
            setDraft("");
        } catch (e) {
            setSendErr(String(e).replace(/^Error:\s*/, ""));
        } finally {
            setSending(false);
        }
    };
    const reading = answer == null || answer.reading;
    const failed = answer != null && answer.err !== "" && !answer.reading;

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
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-[22px]">
                <div className="mx-auto flex w-full max-w-[760px] flex-col gap-[14px] pt-[24px] pb-4">
                    {reading && !(answer?.answer ?? "") ? (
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
                                key={answer?.answerTs ?? 0}
                                data-peer-answer
                                initial={{ opacity: 0 }}
                                animate={{
                                    opacity: 1,
                                    transition: { duration: MOTION.durMicro, ease: MOTION.easeFluid },
                                }}
                            >
                                {(answer?.answer ?? "") !== "" ? (
                                    <MarkdownMessage text={answer?.answer ?? ""} className="text-[14px] text-primary" />
                                ) : (
                                    <div className="text-[13px] text-muted">It has not answered yet.</div>
                                )}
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
                                            : `Could not read it: ${answer?.err.replace(/^Error:\s*/, "")}`}
                                    </span>
                                </div>
                            </motion.div>
                        ) : null}
                    </AnimatePresence>
                    <AnimatePresence initial={false}>
                        {sent != null ? (
                            <motion.div
                                key={sent.text}
                                {...sentMotion}
                                data-peer-sent
                                className="flex origin-bottom-right flex-col items-end gap-[6px] self-end"
                            >
                                <div className={cn(youBubbleBox(), "whitespace-pre-wrap")}>{sent.text}</div>
                                <div role="status" className="text-[11px] text-muted">
                                    {sent.note}
                                </div>
                            </motion.div>
                        ) : null}
                    </AnimatePresence>
                    <div className="mt-[8px] flex items-center gap-[6px] text-[11px] text-ink-faint">
                        <Monitor size={12} strokeWidth={1.8} aria-hidden className="flex-none" />
                        <span>
                            Runs on {machine}: its terminal stays there. This page shows its last answer and sends it
                            prompts.
                        </span>
                    </div>
                </div>
            </div>

            <div className="flex-none px-[20px] pb-[18px]">
                <div className="mx-auto w-full max-w-[760px]">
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
