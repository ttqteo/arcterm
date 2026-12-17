// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The last turn's cache miss as a strip above Chat's message box, under the usage-limit strip: what the turn re-billed
// because Claude's prompt cache no longer held the conversation ("Cache miss: 51k re-billed, 133m idle"), until the
// next turn starts. The words are cache-core.ts's, shared with the band arc's Claude Code mod draws above the prompt
// in the TUI; the pane decides when there is one (an idle agent, not a fork still showing its source's turns).

import { AnimatePresence } from "motion/react";
import { StripReveal } from "./chatlimitstripview";

/** The strip, folding in and out, or nothing when `notice` is null. */
export function ChatCacheMissStrip({ notice }: { notice: string | null }) {
    return (
        <AnimatePresence initial={false}>
            {notice != null ? (
                <StripReveal key="cache-miss">
                    {/* the gap under it is padding, not margin, so the height the reveal measures holds it */}
                    <div className="pb-1.5">
                        <div
                            role="status"
                            data-chat-cache-miss
                            // the whole notice first, for a narrow pane that cuts it short
                            title={`${notice}. Claude's prompt cache no longer held this part of the conversation, so the turn was billed for it again`}
                            className="min-w-0 truncate rounded-[10px] border border-edge-mid bg-surface px-3 py-[7px] text-[12px] leading-[18px] tabular-nums text-warning"
                        >
                            {notice}
                        </div>
                    </div>
                </StripReveal>
            ) : null}
        </AnimatePresence>
    );
}
