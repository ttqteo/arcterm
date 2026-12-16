// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The one line a stretch of the agent's work folds into, as Claude Desktop draws it: "Worked for 3m 12s +225 −118 ›", with
// "· 1 failed" after the counts when a call failed. Chat's folded turn (chatfold.ts, chatconversation.tsx) and the compact
// transcript's per-stretch line (compacttranscript.tsx) both draw it, so an old transcript and a finished turn read alike.
// It is ChatSteps' folded line in the same muted style (chatstepsview.tsx): the failed count is muted too, as a tool that
// fails mid-turn is mostly the agent's own probe, which it gets past; a failed call keeps its red on its own row.

import { ChevronDown, ChevronRight } from "lucide-react";

export function WorkedLine({
    time,
    edits,
    failed,
    open,
    onToggle,
    attrs,
}: {
    // "Worked for 3m 12s", or plain "Worked" with no time (compacttimeline.ts workedFor)
    time: string;
    // the lines its edits added and removed; null when nothing it holds was edited, and then no counts are drawn
    edits: { adds: number; dels: number } | null;
    failed: number;
    // the stretch is drawn open: a down chevron, where a folded line has a right one
    open: boolean;
    onToggle: () => void;
    // the data attributes a caller finds the line by (data-chat-turn-fold, data-fold)
    attrs?: Record<string, string>;
}) {
    const Chevron = open ? ChevronDown : ChevronRight;
    return (
        <button
            type="button"
            {...attrs}
            aria-expanded={open}
            onClick={onToggle}
            className="flex w-fit min-w-0 max-w-full cursor-pointer items-center gap-1.5 py-[2px] text-[13.5px] text-muted hover:text-secondary"
        >
            <span data-worked-time className="min-w-0 truncate">
                {time}
            </span>
            {edits != null ? (
                <span data-worked-counts className="inline-flex shrink-0 gap-1 tabular-nums">
                    <span className="text-success">+{edits.adds}</span>
                    {edits.dels > 0 ? <span className="text-error">−{edits.dels}</span> : null}
                </span>
            ) : null}
            {failed > 0 ? (
                <span data-worked-failed className="shrink-0 text-[12px] tabular-nums">
                    · {failed} failed
                </span>
            ) : null}
            <span className="flex text-muted">
                <Chevron size={13} strokeWidth={2} aria-hidden className="shrink-0" />
            </span>
        </button>
    );
}
