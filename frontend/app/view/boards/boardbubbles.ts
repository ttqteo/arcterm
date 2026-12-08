// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Which agent is a bubble of which board, and which board is in front. A board stands alone on the Agent surface (a
// "stage") with the agents attached to it floating in its corner as bubbles (chatbubble.ts draws them). The attachments
// are a record of their own, boardKey -> agent ids, oldest first, because a project has one grid but any number of boards
// and a bubble must outlive the grid state (boardbubblesstore.ts persists it). Pure: no React, no store. The store half
// is boardbubblesstore.ts; the rules here are what it and the surface share.

import type { GridState, ProjectGrids } from "../agents/agentgrid";
import { projectNameFromTranscriptPath } from "../agents/projectname";
import { boardCellRef, isBoardCell } from "./boardcell";
import { boardKey } from "./boardentries";

// boardKey -> the agents attached to that board, oldest first. A board with no bubble has no entry, and an agent is on
// one board at most.
export type Bubbles = Readonly<Record<string, readonly string[]>>;

// What these rules read of a roster tab; an AgentVM fits.
export interface BubbleTab {
    id: string;
    kind?: string; // "agent" | "terminal" | "background"; none = agent
    blockId?: string; // its terminal; a tab with none (a pending one) is not live yet
    agent?: string; // coding-agent identity: claude | codex | pi …
    sleeping?: unknown; // asleep: its process is gone, its row stays
    project?: string;
    transcriptPath?: string; // where its project is read from when it names none (projectOf)
}

const isAgentKind = (t: BubbleTab) => t.kind == null || t.kind === "agent";
const hasTerminal = (t: BubbleTab) => t.blockId != null;

// Whatever storage holds, repaired: board keys with lists of agent ids, each id once, on the first board that names it.
// A board with no id left has no entry.
export function parseBubbles(raw: unknown): Bubbles {
    if (raw == null || typeof raw !== "object" || Array.isArray(raw)) {
        return {};
    }
    const out: Record<string, string[]> = {};
    const seen = new Set<string>();
    for (const [board, value] of Object.entries(raw)) {
        if (board === "" || !Array.isArray(value)) {
            continue;
        }
        const ids: string[] = [];
        for (const id of value) {
            if (typeof id === "string" && id !== "" && !seen.has(id)) {
                seen.add(id);
                ids.push(id);
            }
        }
        if (ids.length > 0) {
            out[board] = ids;
        }
    }
    return out;
}

// `id` is a bubble of `board`, the last one added. It leaves the board it was on, if another; on this board it moves to
// last (the board's reader is the last Claude bubble, so attaching again makes the agent the reader).
export function attachBubble(b: Bubbles, board: string, id: string): Bubbles {
    if (board === "" || id === "") {
        return b;
    }
    const out: Record<string, readonly string[]> = {};
    for (const [key, ids] of Object.entries(b)) {
        const rest = ids.filter((x) => x !== id);
        if (key === board) {
            out[key] = [...rest, id];
        } else if (rest.length > 0) {
            out[key] = rest;
        }
    }
    out[board] ??= [id];
    return out;
}

// `id` is no bubble of any board. The same object when it was none.
export function detachBubble(b: Bubbles, id: string): Bubbles {
    if (boardOfBubble(b, id) == null) {
        return b;
    }
    const out: Record<string, readonly string[]> = {};
    for (const [key, ids] of Object.entries(b)) {
        const rest = ids.filter((x) => x !== id);
        if (rest.length > 0) {
            out[key] = rest;
        }
    }
    return out;
}

// The board `id` is a bubble of.
export function boardOfBubble(b: Bubbles, id: string): string | undefined {
    return Object.keys(b).find((board) => b[board].includes(id));
}

