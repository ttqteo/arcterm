import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const moveBoardToChat = vi.hoisted(() => vi.fn());
const pushToast = vi.hoisted(() => vi.fn());

vi.mock("./boardactions", () => ({ moveBoardToChat: (...a: unknown[]) => moveBoardToChat(...a) }));
vi.mock("@/app/cockpit/notificationstore", () => ({ pushToast: (...a: unknown[]) => pushToast(...a) }));
vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: {} }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/store/wps", () => ({ waveEventSubscribeSingle: () => () => {} }));

import type { BubbleTab } from "./boardbubbles";

// The node environment has no localStorage, so a Map-backed one stands in as window.localStorage (jotai reads it per call).
const stored = new Map<string, string>();

// Every test gets modules of its own: the reader sync remembers what it already tried, and a fresh import reads the
// storage the test filled in, as a launch does.
async function fresh() {
    vi.resetModules();
    const { globalStore } = await import("@/app/store/jotaiStore");
    const { atom } = await import("jotai");
    const store = await import("./boardbubblesstore");
    const { boardListAtom } = await import("./boardstore");
    const { boardEntriesAtom } = await import("./boardentries");
    return { globalStore, atom, store, boardListAtom, boardEntriesAtom };
}

const board = (id: string, over: Partial<BoardInfo> = {}): BoardInfo => ({
    id,
    name: id,
    project: "arcterm",
    path: `/${id}.excalidraw`,
    createdts: 1,
    activets: 1,
    ...over,
});

const tab = (id: string, over: Partial<BubbleTab> = {}): BubbleTab => ({
    id,
    blockId: `blk-${id}`,
    agent: "claude",
    project: "arcterm",
    ...over,
});

const B1 = { project: "arcterm", boardId: "b1" };

