import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as string[]);
const moveBoardToChat = vi.hoisted(() => vi.fn());
const untieBoardChat = vi.hoisted(() => vi.fn());

vi.mock("../agents/agentview", () => ({
    setAgentView: (id: string, view: string) => calls.push(`view:${id}:${view}`),
}));
vi.mock("../agents/chatmodestore", () => ({
    setChatMode: (id: string, mode: string) => calls.push(`chat:${id}:${mode}`),
}));
// the reader sync moves a board to the chat it now reads: nothing here reaches wavesrv
vi.mock("./boardactions", () => ({
    moveBoardToChat: (...a: unknown[]) => moveBoardToChat(...a),
    untieBoardChat: (...a: unknown[]) => untieBoardChat(...a),
}));
vi.mock("@/app/cockpit/notificationstore", () => ({ pushToast: vi.fn() }));
vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: {} }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/store/wps", () => ({ waveEventSubscribeSingle: () => () => {} }));

import type { BubbleTab } from "./boardbubbles";

// The node environment has no localStorage, so a Map-backed one stands in as window.localStorage (jotai reads it per call).
const stored = new Map<string, string>();

// Every test gets modules of its own: the reader sync remembers what it already tried (boardbubblesstore.ts), and a fresh
// import reads the storage the test filled in, as a launch does.
async function fresh() {
    vi.resetModules();
    const { globalStore } = await import("@/app/store/jotaiStore");
    const { atom } = await import("jotai");
    const S = await import("./boardsplitstore");
    const BB = await import("./boardbubblesstore");
    const E = await import("./boardentries");
    const L = await import("./boardstore");
    const G = await import("../agents/gridstore");
    return { globalStore, atom, S, BB, E, L, G };
}

type Fresh = Awaited<ReturnType<typeof fresh>>;

// a roster of live Claude agents in one project, each with a terminal; focusing an agent is what openTerminal does
function modelOf({ globalStore, atom }: Fresh, tabs: Array<string | BubbleTab>, focus?: string) {
    const focusIdAtom = atom<string | undefined>(focus);
    const roster: BubbleTab[] = tabs.map((t) =>
        typeof t === "string" ? { id: t, blockId: `blk-${t}`, agent: "claude", project: "arcterm" } : t
    );
    return {
        focusIdAtom,
        agentsAtom: atom(roster),
        terminalsAtom: atom([]),
        openTerminal: (id: string) => {
            calls.push(`focus:${id}`);
            globalStore.set(focusIdAtom, id);
        },
    };
}

const info = (id: string, over: Partial<BoardInfo> = {}): BoardInfo => ({
    id,
    name: id,
    project: "arcterm",
    path: `/${id}.excalidraw`,
    createdts: 1,
    activets: 1,
    ...over,
});

