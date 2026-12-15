// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Lands the drawer's answers. The drawer's answer is element skeletons, and only Excalidraw turns those into
// elements, so wavesrv leaves each answer in the board's inbox and publishes board:update; this lands it, on the open
// canvas when the board shows (one undo step), else in the file under the rev it read, and acks it with the shape ids
// it added or changed and what it did to the scene (the turn's undo, which wavesrv keeps). An answer that cannot land
// is acked with the error, which fails its turn: nothing changed. One answer per board is in flight at a time, oldest
// first.
//
// It also toasts a drawn turn the agent asked for (`wsh board draw`), unless the Agent surface shows that agent, and
// takes a drawn turn back (undoBoardTurn): on the open canvas as one step, else in the file under the rev it read, while
// wavesrv holds the board so that no answer lands meanwhile.

import { pushToast } from "@/app/cockpit/notificationstore";
import { globalStore } from "@/app/store/jotaiStore";
import { waveEventSubscribeSingle } from "@/app/store/wps";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { fireAndForget } from "@/util/util";
import type { Atom } from "jotai";
import type { SurfaceKey } from "../agents/agents";
import { afterLanding, drawingsOf } from "./boarddrawings";
import { wrapEarlierIfDrawn } from "./boardearlier";
import { boardKey } from "./boardentries";
import { BoardFileError, parseBoardFile, serializeBoard } from "./boardmodel";
import { clearNewShapes, keepLiveNewShapes, landNewShapes } from "./boardnewshapes";
import { openBoard, type BoardOpenModel } from "./boardsplitstore";
import {
    boardListAtom,
    boardTalkAtom,
    liveBoard,
    loadBoardConvert,
    onLiveBoardRegistered,
    type LiveLanding,
} from "./boardstore";
import { KIND_REQUEST, agentAlive, plural } from "./boardtalkmodel";
import { undoTurn, type TurnUndo } from "./boardundo";
import { addUnread, clearUnread, keepLive, turnDrawings } from "./boardunread";
import { updateBoardNewShapes, updateBoardUnread } from "./boardunreadstore";

const SAVE_TRIES = 3;
const ACK_TRIES = 3;
const ACK_RETRY_MS = 1000;

export type BoardApplierModel = BoardOpenModel & { surfaceAtom: Atom<SurfaceKey> };

function errorText(e: unknown): string {
    return e instanceof Error ? e.message : String(e);
}

// read, land, save under the rev read; a save that lost to another writer re-reads and lands again. Nobody sees a board
// that is not open, so the drawing the answer added or changed is unread (afterLanding), and the shapes it added or
// changed wait for the marks beside it (boardnewshapes.ts).
async function saveToFile(answer: BoardAnswer): Promise<LiveLanding> {
    const ref = { project: answer.project, boardid: answer.boardid };
    // loaded on the first answer: the shell mounts this at boot, and Excalidraw's runtime is ~2 MB
    const { landAnswerInFaces } = await loadBoardConvert();
    for (let i = 0; i < SAVE_TRIES; i++) {
        const read = await RpcApi.BoardReadCommand(TabRpcClient, ref);
        if (read?.info?.loaderror) {
            throw new BoardFileError(`the board's file won't open: ${read.info.loaderror}`);
        }
        // read as the canvas reads it: a board the drawer drew on before drawings has its shapes wrapped first
        const now = Date.now();
        const board = wrapEarlierIfDrawn(parseBoardFile(read.data), read.info, now);
        // no canvas has loaded the board's faces here: measured before they load, its text would clip once drawn
        const { scene, shapeIds, marks, renamed, undo, spread, overlaps } = await landAnswerInFaces(board, answer, now);
        const saved = await RpcApi.BoardSaveCommand(TabRpcClient, {
            ...ref,
            data: serializeBoard(scene),
            baserev: read.rev,
        });
        if (!saved?.conflict) {
            const beforeIds = drawingsOf(board.elements).map((d) => d.id);
            const { unread } = afterLanding(
                beforeIds,
                false,
                null,
                drawingsOf(scene.elements),
                answer.drawingid,
                false
            );
            if (unread != null) {
                const key = boardKey({ project: answer.project, boardId: answer.boardid });
                updateBoardUnread((state) => addUnread(state, key, unread));
                // a drawing the board did not have is new: it is kept fresh, with no shape to mark
                const isNew = !beforeIds.includes(unread);
                updateBoardNewShapes((state) => landNewShapes(state, key, unread, isNew, marks, renamed));
            }
            return { shapeIds, marks, undo, spread, overlaps };
        }
    }
    throw new Error(`the board changed under ${SAVE_TRIES} saves in a row`);
}

