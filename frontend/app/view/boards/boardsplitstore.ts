// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The open boards (boardentries.ts holds the persisted list; boardbubbles.ts the stage rule that puts one in front and
// boardbubblesstore.ts the bubbles). An open board shows alone on the Agent surface, its bubbles in its corner. Module-level,
// like the chat mode, because any opener (the board card, the toast, Library, `wsh ui`, the tree's board row) opens one
// without holding a cell.

import { pushToast } from "@/app/cockpit/notificationstore";
import { globalStore } from "@/app/store/jotaiStore";
import { atom, type PrimitiveAtom } from "jotai";
import { atomFamily, atomWithStorage } from "jotai/utils";
import { setAgentView } from "../agents/agentview";
import { setChatMode } from "../agents/chatmodestore";
import type { GridModel } from "../agents/gridstore";
import { untieBoardChat } from "./boardactions";
import { boardOfBubble, boardReader, canBeBubble, liveBubbles } from "./boardbubbles";
import {
    attachToBoard,
    boardBubblesAtom,
    boardStageAtom,
    bubbleAloneAtom,
    detachFromBoard,
    forgetBoardLeft,
    stageShownAtom,
} from "./boardbubblesstore";
import {
    boardEntriesAtom,
    boardKey,
    openBoardsAtom,
    parseBoardEntries,
    parseBoardKey,
    type BoardSplit,
} from "./boardentries";
import { boardListAtom, boardViewportAtom } from "./boardstore";

export type { BoardSplit } from "./boardentries";

// Whether a board is open.
export const boardOpenAtom = atomFamily((key: string) => atom((get) => get(openBoardsAtom).has(key)));

function setOpen(ref: BoardSplit, open: boolean): void {
    const list = parseBoardEntries(globalStore.get(boardEntriesAtom)).filter((b) => boardKey(b) !== boardKey(ref));
    globalStore.set(boardEntriesAtom, open ? [...list, { project: ref.project, boardId: ref.boardId }] : list);
}

// The boards removed from the tree's list, by key, with their activets then (agentsidebarmodel.ts treeBoards): kept
// across launches; opening one again takes it off.
export const hiddenBoardsAtom = atomWithStorage<Record<string, number>>("board.tree.hidden", {}, undefined, {
    getOnInit: true,
}) as PrimitiveAtom<Record<string, number>>;

export function unhide(ref: BoardSplit): void {
    const key = boardKey(ref);
    const hidden = globalStore.get(hiddenBoardsAtom) ?? {};
    if (key in hidden) {
        const next = { ...hidden };
        delete next[key];
        globalStore.set(hiddenBoardsAtom, next);
    }
}

// Close (the tree row's menu, the board header's ×): the board closes and its tree row goes with it until the board is
// active again (a later turn or drawing) or opened again. The board itself stays, in Library → Boards. `activets` is the
// board's then; undefined reads it from the project's loaded list (now when the list is not read).
export function dismissBoard(model: GridModel, ref: BoardSplit, activets?: number): void {
    if (globalStore.get(openBoardsAtom).has(boardKey(ref))) {
        closeBoard(model, ref);
    }
    const ts = activets ?? globalStore.get(boardListAtom(ref.project))?.find((b) => b.id === ref.boardId)?.activets;
    globalStore.set(hiddenBoardsAtom, {
        ...(globalStore.get(hiddenBoardsAtom) ?? {}),
        [boardKey(ref)]: ts ?? Date.now(),
    });
}

// what openBoard needs of AgentsViewModel; spelled out so it can be tested without one
export interface BoardOpenModel extends GridModel {
    openTerminal(agentId: string): void;
}

// The chat a board is tied to (BoardInfo.agenttabid), from the project's list when it is loaded; undefined when the list
// is not read yet, the board is not in it or it has no chat.
export function boardTie(ref: BoardSplit): string | undefined {
    const info = globalStore.get(boardListAtom(ref.project))?.find((b) => b.id === ref.boardId);
    return info?.agenttabid || undefined;
}

