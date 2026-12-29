// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What `wsh agents` carried between two agents, as Chat draws it. On the sender's side, a `wsh agents send` call is a
// card in the agent's column after the call (which stays a tool line), and the answer a `--wait` or a `wsh agents read`
// brought back is a card under it; both have the look every message between agents has (agentmessagecard.tsx), with the
// badge of the tab at the other end (chatagentsend.ts reads both from the calls). SentMarkdown is the text of the
// receiver's card (chatconversation.tsx SentCard).

import { MOTION } from "@/app/element/motiontokens";
import { cn } from "@/util/util";
import { ChevronDown, ChevronRight, FileText } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useLayoutEffect, useRef, useState } from "react";
import { AgentMessageCard } from "./agentmessagecard";
import type { AgentAnswer, AgentSend } from "./chatagentsend";
import { RefBadge } from "./chatrefbadge";
import { CouncilText } from "./councilchat";

/** A message folds to this height (about seven lines of its 13px text) until it is opened. */
const SENT_FOLD_PX = 150;

// The text of a message between agents, as Markdown in the reading face (its lists, `code` and paragraphs as the agent
// wrote them), whole, folded by height: past SENT_FOLD_PX it shows that much under a fade and opens on the spring, a press
// mid-motion turning it back from where it is. Its full height is measured, so a message that fits never shows the fold.
export function SentMarkdown({ text }: { text: string }) {
    const [open, setOpen] = useState(false);
    const [full, setFull] = useState<number | null>(null);
    const inner = useRef<HTMLDivElement>(null);
    const reduced = useReducedMotion();
    useLayoutEffect(() => {
        const el = inner.current;
        if (el == null) {
            return;
        }
        const measure = () => setFull(el.offsetHeight);
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        return () => ro.disconnect();
    }, []);
    const folds = full != null && full > SENT_FOLD_PX + 24;
    const height = !folds ? "auto" : open ? full : SENT_FOLD_PX;
    const Caret = open ? ChevronDown : ChevronRight;
    return (
        <>
            <motion.div
                data-chat-sent-text
                initial={false}
                animate={{ height }}
                transition={reduced ? { duration: 0 } : MOTION.spring}
                className={cn(
                    "overflow-hidden",
                    folds && !open && "[mask-image:linear-gradient(to_bottom,black_65%,transparent)]"
                )}
            >
                <div ref={inner}>
                    <CouncilText text={text} className="text-[13px] leading-[1.6] text-ink-mid" refs />
                </div>
            </motion.div>
            {folds ? (
                <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpen((v) => !v)}
                    className="flex cursor-pointer items-center gap-1 self-start text-[11.5px] text-muted hover:text-secondary"
                >
                    <Caret size={11} strokeWidth={2.2} aria-hidden className="shrink-0" />
                    {open ? "Show less" : "Show more"}
                </button>
            ) : null}
        </>
    );
}

// the badge of the agent at the other end: its name and state when it is open, the id as written when it is not
function Peer({ tab }: { tab: string }) {
    return (
        <RefBadge kind="agent" id={tab} raw={`agent:${tab}`}>
            <span className="font-mono text-[11.5px] text-secondary">{tab}</span>
        </RefBadge>
    );
}

function fileName(path: string): string {
    return path.split(/[/\\]/).pop() || path;
}

const HOW_TEXT = {
    started: "started a turn",
    joined: "joined its turn",
    unseen: "may not have arrived",
};

/** The message this agent sent another: who to, what the send did, the text. */
export function ChatAgentSendCard({ send }: { send: AgentSend }) {
    const status = send.how == null ? "sending…" : HOW_TEXT[send.how];
    return (
        <div data-chat-agent-send data-send-state={send.failed != null ? "failed" : (send.how ?? "pending")}>
            <AgentMessageCard
                className="mb-3"
                kind="sent"
                who={<Peer tab={send.tab} />}
                place={send.failed != null ? undefined : "arcterm"}
                status={send.failed != null ? undefined : status}
                failed={send.failed}
                text={send.text}
                footer={
                    send.file != null ? (
                        <div
                            className="mt-1 flex min-w-0 items-center gap-1 text-[11.5px] text-muted"
                            title={send.file}
                        >
                            <FileText size={11} strokeWidth={2} aria-hidden className="flex-none" />
                            <span className="truncate">
                                {send.text != null ? "from " : ""}
                                {fileName(send.file)}
                            </span>
                        </div>
                    ) : null
                }
            />
        </div>
    );
}

/** What the other agent answered, under the message. */
export function ChatAgentAnswerCard({ answer }: { answer: AgentAnswer }) {
    return (
        <div data-chat-agent-answer>
            <AgentMessageCard
                className="mb-3"
                kind="answer"
                who={<Peer tab={answer.tab} />}
                place="arcterm"
                text={answer.text}
            />
        </div>
    );
}
