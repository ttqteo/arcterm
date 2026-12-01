// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The board an agent is a bubble of: the open board the agent is attached to on the stage (boardbubbles.ts). The chat box
// offers it as a dashed chip under the box (chatboardchip.tsx); a click attaches it to the next message only, which
// then ends with `board:<id>`, the reference the `@` picker writes (refmention.ts) and the arc mod's prompt hook tells
// the agent to draw on (claude/arc-mod/hooks/refs-core.ts). Nothing rides unless the person picks it: a message that
// says nothing of the board carries none. Pure.

import { boardOfBubble, type Bubbles } from "../boards/boardbubbles";
import type { BoardSplit } from "../boards/boardentries";
import { refSpans } from "./refbadge";

// The open board `agentId` is a bubble of (an agent is the bubble of one board at most). Undefined when the agent is a
// bubble of no board, or of one that is closed: a closed board shows no stage, so there is no board beside the chat.
export function besideBoard(
    bubbles: Bubbles,
    agentId: string,
    open: ReadonlyMap<string, BoardSplit>
): BoardSplit | undefined {
    const key = boardOfBubble(bubbles, agentId);
    return key == null ? undefined : open.get(key);
}

// The message with the board's reference at its end: left as it is when there is no board, nothing typed, a
// `/command` or a `! command` (neither is a prompt the hook reads), or the text already names that board (a prefix of
// its id counts, as the hook matches it).
export function withBoardRef(text: string, boardId: string | undefined): string {
    const t = text.trim();
    if (boardId == null || boardId === "" || t === "" || t.startsWith("/") || t.startsWith("!")) {
        return text;
    }
    const id = boardId.toLowerCase();
    if (refSpans(t).some((r) => r.kind === "board" && id.startsWith(r.id))) {
        return text;
    }
    return `${text.replace(/\s+$/, "")} board:${boardId}`;
}
