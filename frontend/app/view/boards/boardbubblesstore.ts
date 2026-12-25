// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The store half of the board bubbles (boardbubbles.ts holds the rules): which agent is a bubble of which board, saved
// under localStorage "board.bubbles" so it survives a restart, which board stands in front, and the board's reader kept in
// step with its bubbles. Module-level because any opener (the drop overlay, the board's chat picker, + New agent, the
// surface's roster effects) writes it without holding a cell. A leaf on purpose: gridstore.ts imports it (a grid saved
// with a board migrates here), so nothing in this file may import gridstore.

import { pushToast } from "@/app/cockpit/notificationstore";
import { globalStore } from "@/app/store/jotaiStore";
import { atom, type Atom, type PrimitiveAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { moveBoardToChat } from "./boardactions";
import {
    aloneUnlessInFront,
    attachBubble,
    boardOfBubble,
    boardReader,
    detachBubble,
    liveBubbles,
    panelBoard,
    parseBubbles,
    pruneBubbles,
    stageOnScreen,
    standsInFor,
    type BubbleTab,
    type Bubbles,
    type Stage,
} from "./boardbubbles";
import { boardKey, openBoardsAtom, parseBoardKey, type BoardSplit } from "./boardentries";
import { boardListAtom } from "./boardstore";

// The cast is the one the other getOnInit atoms carry (gridstore.ts storedGridsAtom): with `undefined` for the storage
// argument jotai resolves the async overload. getOnInit keeps the first read from seeing the empty default, which the
// surface's prune would then save over the real value.
const storedBubblesAtom = atomWithStorage<unknown>("board.bubbles", {}, undefined, {
    getOnInit: true,
}) as PrimitiveAtom<unknown>;

// Read through parseBubbles so whatever is in storage (a hand edit, an older shape) is repaired, not trusted.
export const boardBubblesAtom = atom(
    (get) => parseBubbles(get(storedBubblesAtom)),
    (_get, set, next: Bubbles) => set(storedBubblesAtom, next)
);

// The board an explicit open put in front (boardbubbles.ts Stage). In memory: a launch shows what the focus shows.
export const boardStageAtom = atom<Stage | null>(null) as PrimitiveAtom<Stage | null>;

// The bubble the tree showed alone: picked from its row while its board was not in front, it shows as any agent does, not
// over its board (boardbubbles.ts stageOnScreen `alone`). It lapses once the focus leaves it (the Agent surface clears it)
// and when a board opens (openBoard). In memory.
export const bubbleAloneAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

// How a board stood as it left the stage (another agent picked, another board): the chat window open over or beside it (an
// agent's id, or its draft window's), and whether the right panel showed at each width. Coming back to it shows it so again,
// while a board just opened starts with its chats folded and the panel shut (agentsurface.tsx). Closing it forgets this
// (boardsplitstore.ts closeBoard), and so does a restart: in memory.
export interface BoardLeft {
    window?: string;
    rail?: { wide: boolean; narrow: boolean };
}
const boardLeftAtom = atom<ReadonlyMap<string, BoardLeft>>(new Map<string, BoardLeft>()) as PrimitiveAtom<
    ReadonlyMap<string, BoardLeft>
>;

export function boardLeft(board: string): BoardLeft | undefined {
    return globalStore.get(boardLeftAtom).get(board);
}

// Keeps the parts given, the others as they were. Nothing for a board that is not open: it left the stage by closing.
export function keepBoardLeft(board: string, part: BoardLeft): void {
    if (globalStore.get(openBoardsAtom).has(board)) {
        const now = globalStore.get(boardLeftAtom);
        globalStore.set(boardLeftAtom, new Map(now).set(board, { ...now.get(board), ...part }));
    }
}

export function forgetBoardLeft(board: string): void {
    const next = new Map(globalStore.get(boardLeftAtom));
    if (next.delete(board)) {
        globalStore.set(boardLeftAtom, next);
    }
}

// The board (its `project/id` key) whose bubble's tree row is under the pointer: the board's own row lights while it is,
// so a bubble far from its board (pinned, in another block) still shows which row is its board. In memory.
export const hoveredBubbleBoardAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

// The pointer handlers of an agent's tree row for that light. The board is read when the pointer enters, so a row made a
// bubble while drawn lights it too; an agent that is no bubble lights nothing. The pointer leaves one row before it
// enters the next, so leaving always clears.
export function bubbleHoverProps(agentId: string): { onPointerEnter: () => void; onPointerLeave: () => void } {
    return {
        onPointerEnter: () =>
            globalStore.set(hoveredBubbleBoardAtom, boardOfBubble(globalStore.get(boardBubblesAtom), agentId) ?? null),
        onPointerLeave: () => globalStore.set(hoveredBubbleBoardAtom, null),
    };
}

// What stageShownAtom needs of AgentsViewModel (and GridModel); spelled out so it can be tested without one.
export interface StageModel {
    focusIdAtom: Atom<string | undefined>;
    agentsAtom: Atom<ReadonlyArray<BubbleTab>>;
}

// One atom per pair of atoms, so a caller that wraps the same two atoms in a new object each render still gets the atom it
// got before (a new atom per render would never settle).
type ModelAtoms = WeakMap<object, WeakMap<object, Atom<string | null>>>;
function perModel(cache: ModelAtoms, model: StageModel, make: () => Atom<string | null>): Atom<string | null> {
    let byAgents = cache.get(model.focusIdAtom);
    if (byAgents == null) {
        byAgents = new WeakMap();
        cache.set(model.focusIdAtom, byAgents);
    }
    let made = byAgents.get(model.agentsAtom);
    if (made == null) {
        made = make();
        byAgents.set(model.agentsAtom, made);
    }
    return made;
}
const shownAtoms: ModelAtoms = new WeakMap();
const standInAtoms: ModelAtoms = new WeakMap();
const panelAtoms: ModelAtoms = new WeakMap();

// The board in front, as a boardKey, or null: boardbubbles.ts stageOnScreen over the focus, the attachments, the stage,
// the open boards and the agents roster (terminals are no bubble, so only agents are read).
export function stageShownAtom(model: StageModel): Atom<string | null> {
    return perModel(shownAtoms, model, () =>
        atom((get) =>
            stageOnScreen({
                focusId: get(model.focusIdAtom),
                bubbles: get(boardBubblesAtom),
                stage: get(boardStageAtom),
                openBoards: new Set(get(openBoardsAtom).keys()),
                roster: get(model.agentsAtom),
                alone: get(bubbleAloneAtom),
            })
        )
    );
}

// The focused agent the board in front stands in for (boardbubbles.ts standsInFor), or null: a board with no live bubble
// opened while it was in focus, so the board shows in its place. The tree does not mark its row as the selection.
export function standInForAtom(model: StageModel): Atom<string | null> {
    return perModel(standInAtoms, model, () =>
        atom((get) => {
            const focusId = get(model.focusIdAtom);
            const front = get(stageShownAtom(model));
            return standsInFor(get(boardStageAtom), front, focusId, get(boardBubblesAtom), get(model.agentsAtom))
                ? (focusId ?? null)
                : null;
        })
    );
}

// The board that owns the right panel (boardbubbles.ts panelBoard), as a boardKey, or null: what reads the panel's owner
// outside the surface (the panel's keys, a palette pick). The surface reads the same rule over what it draws.
export function boardPanelAtom(model: StageModel): Atom<string | null> {
    return perModel(panelAtoms, model, () =>
        atom((get) => {
            const front = get(stageShownAtom(model));
            const live = front != null ? liveBubbles(get(boardBubblesAtom), front, get(model.agentsAtom)) : [];
            return panelBoard(front, get(model.focusIdAtom), live);
        })
    );
}

// A tree row picked `id`: a bubble whose board is not the one in front shows alone (bubbleAloneAtom); one of the board in
// front stays its bubble, its window opening over the board. Read before the focus moves, while the board in front is
// still the one the person saw. A pick of the agent a board with no bubble stands in for shows that agent again: the stage
// clears (the focus is on it already, so no focus move would clear it, and the board would stay in front).
export function pickFromTree(model: StageModel, id: string): void {
    const front = globalStore.get(stageShownAtom(model));
    const stage = globalStore.get(boardStageAtom);
    if (standsInFor(stage, front, id, globalStore.get(boardBubblesAtom), globalStore.get(model.agentsAtom))) {
        globalStore.set(boardStageAtom, null);
    }
    showAloneUnlessInFront(id, front);
}

// The focus moves to `id` while `front` was the board in front (null for none): a bubble of another board shows alone
// (boardbubbles.ts aloneUnlessInFront). The tree's pick, and the close that hands the focus to the tab beside it.
export function showAloneUnlessInFront(id: string, front: string | null): void {
    globalStore.set(bubbleAloneAtom, aloneUnlessInFront(globalStore.get(boardBubblesAtom), id, front));
}

// `agentId` becomes `ref`'s last bubble (it leaves the board it was on), then the board follows its bubbles.
export function attachToBoard(ref: BoardSplit, agentId: string, roster: readonly BubbleTab[]): void {
    globalStore.set(boardBubblesAtom, attachBubble(globalStore.get(boardBubblesAtom), boardKey(ref), agentId));
    syncBoardReaders(roster);
}

// `agentId` is no board's bubble; the board it was on reads the Claude bubble it has left, if any.
export function detachFromBoard(agentId: string, roster: readonly BubbleTab[]): void {
    const now = globalStore.get(boardBubblesAtom);
    const next = detachBubble(now, agentId);
    if (next !== now) {
        globalStore.set(boardBubblesAtom, next);
    }
    syncBoardReaders(roster);
}

// The agents wavesrv's roster holds (the surface sets it from model.baseRosterAtom on every roster change): the ones whose
// reporter has registered them. The board a reader moves to is checked against that roster ("that agent is not running"
// for a tab that has not reported in yet), while the app's own roster (model.agentsAtom) holds a booting agent from the
// moment its tab exists. null until the surface has read it: every agent counts as reported then.
export const reportedAgentsAtom = atom<ReadonlySet<string> | null>(null) as PrimitiveAtom<ReadonlySet<string> | null>;

export function setReportedAgents(roster: ReadonlyArray<{ id: string }>): void {
    globalStore.set(reportedAgentsAtom, new Set(roster.map((a) => a.id)));
}

// What each board was last asked to read, by board: its reader and the tie it had then. A board is moved once for each
// such pair, so a refused move is not sent again on every roster change, and one still in flight is not sent twice.
const attempts = new Map<string, string>();

// Keeps each board's tie (BoardInfo.agenttabid, the chat its drawer reads) on its reader (boardbubbles.ts boardReader):
// a board whose loaded list says another chat is moved with moveBoardToChat. Nothing is moved while the project's list is
// not loaded (the tie is not known), nor for a board with no reader (it keeps the chat it has), nor to a reader that has
// not reported in yet (wavesrv would refuse it as not running, and that pair is never tried again): that board waits, with
// no attempt recorded, for the roster change that brings the reader in. A refused move (an ended agent, a busy drawer)
// shows a toast and is left until the reader or the tie changes. Run after every attach, detach and roster change.
export function syncBoardReaders(roster: readonly BubbleTab[]): void {
    const bubbles = globalStore.get(boardBubblesAtom);
    for (const key of [...attempts.keys()]) {
        if (bubbles[key] == null) {
            attempts.delete(key);
        }
    }
    const reported = globalStore.get(reportedAgentsAtom);
    for (const key of Object.keys(bubbles)) {
        const reader = boardReader(bubbles, key, roster);
        if (reader == null) {
            attempts.delete(key);
            continue;
        }
        if (reported != null && !reported.has(reader)) {
            continue;
        }
        const ref = parseBoardKey(key);
        const info =
            ref == null ? undefined : globalStore.get(boardListAtom(ref.project))?.find((b) => b.id === ref.boardId);
        if (ref == null || info == null) {
            continue;
        }
        const tie = info.agenttabid ?? "";
        if (tie === reader) {
            attempts.delete(key);
            continue;
        }
        const attempt = `${reader}\n${tie}`;
        if (attempts.get(key) === attempt) {
            continue;
        }
        attempts.set(key, attempt);
        moveBoardToChat(ref, reader).catch((err: unknown) =>
            pushToast({
                title: "The board kept its chat",
                message: err instanceof Error ? err.message : String(err),
                level: "warn",
            })
        );
    }
}

// Takes the agents that ended off every board. A no-op until the roster is seeded: a roster still loading would otherwise
// wipe the saved bubbles at every launch. A tab with no terminal yet (a new agent) is in the roster, so it stays.
export function pruneBoardBubbles(roster: readonly BubbleTab[], seeded: boolean): void {
    if (!seeded) {
        return;
    }
    const now = globalStore.get(boardBubblesAtom);
    const next = pruneBubbles(now, roster);
    if (next !== now) {
        globalStore.set(boardBubblesAtom, next);
    }
}