beforeEach(() => {
    stored.clear();
    calls.length = 0;
    moveBoardToChat.mockReset();
    moveBoardToChat.mockResolvedValue(undefined);
    untieBoardChat.mockReset();
    untieBoardChat.mockResolvedValue(undefined);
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

const B1 = { project: "arcterm", boardId: "b1" };
const B2 = { project: "arcterm", boardId: "b2" };
const open = (c: Fresh) => [...c.globalStore.get(c.E.openBoardsAtom).keys()];

describe("openBoard", () => {
    it("opens the board, attaches the agent it is asked to (a live Claude tie) as its bubble, focuses it and sets the stage", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1"]);
        c.S.openBoard(m, "a1", "arcterm", "b1");
        expect(open(c)).toEqual(["arcterm/b1"]);
        expect(c.globalStore.get(c.S.boardOpenAtom("arcterm/b1"))).toBe(true);
        expect(c.globalStore.get(c.BB.boardBubblesAtom)).toEqual({ "arcterm/b1": ["a1"] });
        expect(c.globalStore.get(m.focusIdAtom)).toBe("a1");
        expect(c.globalStore.get(c.BB.boardStageAtom)).toEqual({ board: "arcterm/b1", holder: "a1" });
        expect(c.globalStore.get(c.BB.stageShownAtom(m))).toBe("arcterm/b1");
    });

    it("puts the agent's terminal slot and Chat back, as it did when it opened a cell", async () => {
        const c = await fresh();
        c.S.openBoard(modelOf(c, ["a1"]), "a1", "arcterm", "b1");
        expect(calls).toEqual(["focus:a1", "view:a1:terminal", "chat:a1:chat"]);
    });

    it("moves the board to the chat it now reads: the tie it was opened with", async () => {
        const c = await fresh();
        c.globalStore.set(c.L.boardListAtom("arcterm"), [info("b1", { agenttabid: "old" })]);
        c.S.openBoard(modelOf(c, ["a1", "old"]), "a1", "arcterm", "b1");
        expect(moveBoardToChat).toHaveBeenCalledWith(B1, "a1");
    });

    it("makes the tie the board's last bubble and focuses the board's reader, the last Claude bubble", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1", "a2"]);
        c.globalStore.set(c.BB.boardBubblesAtom, { "arcterm/b1": ["a1"] });
        c.S.openBoard(m, "a2", "arcterm", "b1");
        expect(c.globalStore.get(c.BB.boardBubblesAtom)).toEqual({ "arcterm/b1": ["a1", "a2"] });
        expect(c.globalStore.get(m.focusIdAtom)).toBe("a2");
    });

    it("takes the tie off the board it was a bubble of", async () => {
        const c = await fresh();
        c.globalStore.set(c.BB.boardBubblesAtom, { "arcterm/b2": ["a1"] });
        c.S.openBoard(modelOf(c, ["a1"]), "a1", "arcterm", "b1");
        expect(c.globalStore.get(c.BB.boardBubblesAtom)).toEqual({ "arcterm/b1": ["a1"] });
    });

    it("leaves the order of the bubbles alone when the tie already is one: re-attaching would make it the reader", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1", "a2"]);
        c.globalStore.set(c.BB.boardBubblesAtom, { "arcterm/b1": ["a2", "a1"] });
        c.S.openBoard(m, "a2", "arcterm", "b1");
        expect(c.globalStore.get(c.BB.boardBubblesAtom)).toEqual({ "arcterm/b1": ["a2", "a1"] });
        // the reader is the last Claude bubble, a1
        expect(c.globalStore.get(m.focusIdAtom)).toBe("a1");
    });

    it("with no tie focuses the reader, else the last live bubble, else nothing is moved", async () => {
        const c = await fresh();
        const m = modelOf(c, [
            "a1",
            { id: "a2", blockId: "blk-a2", agent: "codex", project: "arcterm" },
            { id: "a3", blockId: "blk-a3", agent: "codex", project: "arcterm" },
        ]);
        c.globalStore.set(c.BB.boardBubblesAtom, { "arcterm/b1": ["a1", "a2"], "arcterm/b2": ["a3"] });
        c.S.openBoard(m, undefined, "arcterm", "b1");
        expect(c.globalStore.get(m.focusIdAtom)).toBe("a1");
        c.S.openBoard(m, undefined, "arcterm", "b2");
        expect(c.globalStore.get(m.focusIdAtom)).toBe("a3");
    });

    it("with no live bubble the stage holds the agent in focus, which stays where it is", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1", "a2"], "a2");
        c.S.openBoard(m, undefined, "arcterm", "b1");
        expect(c.globalStore.get(m.focusIdAtom)).toBe("a2");
        expect(c.globalStore.get(c.BB.boardStageAtom)).toEqual({ board: "arcterm/b1", holder: "a2" });
        expect(c.globalStore.get(c.BB.stageShownAtom(m))).toBe("arcterm/b1");
        expect(c.globalStore.get(c.BB.boardBubblesAtom)).toEqual({});
    });

    it("with nothing in focus either, the stage holds the first live agent, which the surface then shows it over", async () => {
        const c = await fresh();
        const m = modelOf(c, [{ id: "pending", agent: "claude", project: "arcterm" }, "a1", "a2"]);
        c.S.openBoard(m, undefined, "arcterm", "b1");
        expect(c.globalStore.get(m.focusIdAtom)).toBe("a1");
        expect(c.globalStore.get(c.BB.boardStageAtom)).toEqual({ board: "arcterm/b1", holder: "a1" });
        expect(c.globalStore.get(c.BB.stageShownAtom(m))).toBe("arcterm/b1");
        expect(c.globalStore.get(c.BB.boardBubblesAtom)).toEqual({});
    });

    it("with no live agent at all it opens the board and moves nothing", async () => {
        const c = await fresh();
        const m = modelOf(c, [{ id: "pending", agent: "claude", project: "arcterm" }]);
        c.S.openBoard(m, undefined, "arcterm", "b1");
        expect(open(c)).toEqual(["arcterm/b1"]);
        expect(calls).toEqual([]);
        expect(c.globalStore.get(m.focusIdAtom)).toBeUndefined();
    });

    it("attaches no tie that cannot be a bubble: another project's, with no terminal yet, a terminal, none in the roster", async () => {
        const c = await fresh();
        const m = modelOf(
            c,
            [
                { id: "far", blockId: "blk-far", agent: "claude", project: "elsewhere" },
                { id: "pending", agent: "claude", project: "arcterm" },
                { id: "term", blockId: "blk-term", kind: "terminal", project: "arcterm" },
                "a1",
            ],
            "a1"
        );
        for (const tie of ["far", "pending", "term", "ghost", ""]) {
            c.S.openBoard(m, tie, "arcterm", "b1");
        }
        expect(c.globalStore.get(c.BB.boardBubblesAtom)).toEqual({});
        expect(c.globalStore.get(c.BB.boardStageAtom)).toEqual({ board: "arcterm/b1", holder: "a1" });
    });

    it("lets the tree's hidden entry go: the board is listed again", async () => {
        const c = await fresh();
        c.globalStore.set(c.S.hiddenBoardsAtom, { "arcterm/b1": 42 });
        c.S.openBoard(modelOf(c, ["a1"], "a1"), undefined, "arcterm", "b1");
        expect(c.globalStore.get(c.S.hiddenBoardsAtom)).toEqual({});
    });

    it("persists the open boards in localStorage under agent.openboards", async () => {
        const c = await fresh();
        c.S.openBoard(modelOf(c, ["a1"]), "a1", "arcterm", "b1");
        expect(JSON.parse(stored.get("agent.openboards") ?? "null")).toEqual([B1]);
    });

    it("puts no board cell in any grid: the agent's grid stays as it was", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1", "a2"]);
        c.globalStore.set(c.G.agentGridAtom, { ids: ["a1", "a2"], focused: "a2" });
        c.S.openBoard(m, "a1", "arcterm", "b1");
        expect(c.globalStore.get(c.G.projectGridsAtom).grids).toEqual({
            "~home": expect.objectContaining({ ids: ["a1", "a2"] }),
        });
        // what shows is the board alone, the split kept aside
        expect(c.G.currentGrid(m).ids).toEqual(["board:arcterm/b1"]);
    });
});

