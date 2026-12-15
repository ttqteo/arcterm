// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The card a turn ends in when the agent drew on a board with `wsh board draw` (docs/superpowers/specs/2026-11-19-kael-
// boards-design.md): the board's name, how many shapes it holds (`drawing…` after them while the drawer answers the
// agent's last request), Undo (on the board's newest card only, while its latest drawn turn can be taken back: it takes
// that whole turn back, on the open canvas or in the file), and Open, which opens the board alone on the stage with the chat it reads as a bubble.
// The board never opens by itself. One card per board per turn (chatboard.ts boardsDrawn); what the card says is chatboard.ts's boardCardView, read from the board
// stores (view/boards/boardstore.ts). A board the list does not hold draws nothing: there is nothing to open. The chip of
// a question forwarded from a board is here too: it is the same board, said over your own message.

import { microFade } from "@/app/element/motiontokens";
import { cn, fireAndForget } from "@/util/util";
import { ArrowUpRight, Shapes, Undo2 } from "lucide-react";
import { AnimatePresence, motion, MotionConfig } from "motion/react";
import { undoBoardTurn } from "../boards/boardapplier";
import type { BoardForward } from "../boards/boardforwardmarker";
import { openBoard } from "../boards/boardsplitstore";
import { findBoardByName, useBoardList, useBoardTalk } from "../boards/boardstore";
import type { AgentsViewModel } from "./agents";
import { boardCardView, forwardChip } from "./chatboard";
import { FOCUS_RING, SMALL_BTN, StateDot } from "./chatbrainstormparts";

function BoardCard({ info, model, newest }: { info: BoardInfo; model: AgentsViewModel; newest: boolean }) {
    const talk = useBoardTalk(info.project, info.id);
    const view = boardCardView(info, talk, Date.now(), newest);
    if (view == null) {
        return null;
    }
    return (
        <div
            data-chat-board={view.boardId}
            data-chat-board-drawing={view.drawing ? "" : undefined}
            className="flex min-w-0 items-center gap-[10px] rounded-[10px] border border-edge-mid bg-surface px-[14px] py-[9px] text-[12.5px]"
        >
            <Shapes size={14} strokeWidth={2} aria-hidden className="flex-none text-muted" />
            <span data-chat-board-name title={view.name} className="min-w-0 truncate font-medium text-primary">
                {view.name}
            </span>
            <span data-chat-board-facts className="flex flex-none items-center gap-[6px] text-[11.5px] text-muted">
                {view.drawing ? <StateDot state="working" /> : null}
                {view.facts}
            </span>
            <span className="ml-auto flex flex-none items-center gap-[6px]">
                {/* the board's latest drawn turn takes back whole; the button leaves once it did, or once the drawer is on
                    the next one */}
                <MotionConfig reducedMotion="user">
                    <AnimatePresence initial={false}>
                        {view.undoable ? (
                            <motion.button
                                key="undo"
                                type="button"
                                data-chat-board-undo
                                variants={microFade}
                                initial="initial"
                                animate="animate"
                                exit="exit"
                                title="Take back the board's last drawn turn: what it added goes, what it changed or removed returns"
                                onClick={() => fireAndForget(() => undoBoardTurn(view.project, view.boardId))}
                                className={cn(SMALL_BTN, FOCUS_RING)}
                            >
                                <Undo2 size={12} strokeWidth={2} aria-hidden />
                                Undo
                            </motion.button>
                        ) : null}
                    </AnimatePresence>
                </MotionConfig>
                <button
                    type="button"
                    data-chat-board-open
                    onClick={() => openBoard(model, info.agenttabid, view.project, view.boardId)}
                    className={cn(SMALL_BTN, FOCUS_RING, "font-semibold text-primary")}
                >
                    Open
                    <ArrowUpRight size={12} strokeWidth={2} aria-hidden />
                </button>
            </span>
        </div>
    );
}

/** The chip over a question forwarded from a board: `from <board> · on <shapes>`, drawn above the bubble that holds your
 *  words (the marker line itself is not shown). Over an answer typed into an answer box it reads `answer on <board> · to
 *  <question>` and carries `data-chat-board-chip-answer` too. */
export function ChatBoardChip({ forward }: { forward: BoardForward }) {
    const text = forwardChip(forward);
    return (
        <div
            data-chat-board-chip
            data-chat-board-chip-answer={forward.answerTo !== undefined ? "" : undefined}
            title={text}
            className="mb-[6px] flex min-w-0 max-w-[75%] items-center gap-[6px] self-end rounded-full border border-edge-mid bg-surface px-[10px] py-[3px] text-[11.5px] text-muted"
        >
            <Shapes size={12} strokeWidth={2} aria-hidden className="flex-none" />
            <span className="min-w-0 truncate">{text}</span>
        </div>
    );
}

/** The card of one board a turn drew on, found by the name the call gave it in the agent's project. `project` is the
 *  agent's (never empty: the list of "" is every project's, and a name could match another project's board). `newest`:
 *  the turn is the last of the conversation to draw on the board (chatboard.ts newestBoardCards); only that card offers
 *  Undo. */
export function ChatBoardCard({
    board,
    project,
    model,
    newest,
}: {
    board: string;
    project: string;
    model: AgentsViewModel;
    newest: boolean;
}) {
    const info = findBoardByName(useBoardList(project), board);
    return info != null ? <BoardCard info={info} model={model} newest={newest} /> : null;
}