beforeEach(() => {
    stored.clear();
    moveBoardToChat.mockReset();
    moveBoardToChat.mockResolvedValue(undefined);
    pushToast.mockReset();
    vi.stubGlobal("window", {
        localStorage: {
            getItem: (k: string) => stored.get(k) ?? null,
            setItem: (k: string, v: string) => void stored.set(k, v),
            removeItem: (k: string) => void stored.delete(k),
        },
    });
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("boardBubblesAtom", () => {
    it("is saved under board.bubbles", async () => {
        const { globalStore, store } = await fresh();
        globalStore.set(store.boardBubblesAtom, { "arcterm/b1": ["a"] });
        expect(JSON.parse(stored.get("board.bubbles") ?? "null")).toEqual({ "arcterm/b1": ["a"] });
    });

    it("reads what was saved at launch, repaired", async () => {
        stored.set("board.bubbles", JSON.stringify({ "arcterm/b1": ["a", 7, "a", "b"], "arcterm/b2": "x" }));
        const { globalStore, store } = await fresh();
        expect(globalStore.get(store.boardBubblesAtom)).toEqual({ "arcterm/b1": ["a", "b"] });
    });

    it("starts empty", async () => {
        const { globalStore, store } = await fresh();
        expect(globalStore.get(store.boardBubblesAtom)).toEqual({});
        expect(globalStore.get(store.boardStageAtom)).toBeNull();
    });
});

describe("attachToBoard and detachFromBoard", () => {
    it("attach writes the bubble and moves the board to the chat it now reads", async () => {
        const { globalStore, store, boardListAtom } = await fresh();
        globalStore.set(boardListAtom("arcterm"), [board("b1", { agenttabid: "old" })]);
        store.attachToBoard(B1, "a", [tab("a"), tab("old")]);
        expect(globalStore.get(store.boardBubblesAtom)).toEqual({ "arcterm/b1": ["a"] });
        expect(moveBoardToChat).toHaveBeenCalledOnce();
        expect(moveBoardToChat).toHaveBeenCalledWith(B1, "a");
    });

    it("attach to a second board takes the agent off the first", async () => {
        const { globalStore, store } = await fresh();
        store.attachToBoard(B1, "a", [tab("a")]);
        store.attachToBoard({ project: "arcterm", boardId: "b2" }, "a", [tab("a")]);
        expect(globalStore.get(store.boardBubblesAtom)).toEqual({ "arcterm/b2": ["a"] });
    });

    it("detach takes the bubble off and the board reads the Claude bubble left", async () => {
        const { globalStore, store, boardListAtom } = await fresh();
        const roster = [tab("a"), tab("b")];
        globalStore.set(boardListAtom("arcterm"), [board("b1", { agenttabid: "b" })]);
        globalStore.set(store.boardBubblesAtom, { "arcterm/b1": ["a", "b"] });
        store.detachFromBoard("b", roster);
        expect(globalStore.get(store.boardBubblesAtom)).toEqual({ "arcterm/b1": ["a"] });
        expect(moveBoardToChat).toHaveBeenCalledOnce();
        expect(moveBoardToChat).toHaveBeenCalledWith(B1, "a");
    });

    it("detach of the last bubble leaves the board with its chat", async () => {
        const { globalStore, store, boardListAtom } = await fresh();
        globalStore.set(boardListAtom("arcterm"), [board("b1", { agenttabid: "a" })]);
        globalStore.set(store.boardBubblesAtom, { "arcterm/b1": ["a"] });
        store.detachFromBoard("a", [tab("a")]);
        expect(globalStore.get(store.boardBubblesAtom)).toEqual({});
        expect(moveBoardToChat).not.toHaveBeenCalled();
    });
});

describe("syncBoardReaders", () => {
    const attached = { "arcterm/b1": ["a", "b"] };

    it("moves a board whose tie differs from its reader", async () => {
        const { globalStore, store, boardListAtom } = await fresh();
        globalStore.set(boardListAtom("arcterm"), [board("b1", { agenttabid: "a" })]);
        globalStore.set(store.boardBubblesAtom, attached);
        store.syncBoardReaders([tab("a"), tab("b")]);
        expect(moveBoardToChat).toHaveBeenCalledExactlyOnceWith(B1, "b");
    });

    it("moves a board that has no tie yet", async () => {
        const { globalStore, store, boardListAtom } = await fresh();
        globalStore.set(boardListAtom("arcterm"), [board("b1")]);
        globalStore.set(store.boardBubblesAtom, attached);
        store.syncBoardReaders([tab("a"), tab("b")]);
        expect(moveBoardToChat).toHaveBeenCalledExactlyOnceWith(B1, "b");
    });

    it("leaves a board whose tie is its reader", async () => {
        const { globalStore, store, boardListAtom } = await fresh();
        globalStore.set(boardListAtom("arcterm"), [board("b1", { agenttabid: "b" })]);
        globalStore.set(store.boardBubblesAtom, attached);
        store.syncBoardReaders([tab("a"), tab("b")]);
        expect(moveBoardToChat).not.toHaveBeenCalled();
    });

    it("does nothing while the board list is not loaded", async () => {
        const { globalStore, store } = await fresh();
        globalStore.set(store.boardBubblesAtom, attached);
        store.syncBoardReaders([tab("a"), tab("b")]);
        expect(moveBoardToChat).not.toHaveBeenCalled();
    });

    it("does nothing for a board the loaded list does not hold", async () => {
        const { globalStore, store, boardListAtom } = await fresh();
        globalStore.set(boardListAtom("arcterm"), [board("other", { agenttabid: "x" })]);
        globalStore.set(store.boardBubblesAtom, attached);
        store.syncBoardReaders([tab("a"), tab("b")]);
        expect(moveBoardToChat).not.toHaveBeenCalled();
    });

    it("does nothing with no reader: the board keeps its chat", async () => {
        const { globalStore, store, boardListAtom } = await fresh();
        globalStore.set(boardListAtom("arcterm"), [board("b1", { agenttabid: "old" })]);
        globalStore.set(store.boardBubblesAtom, attached);
        store.syncBoardReaders([tab("a", { agent: "codex" }), tab("b", { sleeping: { since: 1 } })]);
        expect(moveBoardToChat).not.toHaveBeenCalled();
    });

    it("moves every board that differs, each to its own reader", async () => {
        const { globalStore, store, boardListAtom } = await fresh();
        globalStore.set(boardListAtom("arcterm"), [board("b1", { agenttabid: "x" }), board("b2", { agenttabid: "x" })]);
        globalStore.set(store.boardBubblesAtom, { "arcterm/b1": ["a"], "arcterm/b2": ["b"] });
        store.syncBoardReaders([tab("a"), tab("b")]);
        expect(moveBoardToChat).toHaveBeenCalledTimes(2);
        expect(moveBoardToChat).toHaveBeenCalledWith(B1, "a");
        expect(moveBoardToChat).toHaveBeenCalledWith({ project: "arcterm", boardId: "b2" }, "b");
    });

    it("shows a toast when the move is refused, and does not try the same board and reader again", async () => {
        const { globalStore, store, boardListAtom } = await fresh();
        moveBoardToChat.mockRejectedValue(new Error("the agent has ended"));
        globalStore.set(boardListAtom("arcterm"), [board("b1", { agenttabid: "a" })]);
        globalStore.set(store.boardBubblesAtom, attached);
        const roster = [tab("a"), tab("b")];
        store.syncBoardReaders(roster);
        await vi.waitFor(() => expect(pushToast).toHaveBeenCalledOnce());
        expect(pushToast.mock.calls[0][0]).toMatchObject({
            title: "The board kept its chat",
            message: "the agent has ended",
            level: "warn",
        });
        store.syncBoardReaders(roster);
        store.syncBoardReaders([...roster, tab("c", { agent: "codex" })]);
        await Promise.resolve();
        expect(moveBoardToChat).toHaveBeenCalledOnce();
        expect(pushToast).toHaveBeenCalledOnce();
    });

    it("does not send the same move twice while the first is still on its way", async () => {
        const { globalStore, store, boardListAtom } = await fresh();
        moveBoardToChat.mockReturnValue(new Promise(() => {}));
        globalStore.set(boardListAtom("arcterm"), [board("b1", { agenttabid: "a" })]);
        globalStore.set(store.boardBubblesAtom, attached);
        store.syncBoardReaders([tab("a"), tab("b")]);
        store.syncBoardReaders([tab("a"), tab("b")]);
        expect(moveBoardToChat).toHaveBeenCalledOnce();
    });

    it("tries again once the reader changes", async () => {
        const { globalStore, store, boardListAtom } = await fresh();
        moveBoardToChat.mockRejectedValueOnce(new Error("busy"));
        globalStore.set(boardListAtom("arcterm"), [board("b1", { agenttabid: "a" })]);
        globalStore.set(store.boardBubblesAtom, attached);
        const roster = [tab("a"), tab("b"), tab("c")];
        store.syncBoardReaders(roster);
        await vi.waitFor(() => expect(pushToast).toHaveBeenCalledOnce());
        store.attachToBoard(B1, "c", roster);
        expect(moveBoardToChat).toHaveBeenCalledTimes(2);
        expect(moveBoardToChat).toHaveBeenLastCalledWith(B1, "c");
    });

    it("tries again once the board's tie changes behind the bubbles' back", async () => {
        const { globalStore, store, boardListAtom } = await fresh();
        globalStore.set(boardListAtom("arcterm"), [board("b1", { agenttabid: "a" })]);
        globalStore.set(store.boardBubblesAtom, attached);
        const roster = [tab("a"), tab("b")];
        store.syncBoardReaders(roster);
        globalStore.set(boardListAtom("arcterm"), [board("b1", { agenttabid: "b" })]);
        store.syncBoardReaders(roster);
        globalStore.set(boardListAtom("arcterm"), [board("b1", { agenttabid: "a" })]);
        store.syncBoardReaders(roster);
        expect(moveBoardToChat).toHaveBeenCalledTimes(2);
    });

    describe("a reader that has not reported in to wavesrv yet", () => {
        const roster = [tab("a"), tab("b")];

        it("is not asked for, and no attempt is spent on it: the board moves once it has reported in", async () => {
            const { globalStore, store, boardListAtom } = await fresh();
            globalStore.set(boardListAtom("arcterm"), [board("b1", { agenttabid: "a" })]);
            globalStore.set(store.boardBubblesAtom, attached);
            // b is in the app's roster (a booting agent) but wavesrv's does not hold it yet
            store.setReportedAgents([tab("a")]);
            store.syncBoardReaders(roster);
            store.syncBoardReaders(roster);
            expect(moveBoardToChat).not.toHaveBeenCalled();
            // b reports in: the sync that follows moves the board, once, as if it had never been tried
            store.setReportedAgents(roster);
            store.syncBoardReaders(roster);
            store.syncBoardReaders(roster);
            expect(moveBoardToChat).toHaveBeenCalledExactlyOnceWith(B1, "b");
        });

        it("is waited for when the agent is dragged onto the board while it boots", async () => {
            const { globalStore, store, boardListAtom } = await fresh();
            globalStore.set(boardListAtom("arcterm"), [board("b1", { agenttabid: "a" })]);
            store.setReportedAgents([tab("a")]);
            store.attachToBoard(B1, "b", roster);
            expect(globalStore.get(store.boardBubblesAtom)).toEqual({ "arcterm/b1": ["b"] });
            expect(moveBoardToChat).not.toHaveBeenCalled();
            store.setReportedAgents(roster);
            store.syncBoardReaders(roster);
            expect(moveBoardToChat).toHaveBeenCalledExactlyOnceWith(B1, "b");
        });

        it("counts every agent as reported until the surface has read wavesrv's roster", async () => {
            const { globalStore, store, boardListAtom } = await fresh();
            globalStore.set(boardListAtom("arcterm"), [board("b1", { agenttabid: "a" })]);
            globalStore.set(store.boardBubblesAtom, attached);
            expect(globalStore.get(store.reportedAgentsAtom)).toBeNull();
            store.syncBoardReaders(roster);
            expect(moveBoardToChat).toHaveBeenCalledExactlyOnceWith(B1, "b");
        });

        it("leaves a board it waits on alone while another board's reader has reported in", async () => {
            const { globalStore, store, boardListAtom } = await fresh();
            globalStore.set(boardListAtom("arcterm"), [
                board("b1", { agenttabid: "x" }),
                board("b2", { agenttabid: "x" }),
            ]);
            globalStore.set(store.boardBubblesAtom, { "arcterm/b1": ["a"], "arcterm/b2": ["b"] });
            store.setReportedAgents([tab("a")]);
            store.syncBoardReaders(roster);
            expect(moveBoardToChat).toHaveBeenCalledExactlyOnceWith(B1, "a");
        });
    });
});

describe("pruneBoardBubbles", () => {
    it("keeps every saved bubble while the roster is not seeded", async () => {
        const { globalStore, store } = await fresh();
        const saved = { "arcterm/b1": ["a", "gone1"], "arcterm/b2": ["gone2"] };
        globalStore.set(store.boardBubblesAtom, saved);
        store.pruneBoardBubbles([], false);
        store.pruneBoardBubbles([tab("a")], false);
        expect(globalStore.get(store.boardBubblesAtom)).toEqual(saved);
        expect(JSON.parse(stored.get("board.bubbles") ?? "null")).toEqual(saved);
    });

    it("drops the agents that left the roster once it is seeded", async () => {
        const { globalStore, store } = await fresh();
        globalStore.set(store.boardBubblesAtom, { "arcterm/b1": ["a", "gone1"], "arcterm/b2": ["gone2"] });
        store.pruneBoardBubbles([tab("a")], true);
        expect(globalStore.get(store.boardBubblesAtom)).toEqual({ "arcterm/b1": ["a"] });
        expect(JSON.parse(stored.get("board.bubbles") ?? "null")).toEqual({ "arcterm/b1": ["a"] });
    });

    it("does not write when nothing goes", async () => {
        const { globalStore, store } = await fresh();
        globalStore.set(store.boardBubblesAtom, { "arcterm/b1": ["a"] });
        stored.delete("board.bubbles");
        store.pruneBoardBubbles([tab("a")], true);
        expect(stored.has("board.bubbles")).toBe(false);
    });
});

describe("pickFromTree", () => {
    async function setup() {
        const f = await fresh();
        const focusIdAtom = f.atom<string | undefined>("a");
        const agentsAtom = f.atom<ReadonlyArray<BubbleTab>>([tab("a"), tab("b"), tab("c")]);
        const model = { focusIdAtom, agentsAtom };
        f.globalStore.set(f.store.boardBubblesAtom, { "arcterm/b1": ["b", "c"] });
        f.globalStore.set(f.boardEntriesAtom, [B1]);
        return { ...f, model, focusIdAtom };
    }

    it("shows a bubble alone when its board is not in front", async () => {
        const { globalStore, store, model, focusIdAtom } = await setup();
        store.pickFromTree(model, "b");
        globalStore.set(focusIdAtom, "b");
        expect(globalStore.get(store.bubbleAloneAtom)).toBe("b");
        expect(globalStore.get(store.stageShownAtom(model))).toBeNull();
    });

    it("keeps a bubble of the board in front its bubble", async () => {
        const { globalStore, store, model, focusIdAtom } = await setup();
        globalStore.set(focusIdAtom, "b");
        expect(globalStore.get(store.stageShownAtom(model))).toBe("arcterm/b1");
        store.pickFromTree(model, "c");
        globalStore.set(focusIdAtom, "c");
        expect(globalStore.get(store.bubbleAloneAtom)).toBeNull();
        expect(globalStore.get(store.stageShownAtom(model))).toBe("arcterm/b1");
    });

    it("clears what an earlier pick showed alone when the agent picked is no bubble", async () => {
        const { globalStore, store, model } = await setup();
        globalStore.set(store.bubbleAloneAtom, "b");
        store.pickFromTree(model, "a");
        expect(globalStore.get(store.bubbleAloneAtom)).toBeNull();
    });

    it("shows again the focused agent a board with no bubble stood in for", async () => {
        const { globalStore, store, model, boardEntriesAtom } = await setup();
        const B2 = { project: "arcterm", boardId: "b2" };
        globalStore.set(boardEntriesAtom, [B1, B2]);
        // the board opened with the focus on "a", no bubble of it: the board shows in a's place
        globalStore.set(store.boardStageAtom, { board: "arcterm/b2", holder: "a" });
        expect(globalStore.get(store.stageShownAtom(model))).toBe("arcterm/b2");
        expect(globalStore.get(store.standInForAtom(model))).toBe("a");
        // a's row picked: the focus is a already, the board leaves the front
        store.pickFromTree(model, "a");
        expect(globalStore.get(store.boardStageAtom)).toBeNull();
        expect(globalStore.get(store.stageShownAtom(model))).toBeNull();
        expect(globalStore.get(store.standInForAtom(model))).toBeNull();
    });

    it("keeps the stage a live bubble holds: it shows over its board", async () => {
        const { globalStore, store, model, focusIdAtom } = await setup();
        globalStore.set(focusIdAtom, "b");
        globalStore.set(store.boardStageAtom, { board: "arcterm/b1", holder: "b" });
        expect(globalStore.get(store.standInForAtom(model))).toBeNull();
        store.pickFromTree(model, "b");
        expect(globalStore.get(store.boardStageAtom)).toEqual({ board: "arcterm/b1", holder: "b" });
        expect(globalStore.get(store.stageShownAtom(model))).toBe("arcterm/b1");
    });
});

describe("stageShownAtom", () => {
    async function setup() {
        const f = await fresh();
        const focusIdAtom = f.atom<string | undefined>("a");
        const agentsAtom = f.atom<ReadonlyArray<BubbleTab>>([tab("a"), tab("b")]);
        const model = { focusIdAtom, agentsAtom };
        return { ...f, model, focusIdAtom, agentsAtom };
    }

    it("is one atom for one model", async () => {
        const { store, model, focusIdAtom, agentsAtom } = await setup();
        expect(store.stageShownAtom(model)).toBe(store.stageShownAtom(model));
        expect(store.stageShownAtom({ focusIdAtom, agentsAtom })).toBe(store.stageShownAtom(model));
    });

    it("names the open board the focused bubble belongs to", async () => {
        const { globalStore, store, model, focusIdAtom, boardEntriesAtom } = await setup();
        const shown = store.stageShownAtom(model);
        globalStore.set(store.boardBubblesAtom, { "arcterm/b1": ["b"] });
        globalStore.set(boardEntriesAtom, [B1]);
        expect(globalStore.get(shown)).toBeNull();
        globalStore.set(focusIdAtom, "b");
        expect(globalStore.get(shown)).toBe("arcterm/b1");
    });

    it("shows nothing for a board that is not open", async () => {
        const { globalStore, store, model, focusIdAtom } = await setup();
        globalStore.set(store.boardBubblesAtom, { "arcterm/b1": ["b"] });
        globalStore.set(focusIdAtom, "b");
        expect(globalStore.get(store.stageShownAtom(model))).toBeNull();
    });

    it("shows the stage while its holder is in focus, then not once the focus moves off", async () => {
        const { globalStore, store, model, focusIdAtom, boardEntriesAtom } = await setup();
        globalStore.set(boardEntriesAtom, [B1]);
        globalStore.set(store.boardStageAtom, { board: "arcterm/b1", holder: "a" });
        expect(globalStore.get(store.stageShownAtom(model))).toBe("arcterm/b1");
        globalStore.set(focusIdAtom, "b");
        expect(globalStore.get(store.stageShownAtom(model))).toBeNull();
    });

    it("lets a bubble show once its agent is live", async () => {
        const { globalStore, store, model, focusIdAtom, agentsAtom, boardEntriesAtom } = await setup();
        globalStore.set(boardEntriesAtom, [B1]);
        globalStore.set(store.boardBubblesAtom, { "arcterm/b1": ["new"] });
        globalStore.set(focusIdAtom, "new");
        globalStore.set(agentsAtom, [tab("a"), tab("new", { blockId: undefined })]);
        expect(globalStore.get(store.stageShownAtom(model))).toBeNull();
        globalStore.set(agentsAtom, [tab("a"), tab("new")]);
        expect(globalStore.get(store.stageShownAtom(model))).toBe("arcterm/b1");
    });
});

describe("how a board was left", () => {
    const RAIL = { wide: true, narrow: false };

    it("keeps the window and the panel of an open board, each part on its own", async () => {
        const { globalStore, store, boardEntriesAtom } = await fresh();
        globalStore.set(boardEntriesAtom, [B1]);
        store.keepBoardLeft("arcterm/b1", { window: "a" });
        store.keepBoardLeft("arcterm/b1", { rail: RAIL });
        expect(store.boardLeft("arcterm/b1")).toEqual({ window: "a", rail: RAIL });
        // left again with no window open
        store.keepBoardLeft("arcterm/b1", { window: undefined });
        expect(store.boardLeft("arcterm/b1")).toEqual({ window: undefined, rail: RAIL });
    });

    it("keeps nothing for a board that is closed as it leaves the stage", async () => {
        const { store } = await fresh();
        store.keepBoardLeft("arcterm/b1", { window: "a" });
        expect(store.boardLeft("arcterm/b1")).toBeUndefined();
    });

    it("forgets one board and no other", async () => {
        const { globalStore, store, boardEntriesAtom } = await fresh();
        globalStore.set(boardEntriesAtom, [B1, { project: "arcterm", boardId: "b2" }]);
        store.keepBoardLeft("arcterm/b1", { window: "a" });
        store.keepBoardLeft("arcterm/b2", { window: "b" });
        store.forgetBoardLeft("arcterm/b1");
        expect(store.boardLeft("arcterm/b1")).toBeUndefined();
        expect(store.boardLeft("arcterm/b2")).toEqual({ window: "b" });
    });
});
