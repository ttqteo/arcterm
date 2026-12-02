// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Chat bubble's two views (chatbubble.ts decides what they show). The bubble stack: one 48 px round button per agent
// attached to the board on the stage, in the board's bottom-right corner, each with the provider's mark, a state dot and a
// badge (unread, or "?" while the agent asks), and last a + that starts a new agent on the board. The window bar: the 36 px
// bar the agent's cell wears while its chat window is open over the board (agentsurface.tsx restyles the cell in place; this
// bar stands where the grid's cell bar would). The strip: what stands in the window's place, at the + button's height,
// while the window is tucked away for work on the board; it names the agent and its state, never the conversation.

import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { selectAtom } from "jotai/utils";
import { Minus, PanelRight, PictureInPicture2, Plus, SquareArrowOutUpRight } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import type { BoardSplit } from "../boards/boardentries";
import { STATE_COLOR, STATE_LABEL } from "./agentheader";
import type { AgentsViewModel } from "./agents";
import { projectOf, type AgentVM } from "./agentsviewmodel";
import { backgroundActivity, shownState, type ShownState } from "./bgactivity";
import { bubbleBadge, stripStatus } from "./chatbubble";
import { bubbleOpenAtom, newBubbleAgent, setBubbleBarTools, toggleBubble } from "./chatbubblestore";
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

/** The bar over an open chat window: the agent's state dot, name, state and project, then the box where its Chat draws
 *  the Skim and Focus read toggles (bubbleBarToolsAtom; empty while it shows the terminal), Split (the window as a column
 *  beside the board, or back over it), Dock (the agent is no bubble of the board any more and shows alone) and Fold (back
 *  to the bubble). 36 px, the grid's --cell-bar-h, so Chat's layer sits right under it. */
export function BubbleWindowBar({
    agent,
    split,
    onSplit,
    onDock,
    onFold,
}: {
    agent: AgentVM;
    split: boolean;
    onSplit: () => void;
    onDock: () => void;
    onFold: () => void;
}) {
    const shown = useShownState(agent);
    const setTools = useCallback((el: HTMLDivElement | null) => setBubbleBarTools(agent.id, el), [agent.id]);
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
            {/* empty, it takes no room: the gap is the toggles' own (Chat's portal brings both or neither) */}
            <div
                ref={setTools}
                data-bubble-window-tools
                className="flex flex-none items-center gap-[4px] empty:hidden"
            />
            <button
                type="button"
                data-bubble-split={split ? "column" : "window"}
                aria-label={split ? "Float the chat over the board" : "Split: chat beside the board"}
                title={split ? "Float the chat over the board" : "Split: chat beside the board"}
                onClick={onSplit}
                className={BAR_BUTTON}
            >
                {split ? <PictureInPicture2 size={14} aria-hidden /> : <PanelRight size={14} aria-hidden />}
            </button>
            <button
                type="button"
                aria-label="Dock: show the agent alone"
                title="Dock: show the agent alone, no longer a bubble of the board"
                onClick={onDock}
                className={BAR_BUTTON}
            >
                <SquareArrowOutUpRight size={14} aria-hidden />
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

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** The strip in a tucked window's place: same right edge and width as the window, 48 px at the + button's height. It
 *  names the agent and its state (stripStatus: never the conversation's words); a press brings the window back. */
export function BubbleStrip({ agent, onOpen }: { agent: AgentVM; onOpen: () => void }) {
    const shown = useShownState(agent);
    const unread = useAtomValue(unreadAgentsAtom).get(agent.id) ?? 0;
    const badge = bubbleBadge(agent.state, unread);
    const line = stripStatus(shown, agent.activity, agent.idleSince, clock);
    return (
        <button
            type="button"
            data-bubble-strip={agent.id}
            aria-label={`Open the chat with ${agent.name}, ${line}`}
            title={`${agent.name} · ${line}: open the chat`}
            onClick={onOpen}
            className={cn(
                "bubble-strip-in absolute bottom-[16px] right-[72px] z-[30] flex h-[48px] w-[360px] max-w-[calc(100%-88px)] cursor-pointer items-center gap-[10px] rounded-[14px] border border-edge-strong bg-surface-raised px-[14px] text-left hover:border-accent",
                FOCUS_RING
            )}
        >
            <StatusDot state={shown} pulse={shown !== "idle"} className="!h-[8px] !w-[8px] flex-none" />
            <span className="min-w-0 max-w-[45%] flex-none truncate text-[12.5px] font-medium text-primary">
                {agent.name}
            </span>
            <span
                data-bubble-strip-state={shown}
                className={cn(
                    "min-w-0 flex-1 truncate text-[12px]",
                    shown === "asking" ? "text-warning" : "text-muted"
                )}
            >
                {line}
            </span>
            {badge?.kind === "unread" ? (
                <span
                    aria-hidden
                    className="flex h-[18px] min-w-[18px] flex-none items-center justify-center rounded-full bg-unread px-[4px] text-[10px] font-semibold leading-none text-background"
                >
                    {badge.label}
                </span>
            ) : null}
        </button>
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

// The last item of the stack: a new Claude agent on this board (newBubbleAgent), which is born as its bubble with its chat
// window open. Shown whether or not the board has a bubble. One launch at a time: a second press while one is starting is
// ignored, since the button has no other sign that it was pressed until the new bubble arrives.
function NewBubbleButton({ model, board }: { model: AgentsViewModel; board: BoardSplit }) {
    const [starting, setStarting] = useState(false);
    const press = () => {
        if (starting) {
            return;
        }
        setStarting(true);
        void newBubbleAgent(model, board).finally(() => setStarting(false));
    };
    return (
        <button
            type="button"
            data-bubble-new
            aria-label="New agent on this board"
            title="New agent on this board"
            aria-busy={starting}
            onClick={press}
            className={cn(
                "relative flex h-[48px] w-[48px] flex-none cursor-pointer items-center justify-center rounded-full border border-dashed border-edge-strong bg-surface-raised text-muted hover:bg-surface-hover hover:text-primary",
                starting && "opacity-60",
                FOCUS_RING
            )}
        >
            <Plus size={20} aria-hidden />
        </button>
    );
}

/** The bubbles of the board on the stage, a column in the board's bottom-right corner, over the board (the grid parent is
 *  `relative`), then the + that starts a new agent on it. A click on a bubble toggles its chat window. Drawn on every stage:
 *  a board with no bubble has the + alone. `right` is its distance from the grid's right edge: more while a split column
 *  stands beside the board, so the stack stays in the board's corner. */
export function BubbleStack({
    model,
    board,
    ids,
    right = 16,
}: {
    model: AgentsViewModel;
    board: BoardSplit;
    ids: readonly string[];
    right?: number;
}) {
    return (
        <div data-chat-bubbles style={{ right }} className="absolute bottom-[16px] z-[31] flex flex-col gap-[12px]">
            {ids.map((id) => (
                <Bubble key={id} model={model} id={id} />
            ))}
            <NewBubbleButton model={model} board={board} />
        </div>
    );
}
