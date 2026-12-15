import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => ({
    BoardAnswerInboxCommand: vi.fn(),
    BoardAnswerAckCommand: vi.fn(),
    BoardReadCommand: vi.fn(),
    BoardSaveCommand: vi.fn(),
    BoardListCommand: vi.fn(),
    BoardTalkCommand: vi.fn(),
    BoardUndoBeginCommand: vi.fn(),
    BoardUndoDoneCommand: vi.fn(),
}));
const pushToast = vi.hoisted(() => vi.fn());
const openBoard = vi.hoisted(() => vi.fn());
const handlers = vi.hoisted(() => [] as ((event: { data: unknown }) => void)[]);

vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: rpc }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/store/wps", () => ({
    waveEventSubscribeSingle: (sub: { handler: (event: { data: unknown }) => void }) => {
        handlers.push(sub.handler);
        return () => handlers.splice(handlers.indexOf(sub.handler), 1);
    },
}));
vi.mock("@/app/cockpit/notificationstore", () => ({ pushToast: (...a: unknown[]) => pushToast(...a) }));
vi.mock("./boardsplitstore", () => ({ openBoard: (...a: unknown[]) => openBoard(...a) }));
// the real landAnswerInFaces loads the faces and converts through Excalidraw; this one converts to one stub rectangle
// per answer (the drawer's shapes are in its own coordinates), lands it with the real applyAnswer, and refuses a bad
// skeleton
vi.mock("./boardconvert", async () => {
    const { applyAnswer } = await import("./boardmodel");
    return {
        landAnswerInFaces: async (scene: BoardScene, answer: BoardAnswer, now: number) => {
            if (answer.add === "not json") {
                throw new Error("the skeleton is not a list of elements");
            }
            const rectangle = {
                id: `${answer.id}-r`,
                type: "rectangle",
                x: 0,
                y: 0,
                width: 100,
                height: 50,
                isDeleted: false,
                frameId: null,
                version: 1,
            } as unknown as ExcalidrawElement;
            // an answer that names a label for its shape gets it as the shape's bound text, so a redraw can match it
            const label = (JSON.parse(answer.add ?? "[]") as { label?: { text?: string } }[])[0]?.label?.text;
            const text =
                label == null
                    ? []
                    : [
                          {
                              id: `${answer.id}-r-t`,
                              type: "text",
                              x: 0,
                              y: 0,
                              width: 50,
                              height: 20,
                              text: label,
                              originalText: label,
                              containerId: rectangle.id,
                              isDeleted: false,
                              frameId: null,
                              version: 1,
                          } as unknown as ExcalidrawElement,
                      ];
            return applyAnswer(scene, answer, [rectangle, ...text], now);
        },
    };
});

import { globalStore } from "@/app/store/jotaiStore";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { atom, type PrimitiveAtom } from "jotai";
import type { SurfaceKey } from "../agents/agents";
import { startBoardApplier, undoBoardTurn, type BoardApplierModel } from "./boardapplier";
import { parseBoardFile, type BoardScene } from "./boardmodel";
import { boardListAtom, boardTalkAtom, registerLiveBoard, type LiveBoard } from "./boardstore";
import type { TurnUndo } from "./boardundo";
import { boardNewShapesAtom, boardUnreadAtom } from "./boardunreadstore";

const BOARD = "0a1b2c3d";
const OTHER_BOARD = "9f8e7d6c";
const AGENT = "tab-applier";
const OTHER = "tab-applier-other";

const model = {
    surfaceAtom: atom<SurfaceKey>("cockpit"),
    focusIdAtom: atom<string | undefined>(undefined),
    agentsAtom: atom([{ id: AGENT }, { id: OTHER }]),
    terminalsAtom: atom([]),
    openTerminal: vi.fn(),
} as unknown as BoardApplierModel;

function showAgent(surface: SurfaceKey, focusId: string | undefined): void {
    globalStore.set(model.surfaceAtom as PrimitiveAtom<SurfaceKey>, surface);
    globalStore.set(model.focusIdAtom as PrimitiveAtom<string | undefined>, focusId);
}

function answer(over: Partial<BoardAnswer> = {}): BoardAnswer {
    return {
        id: "a-1",
        project: "arcterm",
        boardid: BOARD,
        turnid: "t-1",
        add: '[{"type":"rectangle","x":0,"y":0}]',
        ts: 1,
        ...over,
    };
}

const emptyBoard = JSON.stringify({ arc: { name: "Startup", createdts: 1 }, elements: [], appState: {}, files: {} });

function readRtn(rev: string, over: Partial<BoardInfo> = {}): BoardReadRtnData {
    return {
        info: {
            id: BOARD,
            name: "Startup",
            project: "arcterm",
            path: "/b.excalidraw",
            createdts: 1,
            activets: 1,
            ...over,
        },
        data: emptyBoard,
        rev,
    };
}

function emit(data: BoardUpdateData): void {
    handlers.forEach((h) => h({ data }));
}

const tick = () => new Promise((r) => setTimeout(r, 15));

// an open canvas as the registry holds it: an apply, and an undo that keeps nothing unless a test says
const live = (apply: LiveBoard["apply"], undo: LiveBoard["undo"] = async () => 0): LiveBoard => ({ apply, undo });

let stop: () => void = () => {};

beforeEach(() => {
    vi.resetAllMocks();
    rpc.BoardAnswerInboxCommand.mockResolvedValue([]);
    rpc.BoardAnswerAckCommand.mockResolvedValue(undefined);
    rpc.BoardListCommand.mockResolvedValue({ boards: [] });
    rpc.BoardReadCommand.mockResolvedValue(readRtn("rev-1"));
    rpc.BoardSaveCommand.mockResolvedValue({ rev: "rev-2" });
    rpc.BoardTalkCommand.mockResolvedValue({ project: "arcterm", boardid: BOARD, turns: [] });
    rpc.BoardUndoDoneCommand.mockResolvedValue(undefined);
    globalStore.set(boardTalkAtom(BOARD), null);
    globalStore.set(boardListAtom("arcterm"), null);
    globalStore.set(boardListAtom(""), null);
    globalStore.set(boardUnreadAtom, {});
    globalStore.set(boardNewShapesAtom, {});
    showAgent("cockpit", undefined);
});

const UNREAD_KEY = `arcterm/${BOARD}`;

afterEach(() => {
    stop();
});