// The agent to show alone (bubbleAloneAtom) when the focus moves to `id` while `front` is the board in front: a bubble of a
// board other than that one shows as any agent does, not over its board; null for a bubble of the board in front (it stays
// its bubble) and for an agent that is no bubble.
export function aloneUnlessInFront(b: Bubbles, id: string, front: string | null): string | null {
    const board = boardOfBubble(b, id);
    return board != null && board !== front ? id : null;
}

// A double-click on a bubble's tree row (bubbleAloneAtom after it): a bubble of the board in front shows alone, its chat
// the whole stage while the board stays open behind it; one shown alone while its board is open goes back over the board.
// `front` and `alone` are read before the click's pick moves the focus. undefined: nothing changes (no bubble, or a bubble
// whose board is closed: closedBoardOf opens that board instead).
export function toggledAlone(
    b: Bubbles,
    id: string,
    front: string | null,
    alone: string | null,
    openBoards: ReadonlySet<string>
): string | null | undefined {
    const board = boardOfBubble(b, id);
    if (board == null) {
        return undefined;
    }
    if (front === board) {
        return id;
    }
    if (alone === id && openBoards.has(board)) {
        return null;
    }
    return undefined;
}

// A double-click on the tree row of a live bubble whose board is closed: the board to open again, so the agent goes back
// over it as a bubble. Its board closed, the agent shows alone, and the tree still nests it under the board (a live
// chat's latest board stays listed), so the double-click reads as "back to the board". undefined for an open board, an
// agent that is no bubble, and one that cannot show as a bubble (no terminal: asleep).
export function closedBoardOf(
    b: Bubbles,
    id: string,
    openBoards: ReadonlySet<string>,
    roster: readonly BubbleTab[]
): string | undefined {
    const board = boardOfBubble(b, id);
    if (board == null || openBoards.has(board) || !liveBubbles(b, board, roster).includes(id)) {
        return undefined;
    }
    return board;
}

// A board's bubbles that can show: attached, in the roster, an agent (no terminal or background agent) with a terminal.
// In attach order.
export function liveBubbles(b: Bubbles, board: string, roster: readonly BubbleTab[]): string[] {
    const byId = new Map(roster.map((t) => [t.id, t]));
    return (b[board] ?? []).filter((id) => {
        const t = byId.get(id);
        return t != null && isAgentKind(t) && hasTerminal(t);
    });
}

// The attachments with the agents that left the roster, or are no agent, taken off. A tab with no terminal yet stays (a
// new agent is in the roster before its terminal is). The same object when nothing goes.
export function pruneBubbles(b: Bubbles, roster: readonly BubbleTab[]): Bubbles {
    const byId = new Map(roster.map((t) => [t.id, t]));
    let changed = false;
    const out: Record<string, readonly string[]> = {};
    for (const [board, ids] of Object.entries(b)) {
        const kept = ids.filter((id) => {
            const t = byId.get(id);
            return t != null && isAgentKind(t);
        });
        changed ||= kept.length !== ids.length;
        if (kept.length > 0) {
            out[board] = kept;
        }
    }
    return changed ? out : b;
}

// Whether a tab can be dragged onto a board as its bubble: an agent (no terminal, no background agent) with a terminal,
// of the board's project, as projectOf reads it (agentsviewmodel.ts). A sleeping agent can: it shows as a bubble with its
// state, and only never reads the board (boardReader).
export function canBeBubble(tab: BubbleTab | undefined, boardProject: string): boolean {
    if (tab == null || !isAgentKind(tab) || !hasTerminal(tab)) {
        return false;
    }
    const project = tab.project || projectNameFromTranscriptPath(tab.transcriptPath ?? "");
    return project !== "" && project === boardProject;
}

// The chat a board reads: its last attached bubble that is live, awake and a Claude agent. Other runtimes can be bubbles
// but wavesrv's board drawer reads only a Claude chat. undefined with none: the board keeps the chat it has.
export function boardReader(b: Bubbles, board: string, roster: readonly BubbleTab[]): string | undefined {
    const byId = new Map(roster.map((t) => [t.id, t]));
    return liveBubbles(b, board, roster)
        .reverse()
        .find((id) => {
            const t = byId.get(id);
            return t != null && t.agent === "claude" && t.sleeping == null;
        });
}