// read, take the turn back, save under the rev read; a save that lost to another writer re-reads and undoes again. The
// shapes the turn added are deleted and serializeBoard drops deleted ones, so the file holds what was there before.
// Returns how many shapes were left as they were, because they were edited since. The drawings it took back are as you
// last saw them, and the ones it removed are gone: neither is unread any more.
async function undoInFile(project: string, boardId: string, undo: TurnUndo): Promise<number> {
    const ref = { project, boardid: boardId };
    for (let i = 0; i < SAVE_TRIES; i++) {
        const read = await RpcApi.BoardReadCommand(TabRpcClient, ref);
        if (read?.info?.loaderror) {
            throw new BoardFileError(`the board's file won't open: ${read.info.loaderror}`);
        }
        const scene = parseBoardFile(read.data);
        const { elements, kept } = undoTurn(scene.elements, undo, Date.now());
        const saved = await RpcApi.BoardSaveCommand(TabRpcClient, {
            ...ref,
            data: serializeBoard({ ...scene, elements }),
            baserev: read.rev,
        });
        if (!saved?.conflict) {
            const live = drawingsOf(elements).map((d) => d.id);
            const key = boardKey({ project, boardId });
            const taken = turnDrawings(scene.elements, undo);
            updateBoardUnread((state) => clearUnread(keepLive(state, key, live), key, taken));
            // the new shapes follow the dots
            updateBoardNewShapes((state) => clearNewShapes(keepLiveNewShapes(state, key, live), key, taken));
            return kept;
        }
    }
    throw new Error(`the board changed under ${SAVE_TRIES} saves in a row`);
}

// the boards an Undo is running on: a second press on one waits for the first, which would take the same turn back twice
const undoing = new Set<string>();

/** Takes the board's latest drawn turn back, from the snapshot wavesrv kept with its ack: on the open canvas as one step,
 *  else in the board's file. It begins by asking wavesrv for the board (BoardUndoBeginCommand), which holds it for the
 *  undo and returns the snapshot it read under that hold, so no drawing can land meanwhile and replace it; the undo runs
 *  from that snapshot, never from a talk read before. It ends by handing the board back (BoardUndoDoneCommand), which
 *  drops the snapshot and marks the turn undone, or, when the undo failed and the board is as it was, keeps the snapshot
 *  and carries the error. Says what happened in a toast, and never throws: a failure toasts and leaves the snapshot, so
 *  Undo can be pressed again, and a begin wavesrv refuses (a drawing is landing, nothing to undo) changes nothing. */
export async function undoBoardTurn(project: string, boardId: string): Promise<void> {
    if (undoing.has(boardId)) {
        return;
    }
    undoing.add(boardId);
    try {
        // refused: nothing is held, so there is nothing to hand back and the catch below says why
        const snapshot = await RpcApi.BoardUndoBeginCommand(TabRpcClient, { project, boardid: boardId });
        if (snapshot == null) {
            throw new Error("this board has no turn to undo");
        }
        let kept = 0;
        let failure: unknown;
        try {
            const undo = JSON.parse(snapshot.data) as TurnUndo;
            const open = liveBoard(boardId);
            kept = open != null ? await open.undo(undo) : await undoInFile(project, boardId, undo);
        } catch (e) {
            failure = e;
        }
        // the board is handed back whatever happened, by the hold the begin took, so a done that comes after that hold
        // ran out frees no newer one; the toast says the first thing that went wrong
        const done: CommandBoardUndoDoneData = {
            project,
            boardid: boardId,
            turnid: snapshot.turnid,
            holdid: snapshot.holdid,
        };
        if (failure != null) {
            done.error = errorText(failure);
        }
        try {
            await RpcApi.BoardUndoDoneCommand(TabRpcClient, done);
        } catch (e) {
            if (failure == null) {
                failure = e;
            } else {
                console.warn("boards: ending the undo failed", boardId, e);
            }
        }
        if (failure != null) {
            throw failure;
        }
        pushToast({
            title: kept > 0 ? `Undid the turn; kept ${plural(kept, "shape")} you edited` : "Undid the turn",
            message:
                kept > 0
                    ? "The shapes you edited since stay as they are; the rest of the turn is taken back"
                    : "What it added is gone, and what it changed or removed is back",
            level: "info",
            check: true,
        });
    } catch (e) {
        console.warn("boards: undoing a turn failed", boardId, e);
        pushToast({ title: "Couldn't undo the turn", message: errorText(e), level: "error" });
    } finally {
        undoing.delete(boardId);
    }
}

