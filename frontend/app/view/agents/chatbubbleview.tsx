// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Chat bubble's two views (chatbubble.ts decides what they show). The bubble stack: one 48 px round button per agent cell
// an expanded board covers, in the board's bottom-right corner, each with the provider's mark, a state dot and a badge
// (unread, or "?" while the agent asks). The window bar: the 36 px bar the agent's cell wears while its chat window is open
// over the board (agentsurface.tsx restyles the cell in place; this bar stands where the grid's cell bar would).

import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { selectAtom } from "jotai/utils";
import { Minus, PanelRight } from "lucide-react";
import { useMemo } from "react";
import { STATE_COLOR, STATE_LABEL } from "./agentheader";
import type { AgentsViewModel } from "./agents";
import { projectOf, type AgentVM } from "./agentsviewmodel";
import { backgroundActivity, shownState, type ShownState } from "./bgactivity";
import { bubbleBadge } from "./chatbubble";
import { bubbleOpenAtom, toggleBubble } from "./chatbubblestore";
import { machineServersReadingAtom } from "./machineserversstore";
import { RuntimeMark } from "./runtimemark";
import { StatusDot } from "./statusdot";
import { backgroundTasksByIdAtom } from "./subagentsstore";
import { unreadAgentsAtom } from "./unreadagentsstore";

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const BAR_BUTTON = `flex h-[22px] w-[22px] shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-muted hover:bg-surface-hover hover:text-primary ${FOCUS_RING}`;

// The state the agent header draws (agentheader.tsx): an idle agent that still has background work reads as that work, and
// one that failed to start reads idle.
function useShownState(agent: AgentVM): ShownState {
    const bgTasks = useAtomValue(backgroundTasksByIdAtom)[agent.id];
    const machineServers = useAtomValue(machineServersReadingAtom).servers;
    return agent.startError != null ? "idle" : shownState(agent.state, backgroundActivity(bgTasks, machineServers));
}

/** The bar over an open chat window: the agent's state dot, name, state and project, then Dock (the split back beside the
 *  board) and Fold (back to the bubble). 36 px, the grid's --cell-bar-h, so Chat's layer sits right under it. */
export function BubbleWindowBar({ agent, onDock, onFold }: { agent: AgentVM; onDock: () => void; onFold: () => void }) {
    const shown = useShownState(agent);
    return (
        <div
            data-bubble-window-bar
            className="flex h-[36px] shrink-0 select-none items-center gap-[8px] border-b border-border bg-surface px-[12px]"
        >
            <StatusDot state={shown} pulse={shown !== "idle"} className="!h-[8px] !w-[8px]" />
            <span title={agent.name} className="min-w-0 truncate text-[12px] font-medium text-primary">
                {agent.name}
            </span>
            <span className="flex-none text-[11px] text-muted">{STATE_LABEL[shown]}</span>
            <span title={projectOf(agent)} className="min-w-0 flex-1 truncate text-[11px] text-ink-faint">
                {projectOf(agent)}
            </span>
            <button
                type="button"
                aria-label="Dock beside the board"
                title="Dock beside the board: the split back as it was"
                onClick={onDock}
                className={BAR_BUTTON}
            >
                <PanelRight size={14} aria-hidden />
            </button>
            <button
                type="button"
                aria-label="Fold to bubble"
                title="Fold to bubble"
                onClick={onFold}
                className={BAR_BUTTON}
            >
                <Minus size={14} aria-hidden />
            </button>
        </div>
    );
}

// One agent's bubble. It takes its agent from the roster by id, so a state change redraws this button and not the surface.
function Bubble({ model, id }: { model: AgentsViewModel; id: string }) {
    const agentAtom = useMemo(
        () => selectAtom(model.agentsAtom, (list) => list.find((a) => a.id === id)),
        [model.agentsAtom, id]
    );
    const agent = useAtomValue(agentAtom);
    const open = useAtomValue(bubbleOpenAtom).has(id);
    const unread = useAtomValue(unreadAgentsAtom).get(id) ?? 0;
    if (agent == null) {
        return null;
    }
    return <BubbleButton agent={agent} open={open} unread={unread} />;
}

// Split from Bubble so the state hooks run only for an agent the roster holds.
function BubbleButton({ agent, open, unread }: { agent: AgentVM; open: boolean; unread: number }) {
    const shown = useShownState(agent);
    const badge = bubbleBadge(agent.state, unread);
    const words = `${agent.name}, ${STATE_LABEL[shown]}`;
    return (
        <button
            type="button"
            data-chat-bubble={agent.id}
            aria-pressed={open}
            aria-label={words}
            title={words}
            onClick={() => toggleBubble(agent.id)}
            className={cn(
                "relative flex h-[48px] w-[48px] flex-none cursor-pointer items-center justify-center rounded-full bg-surface-raised hover:bg-surface-hover",
                open ? "border-2 border-accent" : "border border-edge-strong",
                FOCUS_RING
            )}
        >
            <RuntimeMark
                runtime={agent.agent}
                imageClassName="h-[24px] w-[24px] rounded-[6px] object-contain"
                className="text-[18px] leading-none text-primary"
            />
            <span
                aria-hidden
                data-bubble-state={shown}
                className="absolute bottom-[0px] right-[0px] h-[12px] w-[12px] rounded-full border-2 border-surface-raised transition-colors duration-200"
                style={{ backgroundColor: STATE_COLOR[shown] }}
            />
            {badge != null ? (
                <span
                    aria-hidden
                    data-bubble-badge={badge.kind}
                    className={cn(
                        "absolute -right-[4px] -top-[4px] flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-[4px] text-[10px] font-semibold leading-none",
                        badge.kind === "asking" ? "bg-warning text-on-warning" : "bg-unread text-background"
                    )}
                >
                    {badge.label}
                </span>
            ) : null}
        </button>
    );
}

/** The bubbles of the agent cells an expanded board covers, a column in the grid's bottom-right corner, over the board
 *  (the grid parent is `relative`). A click on one toggles its chat window. */
export function BubbleStack({ model, ids }: { model: AgentsViewModel; ids: readonly string[] }) {
    return (
        <div data-chat-bubbles className="absolute bottom-[16px] right-[16px] z-[31] flex flex-col gap-[12px]">
            {ids.map((id) => (
                <Bubble key={id} model={model} id={id} />
            ))}
        </div>
    );
}