describe("landing answers", () => {
    it("saves an answer for a closed board under the rev read, then acks it with its shape ids", async () => {
        const order: string[] = [];
        rpc.BoardAnswerInboxCommand.mockResolvedValue([answer({ title: "Request flow" })]);
        rpc.BoardSaveCommand.mockImplementation(async () => (order.push("save"), { rev: "rev-2" }));
        rpc.BoardAnswerAckCommand.mockImplementation(async () => void order.push("ack"));
        stop = startBoardApplier(model);
        emit({ project: "arcterm", boardid: BOARD, what: "answer" });
        await vi.waitFor(() => expect(order).toEqual(["save", "ack"]));
        expect(rpc.BoardAnswerInboxCommand).toHaveBeenCalledWith({}, { project: "arcterm", boardid: BOARD });
        const save = rpc.BoardSaveCommand.mock.calls[0][1];
        expect(save).toMatchObject({ project: "arcterm", boardid: BOARD, baserev: "rev-1" });
        // a closed board's answer lands as a drawing: a titled, numbered frame holding the shape, after it
        const saved = parseBoardFile(save.data).elements;
        const frame = saved.find((el) => el.type === "frame");
        expect(frame).toMatchObject({ name: "Request flow", customData: { arcDrawing: 1 } });
        expect(saved.map((el) => el.id)).toEqual(["a-1-r", frame?.id]);
        expect(saved[0].frameId).toBe(frame?.id);
        const ack = rpc.BoardAnswerAckCommand.mock.calls[0][1];
        expect(ack).toEqual({
            project: "arcterm",
            boardid: BOARD,
            answerid: "a-1",
            turnid: "t-1",
            shapeids: ["a-1-r"],
            // a new drawing marks nothing, but the ack still says so: a turn with no `marks` is one from before
            marks: { added: [], changed: [] },
            undo: expect.any(String),
        });
        // what the landing did, as boardundo.ts's diff: the shape and the frame it came in, both added
        const undo = JSON.parse(ack.undo) as TurnUndo;
        expect(undo.added.map((a) => a.id).sort()).toEqual(["a-1-r", frame?.id].sort());
        expect(undo.changed).toEqual([]);
        expect(pushToast).not.toHaveBeenCalled();
    });

    it("marks the drawing it lands on a closed board unread, and nothing when the answer fails", async () => {
        rpc.BoardAnswerInboxCommand.mockResolvedValue([answer({ title: "Request flow" })]);
        stop = startBoardApplier(model);
        emit({ project: "arcterm", boardid: BOARD, what: "answer" });
        await vi.waitFor(() => expect(rpc.BoardAnswerAckCommand).toHaveBeenCalledOnce());
        const frame = parseBoardFile(rpc.BoardSaveCommand.mock.calls[0][1].data).elements.find(
            (el) => el.type === "frame"
        );
        expect(globalStore.get(boardUnreadAtom)).toEqual({ [UNREAD_KEY]: [frame?.id] });
        // a new drawing is kept fresh: its dot says the whole drawing is new, and no shape is marked
        expect(globalStore.get(boardNewShapesAtom)).toEqual({
            [UNREAD_KEY]: { [frame?.id as string]: { fresh: true, added: [], changed: [] } },
        });

        globalStore.set(boardUnreadAtom, {});
        globalStore.set(boardNewShapesAtom, {});
        rpc.BoardAnswerInboxCommand.mockResolvedValue([answer({ id: "a-bad", add: "not json" })]);
        emit({ project: "arcterm", boardid: BOARD, what: "answer" });
        await vi.waitFor(() => expect(rpc.BoardAnswerAckCommand).toHaveBeenCalledTimes(2));
        expect(globalStore.get(boardUnreadAtom)).toEqual({});
        expect(globalStore.get(boardNewShapesAtom)).toEqual({});
    });

    // a board with one drawing, f1, holding nothing
    const drawn = JSON.stringify({
        arc: { name: "Startup", createdts: 1 },
        elements: [
            {
                id: "f1",
                type: "frame",
                name: "Request flow",
                customData: { arcDrawing: 1 },
                x: 0,
                y: 0,
                width: 400,
                height: 300,
                isDeleted: false,
                frameId: null,
                version: 1,
            },
        ],
        appState: {},
        files: {},
    });

    it("marks the drawing an edit answer changes on a closed board unread, and keeps the shapes it added", async () => {
        rpc.BoardReadCommand.mockResolvedValue({ ...readRtn("rev-1"), data: drawn });
        rpc.BoardAnswerInboxCommand.mockResolvedValue([answer({ drawingid: "f1" })]);
        stop = startBoardApplier(model);
        emit({ project: "arcterm", boardid: BOARD, what: "answer" });
        await vi.waitFor(() => expect(rpc.BoardAnswerAckCommand).toHaveBeenCalledOnce());
        const ack = rpc.BoardAnswerAckCommand.mock.calls[0][1];
        expect(ack.error).toBeUndefined();
        expect(globalStore.get(boardUnreadAtom)).toEqual({ [UNREAD_KEY]: ["f1"] });
        // the turn is told what the landing marks, and the board keeps it with the unread drawing
        expect(ack.marks).toEqual({ added: ["a-1-r"], changed: [] });
        expect(globalStore.get(boardNewShapesAtom)).toEqual({
            [UNREAD_KEY]: { f1: { added: ["a-1-r"], changed: [] } },
        });
    });

    it("keeps what two edits add while nobody looks, and leaves a drawing that was new fresh", async () => {
        // f1 stands unread and was new: a later edit adds nothing to mark
        globalStore.set(boardNewShapesAtom, { [UNREAD_KEY]: { f1: { fresh: true, added: [], changed: [] } } });
        rpc.BoardReadCommand.mockResolvedValue({ ...readRtn("rev-1"), data: drawn });
        rpc.BoardAnswerInboxCommand.mockResolvedValue([answer({ drawingid: "f1" })]);
        stop = startBoardApplier(model);
        emit({ project: "arcterm", boardid: BOARD, what: "answer" });
        await vi.waitFor(() => expect(rpc.BoardAnswerAckCommand).toHaveBeenCalledOnce());
        // the ack still carries what the edit added: the turn keeps it for History
        expect(rpc.BoardAnswerAckCommand.mock.calls[0][1].marks).toEqual({ added: ["a-1-r"], changed: [] });
        expect(globalStore.get(boardNewShapesAtom)).toEqual({
            [UNREAD_KEY]: { f1: { fresh: true, added: [], changed: [] } },
        });
    });

    it("moves a waiting tag onto the shape a later redraw drew in its place, when nobody looked between", async () => {
        // the file as each landing saves it, which the next one reads
        let file = drawn;
        rpc.BoardReadCommand.mockImplementation(async () => ({ ...readRtn("rev-1"), data: file }));
        rpc.BoardSaveCommand.mockImplementation(async (_c, data: CommandBoardSaveData) => {
            file = data.data;
            return { rev: "rev-2" };
        });
        const labelled = (text: string) => JSON.stringify([{ type: "rectangle", label: { text } }]);
        stop = startBoardApplier(model);

        // an edit adds the box "X"
        rpc.BoardAnswerInboxCommand.mockResolvedValue([
            answer({ id: "a-1", turnid: "t-1", drawingid: "f1", add: labelled("X") }),
        ]);
        emit({ project: "arcterm", boardid: BOARD, what: "answer" });
        await vi.waitFor(() => expect(rpc.BoardAnswerAckCommand).toHaveBeenCalledTimes(1));
        expect(globalStore.get(boardNewShapesAtom)).toEqual({
            [UNREAD_KEY]: { f1: { added: ["a-1-r"], changed: [] } },
        });

        // then a redraw draws "X" again: the shape that took its place carries its tag, not the deleted one
        rpc.BoardAnswerInboxCommand.mockResolvedValue([
            answer({ id: "a-2", turnid: "t-2", ts: 2, drawingid: "f1", graph: '{"nodes":[]}', add: labelled("X") }),
        ]);
        emit({ project: "arcterm", boardid: BOARD, what: "answer" });
        await vi.waitFor(() => expect(rpc.BoardAnswerAckCommand).toHaveBeenCalledTimes(2));
        expect(rpc.BoardAnswerAckCommand.mock.calls[1][1].error).toBeUndefined();
        // it matched the box it replaced, so the redraw marks nothing of its own
        expect(rpc.BoardAnswerAckCommand.mock.calls[1][1].marks).toEqual({ added: [], changed: [] });
        expect(globalStore.get(boardNewShapesAtom)).toEqual({
            [UNREAD_KEY]: { f1: { added: ["a-2-r"], changed: [] } },
        });
    });

    // a closed board's file holds a loose rectangle and no frame: yours, unless the drawer's drawings stand on the board
    // (its read's drawnts), from before drawings were frames
    const looseBoard = JSON.stringify({
        arc: { name: "Startup", createdts: 1 },
        elements: [
            {
                id: "mine",
                type: "rectangle",
                x: 0,
                y: 0,
                width: 100,
                height: 50,
                isDeleted: false,
                frameId: null,
                version: 1,
            },
        ],
        appState: {},
        files: {},
    });

    async function landOnLooseBoard(drawnts: number | undefined): Promise<readonly ExcalidrawElement[]> {
        rpc.BoardAnswerInboxCommand.mockResolvedValue([answer({ title: "Request flow" })]);
        rpc.BoardReadCommand.mockResolvedValue({ ...readRtn("rev-1", { drawnts }), data: looseBoard });
        stop = startBoardApplier(model);
        emit({ project: "arcterm", boardid: BOARD, what: "answer" });
        await vi.waitFor(() => expect(rpc.BoardAnswerAckCommand).toHaveBeenCalledOnce());
        expect(rpc.BoardAnswerAckCommand.mock.calls[0][1].error).toBeUndefined();
        return parseBoardFile(rpc.BoardSaveCommand.mock.calls[0][1].data).elements;
    }

    it("keeps your own shapes loose on a closed board the drawer never drew on: the answer is drawing 1", async () => {
        const saved = await landOnLooseBoard(undefined);
        const frames = saved.filter((el) => el.type === "frame");
        expect(frames).toHaveLength(1);
        expect(frames[0]).toMatchObject({ name: "Request flow", customData: { arcDrawing: 1 } });
        expect(saved.find((el) => el.id === "mine")?.frameId).toBeNull();
    });

    it("wraps a closed board's shapes as Earlier drawings when the drawer drew on it: the answer is drawing 2", async () => {
        const saved = await landOnLooseBoard(1000);
        const frames = saved.filter((el) => el.type === "frame");
        expect(frames.map((f) => [f.name, f.customData?.arcDrawing])).toEqual([
            ["Earlier drawings", 1],
            ["Request flow", 2],
        ]);
        expect(saved.find((el) => el.id === "mine")?.frameId).toBe(frames[0].id);
    });

    it("re-reads and lands again when the save lost to another writer", async () => {
        rpc.BoardAnswerInboxCommand.mockResolvedValue([answer()]);
        rpc.BoardReadCommand.mockResolvedValueOnce(readRtn("rev-1")).mockResolvedValueOnce(readRtn("rev-9"));
        rpc.BoardSaveCommand.mockResolvedValueOnce({ conflict: true }).mockResolvedValueOnce({ rev: "rev-10" });
        stop = startBoardApplier(model);
        emit({ project: "arcterm", boardid: BOARD, what: "answer" });
        await vi.waitFor(() => expect(rpc.BoardAnswerAckCommand).toHaveBeenCalledOnce());
        expect(rpc.BoardReadCommand).toHaveBeenCalledTimes(2);
        expect(rpc.BoardSaveCommand.mock.calls.map((c) => c[1].baserev)).toEqual(["rev-1", "rev-9"]);
        // the shape and its drawing's frame, once: the first landing was never saved
        expect(parseBoardFile(rpc.BoardSaveCommand.mock.calls[1][1].data).elements).toHaveLength(2);
        expect(rpc.BoardAnswerAckCommand.mock.calls[0][1]).toMatchObject({ shapeids: ["a-1-r"] });
        expect(rpc.BoardAnswerAckCommand.mock.calls[0][1].error).toBeUndefined();
    });

    it("fails the turn after three saves in a row lose to another writer", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        rpc.BoardAnswerInboxCommand.mockResolvedValue([answer()]);
        rpc.BoardSaveCommand.mockResolvedValue({ conflict: true });
        stop = startBoardApplier(model);
        emit({ project: "arcterm", boardid: BOARD, what: "answer" });
        await vi.waitFor(() => expect(rpc.BoardAnswerAckCommand).toHaveBeenCalledOnce());
        expect(rpc.BoardSaveCommand).toHaveBeenCalledTimes(3);
        const ack = rpc.BoardAnswerAckCommand.mock.calls[0][1];
        expect(ack.error).toMatch(/changed under 3 saves/);
        expect(ack.shapeids).toBeUndefined();
        warn.mockRestore();
    });

    it("hands an open board's answer to its canvas, saves nothing itself, and acks the canvas's shape ids and undo", async () => {
        const undo: TurnUndo = {
            added: [
                { id: "s1", version: 1 },
                { id: "s2", version: 1 },
            ],
            changed: [],
        };
        const marks = { added: ["s1"], changed: ["s2"] };
        const apply = vi.fn(async () => ({
            shapeIds: ["s1", "s2"],
            marks,
            undo,
            spread: 1,
            overlaps: ['"a" on "b"'],
        }));
        const unregister = registerLiveBoard("arcterm", BOARD, live(apply));
        try {
            stop = startBoardApplier(model);
            rpc.BoardAnswerInboxCommand.mockResolvedValue([answer()]);
            emit({ project: "arcterm", boardid: BOARD, what: "answer" });
            await vi.waitFor(() => expect(rpc.BoardAnswerAckCommand).toHaveBeenCalledOnce());
            expect(apply).toHaveBeenCalledWith(expect.objectContaining({ id: "a-1" }));
            expect(rpc.BoardReadCommand).not.toHaveBeenCalled();
            expect(rpc.BoardSaveCommand).not.toHaveBeenCalled();
            expect(rpc.BoardAnswerAckCommand.mock.calls[0][1].shapeids).toEqual(["s1", "s2"]);
            // the canvas decided what the landing marks, and the ack carries it as it is
            expect(rpc.BoardAnswerAckCommand.mock.calls[0][1].marks).toEqual(marks);
            // the canvas records its own new shapes: the applier leaves the state to it
            expect(globalStore.get(boardNewShapesAtom)).toEqual({});
            // sent as the text wavesrv keeps, which the frontend alone reads back
            expect(rpc.BoardAnswerAckCommand.mock.calls[0][1].undo).toBe(JSON.stringify(undo));
            // and what the landing's last check did, for `wsh board draw` to tell the agent
            expect(rpc.BoardAnswerAckCommand.mock.calls[0][1]).toMatchObject({ spread: 1, overlaps: ['"a" on "b"'] });
        } finally {
            unregister();
        }
    });

    it("reads a board's inbox when its canvas opens after start, and lands the waiting answer", async () => {
        stop = startBoardApplier(model);
        await vi.waitFor(() => expect(rpc.BoardListCommand).toHaveBeenCalled());
        rpc.BoardAnswerInboxCommand.mockResolvedValue([answer()]);
        const apply = vi.fn(async () => ({
            shapeIds: ["s1"],
            marks: { added: ["s1"], changed: [] },
            undo: { added: [], changed: [] },
            spread: 0,
            overlaps: [],
        }));
        const unregister = registerLiveBoard("arcterm", BOARD, live(apply));
        try {
            await vi.waitFor(() => expect(rpc.BoardAnswerAckCommand).toHaveBeenCalledOnce());
            expect(rpc.BoardAnswerInboxCommand).toHaveBeenLastCalledWith({}, { project: "arcterm", boardid: BOARD });
            expect(apply).toHaveBeenCalledWith(expect.objectContaining({ id: "a-1" }));
        } finally {
            unregister();
        }
    });

    it("takes an answer once, however many times the inbox lists it", async () => {
        rpc.BoardAnswerInboxCommand.mockResolvedValue([answer()]);
        stop = startBoardApplier(model);
        emit({ project: "arcterm", boardid: BOARD, what: "answer" });
        emit({ project: "arcterm", boardid: BOARD, what: "answer" });
        await vi.waitFor(() => expect(rpc.BoardAnswerAckCommand).toHaveBeenCalledOnce());
        await tick();
        emit({ project: "arcterm", boardid: BOARD, what: "answer" });
        await tick();
        expect(rpc.BoardSaveCommand).toHaveBeenCalledOnce();
        expect(rpc.BoardAnswerAckCommand).toHaveBeenCalledOnce();
    });
});