// the board's list entry, cached or read; undefined when the list can't be read
async function boardEntry(project: string, boardId: string): Promise<BoardInfo | undefined> {
    const find = (list: readonly BoardInfo[] | null | undefined) => list?.find((b) => b.id === boardId);
    const cached = find(globalStore.get(boardListAtom(project))) ?? find(globalStore.get(boardListAtom("")));
    if (cached != null) {
        return cached;
    }
    try {
        return find((await RpcApi.BoardListCommand(TabRpcClient, { project }))?.boards);
    } catch {
        return undefined;
    }
}

// a turn by id, from the talk already read or else from wavesrv; its kind never changes
async function findTurn(project: string, boardId: string, turnId: string): Promise<BoardTurn | undefined> {
    const find = (talk: BoardTalk | null | undefined) => talk?.turns?.find((t) => t.id === turnId);
    const cached = find(globalStore.get(boardTalkAtom(boardId)));
    if (cached != null) {
        return cached;
    }
    try {
        return find(await RpcApi.BoardTalkCommand(TabRpcClient, { project, boardid: boardId }));
    } catch {
        return undefined;
    }
}

// "+9 shapes, 2 changed, 1 removed", as `wsh board draw` tells the agent
function drewLine(turn: BoardTurn): string {
    const parts: string[] = [];
    if (turn.added) {
        parts.push(`+${turn.added} shape${turn.added === 1 ? "" : "s"}`);
    }
    if (turn.changed) {
        parts.push(`${turn.changed} changed`);
    }
    if (turn.removed) {
        parts.push(`${turn.removed} removed`);
    }
    return parts.join(", ") || turn.title || "";
}