describe("dockBubble", () => {
    it("detaches the agent, clears the stage and focuses it: it shows alone", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1", "a2"], "a1");
        c.globalStore.set(c.BB.boardBubblesAtom, { "arcterm/b1": ["a1", "a2"] });
        c.S.openBoard(m, undefined, "arcterm", "b1");
        calls.length = 0;
        c.S.dockBubble(m, "a1");
        expect(c.globalStore.get(c.BB.boardBubblesAtom)).toEqual({ "arcterm/b1": ["a2"] });
        expect(c.globalStore.get(c.BB.boardStageAtom)).toBeNull();
        expect(calls).toEqual(["focus:a1"]);
        expect(c.globalStore.get(m.focusIdAtom)).toBe("a1");
        expect(c.globalStore.get(c.BB.stageShownAtom(m))).toBeNull();
        expect(c.G.currentGrid(m).ids).toEqual(["a1"]);
        // the board stays open, with its other bubble
        expect(open(c)).toEqual(["arcterm/b1"]);
    });

    it("lets the board read the Claude bubble that is left", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1", "a2"], "a2");
        c.globalStore.set(c.L.boardListAtom("arcterm"), [info("b1", { agenttabid: "a2" })]);
        c.globalStore.set(c.BB.boardBubblesAtom, { "arcterm/b1": ["a1", "a2"] });
        c.S.dockBubble(m, "a2");
        expect(moveBoardToChat).toHaveBeenCalledWith(B1, "a1");
    });

    it("opening the board again shows the one bubble left, the docked agent not among them", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1", "a2"], "a1");
        c.globalStore.set(c.BB.boardBubblesAtom, { "arcterm/b1": ["a1", "a2"] });
        c.S.dockBubble(m, "a1");
        c.S.openBoard(m, undefined, "arcterm", "b1");
        expect(c.globalStore.get(m.focusIdAtom)).toBe("a2");
        expect(c.globalStore.get(c.BB.stageShownAtom(m))).toBe("arcterm/b1");
        expect(c.globalStore.get(c.BB.boardBubblesAtom)).toEqual({ "arcterm/b1": ["a2"] });
    });
});

