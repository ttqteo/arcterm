// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Chat bubble's two views (chatbubble.ts decides what they show). The bubble stack: one 48 px round button per agent
// attached to the board on the stage, in the board's bottom-right corner, each with the provider's mark, a state dot and a
// badge (unread, or "?" while the agent asks), and last a + that opens the board's draft for a new agent
// (chatbubbledraftview.tsx), wearing a dot while the board keeps one. The window bar: the 36 px
// bar the agent's cell wears while its chat window is open over the board (agentsurface.tsx restyles the cell in place; this
// bar stands where the grid's cell bar would).

import { springPop } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { selectAtom } from "jotai/utils";
import { Minus, PanelRight, PictureInPicture2, Plus, SquareArrowOutUpRight } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo } from "react";
import { boardKey, type BoardSplit } from "../boards/boardentries";
import { STATE_COLOR, STATE_LABEL } from "./agentheader";
import type { AgentsViewModel } from "./agents";
import { projectOf, type AgentVM } from "./agentsviewmodel";
import { bubbleMenuItems } from "./agenttree";
import { backgroundActivity, shownState, type ShownState } from "./bgactivity";
import { bubbleBadge } from "./chatbubble";
import { draftAttachKey, draftHasContent, draftWindowId } from "./chatbubbledraft";
import { boardDraftsAtom, bubbleOpenAtom, draftSentAtom, toggleBubble } from "./chatbubblestore";
import { attachmentDraftsAtom } from "./composerattachments";
import { machineServersReadingAtom } from "./machineserversstore";
import { useBubbleRowLight } from "./runoriginlitstore";
import { RuntimeMark } from "./runtimemark";
import { StatusDot } from "./statusdot";
import { backgroundTasksAtomFor } from "./subagentsstore";
import { unreadAgentsAtom } from "./unreadagentsstore";

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
export const BAR_BUTTON = `flex h-[22px] w-[22px] shrink-0 cursor-pointer items-center justify-center rounded-[5px] text-muted hover:bg-surface-hover hover:text-primary ${FOCUS_RING}`;

// The state the agent header draws (agentheader.tsx): an idle agent that still has background work reads as that work, and
// one that failed to start reads idle.
function useShownState(agent: AgentVM): ShownState {
    const bgTasks = useAtomValue(backgroundTasksAtomFor(agent.id));
    const machineServers = useAtomValue(machineServersReadingAtom).servers;
    return agent.startError != null ? "idle" : shownState(agent.state, backgroundActivity(bgTasks, machineServers));
}

/** The bar over an open chat window: the agent's state dot, name, state and project, then Split (the window as a column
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
    return <BubbleButton model={model} agent={agent} open={open} unread={unread} />;
}

// Split from Bubble so the state hooks run only for an agent the roster holds. A right-click raises the agent's menu
// (agenttree.tsx bubbleMenuItems), built as it opens so it reads the chat window and the sleep state of that moment.
function BubbleButton({
    model,
    agent,
    open,
    unread,
}: {
    model: AgentsViewModel;
    agent: AgentVM;
    open: boolean;
    unread: number;
}) {
    const shown = useShownState(agent);
    const badge = bubbleBadge(agent.state, unread);
    const words = `${agent.name}, ${STATE_LABEL[shown]}`;
    const rowLight = useBubbleRowLight(agent.id);
    return (
        <button
            type="button"
            data-chat-bubble={agent.id}
            aria-pressed={open}
            aria-label={words}
            title={words}
            onClick={() => toggleBubble(agent.id)}
            onContextMenu={(e) => ContextMenuModel.getInstance().showContextMenu(bubbleMenuItems(model, agent), e)}
            {...rowLight}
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

// The last item of the stack: the board's draft for a new Claude agent (chatbubbledraft.ts). A press opens its window, or
// folds it when it is open, as a bubble's press does; nothing starts until the draft is sent. Shown whether or not the
// board has a bubble. While the board keeps a draft (typed text or a file, or one being sent) it wears a dot that says so.
function NewBubbleButton({ board }: { board: BoardSplit }) {
    const key = boardKey(board);
    const id = draftWindowId(key);
    const open = useAtomValue(bubbleOpenAtom).has(id);
    const draft = useAtomValue(boardDraftsAtom).get(key);
    const files = useAtomValue(attachmentDraftsAtom).get(draftAttachKey(key))?.length ?? 0;
    const sending = useAtomValue(draftSentAtom)?.board === key;
    const kept = sending || draftHasContent(draft, files);
    const words = kept ? "New agent on this board (a draft is kept)" : "New agent on this board";
    const dotMotion = usePartMotion(springPop);
    return (
        <button
            type="button"
            data-bubble-new
            data-bubble-new-draft={kept ? "" : undefined}
            aria-pressed={open}
            aria-label={words}
            title={words}
            onClick={() => toggleBubble(id)}
            className={cn(
                "relative flex h-[48px] w-[48px] flex-none cursor-pointer items-center justify-center rounded-full bg-surface-raised hover:bg-surface-hover hover:text-primary",
                open ? "border-2 border-accent text-primary" : "border border-dashed border-edge-strong text-muted",
                FOCUS_RING
            )}
        >
            <Plus size={20} aria-hidden />
            {/* the dot pops in as the draft is kept and out as it goes (sent, or its text cleared and folded) */}
            <AnimatePresence initial={false}>
                {kept ? (
                    <motion.span
                        key="draft"
                        {...dotMotion}
                        aria-hidden
                        data-bubble-draft-dot
                        className="absolute right-[1px] top-[1px] h-[11px] w-[11px] rounded-full border-2 border-surface-raised bg-accent"
                    />
                ) : null}
            </AnimatePresence>
        </button>
    );
}

/** The bubbles of the board on the stage, a column in the board's bottom-right corner, over the board (the grid parent is
 *  `relative`), then the + that opens the board's draft for a new agent. A click on a bubble toggles its chat window. Drawn on every stage:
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
            <NewBubbleButton board={board} />
        </div>
    );
}