describe("undoing a turn", () => {
    const rect = (id: string, version: number, over: object = {}) =>
        ({
            id,
            type: "rectangle",
            x: 0,
            y: 0,
            width: 100,
            height: 50,
            isDeleted: false,
            frameId: null,
            version,
            versionNonce: 1,
            ...over,
        }) as unknown as ExcalidrawElement;

    // the turn added "new" (landed at version 1) and moved "moved" from x 0 (landed at version 3)
    const turnUndo = (): TurnUndo => ({
        added: [{ id: "new", version: 1 }],
        changed: [{ before: rect("moved", 2), deleted: false, prev: "new", version: 3 }],
    });
    // what BoardUndoBeginCommand returns: the snapshot wavesrv read as it took the board, and that hold's id
    const snapshotOf = (undo: TurnUndo, turnid = "t-1"): BoardUndo => ({
        turnid,
        data: JSON.stringify(undo),
        holdid: "hold-1",
    });
    const fileOf = (rev: string, elements: ExcalidrawElement[]): BoardReadRtnData => ({
        ...readRtn(rev),
        data: JSON.stringify({ arc: { name: "Startup", createdts: 1 }, elements, appState: {}, files: {} }),
    });
    const savedElements = (call = 0) => parseBoardFile(rpc.BoardSaveCommand.mock.calls[call][1].data).elements;

    beforeEach(() => {
        rpc.BoardUndoBeginCommand.mockResolvedValue(snapshotOf(turnUndo()));
        rpc.BoardReadCommand.mockResolvedValue(fileOf("rev-1", [rect("new", 1), rect("moved", 3, { x: 500 })]));
    });

    it("on a closed board begins, reads the file, takes the turn back from the begin's snapshot, saves under the rev it read, then dones", async () => {
        const order: string[] = [];
        rpc.BoardUndoBeginCommand.mockImplementation(async () => (order.push("begin"), snapshotOf(turnUndo())));
        rpc.BoardSaveCommand.mockImplementation(async () => (order.push("save"), { rev: "rev-2" }));
        rpc.BoardUndoDoneCommand.mockImplementation(async () => void order.push("done"));
        await undoBoardTurn("arcterm", BOARD);
        expect(rpc.BoardUndoBeginCommand).toHaveBeenCalledWith({}, { project: "arcterm", boardid: BOARD });
        // the snapshot is the begin's, read under the hold: never a talk read before it
        expect(rpc.BoardTalkCommand).not.toHaveBeenCalled();
        expect(rpc.BoardSaveCommand.mock.calls[0][1]).toMatchObject({ boardid: BOARD, baserev: "rev-1" });
        // the add is gone from the file, the moved shape is back where it was
        expect(savedElements().map((e) => e.id)).toEqual(["moved"]);
        expect(savedElements()[0]).toMatchObject({ x: 0 });
        expect(order).toEqual(["begin", "save", "done"]);
        expect(rpc.BoardUndoDoneCommand).toHaveBeenCalledOnce();
        // a done for an undo that went through carries no error, and names the hold its begin took
        expect(rpc.BoardUndoDoneCommand.mock.calls[0][1]).toStrictEqual({
            project: "arcterm",
            boardid: BOARD,
            turnid: "t-1",
            holdid: "hold-1",
        });
        expect(pushToast).toHaveBeenCalledOnce();
        expect(pushToast.mock.calls[0][0]).toMatchObject({ title: "Undid the turn", level: "info" });
    });

    it("on a closed board drops the marks the undo makes stale: the drawing it took back and the ones it removed", async () => {
        const frame = (id: string, n: number) =>
            rect(id, 1, { type: "frame", name: id, customData: { arcDrawing: n }, width: 400, height: 300 });
        // the turn changed "moved" inside f1; f2 was unread before it and stays so; "gone" is no longer on the board
        rpc.BoardUndoBeginCommand.mockResolvedValue(
            snapshotOf({
                added: [{ id: "new", version: 1 }],
                changed: [{ before: rect("moved", 2, { frameId: "f1" }), deleted: false, prev: "new", version: 3 }],
            })
        );
        rpc.BoardReadCommand.mockResolvedValue(
            fileOf("rev-1", [
                frame("f1", 1),
                frame("f2", 2),
                rect("new", 1, { frameId: "f1" }),
                rect("moved", 3, { frameId: "f1", x: 500 }),
            ])
        );
        globalStore.set(boardUnreadAtom, { [UNREAD_KEY]: ["f1", "f2", "gone"], "arcterm/other": ["x"] });
        // the new shapes follow the dots: f1's go with the turn, "gone" is off the board, f2's stay
        const waiting = { added: ["w"], changed: [] };
        globalStore.set(boardNewShapesAtom, {
            [UNREAD_KEY]: { f1: { added: ["new"], changed: [] }, f2: waiting, gone: waiting },
            "arcterm/other": { x: waiting },
        });
        await undoBoardTurn("arcterm", BOARD);
        expect(pushToast.mock.calls[0][0]).toMatchObject({ title: "Undid the turn" });
        expect(globalStore.get(boardUnreadAtom)).toEqual({ [UNREAD_KEY]: ["f2"], "arcterm/other": ["x"] });
        expect(globalStore.get(boardNewShapesAtom)).toEqual({
            [UNREAD_KEY]: { f2: waiting },
            "arcterm/other": { x: waiting },
        });
    });

    it("leaves a shape edited since alone, and says how many it kept", async () => {
        // "moved" is at version 9: edited by hand after the turn landed it at 3
        rpc.BoardReadCommand.mockResolvedValue(fileOf("rev-1", [rect("new", 1), rect("moved", 9, { x: 500 })]));
        await undoBoardTurn("arcterm", BOARD);
        expect(savedElements().map((e) => e.id)).toEqual(["moved"]);
        expect(savedElements()[0]).toMatchObject({ x: 500 });
        expect(pushToast.mock.calls[0][0].title).toBe("Undid the turn; kept 1 shape you edited");
        expect(rpc.BoardUndoDoneCommand).toHaveBeenCalledOnce();
    });

    it("says shapes for more than one kept", async () => {
        rpc.BoardReadCommand.mockResolvedValue(fileOf("rev-1", [rect("new", 7), rect("moved", 9, { x: 500 })]));
        await undoBoardTurn("arcterm", BOARD);
        expect(pushToast.mock.calls[0][0].title).toBe("Undid the turn; kept 2 shapes you edited");
    });

    it("re-reads and takes the turn back again when the save lost to another writer", async () => {
        rpc.BoardReadCommand.mockResolvedValueOnce(
            fileOf("rev-1", [rect("new", 1), rect("moved", 3, { x: 500 })])
        ).mockResolvedValueOnce(fileOf("rev-9", [rect("new", 1), rect("moved", 3, { x: 500 }), rect("later", 1)]));
        rpc.BoardSaveCommand.mockResolvedValueOnce({ conflict: true }).mockResolvedValueOnce({ rev: "rev-10" });
        await undoBoardTurn("arcterm", BOARD);
        expect(rpc.BoardSaveCommand.mock.calls.map((c) => c[1].baserev)).toEqual(["rev-1", "rev-9"]);
        // the second save is the turn undone on what the other writer left, whose shape stays
        expect(savedElements(1).map((e) => e.id)).toEqual(["moved", "later"]);
        expect(rpc.BoardUndoDoneCommand).toHaveBeenCalledOnce();
    });

    it("fails after three saves in a row lose to another writer, and sends done with the error so the snapshot stays", async () => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        rpc.BoardSaveCommand.mockResolvedValue({ conflict: true });
        await undoBoardTurn("arcterm", BOARD);
        expect(rpc.BoardSaveCommand).toHaveBeenCalledTimes(3);
        // the board is as it was: wavesrv gets the board back with the error, which keeps the snapshot
        expect(rpc.BoardUndoDoneCommand).toHaveBeenCalledOnce();
        expect(rpc.BoardUndoDoneCommand.mock.calls[0][1]).toMatchObject({
            project: "arcterm",
            boardid: BOARD,
            turnid: "t-1",
            holdid: "hold-1",
            error: "the board changed under 3 saves in a row",
        });
        expect(pushToast.mock.calls[0][0]).toMatchObject({ title: "Couldn't undo the turn", level: "error" });
        expect(pushToast.mock.calls[0][0].message).toMatch(/changed under 3 saves/);
    });

    it("on an open board has the canvas take it back, and saves nothing itself", async () => {
        const undo = vi.fn(async () => 2);
        const unregister = registerLiveBoard(
            "arcterm",
            BOARD,
            live(
                async () => ({
                    shapeIds: [],
                    marks: { added: [], changed: [] },
                    undo: turnUndo(),
                    spread: 0,
                    overlaps: [],
                }),
                undo
            )
        );
        try {
            await undoBoardTurn("arcterm", BOARD);
            expect(undo).toHaveBeenCalledWith(turnUndo());
            expect(rpc.BoardReadCommand).not.toHaveBeenCalled();
            expect(rpc.BoardSaveCommand).not.toHaveBeenCalled();
            expect(rpc.BoardUndoDoneCommand).toHaveBeenCalledWith(
                {},
                { project: "arcterm", boardid: BOARD, turnid: "t-1", holdid: "hold-1" }
            );
            expect(pushToast.mock.calls[0][0].title).toBe("Undid the turn; kept 2 shapes you edited");
        } finally {
            unregister();
        }
    });

    it("sends done with the error, and toasts it, when the file won't open, the board can't be read or the canvas fails", async () => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        const doneError = (call: number) => rpc.BoardUndoDoneCommand.mock.calls[call][1].error;
        rpc.BoardReadCommand.mockResolvedValueOnce(readRtn("rev-1", { loaderror: "not valid JSON at line 3" }));
        await undoBoardTurn("arcterm", BOARD);
        expect(pushToast.mock.calls[0][0].message).toMatch(/won't open: not valid JSON at line 3/);
        expect(doneError(0)).toMatch(/won't open: not valid JSON at line 3/);
        rpc.BoardReadCommand.mockRejectedValueOnce(new Error("no such board"));
        await undoBoardTurn("arcterm", BOARD);
        expect(pushToast.mock.calls[1][0].message).toBe("no such board");
        expect(doneError(1)).toBe("no such board");
        const unregister = registerLiveBoard(
            "arcterm",
            BOARD,
            live(
                async () => ({
                    shapeIds: [],
                    marks: { added: [], changed: [] },
                    undo: turnUndo(),
                    spread: 0,
                    overlaps: [],
                }),
                async () => {
                    throw new Error("the board is not open");
                }
            )
        );
        try {
            await undoBoardTurn("arcterm", BOARD);
        } finally {
            unregister();
        }
        expect(pushToast.mock.calls[2][0]).toMatchObject({ title: "Couldn't undo the turn", level: "error" });
        expect(pushToast.mock.calls[2][0].message).toBe("the board is not open");
        expect(doneError(2)).toBe("the board is not open");
        expect(rpc.BoardSaveCommand).not.toHaveBeenCalled();
        // every one handed the board back: three begins, three dones
        expect(rpc.BoardUndoBeginCommand).toHaveBeenCalledTimes(3);
        expect(rpc.BoardUndoDoneCommand).toHaveBeenCalledTimes(3);
    });

    it("hands the board back with the error when the snapshot is unreadable", async () => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        rpc.BoardUndoBeginCommand.mockResolvedValue({ turnid: "t-1", data: "not json" });
        await undoBoardTurn("arcterm", BOARD);
        expect(rpc.BoardReadCommand).not.toHaveBeenCalled();
        expect(rpc.BoardUndoDoneCommand).toHaveBeenCalledOnce();
        expect(rpc.BoardUndoDoneCommand.mock.calls[0][1]).toMatchObject({ turnid: "t-1" });
        expect(rpc.BoardUndoDoneCommand.mock.calls[0][1].error).toBeTruthy();
        expect(pushToast.mock.calls[0][0]).toMatchObject({ title: "Couldn't undo the turn", level: "error" });
    });

    it("toasts the first error when the undo failed and ending it failed too", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        rpc.BoardSaveCommand.mockResolvedValue({ conflict: true });
        rpc.BoardUndoDoneCommand.mockRejectedValue(new Error("wavesrv is gone"));
        await undoBoardTurn("arcterm", BOARD);
        expect(pushToast).toHaveBeenCalledOnce();
        expect(pushToast.mock.calls[0][0].message).toMatch(/changed under 3 saves/);
        // the done's own failure is logged, not shown
        expect(warn.mock.calls.some((c) => String(c[0]).includes("ending the undo failed"))).toBe(true);
    });

    it("says so when wavesrv refuses the done, since the board is already as it was", async () => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        rpc.BoardUndoDoneCommand.mockRejectedValue(new Error("only the latest drawn turn can be undone"));
        await undoBoardTurn("arcterm", BOARD);
        expect(rpc.BoardSaveCommand).toHaveBeenCalledOnce();
        expect(pushToast.mock.calls[0][0]).toMatchObject({ title: "Couldn't undo the turn", level: "error" });
        expect(pushToast.mock.calls[0][0].message).toMatch(/only the latest drawn turn/);
    });

    it("changes nothing and calls no done when wavesrv refuses the begin, and toasts why", async () => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        rpc.BoardUndoBeginCommand.mockRejectedValue(
            new Error("a turn is drawing on this board: undo once its drawing has landed")
        );
        const unregister = registerLiveBoard(
            "arcterm",
            BOARD,
            live(
                async () => ({
                    shapeIds: [],
                    marks: { added: [], changed: [] },
                    undo: turnUndo(),
                    spread: 0,
                    overlaps: [],
                }),
                async () => {
                    throw new Error("the canvas must not be touched");
                }
            )
        );
        try {
            await undoBoardTurn("arcterm", BOARD);
        } finally {
            unregister();
        }
        expect(rpc.BoardReadCommand).not.toHaveBeenCalled();
        expect(rpc.BoardSaveCommand).not.toHaveBeenCalled();
        expect(rpc.BoardUndoDoneCommand).not.toHaveBeenCalled();
        expect(pushToast).toHaveBeenCalledOnce();
        expect(pushToast.mock.calls[0][0]).toMatchObject({ title: "Couldn't undo the turn", level: "error" });
        expect(pushToast.mock.calls[0][0].message).toBe(
            "a turn is drawing on this board: undo once its drawing has landed"
        );
        // and nothing was held: the next press begins again
        rpc.BoardUndoBeginCommand.mockResolvedValue(snapshotOf(turnUndo()));
        await undoBoardTurn("arcterm", BOARD);
        expect(rpc.BoardUndoDoneCommand).toHaveBeenCalledOnce();
    });

    it("takes one press at a time per board: a second while the first runs does nothing", async () => {
        let release!: () => void;
        rpc.BoardReadCommand.mockImplementation(
            () =>
                new Promise<BoardReadRtnData>((r) => {
                    release = () => r(fileOf("rev-1", [rect("new", 1), rect("moved", 3, { x: 500 })]));
                })
        );
        const first = undoBoardTurn("arcterm", BOARD);
        await vi.waitFor(() => expect(rpc.BoardReadCommand).toHaveBeenCalledOnce());
        await undoBoardTurn("arcterm", BOARD);
        release();
        await first;
        expect(rpc.BoardUndoBeginCommand).toHaveBeenCalledOnce();
        expect(rpc.BoardUndoDoneCommand).toHaveBeenCalledOnce();
        expect(pushToast).toHaveBeenCalledOnce();
        // and once it is over the board takes another
        rpc.BoardReadCommand.mockResolvedValue(fileOf("rev-2", [rect("moved", 4)]));
        await undoBoardTurn("arcterm", BOARD);
        expect(rpc.BoardUndoDoneCommand).toHaveBeenCalledTimes(2);
    });
});

