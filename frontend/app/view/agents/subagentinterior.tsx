// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The subagent interior: a child's transcript drawn as chat (a subagent is Claude's) in the focused view's center pane,
// swapped in over the (kept-mounted) parent terminal. Tails the child's own transcript file via the
// shared livetranscript stream (keyed sub:<agentId>); breadcrumb / Esc returns to the parent. Its header bar names the
// parent and the child, and says how the child stands: a state dot, its description and its facts ("running · 1m 04s · 9
// tools", subagentline.ts) read against the view model's 1 s clock.

import { MOTION } from "@/app/element/motiontokens";
import { globalStore } from "@/app/store/jotaiStore";
import { useAtomValue, type Atom } from "jotai";
import { motion } from "motion/react";
import { useEffect } from "react";
import type { AgentsViewModel } from "./agents";
import { ChatConversation } from "./chatconversation";
import { startTranscriptStream, stopTranscriptStream } from "./livetranscript";
import { entriesAtomFor } from "./livetranscriptatoms";
import { SUBAGENT_STATE_COLOR, subagentWorking, type SubagentVM } from "./session-models/sessionviewmodel";
import { JumpToLatestPill, useStickToBottom } from "./sticktobottom";
import { subagentFacts } from "./subagentline";
import { focusSubagentAtom, subagentsAtomFor, type FocusSubagent } from "./subagentsstore";
import { TranscriptSkeleton } from "./transcriptskeleton";

// its own component, so the clock's tick draws this span and not the whole interior
function SubagentFacts({ vm, nowAtom }: { vm: SubagentVM; nowAtom: Atom<number> }) {
    const now = useAtomValue(nowAtom);
    return (
        <span data-subagent-facts="" className="ml-auto flex-none tabular-nums text-muted">
            {subagentFacts(vm, now)}
        </span>
    );
}

// `model`: the cockpit, whose 1 s clock the header's facts read and which a council card or row in the child's
// conversation opens its room through (`councilModel`; nothing else of the chat is given it)
export function SubagentInterior({
    sub,
    parentName,
    model,
}: {
    sub: FocusSubagent;
    parentName: string;
    model: AgentsViewModel;
}) {
    const streamId = `sub:${sub.agentId}`;
    useEffect(() => {
        startTranscriptStream(streamId, sub.transcriptPath, "claude");
        return () => stopTranscriptStream(streamId);
    }, [streamId, sub.transcriptPath]);

    // Esc-to-return lives in the global keybinding registry (subagent:back in bindings.ts) so it
    // respects the typing-guard and shares one mechanism; the breadcrumb button uses `back` directly.
    const back = () => globalStore.set(focusSubagentAtom, null);

    // its own stream's slice: a chunk of another agent's stream does not re-render it
    const entries = useAtomValue(entriesAtomFor(streamId));
    // a tool the subagent left with no result spins only while the subagent works
    const siblings = useAtomValue(subagentsAtomFor(sub.parentId));
    const working = subagentWorking(siblings, sub.agentId);
    // none while its parent's list holds no entry for it (the first read has not come back)
    const vm = siblings?.find((s) => s.id === sub.agentId);
    const { scrollRef, onScroll, atBottom, jumpToBottom, isStuck } = useStickToBottom(entries, streamId);
    return (
        <motion.div
            className="flex min-h-0 flex-1 flex-col"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: MOTION.durMicro, ease: MOTION.easeFluid }}
        >
            <div
                data-subagent-header=""
                className="flex shrink-0 items-center gap-2 whitespace-nowrap border-b border-edge-mid bg-surface px-3 py-2 text-[11px]"
            >
                <button
                    type="button"
                    onClick={back}
                    title="Back to parent (Esc)"
                    className="flex-none cursor-pointer text-muted hover:text-primary"
                >
                    ◂ {parentName}
                </button>
                <span className="flex-none text-edge-strong">›</span>
                {vm != null ? (
                    <span
                        aria-hidden
                        data-subagent-header-state={vm.state}
                        className="h-[7px] w-[7px] flex-none rounded-full"
                        style={{ background: SUBAGENT_STATE_COLOR[vm.state] }}
                    />
                ) : null}
                <span className="flex-none text-accent">{sub.label}</span>
                {vm?.description ? (
                    <span data-subagent-desc="" className="min-w-0 truncate text-muted" title={vm.description}>
                        {vm.description}
                    </span>
                ) : null}
                {vm != null ? <SubagentFacts vm={vm} nowAtom={model.nowAtom} /> : null}
            </div>
            <div className="relative min-h-0 flex-1">
                <div ref={scrollRef} onScroll={onScroll} className="h-full overflow-y-auto px-[22px] pb-[12px]">
                    {entries.length > 0 ? (
                        <ChatConversation
                            entries={entries}
                            placeId={streamId}
                            active
                            working={working}
                            councilModel={model}
                            isStuck={isStuck}
                        />
                    ) : (
                        <TranscriptSkeleton />
                    )}
                </div>
                <JumpToLatestPill show={!atBottom} onClick={jumpToBottom} />
            </div>
        </motion.div>
    );
}
