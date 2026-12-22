// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The last turn's cache miss as a strip above Chat's message box, under the usage-limit strip: why Claude's prompt cache
// no longer held the conversation, what that cost and what to do next time, until the next turn starts. The words are
// chatcachemisswords.ts's; the pane decides when there is a miss to show (an idle agent, not a fork still showing its
// source's turns).

import { AnimatePresence } from "motion/react";
import type { CacheMiss } from "../../../../claude/arc-mod/hooks/cache-core";
import { cacheMissStripText } from "./chatcachemisswords";
import { StripReveal } from "./chatlimitstripview";

/** The strip, folding in and out, or nothing when `misses` is null. */
export function ChatCacheMissStrip({ misses }: { misses: readonly CacheMiss[] | null }) {
    const text = misses != null ? cacheMissStripText(misses) : null;
    return (
        <AnimatePresence initial={false}>
            {text != null ? (
                <StripReveal key="cache-miss">
                    {/* the gap under it is padding, not margin, so the height the reveal measures holds it */}
                    <div className="pb-1.5">
                        <div
                            role="status"
                            data-chat-cache-miss
                            title={text.title}
                            className="min-w-0 rounded-[10px] border border-edge-mid bg-surface px-3 py-[7px] text-[12px] leading-[18px] tabular-nums text-warning"
                        >
                            <div data-chat-cache-miss-line>{text.line}</div>
                            {text.tip != null ? (
                                <div data-chat-cache-miss-tip className="text-secondary">
                                    {text.tip}
                                </div>
                            ) : null}
                        </div>
                    </div>
                </StripReveal>
            ) : null}
        </AnimatePresence>
    );
}