describe("answers that cannot land", () => {
    beforeEach(() => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
    });
    afterEach(() => {
        vi.restoreAllMocks();
    });

    async function ackedWith(): Promise<CommandBoardAnswerAckData> {
        await vi.waitFor(() => expect(rpc.BoardAnswerAckCommand).toHaveBeenCalledOnce());
        return rpc.BoardAnswerAckCommand.mock.calls[0][1];
    }

    it("acks with the error when the board's file won't open, and saves nothing", async () => {
        rpc.BoardAnswerInboxCommand.mockResolvedValue([answer()]);
        rpc.BoardReadCommand.mockResolvedValue(readRtn("rev-1", { loaderror: "not valid JSON at line 3" }));
        stop = startBoardApplier(model);
        emit({ project: "arcterm", boardid: BOARD, what: "answer" });
        const ack = await ackedWith();
        expect(ack.error).toMatch(/won't open: not valid JSON at line 3/);
        expect(ack).toMatchObject({ answerid: "a-1", turnid: "t-1" });
        expect(ack.shapeids).toBeUndefined();
        expect(rpc.BoardSaveCommand).not.toHaveBeenCalled();
    });

    it("acks with the error when the board can't be read", async () => {
        rpc.BoardAnswerInboxCommand.mockResolvedValue([answer()]);
        rpc.BoardReadCommand.mockRejectedValue(new Error("no such board"));
        stop = startBoardApplier(model);
        emit({ project: "arcterm", boardid: BOARD, what: "answer" });
        expect((await ackedWith()).error).toBe("no such board");
    });

    it("acks with the error when the answer is malformed", async () => {
        rpc.BoardAnswerInboxCommand.mockResolvedValue([answer({ add: "not json" })]);
        stop = startBoardApplier(model);
        emit({ project: "arcterm", boardid: BOARD, what: "answer" });
        expect((await ackedWith()).error).toMatch(/not a list of elements/);
        expect(rpc.BoardSaveCommand).not.toHaveBeenCalled();
    });

    it("acks with the error when the open canvas can't land it", async () => {
        const unregister = registerLiveBoard(
            "arcterm",
            BOARD,
            live(async () => {
                throw new Error("the board is not open");
            })
        );
        try {
            rpc.BoardAnswerInboxCommand.mockResolvedValue([answer()]);
            stop = startBoardApplier(model);
            emit({ project: "arcterm", boardid: BOARD, what: "answer" });
            expect((await ackedWith()).error).toBe("the board is not open");
        } finally {
            unregister();
        }
    });

    // an ack that does not get through is tried again after a second, three times in all
    describe("when an ack does not get through", () => {
        beforeEach(() => {
            vi.useFakeTimers({ toFake: ["setTimeout"] });
        });
        afterEach(() => {
            vi.useRealTimers();
        });

        it("tries the ack again, and says the failure once it can", async () => {
            rpc.BoardAnswerInboxCommand.mockResolvedValue([answer({ add: "not json" })]);
            rpc.BoardAnswerAckCommand.mockRejectedValueOnce(new Error("wavesrv is down")).mockResolvedValue(undefined);
            stop = startBoardApplier(model);
            emit({ project: "arcterm", boardid: BOARD, what: "answer" });
            await vi.waitFor(() => expect(rpc.BoardAnswerAckCommand).toHaveBeenCalledTimes(1));
            await vi.advanceTimersByTimeAsync(1000);
            await vi.waitFor(() => expect(rpc.BoardAnswerAckCommand).toHaveBeenCalledTimes(2));
            expect(rpc.BoardAnswerAckCommand.mock.calls.map((c) => typeof c[1].error)).toEqual(["string", "string"]);
        });

        it("lands a failed answer again on the next read when its failure never got through", async () => {
            rpc.BoardAnswerInboxCommand.mockResolvedValue([answer({ add: "not json" })]);
            rpc.BoardAnswerAckCommand.mockRejectedValue(new Error("wavesrv is down"));
            stop = startBoardApplier(model);
            emit({ project: "arcterm", boardid: BOARD, what: "answer" });
            await vi.advanceTimersByTimeAsync(2000);
            await vi.waitFor(() => expect(rpc.BoardAnswerAckCommand).toHaveBeenCalledTimes(3));
            rpc.BoardAnswerAckCommand.mockResolvedValue(undefined);
            emit({ project: "arcterm", boardid: BOARD, what: "answer" });
            await vi.waitFor(() => expect(rpc.BoardAnswerAckCommand).toHaveBeenCalledTimes(4));
            expect(typeof rpc.BoardAnswerAckCommand.mock.calls[3][1].error).toBe("string");
        });

        it("acks a landed answer again on the next read, without landing it twice", async () => {
            rpc.BoardAnswerInboxCommand.mockResolvedValue([answer()]);
            rpc.BoardAnswerAckCommand.mockRejectedValue(new Error("wavesrv is down"));
            stop = startBoardApplier(model);
            emit({ project: "arcterm", boardid: BOARD, what: "answer" });
            await vi.advanceTimersByTimeAsync(2000);
            await vi.waitFor(() => expect(rpc.BoardAnswerAckCommand).toHaveBeenCalledTimes(3));
            expect(rpc.BoardSaveCommand).toHaveBeenCalledOnce();
            rpc.BoardAnswerAckCommand.mockResolvedValue(undefined);
            emit({ project: "arcterm", boardid: BOARD, what: "answer" });
            await vi.waitFor(() => expect(rpc.BoardAnswerAckCommand).toHaveBeenCalledTimes(4));
            expect(rpc.BoardAnswerAckCommand.mock.calls[3][1]).toMatchObject({ answerid: "a-1", shapeids: ["a-1-r"] });
            expect(rpc.BoardAnswerAckCommand.mock.calls[3][1].error).toBeUndefined();
            // the undo went with the first ack and goes again with the re-ack: wavesrv keeps the first it was given, and
            // an answer already on the board has no second landing to compute it from
            const first = rpc.BoardAnswerAckCommand.mock.calls[0][1].undo;
            expect(typeof first).toBe("string");
            expect(rpc.BoardAnswerAckCommand.mock.calls[3][1].undo).toBe(first);
            // and so does what it marks: a re-ack without `marks` would read as a turn from before
            expect(rpc.BoardAnswerAckCommand.mock.calls[0][1].marks).toEqual({ added: [], changed: [] });
            expect(rpc.BoardAnswerAckCommand.mock.calls[3][1].marks).toEqual({ added: [], changed: [] });
            expect(rpc.BoardSaveCommand).toHaveBeenCalledOnce();
        });
    });
});