export function startBoardApplier(model: BoardApplierModel): () => void {
    // an answer is taken once; one whose outcome could not be reported is let go, so the next inbox read retries it
    const taken = new Set<string>();
    const chains = new Map<string, Promise<void>>();
    // a turn's state is published more than once; each answered turn is toasted once
    const toasted = new Set<string>();
    let stopped = false;

    // Answers that are on their board whose ack did not get through. wavesrv holds the board busy until every answer
    // is acked, so the next read of the inbox acks these again without landing them a second time.
    // with the undo it sent: an answer already on the board has no second landing to compute it from
    type Acked = Pick<CommandBoardAnswerAckData, "shapeids" | "marks" | "undo" | "spread" | "overlaps">;
    const landed = new Map<string, Acked>();

    // true once the turn has its outcome told to wavesrv: the answer is on the board, or the turn is failed
    async function land(answer: BoardAnswer): Promise<boolean> {
        if (stopped) {
            return false;
        }
        const ack: CommandBoardAnswerAckData = {
            project: answer.project,
            boardid: answer.boardid,
            answerid: answer.id,
            turnid: answer.turnid,
        };
        const already = landed.get(answer.id);
        if (already != null) {
            Object.assign(ack, already);
        } else {
            try {
                const live = liveBoard(answer.boardid);
                const landing = live != null ? await live.apply(answer) : await saveToFile(answer);
                ack.shapeids = landing.shapeIds;
                // always sent, empty lists included: the turn keeps it, and a turn with none reads as one from before
                ack.marks = landing.marks;
                // opaque text to wavesrv, which keeps it for Undo; only this module reads it back
                ack.undo = JSON.stringify(landing.undo);
                // the landing's last check, when it did something, which `wsh board draw` tells the agent
                if (landing.spread > 0) {
                    ack.spread = landing.spread;
                }
                if (landing.overlaps.length > 0) {
                    ack.overlaps = landing.overlaps;
                }
            } catch (e) {
                console.warn("boards: an answer could not land; failing its turn", answer.boardid, answer.id, e);
                ack.error = errorText(e);
            }
        }
        for (let i = 0; i < ACK_TRIES && !stopped; i++) {
            try {
                await RpcApi.BoardAnswerAckCommand(TabRpcClient, ack);
                landed.delete(answer.id);
                return true;
            } catch (e) {
                console.warn("boards: acking an answer failed", answer.boardid, answer.id, e);
                if (i < ACK_TRIES - 1) {
                    await new Promise((resolve) => setTimeout(resolve, ACK_RETRY_MS));
                }
            }
        }
        if (ack.error == null) {
            landed.set(answer.id, {
                shapeids: ack.shapeids ?? [],
                marks: ack.marks,
                undo: ack.undo,
                spread: ack.spread,
                overlaps: ack.overlaps,
            });
        }
        return false;
    }

    function take(answer: BoardAnswer): void {
        if (stopped || taken.has(answer.id)) {
            return;
        }
        taken.add(answer.id);
        const prev = chains.get(answer.boardid) ?? Promise.resolve();
        chains.set(
            answer.boardid,
            prev.then(async () => {
                if (!(await land(answer))) {
                    taken.delete(answer.id);
                }
            })
        );
    }

    function readInbox(ref: CommandBoardRefData): void {
        RpcApi.BoardAnswerInboxCommand(TabRpcClient, ref)
            .then((answers) => [...(answers ?? [])].sort((a, b) => a.ts - b.ts).forEach((answer) => take(answer)))
            .catch((e) => console.warn("boards: reading the answer inbox failed", ref, e));
    }

    // an answer wavesrv delivered while the app was away: only a board with a turn answering can hold one
    async function sweep(): Promise<void> {
        try {
            const rtn = await RpcApi.BoardListCommand(TabRpcClient, { project: "" });
            for (const b of rtn?.boards ?? []) {
                if (b.state === "answering") {
                    readInbox({ project: b.project, boardid: b.id });
                }
            }
        } catch (e) {
            console.warn("boards: listing the boards to find waiting answers failed", e);
        }
    }

    // the agent is in front of you when the Agent surface shows it focused: its Chat says what the toast would
    function inView(agentTabId: string | undefined): boolean {
        return (
            agentTabId != null &&
            globalStore.get(model.surfaceAtom) === "agent" &&
            globalStore.get(model.focusIdAtom) === agentTabId
        );
    }

    async function toastRequest(data: BoardUpdateData): Promise<void> {
        const turn = await findTurn(data.project, data.boardid ?? "", data.turnid ?? "");
        if (turn?.kind !== KIND_REQUEST) {
            return;
        }
        const board = await boardEntry(data.project, data.boardid ?? "");
        if (inView(board?.agenttabid)) {
            return;
        }
        // a toast still names something when the list can't be read
        const name = board?.name || `board ${data.boardid}`;
        const tabId = board?.agenttabid;
        // Open puts the board on the stage with the agent's chat (its tie) as a bubble, so it is offered only while the
        // agent's tab is there
        const action =
            board != null && tabId != null && agentAlive(tabId, globalStore.get(model.agentsAtom))
                ? { label: "Open", run: () => openBoard(model, tabId, board.project, board.id) }
                : undefined;
        pushToast({ title: `The drawer drew on ${name}`, message: drewLine(turn), level: "info", action });
    }

    function onTalk(data: BoardUpdateData): void {
        if (!data.boardid || !data.turnid) {
            return;
        }
        const key = `${data.boardid}:${data.turnid}`;
        if (data.state !== "answered") {
            // the turn runs again (Retry), so its next answer toasts again
            toasted.delete(key);
            return;
        }
        if (toasted.has(key)) {
            return;
        }
        toasted.add(key);
        fireAndForget(() => toastRequest(data));
    }

    const unsubscribe = waveEventSubscribeSingle({
        eventType: "board:update",
        handler: (event) => {
            const data = event.data as BoardUpdateData | undefined;
            if (stopped || data == null) {
                return;
            }
            if (data.what === "answer" && data.boardid) {
                readInbox({ project: data.project, boardid: data.boardid });
            } else if (data.what === "talk") {
                onTalk(data);
            }
        },
    });
    const unlisten = onLiveBoardRegistered((project, boardid) => readInbox({ project, boardid }));
    fireAndForget(sweep);
    return () => {
        stopped = true;
        unsubscribe();
        unlisten();
    };
}
