// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// What the board beside an agent's chat shows, for `wsh board view`: the arc mod runs it as the person sends a prompt, so
// the agent knows which drawing they are looking at. Pure.

import { boardOfBubble, type Bubbles } from "./boardbubbles";
import type { BoardDrawings } from "./boarddrawings";
import type { BoardSplit } from "./boardentries";

// The board in front (`front`, a boardKey), when `agentId` is a bubble of it: open but behind another view it is not what
// the person sees, and a board in front of other agents says nothing of this one's chat.
export function boardOnScreen(
    agentId: string,
    front: string | null,
    bubbles: Bubbles,
    open: ReadonlyMap<string, BoardSplit>
): BoardSplit | undefined {
    return front != null && boardOfBubble(bubbles, agentId) === front ? open.get(front) : undefined;
}

export function boardViewOf(board: BoardSplit, row: BoardDrawings | null, selected: readonly string[]): UiBoardView {
    const view: UiBoardView = {
        project: board.project,
        boardid: board.boardId,
        drawings: row?.drawings.length ?? 0,
        selected: [...selected],
    };
    const d = row?.drawings.find((x) => x.id === row.inView);
    return d == null ? view : { ...view, drawingid: d.id, drawingn: d.n, drawingtitle: d.title };
}