describe("one answer in flight per board", () => {
    it("lands a board's answers oldest first, each after the one before it is acked", async () => {
        const events: string[] = [];
        let releaseFirst!: () => void;
        // the inbox lists them newest first; the second must wait for the first's ack
        rpc.BoardAnswerInboxCommand.mockResolvedValue([
            answer({ id: "a-2", turnid: "t-2", ts: 20 }),
            answer({ id: "a-1", turnid: "t-1", ts: 10 }),
        ]);
        rpc.BoardSaveCommand.mockImplementation(async (_c, data: CommandBoardSaveData) => {
            // the answer's rectangle, then its frame
            const ids = parseBoardFile(data.data).elements.map((el) => el.id);
            events.push(`save:${ids[0]}`);
            if (ids[0] === "a-1-r") {
                await new Promise<void>((r) => (releaseFirst = r));
            }
            return { rev: "rev-2" };
        });
        rpc.BoardAnswerAckCommand.mockImplementation(async (_c, data: CommandBoardAnswerAckData) => {
            events.push(`ack:${data.answerid}`);
        });
        stop = startBoardApplier(model);
        emit({ project: "arcterm", boardid: BOARD, what: "answer" });
        await vi.waitFor(() => expect(events).toEqual(["save:a-1-r"]));
        await tick();
        expect(events).toEqual(["save:a-1-r"]);
        releaseFirst();
        await vi.waitFor(() => expect(events).toEqual(["save:a-1-r", "ack:a-1", "save:a-2-r", "ack:a-2"]));
    });

    it("does not hold one board's answer behind another's", async () => {
        let releaseFirst!: () => void;
        rpc.BoardAnswerInboxCommand.mockImplementation(async (_c, ref: CommandBoardRefData) => [
            answer({ id: `a-${ref.boardid}`, boardid: ref.boardid }),
        ]);
        rpc.BoardSaveCommand.mockImplementation(async (_c, data: CommandBoardSaveData) => {
            if (data.boardid === BOARD) {
                await new Promise<void>((r) => (releaseFirst = r));
            }
            return { rev: "rev-2" };
        });
        stop = startBoardApplier(model);
        emit({ project: "arcterm", boardid: BOARD, what: "answer" });
        emit({ project: "arcterm", boardid: OTHER_BOARD, what: "answer" });
        await vi.waitFor(() => expect(rpc.BoardAnswerAckCommand).toHaveBeenCalledOnce());
        expect(rpc.BoardAnswerAckCommand.mock.calls[0][1]).toMatchObject({
            boardid: OTHER_BOARD,
            shapeids: [`a-${OTHER_BOARD}-r`],
        });
        expect(rpc.BoardAnswerAckCommand.mock.calls[0][1].error).toBeUndefined();
        releaseFirst();
        await vi.waitFor(() => expect(rpc.BoardAnswerAckCommand).toHaveBeenCalledTimes(2));
        expect(rpc.BoardAnswerAckCommand.mock.calls[1][1]).toMatchObject({
            boardid: BOARD,
            shapeids: ["a-" + BOARD + "-r"],
        });
    });
});