describe("removeFromBoard", () => {
    it("detaches the agent and leaves the focus where it is", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1", "a2", "a3"], "a3");
        c.globalStore.set(c.BB.boardBubblesAtom, { "arcterm/b1": ["a1", "a2"] });
        calls.length = 0;
        c.S.removeFromBoard(m, "a1");
        expect(c.globalStore.get(c.BB.boardBubblesAtom)).toEqual({ "arcterm/b1": ["a2"] });
        expect(calls).toEqual([]);
        expect(c.globalStore.get(m.focusIdAtom)).toBe("a3");
    });

    it("keeps the board in front when it was: the agent in focus it left holds the stage, the board standing in for it", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1", "a2"], "a1");
        // a1, the last bubble, is the board's reader: the open puts it in focus, holding the stage
        c.globalStore.set(c.BB.boardBubblesAtom, { "arcterm/b1": ["a2", "a1"] });
        c.S.openBoard(m, undefined, "arcterm", "b1");
        expect(c.globalStore.get(c.BB.boardStageAtom)).toEqual({ board: "arcterm/b1", holder: "a1" });
        calls.length = 0;
        c.S.removeFromBoard(m, "a1");
        expect(c.globalStore.get(c.BB.boardBubblesAtom)).toEqual({ "arcterm/b1": ["a2"] });
        expect(c.globalStore.get(c.BB.boardStageAtom)).toEqual({ board: "arcterm/b1", holder: "a1" });
        expect(c.globalStore.get(c.BB.stageShownAtom(m))).toBe("arcterm/b1");
        expect(c.globalStore.get(c.BB.standInForAtom(m))).toBe("a1");
        expect(calls).toEqual([]);
        expect(open(c)).toEqual(["arcterm/b1"]);
    });

    it("keeps the board in front when the focus is on a bubble that is not the stage's holder", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1", "a2"], "a2");
        c.globalStore.set(c.BB.boardBubblesAtom, { "arcterm/b1": ["a1", "a2"] });
        c.S.openBoard(m, undefined, "arcterm", "b1");
        // the person picks a1's bubble: the focus moves, the stage still names a2
        c.globalStore.set(m.focusIdAtom, "a1");
        c.S.removeFromBoard(m, "a1");
        expect(c.globalStore.get(c.BB.boardStageAtom)).toEqual({ board: "arcterm/b1", holder: "a1" });
        expect(c.globalStore.get(c.BB.stageShownAtom(m))).toBe("arcterm/b1");
    });

    it("clears a stage the agent held when its board was not in front", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1", "a2", "a3"], "a1");
        c.globalStore.set(c.BB.boardBubblesAtom, { "arcterm/b1": ["a2", "a1"] });
        c.S.openBoard(m, undefined, "arcterm", "b1");
        // the focus went to an agent off the board: the board is not shown
        c.globalStore.set(m.focusIdAtom, "a3");
        expect(c.globalStore.get(c.BB.stageShownAtom(m))).toBeNull();
        c.S.removeFromBoard(m, "a1");
        expect(c.globalStore.get(c.BB.boardStageAtom)).toBeNull();
    });

    it("cuts the board's tie to its last reader, so opening the board does not attach it again", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1", "a2"], "a2");
        c.globalStore.set(c.L.boardListAtom("arcterm"), [info("b1", { agenttabid: "a1" })]);
        c.globalStore.set(c.BB.boardBubblesAtom, { "arcterm/b1": ["a1"] });
        c.S.removeFromBoard(m, "a1");
        expect(untieBoardChat).toHaveBeenCalledWith({ project: "arcterm", boardId: "b1" }, "a1");
        expect(c.globalStore.get(c.BB.boardBubblesAtom)).toEqual({});
    });

    it("leaves the tie to the sync when another reader stays", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1", "a2"], "a2");
        c.globalStore.set(c.L.boardListAtom("arcterm"), [info("b1", { agenttabid: "a1" })]);
        c.globalStore.set(c.BB.boardBubblesAtom, { "arcterm/b1": ["a2", "a1"] });
        c.S.removeFromBoard(m, "a1");
        expect(untieBoardChat).not.toHaveBeenCalled();
        expect(moveBoardToChat).toHaveBeenCalledWith({ project: "arcterm", boardId: "b1" }, "a2");
    });

    it("leaves a tie to another chat alone", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1", "a2"], "a2");
        c.globalStore.set(c.L.boardListAtom("arcterm"), [info("b1", { agenttabid: "a2" })]);
        c.globalStore.set(c.BB.boardBubblesAtom, { "arcterm/b1": ["a1"] });
        c.S.removeFromBoard(m, "a1");
        expect(untieBoardChat).not.toHaveBeenCalled();
    });
});

