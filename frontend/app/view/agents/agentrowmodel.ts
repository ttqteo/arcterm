// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure glue for AgentRow: transcript-entry fallback, question-index clamp, mute-action mode,
// the finish (working -> idle) settle trigger, and the context-menu item assembly. Extracted so
// the card's branching is unit-testable without rendering. The component maps each menu item's
// `key` to its icon + click handler; this module owns which items appear, their labels, and order.

import type { AgentState } from "./agentsviewmodel";

export function entriesToShow<T>(liveEntries: T[], previousInfo: T[] | undefined): T[] {
    return liveEntries.length > 0 ? liveEntries : (previousInfo ?? []);
}

export function clampQuestionIndex(activeQuestion: number | undefined, questionCount: number): number {
    return Math.min(activeQuestion ?? 0, Math.max(0, questionCount - 1));
}

export function muteMode(state: AgentState): "dismiss" | "background" {
    return state === "idle" ? "dismiss" : "background";
}

// one-shot settle animation fires when an agent finishes (working -> idle).
export function isFinishTransition(prev: AgentState, next: AgentState): boolean {
    return prev === "working" && next === "idle";
}

// a chip says what it counts
export function subagentsLabel(n: number): string {
    return `${n} subagent${n === 1 ? "" : "s"}`;
}

export function tasksLabel(done: number, total: number): string {
    return `${done}/${total} tasks`;
}

// the tab id cut to the length wsh agents list prints. The row menu copies it bare: pasted at the start of a
// prompt with an @ it would send that prompt to this agent instead (the Claude mod's mention-core.ts)
export function shortTabId(tabId: string): string {
    return tabId.slice(0, 8);
}

// what the person types at another agent's prompt to send this one a message
export function mentionToken(tabId: string): string {
    return "@" + shortTabId(tabId);
}

export type AgentRowMenuItem =
    | {
          key: "open" | "terminal" | "diff" | "mute" | "more" | "copy" | "id" | "close" | "delete";
          label: string;
          danger?: boolean;
          items?: AgentRowMenuItem[]; // a submenu
      }
    | { separator: true };

// Close is a plain row (it can be undone); Delete, only where canDeleteAgent allows it (hasDelete), is the red one, a level
// down under More so it is never the row beside Close
export function agentRowMenuItems(flags: {
    hasDiff: boolean;
    hasMute: boolean;
    hasDelete?: boolean;
}): AgentRowMenuItem[] {
    const items: AgentRowMenuItem[] = [
        { key: "open", label: "Open" },
        { key: "terminal", label: "Open terminal" },
    ];
    if (flags.hasDiff) {
        items.push({ key: "diff", label: "Review changes" });
    }
    if (flags.hasMute) {
        items.push({ key: "mute", label: "Move to background" });
    }
    const more: AgentRowMenuItem[] = [
        { key: "copy", label: "Copy name" },
        { key: "id", label: "Copy id" },
    ];
    if (flags.hasDelete) {
        more.push({ separator: true }, { key: "delete", label: "Delete", danger: true });
    }
    items.push({ key: "more", label: "More", items: more });
    items.push({ separator: true });
    items.push({ key: "close", label: "Close" });
    return items;
}