// The board an explicit open put in front: `holder` is the agent that was in focus then (undefined when none was), which
// is what the grid shows again once the board goes.
export interface Stage {
    board: string;
    holder: string | undefined;
}

// The board in front, as a boardKey, or null: the agent grid shows. A board shows only while it is open. (a) The stage an
// explicit open set, while the focus is its holder or one of the board's live bubbles; else (b) the board the focused
// agent is a live bubble of. (b) is what makes focusing a bubble from anywhere show its board; (a) is only for a board
// with no live bubble, which still shows alone. Neither while the focus is `alone`: a bubble picked in the tree while its
// board was not in front shows alone, as any agent does (boardbubblesstore.ts bubbleAloneAtom).
export function stageOnScreen(input: {
    focusId: string | undefined;
    bubbles: Bubbles;
    stage: Stage | null;
    openBoards: ReadonlySet<string>;
    roster: readonly BubbleTab[];
    alone?: string | null;
}): string | null {
    const { focusId, bubbles, stage, openBoards, roster } = input;
    if (focusId != null && focusId === input.alone) {
        return null;
    }
    if (stage != null && openBoards.has(stage.board)) {
        if (
            focusId === stage.holder ||
            (focusId != null && liveBubbles(bubbles, stage.board, roster).includes(focusId))
        ) {
            return stage.board;
        }
    }
    if (focusId == null) {
        return null;
    }
    const board = boardOfBubble(bubbles, focusId);
    if (board != null && openBoards.has(board) && liveBubbles(bubbles, board, roster).includes(focusId)) {
        return board;
    }
    return null;
}

// Whether the board in front (`front`, stageOnScreen's answer) stands in for `id`: it is the agent that was in focus when
// a board with no live bubble opened (the stage's holder, no bubble of it), and the board shows in its place. Its tree row
// does not read as selected then, and picking it shows it again (boardbubblesstore.ts pickFromTree). A live bubble that
// holds the stage is not stood in for: it shows over its board.
export function standsInFor(
    stage: Stage | null,
    front: string | null,
    id: string | undefined,
    bubbles: Bubbles,
    roster: readonly BubbleTab[]
): boolean {
    return (
        id != null &&
        stage != null &&
        front === stage.board &&
        stage.holder === id &&
        !liveBubbles(bubbles, stage.board, roster).includes(id)
    );
}

// A project's grid saved with a board cell (the board beside agents) opens as the board alone: its other cells become the
// board's bubbles, in grid order (the first board of a grid takes them; a grid never held two boards' agents apart), and
// the grid is its focused tab alone. A grid with no tab left goes. A cell saved before boards were cells of their own
// (`board:<agentId>`) names no board, so the reconcile that drops it is left to. The same objects when nothing migrates.
export function migrateBoardSplits(
    grids: ProjectGrids,
    b: Bubbles
): { grids: ProjectGrids; bubbles: Bubbles; changed: boolean } {
    let bubbles = b;
    let changed = false;
    const next: Record<string, GridState> = {};
    for (const [project, grid] of Object.entries(grids.grids)) {
        const board = grid.ids.map(boardCellRef).find((ref) => ref != null);
        if (board == null) {
            next[project] = grid;
            continue;
        }
        changed = true;
        const tabs = grid.ids.filter((id) => !isBoardCell(id));
        if (tabs.length === 0) {
            continue;
        }
        for (const id of tabs) {
            bubbles = attachBubble(bubbles, boardKey(board), id);
        }
        const focused = grid.focused != null && tabs.includes(grid.focused) ? grid.focused : tabs[0];
        next[project] = { ids: [focused], focused };
    }
    if (!changed) {
        return { grids, bubbles: b, changed: false };
    }
    return { grids: { project: grids.project, grids: next }, bubbles, changed: true };
}
