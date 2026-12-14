// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The words and the choices of Chat's context popover (chatcontextpopover.tsx), the one the footer's ring opens: which of
// its two views to show, the head ("20% used", "200k of 1M"), whether Compact shows, and when opening it starts a read
// of /context. Pure: no React, no store.

import { fmtTok } from "./ctxbreakdown";

// "breakdown": a Claude agent with a folder to read /context in and a window to size it against; the groups, or the skeleton
// while they are read. "unreadable": the head and a plain bar: no folder or no window to read /context against, or a
// runtime with no /context to read (only a Claude agent has Chat, so that one is a guard, not a view anyone sees).
export type ContextView = "breakdown" | "unreadable";

export interface ContextPopoverInput {
    /** the agent's runtime (AgentVM.agent); none means Claude */
    runtime: string | undefined;
    /** the folder /context is read in (railCwdsAtom, else the agent's own); none known, none to read in */
    cwd: string | null | undefined;
    /** the context in use now, as the ring shows it */
    pct: number;
    /** the window of the agent's own model (usage.contextmax) */
    max: number | undefined;
    asleep: boolean;
    /** falling asleep: the sleep has begun but the agent is not asleep yet */
    dozing: boolean;
}

export interface ContextPopover {
    view: ContextView;
    /** the context in use in tokens: the percent of the window; null without a window */
    liveTokens: number | null;
    /** "**20%** used  200k of 1M"; asleep, "**20%** at last turn" and no figure */
    head: { pct: string; tail: "used" | "at last turn"; figure: string | null };
    /** Compact is for an agent that is awake, not one that sleeps or is falling asleep */
    compact: boolean;
    /** a sleeping agent's figures are the last turn's: drawn dimmed */
    dim: boolean;
    /** the cache countdown of an awake agent's breakdown; asleep or unreadable there is none to show */
    cacheLine: boolean;
}

export function contextPopover(i: ContextPopoverInput): ContextPopover {
    const runtime = i.runtime || "claude";
    const claude = runtime === "claude";
    const windowTokens = i.max != null && i.max > 0 ? i.max : null;
    const folder = i.cwd != null && i.cwd.trim() !== "";
    const view: ContextView = claude && folder && windowTokens != null ? "breakdown" : "unreadable";
    const liveTokens = windowTokens != null ? Math.round((i.pct / 100) * windowTokens) : null;
    return {
        view,
        liveTokens,
        head: {
            pct: `${Math.round(i.pct)}%`,
            tail: i.asleep ? "at last turn" : "used",
            figure:
                !i.asleep && liveTokens != null && windowTokens != null
                    ? `${fmtTok(liveTokens)} of ${fmtTok(windowTokens)}`
                    : null,
        },
        compact: !i.asleep && !i.dozing,
        dim: i.asleep,
        cacheLine: view === "breakdown" && !i.asleep,
    };
}

// the states ctxbreakdownstore.ts keeps per folder
export type CtxStateName = "idle" | "reading" | "ready" | "failed";

/**
 * Whether opening the popover starts a read of /context: a readable folder nothing has read yet. A failed read stays
 * until Try again, and a ready or running one is shared with the rail (the store keeps one state per folder).
 */
export function readOnOpen(view: ContextView, state: CtxStateName): boolean {
    return view === "breakdown" && state === "idle";
}