describe("waiting answers at start", () => {
    it("reads the inbox of a board with a turn answering, and no other", async () => {
        rpc.BoardListCommand.mockResolvedValue({
            boards: [
                { id: BOARD, name: "A", project: "arcterm", path: "", createdts: 1, activets: 1, state: "answering" },
                { id: OTHER_BOARD, name: "B", project: "arcterm", path: "", createdts: 1, activets: 1 },
                { id: "c3c3c3c3", name: "C", project: "wave", path: "", createdts: 1, activets: 1, state: "failed" },
                { id: "d4d4d4d4", name: "D", project: "wave", path: "", createdts: 1, activets: 1, state: "answering" },
            ],
        });
        rpc.BoardAnswerInboxCommand.mockResolvedValue([]);
        stop = startBoardApplier(model);
        await vi.waitFor(() => expect(rpc.BoardAnswerInboxCommand).toHaveBeenCalledTimes(2));
        expect(rpc.BoardListCommand).toHaveBeenCalledWith({}, { project: "" });
        expect(rpc.BoardAnswerInboxCommand.mock.calls.map((c) => c[1])).toEqual([
            { project: "arcterm", boardid: BOARD },
            { project: "wave", boardid: "d4d4d4d4" },
        ]);
    });

    it("lands the answer it finds", async () => {
        rpc.BoardListCommand.mockResolvedValue({
            boards: [
                { id: BOARD, name: "A", project: "arcterm", path: "", createdts: 1, activets: 1, state: "answering" },
            ],
        });
        rpc.BoardAnswerInboxCommand.mockResolvedValue([answer()]);
        stop = startBoardApplier(model);
        await vi.waitFor(() => expect(rpc.BoardAnswerAckCommand).toHaveBeenCalledOnce());
        expect(rpc.BoardAnswerAckCommand.mock.calls[0][1].shapeids).toEqual(["a-1-r"]);
    });

    it("warns, and carries on, when the boards can't be listed", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        rpc.BoardListCommand.mockRejectedValue(new Error("wavesrv is down"));
        stop = startBoardApplier(model);
        await vi.waitFor(() => expect(warn).toHaveBeenCalled());
        warn.mockRestore();
    });
});

