// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A done task's worker in the Agent surface's center: its session has ended, so it is read back as narration
// from the transcript its session wrote, the way a subagent's is. The transcript is found by the session id
// the engine launched the worker under, so it still reads after the worker's tab is gone. A Claude worker's draws as
// chat does (chatconversation.tsx), the bubbles its live cell showed; another harness's keeps the compact look.

import { globalStore } from "@/app/store/jotaiStore";
import { useAtomValue } from "jotai";
import { useEffect } from "react";
import type { AgentsViewModel } from "./agents";
import type { AgentVM } from "./agentsviewmodel";
import { ChatConversation } from "./chatconversation";
import { CompactTranscript } from "./compacttranscript";
import { sessionIdFromTranscript } from "./launch";
import { startTranscriptStream, stopTranscriptStream } from "./livetranscript";
import { entriesAtomFor } from "./livetranscriptatoms";
import { AgentPathLinks } from "./pathlinkcontext";
import { railVisibleAtom } from "./railstore";
import { leadAgentOf } from "./runlineage";
import { loadRunTranscriptPath, runTranscriptPathsAtom } from "./runlineagestore";
import { endedLine } from "./runrail";
import { JumpToLatestPill, useStickToBottom } from "./sticktobottom";
import { TranscriptSkeleton } from "./transcriptskeleton";

export function EndedTranscript({ model, agent }: { model: AgentsViewModel; agent: AgentVM }) {
    const lineage = useAtomValue(model.lineageAtom);
    const agents = useAtomValue(model.agentsAtom);
    const paths = useAtomValue(runTranscriptPathsAtom);
    const entries = useAtomValue(entriesAtomFor(agent.id));
    const placeId = `ended:${agent.id}`; // where the reader left it, kept while another agent is in view
    const { scrollRef, onScroll, atBottom, jumpToBottom, isStuck } = useStickToBottom(entries, placeId);
    const role = lineage.roles[agent.id];
    // a done task's worker, or a plan reviewer the engine stopped after its verdict
    const leadRunId = role?.kind === "worker" || role?.kind === "stage" ? role.leadRunId : undefined;
    const run = leadRunId ? lineage.runs[leadRunId] : undefined;
    const task = role?.kind === "worker" ? run?.dag?.tasks?.find((t) => t.id === role.taskId) : undefined;
    const childRunId = agent.runId;
    const channelId = run?.channelId;
    const lead = leadRunId ? leadAgentOf(lineage, agents, leadRunId) : undefined;
    // back to the run: its lead, with the rail open on the run's lanes
    const toRun = () => {
        if (lead == null) {
            return;
        }
        globalStore.set(model.focusIdAtom, lead.id);
        globalStore.set(railVisibleAtom, true);
    };

    useEffect(() => {
        if (channelId && childRunId) {
            loadRunTranscriptPath(channelId, childRunId);
        }
    }, [channelId, childRunId]);

    useEffect(() => {
        if (!agent.transcriptPath) {
            return;
        }
        startTranscriptStream(agent.id, agent.transcriptPath, agent.agent);
        return () => stopTranscriptStream(agent.id);
    }, [agent.id, agent.transcriptPath, agent.agent]);

    const chat = (agent.agent || "claude").toLowerCase() === "claude";
    const missing = childRunId == null || paths[childRunId] === "";
    return (
        <div className="flex min-h-0 flex-1 flex-col">
            <div className="mx-[22px] mt-[12px] flex flex-none items-center gap-[10px] rounded-[6px] border border-edge-mid bg-surface-raised px-[12px] py-[8px] text-[11px] text-muted">
                <span>●</span>
                <span className="min-w-0 flex-1 truncate">
                    {task ? endedLine(task, run?.digest) : "Session ended · read-only transcript"}
                </span>
                {lead ? (
                    <button
                        type="button"
                        onClick={toRun}
                        className="flex-none cursor-pointer rounded-[6px] px-[6px] py-[2px] font-semibold text-accent-soft hover:bg-surface-hover"
                    >
                        ↑ run
                    </button>
                ) : null}
            </div>
            <div className="relative min-h-0 flex-1">
                <div ref={scrollRef} onScroll={onScroll} className="h-full overflow-y-auto px-[22px] pb-[12px]">
                    {entries.length > 0 ? (
                        <AgentPathLinks agent={agent}>
                            {chat ? (
                                <ChatConversation
                                    entries={entries}
                                    placeId={placeId}
                                    councilModel={model}
                                    isStuck={isStuck}
                                    pinSession={sessionIdFromTranscript(agent.transcriptPath)}
                                />
                            ) : (
                                <CompactTranscript entries={entries} active={false} placeId={placeId} />
                            )}
                        </AgentPathLinks>
                    ) : missing ? (
                        <div className="flex h-full items-center justify-center text-[12px] text-muted">
                            No transcript found for this session.
                        </div>
                    ) : (
                        <TranscriptSkeleton />
                    )}
                </div>
                <JumpToLatestPill show={!atBottom} onClick={jumpToBottom} />
            </div>
        </div>
    );
}
