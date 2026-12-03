// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The chip in the chat box's row, left of Send, while the agent is a bubble of an open board (chatboardref.ts): the board's
// mark alone, 28px like `+` and Send so the box stays one row in the bubble's narrow window, its name in the title. Dashed
// and muted it offers the board; a click attaches it to the next message (accent, solid), which then ends with
// `board:<id>`. It lets go once that message is sent, so a message that says nothing of the board carries none. The
// pick is per agent and per board: the agent moved to another board starts unpicked.

import { globalStore } from "@/app/store/jotaiStore";
import { cn } from "@/util/util";
import { atom, useAtomValue, type PrimitiveAtom } from "jotai";
import { Shapes } from "lucide-react";
import { boardBubblesAtom } from "../boards/boardbubblesstore";
import { boardKey, openBoardsAtom, type BoardSplit } from "../boards/boardentries";
import { useBoardList } from "../boards/boardstore";
import { besideBoard } from "./chatboardref";

// agent id -> the key of the board picked for its next message
const pickedAtom = atom<Record<string, string>>({}) as PrimitiveAtom<Record<string, string>>;

export interface ChatBoard {
    board: BoardSplit;
    name: string;
    picked: boolean;
}

// The open board the agent is a bubble of, its name and whether it rides the next message; null with none.
export function useChatBoard(agentId: string): ChatBoard | null {
    const bubbles = useAtomValue(boardBubblesAtom);
    const open = useAtomValue(openBoardsAtom);
    const picked = useAtomValue(pickedAtom)[agentId];
    const board = besideBoard(bubbles, agentId, open);
    // the every-project list the `@` picker reads too: the board's own project would be a second read of the same files
    const list = useBoardList("");
    if (board == null) {
        return null;
    }
    const info = list?.find((b) => b.project === board.project && b.id === board.boardId);
    return { board, name: info?.name ?? "Board", picked: picked === boardKey(board) };
}

export function setBoardPicked(agentId: string, board: BoardSplit | null): void {
    const next = { ...globalStore.get(pickedAtom) };
    if (board == null) {
        delete next[agentId];
    } else {
        next[agentId] = boardKey(board);
    }
    globalStore.set(pickedAtom, next);
}

export function ChatBoardChip({ agentId, chat }: { agentId: string; chat: ChatBoard }) {
    const { board, name, picked } = chat;
    return (
        <button
            type="button"
            data-chat-board-chip={picked ? "on" : "off"}
            aria-pressed={picked}
            // the box keeps the caret: a click here is a pick, not a move out of the box
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setBoardPicked(agentId, picked ? null : board)}
            aria-label={picked ? `Take ${name} off your next message` : `Attach ${name} to your next message`}
            title={
                picked
                    ? `${name} rides your next message as board:${board.boardId}, so the agent draws or answers on it. Click to take it off`
                    : `Ask about ${name}: attach it to your next message`
            }
            className={cn(
                "flex size-[28px] flex-none cursor-pointer items-center justify-center rounded-[8px] border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                picked
                    ? "border-accent/45 bg-accentbg text-accent hover:border-accent"
                    : "border-dashed border-edge-mid text-muted hover:border-edge-strong hover:text-primary"
            )}
        >
            <Shapes size={14} strokeWidth={1.8} aria-hidden />
        </button>
    );
}