// Open a board on the stage: it shows alone on the Agent surface with its bubbles in its corner. The one opener: the board
// card, the drawer's toast, Library, `wsh ui`, the switcher and the tree's board row all come here. An open attaches no
// agent by itself: the person drags one onto the board or picks the board's chat. `attach` is only for an open that comes
// from the agent's own edit (the card its `wsh board draw` turn ends in, the toast of the drawer drawing for it): the
// board's tied chat (BoardInfo.agenttabid), which edited it. Every other opener passes undefined.
//   - the board opens (and leaves the tree's hidden list);
//   - `attach` becomes the board's last bubble when it can be one (canBeBubble) and is not yet; it leaves the board it
//     was on, if another;
//   - the focus goes to the board's reader (its last live Claude bubble), else its last live bubble: its terminal slot and
//     Chat come back (closing a Review, Brainstorm or Canvas pane), and the stage is held by it. A bubble in focus shows its
//     board, and the surface opens that bubble's window (D7);
//   - with no live bubble the stage holds the agent in focus, which stays where it is (the first live agent when none is
//     in focus yet, so the Agent surface has an agent to stand the board over).
export function openBoard(model: BoardOpenModel, attach: string | undefined, project: string, boardId: string): void {
    const ref = { project, boardId };
    const key = boardKey(ref);
    // a bubble the tree showed alone shows over its board again
    globalStore.set(bubbleAloneAtom, null);
    unhide(ref);
    setOpen(ref, true);
    const agents = globalStore.get(model.agentsAtom);
    if (
        attach != null &&
        attach !== "" &&
        boardOfBubble(globalStore.get(boardBubblesAtom), attach) !== key &&
        canBeBubble(
            agents.find((a) => a.id === attach),
            project
        )
    ) {
        attachToBoard(ref, attach, agents);
    }
    const bubbles = globalStore.get(boardBubblesAtom);
    const target = boardReader(bubbles, key, agents) ?? liveBubbles(bubbles, key, agents).at(-1);
    const holder = target ?? globalStore.get(model.focusIdAtom) ?? agents.find((a) => a.blockId != null)?.id;
    globalStore.set(boardStageAtom, { board: key, holder });
    if (holder != null) {
        model.openTerminal(holder);
        setAgentView(holder, "terminal", Date.now());
        setChatMode(holder, "chat");
    }
}

// Dock (a bubble's chat window): the agent is no bubble of the board any more and shows alone. The stage clears before the
// focus moves, so the focus on the agent does not read as a bubble in front of its board.
export function dockBubble(model: BoardOpenModel, agentId: string): void {
    detachFromBoard(agentId, globalStore.get(model.agentsAtom));
    globalStore.set(boardStageAtom, null);
    model.openTerminal(agentId);
}

// Remove from board (a bubble's menu, on the board or its tree row): the agent is no bubble of its board any more, and the
// focus stays where it is. A board that was in front stays in front: the agent in focus holds the stage, and with the
// focus on the agent removed the board stands in for it (boardbubbles.ts standsInFor; picking its row shows it alone). A
// board not in front lets go of a stage the agent held, so the agent shows alone when it is picked.
// When the board is left with no reader and was tied to the agent, the tie is cut in wavesrv (untieBoardChat): a tie kept
// would have the board read that chat still, list it under that chat, and attach it again on the next open. With another
// reader left the reader sync moves the tie to it.
export function removeFromBoard(model: GridModel, agentId: string): void {
    const roster = globalStore.get(model.agentsAtom);
    const key = boardOfBubble(globalStore.get(boardBubblesAtom), agentId);
    // read before the detach: once the agent is no bubble, a focus on it no longer shows the board
    const inFront = key != null && globalStore.get(stageShownAtom(model)) === key;
    detachFromBoard(agentId, roster);
    const ref = key != null ? parseBoardKey(key) : undefined;
    if (
        ref != null &&
        boardTie(ref) === agentId &&
        boardReader(globalStore.get(boardBubblesAtom), key, roster) == null
    ) {
        untieBoardChat(ref, agentId).catch((err: unknown) =>
            pushToast({
                title: "The board still reads that chat",
                message: err instanceof Error ? err.message : String(err),
                level: "warn",
            })
        );
    }
    const focusId = globalStore.get(model.focusIdAtom);
    if (inFront && focusId != null) {
        globalStore.set(boardStageAtom, { board: key, holder: focusId });
    } else if (globalStore.get(boardStageAtom)?.holder === agentId) {
        globalStore.set(boardStageAtom, null);
    }
}

// The board leaves the open list and the stage clears, so the agent in focus shows alone; its tree row stays (dismissBoard
// is the person's Close). The bubbles stay the board's and show again when it opens, folded, the view fitted to a drawing:
// how the board was left is only for coming back to one still open. `_model` keeps the signature its callers have.
export function closeBoard(_model: GridModel, ref: BoardSplit): void {
    setOpen(ref, false);
    forgetBoardLeft(boardKey(ref));
    const view = globalStore.get(boardViewportAtom(ref.boardId));
    if (view?.moved) {
        globalStore.set(boardViewportAtom(ref.boardId), { ...view, moved: false });
    }
    if (globalStore.get(boardStageAtom)?.board === boardKey(ref)) {
        globalStore.set(boardStageAtom, null);
    }
}

// The header's switcher: the other board opens on the stage as any opener opens it (openBoard, attaching no agent), then
// the board left closes.
export function switchBoard(model: BoardOpenModel, from: BoardSplit, boardId: string): void {
    const to = { project: from.project, boardId };
    if (boardKey(to) === boardKey(from)) {
        return;
    }
    openBoard(model, undefined, to.project, to.boardId);
    closeBoard(model, from);
}

// The Agent tree's own fold, chosen by hand and kept across launches.
export const treeFoldedAtom = atomWithStorage<boolean>("agent.tree.folded", false);