describe("closeBoard", () => {
    it("takes the board off the open list and clears its stage, the bubbles staying its own", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1"]);
        c.S.openBoard(m, "a1", "arcterm", "b1");
        c.S.closeBoard(m, B1);
        expect(c.globalStore.get(c.S.boardOpenAtom("arcterm/b1"))).toBe(false);
        expect(open(c)).toEqual([]);
        expect(c.globalStore.get(c.BB.boardStageAtom)).toBeNull();
        expect(c.globalStore.get(c.BB.boardBubblesAtom)).toEqual({ "arcterm/b1": ["a1"] });
        // the agent in focus shows alone, though it is a bubble of the board: a closed board never shows
        expect(c.globalStore.get(m.focusIdAtom)).toBe("a1");
        expect(c.globalStore.get(c.BB.stageShownAtom(m))).toBeNull();
        expect(c.G.currentGrid(m).ids).toEqual(["a1"]);
    });

    it("shows its bubbles again when it opens", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1"]);
        c.S.openBoard(m, "a1", "arcterm", "b1");
        c.S.closeBoard(m, B1);
        c.S.openBoard(m, undefined, "arcterm", "b1");
        expect(c.globalStore.get(c.BB.stageShownAtom(m))).toBe("arcterm/b1");
        expect(c.globalStore.get(m.focusIdAtom)).toBe("a1");
    });

    it("forgets how it was left, so opening it again starts folded and fitted, on the drawing it was at", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1"]);
        c.S.openBoard(m, "a1", "arcterm", "b1");
        c.BB.keepBoardLeft("arcterm/b1", { window: "a1" });
        const view = { scrollX: 5, scrollY: 6, zoom: 0.5, following: false, newest: "d2", inView: "d1" };
        c.globalStore.set(c.L.boardViewportAtom("b1"), { ...view, moved: true });
        c.S.closeBoard(m, B1);
        expect(c.BB.boardLeft("arcterm/b1")).toBeUndefined();
        expect(c.globalStore.get(c.L.boardViewportAtom("b1"))).toEqual({ ...view, moved: false });
    });

    it("leaves the stage of another board alone", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1", "a2"]);
        c.S.openBoard(m, "a1", "arcterm", "b1");
        c.S.openBoard(m, "a2", "arcterm", "b2");
        c.S.closeBoard(m, B1);
        expect(c.globalStore.get(c.BB.boardStageAtom)).toEqual({ board: "arcterm/b2", holder: "a2" });
        expect(open(c)).toEqual(["arcterm/b2"]);
    });
});

