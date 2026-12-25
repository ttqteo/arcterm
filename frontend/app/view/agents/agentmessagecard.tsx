// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A message between two agents, as the Chat of one of them draws it: one look whichever tool carried it, since the
// person follows the talk, not the tool. AgentMessageCard is the look; `wsh agents` calls fill it in
// chatagentsendcard.tsx (the other end is a tab), SendMessage records in PeerMessageRow (the other end is a session's
// name, looked up among the open agents: peerplace.ts). Its tag says where the other agent is.

import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { MessageSquare, Reply, Send } from "lucide-react";
import type { ReactNode } from "react";
import type { PeerMessage } from "./agentsviewmodel";
import { RefBadge, useChatSelfId } from "./chatrefbadge";
import { devRosterAtom } from "./devmock";
import { MarkdownMessage } from "./markdownmessage";
import { peerPlace } from "./peerplace";

export type AgentMessageKind = "sent" | "received" | "answer";
export type AgentMessagePlace = "arcterm" | "missing" | "subagent";

const KINDS = {
    sent: { label: "Sent to", icon: Send },
    received: { label: "Message from", icon: MessageSquare },
    answer: { label: "Answer from", icon: Reply },
};

const PLACES: Record<AgentMessagePlace, { label: string; title: string; frame: string }> = {
    arcterm: {
        label: "in arcterm",
        title: "This agent has a tab in arcterm",
        frame: "border-peer/40 text-peer-soft",
    },
    missing: {
        label: "not found in arcterm",
        title: "No open agent has this name: it runs outside arcterm, its tab is closed, or its name changed since",
        frame: "border-dashed border-edge-strong text-muted",
    },
    subagent: {
        label: "subagent",
        title: "A subagent this agent started; it has no tab of its own",
        frame: "border-edge-strong text-muted",
    },
};

// The label and the box's rail are in the peer teal, which nothing else in Chat has, so a talk stands apart from the
// agent's prose, from tool output (the plain surface box), from your own prompt (the accent bubble) and from a skill
// (purple). The text is shown, not folded: a long one scrolls in its box.
export function AgentMessageCard({
    kind,
    who,
    place,
    status,
    failed,
    text,
    footer,
    className,
}: {
    kind: AgentMessageKind;
    /** the other agent: its badge, or its name */
    who: ReactNode;
    /** where the other agent is, when known */
    place?: AgentMessagePlace;
    /** what the send did, in a few words */
    status?: string;
    /** the send was refused; a string says why */
    failed?: boolean | string;
    text?: string;
    /** a line under the text, in the box */
    footer?: ReactNode;
    className?: string;
}) {
    const { label, icon: Icon } = KINDS[kind];
    const where = place != null ? PLACES[place] : null;
    const why = typeof failed === "string" ? failed : undefined;
    const hasText = text != null && text.trim() !== "";
    return (
        <div data-agent-message={kind} data-agent-place={place ?? ""} className={cn("flex min-w-0 gap-2.5", className)}>
            <span className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-[6px] bg-peer/15 text-peer-soft">
                <Icon size={11} strokeWidth={2.2} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
                <div data-agent-message-head className="flex min-w-0 items-center gap-1.5 text-[12px] leading-5">
                    <span className="shrink-0 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-peer-soft">
                        {label}
                    </span>
                    {/* a badge cuts its own name, and sits a little above the line: cut here, it would lose its edge */}
                    <span className={cn("min-w-0 font-medium text-primary", typeof who === "string" && "truncate")}>
                        {who}
                    </span>
                    {failed ? (
                        <span
                            title={why}
                            className="shrink-0 rounded-[4px] bg-warning/15 px-1.5 py-px text-[10.5px] font-semibold uppercase tracking-[0.06em] text-warning"
                        >
                            Not sent
                        </span>
                    ) : null}
                    {where != null ? (
                        <span
                            title={where.title}
                            className={cn(
                                "shrink-0 rounded-[5px] border px-1.5 text-[11px] leading-[16px]",
                                where.frame
                            )}
                        >
                            {where.label}
                        </span>
                    ) : null}
                    {status != null || why != null ? (
                        <span className="ml-auto min-w-0 truncate pl-2 text-[11.5px] text-muted" title={why ?? status}>
                            {why ?? status}
                        </span>
                    ) : null}
                </div>
                {hasText || footer != null ? (
                    <div className="mt-1 max-h-80 overflow-y-auto rounded-[8px] border border-l-[3px] border-peer/25 border-l-peer bg-peer/6 px-3 py-2">
                        {hasText ? (
                            <MarkdownMessage
                                text={text}
                                refs
                                diagrams
                                className="min-w-0 break-words text-[13px] leading-[1.55] text-primary [&_p]:whitespace-pre-wrap"
                            />
                        ) : null}
                        {footer}
                    </div>
                ) : null}
            </div>
        </div>
    );
}

/** A message between this agent and another session, or a subagent of its own (SendMessage). */
export function PeerMessageRow({ peer, text }: { peer: PeerMessage; text?: string }) {
    const roster = useAtomValue(devRosterAtom);
    const selfId = useChatSelfId();
    const place = peerPlace(peer, roster, selfId);
    const name = peer.name ?? "another agent";
    return (
        <AgentMessageCard
            className="mt-2"
            kind={peer.dir === "out" ? "sent" : "received"}
            who={
                place?.kind === "open" ? (
                    <RefBadge kind="agent" id={place.id} raw={`agent:${place.id}`}>
                        <span className="block truncate">{name}</span>
                    </RefBadge>
                ) : (
                    name
                )
            }
            place={place == null ? undefined : place.kind === "open" ? "arcterm" : place.kind}
            failed={peer.failed}
            text={text}
        />
    );
}