describe("the toast for a drawing the agent asked for", () => {
    const requestTalk = (state: string): BoardTalk => ({
        project: "arcterm",
        boardid: BOARD,
        turns: [
            { id: "t-ask", ts: 1, kind: "ask", state: "answered", added: 2 },
            { id: "t-req", ts: 2, kind: "request", state, added: 9, changed: 2 },
        ],
    });

    function board(over: Partial<BoardInfo> = {}): BoardInfo {
        return {
            id: BOARD,
            name: "Startup flow",
            project: "arcterm",
            path: "",
            createdts: 1,
            activets: 1,
            agenttabid: AGENT,
            ...over,
        };
    }

    const answered = (turnid: string): BoardUpdateData => ({
        project: "arcterm",
        boardid: BOARD,
        what: "talk",
        turnid,
        state: "answered",
    });

    beforeEach(() => {
        rpc.BoardTalkCommand.mockResolvedValue(requestTalk("answered"));
        rpc.BoardListCommand.mockResolvedValue({ boards: [board()] });
    });

    it("toasts an answered request once, naming the board and what was drawn, with Open on the agent's board", async () => {
        stop = startBoardApplier(model);
        emit(answered("t-req"));
        emit(answered("t-req"));
        await vi.waitFor(() => expect(pushToast).toHaveBeenCalledOnce());
        await tick();
        expect(pushToast).toHaveBeenCalledOnce();
        const toast = pushToast.mock.calls[0][0];
        expect(toast).toMatchObject({
            title: "The drawer drew on Startup flow",
            message: "+9 shapes, 2 changed",
            level: "info",
            action: { label: "Open" },
        });
        toast.action.run();
        expect(openBoard).toHaveBeenCalledWith(model, AGENT, "arcterm", BOARD);
    });

    it("never toasts your own ask, a turn that is not answered, or an event with no turn", async () => {
        stop = startBoardApplier(model);
        emit(answered("t-ask"));
        emit({ ...answered("t-req"), state: "failed" });
        emit({ ...answered("t-req"), state: "answering" });
        emit({ project: "arcterm", boardid: BOARD, what: "talk", state: "answered" });
        emit({ project: "arcterm", what: "talk", turnid: "t-req", state: "answered" });
        await tick();
        expect(pushToast).not.toHaveBeenCalled();
    });

    it("reads the turn from the talk already loaded, without asking wavesrv", async () => {
        globalStore.set(boardTalkAtom(BOARD), requestTalk("answered"));
        stop = startBoardApplier(model);
        emit(answered("t-req"));
        await vi.waitFor(() => expect(pushToast).toHaveBeenCalledOnce());
        expect(rpc.BoardTalkCommand).not.toHaveBeenCalled();
    });

    it("stays quiet while the Agent surface shows the board's agent focused", async () => {
        showAgent("agent", AGENT);
        stop = startBoardApplier(model);
        emit(answered("t-req"));
        await vi.waitFor(() => expect(rpc.BoardListCommand).toHaveBeenCalled());
        await tick();
        expect(pushToast).not.toHaveBeenCalled();
    });

    it("toasts while another surface shows the agent focused", async () => {
        showAgent("cockpit", AGENT);
        stop = startBoardApplier(model);
        emit(answered("t-req"));
        await vi.waitFor(() => expect(pushToast).toHaveBeenCalledOnce());
    });

    it("toasts while the Agent surface shows another agent", async () => {
        showAgent("agent", OTHER);
        stop = startBoardApplier(model);
        emit(answered("t-req"));
        await vi.waitFor(() => expect(pushToast).toHaveBeenCalledOnce());
    });

    it("toasts again when a retried turn is answered again", async () => {
        stop = startBoardApplier(model);
        emit(answered("t-req"));
        await vi.waitFor(() => expect(pushToast).toHaveBeenCalledTimes(1));
        emit({ ...answered("t-req"), state: "answering" });
        emit(answered("t-req"));
        await vi.waitFor(() => expect(pushToast).toHaveBeenCalledTimes(2));
    });

    it("offers no Open once the agent's tab is gone", async () => {
        rpc.BoardListCommand.mockResolvedValue({ boards: [board({ agenttabid: "tab-closed" })] });
        stop = startBoardApplier(model);
        emit(answered("t-req"));
        await vi.waitFor(() => expect(pushToast).toHaveBeenCalledOnce());
        expect(pushToast.mock.calls[0][0].action).toBeUndefined();
    });

    it("still names something when the board list can't be read", async () => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        rpc.BoardListCommand.mockRejectedValue(new Error("wavesrv is down"));
        stop = startBoardApplier(model);
        emit(answered("t-req"));
        await vi.waitFor(() => expect(pushToast).toHaveBeenCalledOnce());
        expect(pushToast.mock.calls[0][0]).toMatchObject({ title: `The drawer drew on board ${BOARD}` });
        expect(pushToast.mock.calls[0][0].action).toBeUndefined();
    });

    it("stops listening when stopped", async () => {
        stop = startBoardApplier(model);
        stop();
        emit(answered("t-req"));
        emit({ project: "arcterm", boardid: BOARD, what: "answer" });
        await tick();
        expect(pushToast).not.toHaveBeenCalled();
        expect(rpc.BoardAnswerInboxCommand).not.toHaveBeenCalled();
    });
});