describe("switchBoard", () => {
    it("opens the other board on the stage attaching no agent, its tie included, and closes the board left", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1", "a2"]);
        c.globalStore.set(c.L.boardListAtom("arcterm"), [
            info("b1", { agenttabid: "a1" }),
            info("b2", { agenttabid: "a2" }),
        ]);
        c.S.openBoard(m, "a1", "arcterm", "b1");
        c.S.switchBoard(m, B1, "b2");
        expect(open(c)).toEqual(["arcterm/b2"]);
        // the tie a2 is no bubble: the agent in focus holds the stage, where it is
        expect(c.globalStore.get(c.BB.boardStageAtom)).toEqual({ board: "arcterm/b2", holder: "a1" });
        expect(c.globalStore.get(m.focusIdAtom)).toBe("a1");
        expect(c.globalStore.get(c.BB.stageShownAtom(m))).toBe("arcterm/b2");
        // the board left keeps its bubble
        expect(c.globalStore.get(c.BB.boardBubblesAtom)).toEqual({ "arcterm/b1": ["a1"] });
    });

    it("with no tie for the other board, the stage holds the agent in focus", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1"]);
        c.S.openBoard(m, "a1", "arcterm", "b1");
        c.S.switchBoard(m, B1, "b2");
        expect(open(c)).toEqual(["arcterm/b2"]);
        expect(c.globalStore.get(c.BB.boardStageAtom)).toEqual({ board: "arcterm/b2", holder: "a1" });
        expect(c.globalStore.get(c.BB.stageShownAtom(m))).toBe("arcterm/b2");
    });

    it("closes the board left when the other is open already, and keeps the one", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1", "a2"]);
        c.S.openBoard(m, "a1", "arcterm", "b1");
        c.S.openBoard(m, "a2", "arcterm", "b2");
        c.S.switchBoard(m, B1, "b2");
        expect(open(c)).toEqual(["arcterm/b2"]);
    });

    it("does nothing for the board it shows", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1"]);
        c.S.openBoard(m, "a1", "arcterm", "b1");
        calls.length = 0;
        c.S.switchBoard(m, B1, "b1");
        expect(open(c)).toEqual(["arcterm/b1"]);
        expect(calls).toEqual([]);
    });
});

describe("dismissBoard", () => {
    it("closes an open board and clears its stage, hides it with its activets, and opening it again shows it", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1"]);
        c.S.openBoard(m, "a1", "arcterm", "b1");
        c.S.dismissBoard(m, B1, 42);
        expect(c.globalStore.get(c.S.boardOpenAtom("arcterm/b1"))).toBe(false);
        expect(c.globalStore.get(c.BB.boardStageAtom)).toBeNull();
        expect(c.globalStore.get(c.S.hiddenBoardsAtom)).toEqual({ "arcterm/b1": 42 });
        c.S.openBoard(m, "a1", "arcterm", "b1");
        expect(c.globalStore.get(c.S.hiddenBoardsAtom)).toEqual({});
    });

    it("reads the activets from the project's list when the caller has none (the board header's ×)", async () => {
        const c = await fresh();
        const m = modelOf(c, ["a1"]);
        c.globalStore.set(c.L.boardListAtom("arcterm"), [info("b1", { activets: 77 })]);
        c.S.openBoard(m, "a1", "arcterm", "b1");
        c.S.dismissBoard(m, B1);
        expect(c.globalStore.get(c.S.boardOpenAtom("arcterm/b1"))).toBe(false);
        expect(c.globalStore.get(c.S.hiddenBoardsAtom)).toEqual({ "arcterm/b1": 77 });
    });
});

describe("a stored entry that is not one", () => {
    it("is ignored rather than trusted", async () => {
        const c = await fresh();
        c.globalStore.set(c.E.boardEntriesAtom, [{ project: 3 }, null, B2] as never);
        expect(open(c)).toEqual(["arcterm/b2"]);
    });
});
