import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const launchAgent = vi.hoisted(() => vi.fn());
const pushToast = vi.hoisted(() => vi.fn());
const resolveCwd = vi.hoisted(() => vi.fn());
const moveBoardToChat = vi.hoisted(() => vi.fn());
// the project registry (name -> {path}) the launcher and the tree's folders read
const registry = vi.hoisted(() => ({ current: {} as Record<string, { path?: string }> }));

vi.mock("@/app/cockpit/cockpit-actions", () => ({ launchAgent: (...a: unknown[]) => launchAgent(...a) }));
vi.mock("@/app/cockpit/notificationstore", () => ({ pushToast: (...a: unknown[]) => pushToast(...a) }));
vi.mock("./agentcwdresolve", () => ({ resolveCwd: (...a: unknown[]) => resolveCwd(...a) }));
vi.mock("./projectsstore", async () => {
    const { atom } = await import("jotai");
    return { projectsAtom: atom(() => registry.current) };
});
vi.mock("../boards/boardactions", () => ({ moveBoardToChat: (...a: unknown[]) => moveBoardToChat(...a) }));
vi.mock("../agents/agentview", () => ({ setAgentView: () => {} }));
vi.mock("../agents/chatmodestore", () => ({ setChatMode: () => {} }));
vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: {} }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/store/wps", () => ({ waveEventSubscribeSingle: () => () => {} }));

import type { BubbleTab } from "../boards/boardbubbles";

// The node environment has no localStorage, so a Map-backed one stands in as window.localStorage (jotai reads it per call).
const stored = new Map<string, string>();

// Every test gets modules of its own: the bubbles store remembers what the reader sync already tried.
async function fresh() {
    vi.resetModules();
    const { globalStore } = await import("@/app/store/jotaiStore");
    const { atom } = await import("jotai");
    const S = await import("./chatbubblestore");
    const BB = await import("../boards/boardbubblesstore");
    const L = await import("../boards/boardstore");
    const N = await import("./naflagsstore");
    const Launch = await import("./launch");
    return { globalStore, atom, S, BB, L, N, Launch };
}

type Fresh = Awaited<ReturnType<typeof fresh>>;

const tab = (id: string, over: Partial<BubbleTab> = {}): BubbleTab => ({
    id,
    blockId: `blk-${id}`,
    agent: "claude",
    project: "arcterm",
    ...over,
});

// What newBubbleAgent reads of the model: the roster as drawn (a pending launch included), the live roster the reporter
// fills, and the "register a project" toggle.
function modelOf(c: Fresh, roster: BubbleTab[], live: BubbleTab[] = roster) {
    return {
        agentsAtom: c.atom(roster),
        baseRosterAtom: c.atom(live),
        newProjectOpenAtom: c.atom(false),
    };
}

const B1 = { project: "arcterm", boardId: "b1" };
const board = (c: Fresh) => c.globalStore.get(c.BB.boardBubblesAtom);
const stage = (c: Fresh) => c.globalStore.get(c.BB.boardStageAtom);

// let the launch's awaits run
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
    stored.clear();
    registry.current = { arcterm: { path: "/work/arcterm" } };
    launchAgent.mockReset();
    launchAgent.mockResolvedValue("new1");
    pushToast.mockReset();
    resolveCwd.mockReset();
    resolveCwd.mockResolvedValue(null);
    moveBoardToChat.mockReset();
    moveBoardToChat.mockResolvedValue(undefined);
    vi.useFakeTimers();
    vi.stubGlobal("window", {
        localStorage: {
            getItem: (k: string) => stored.get(k) ?? null,
            setItem: (k: string, v: string) => void stored.set(k, v),
            removeItem: (k: string) => void stored.delete(k),
        },
    });
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe("newBubbleAgent", () => {
    it("starts Claude in the board's project folder with the launcher's flags, and no task or branch", async () => {
        const c = await fresh();
        c.globalStore.set(c.N.naFlagsAtom, { claude: { "skip-permissions": true } });
        const m = modelOf(c, [tab("new1")], []);
        void c.S.newBubbleAgent(m as never, B1);
        await settle();
        expect(launchAgent).toHaveBeenCalledTimes(1);
        const [, opts] = launchAgent.mock.calls[0];
        expect(opts).toEqual({
            runtime: "claude",
            startupCommand: c.Launch.composeStartupCommand(c.Launch.runtimeStartupCommand("claude"), "claude", {
                "skip-permissions": true,
            }),
            task: "",
            projectPath: "/work/arcterm",
            projectName: "arcterm",
        });
        expect(opts.startupCommand).toContain("--dangerously-skip-permissions");
    });

    it("holds the board in front for the new tab and attaches it at once, while it still boots", async () => {
        const c = await fresh();
        // the pending row is on the app's roster; the reporter has not registered it yet
        const m = modelOf(c, [tab("new1")], []);
        await c.S.newBubbleAgent(m as never, B1);
        expect(stage(c)).toEqual({ board: "arcterm/b1", holder: "new1" });
        expect(board(c)).toEqual({ "arcterm/b1": ["new1"] });
    });

    it("waits for a tab that is not on the app's roster yet, and attaches it when it shows", async () => {
        const c = await fresh();
        const m = modelOf(c, [], []);
        const done = c.S.newBubbleAgent(m as never, B1);
        await settle();
        expect(board(c)).toEqual({});
        c.globalStore.set(m.agentsAtom, [tab("new1")]);
        await done;
        expect(board(c)).toEqual({ "arcterm/b1": ["new1"] });
    });

    it("attaches nothing for a tab that never shows on the app's roster", async () => {
        const c = await fresh();
        const m = modelOf(c, [], []);
        const done = c.S.newBubbleAgent(m as never, B1);
        await settle();
        await vi.advanceTimersByTimeAsync(11_000);
        await done;
        expect(board(c)).toEqual({});
    });

    it("asks the board to read the new agent only once it has reported in (wavesrv refuses one that has not)", async () => {
        const c = await fresh();
        c.globalStore.set(c.L.boardListAtom("arcterm"), [
            { id: "b1", name: "b1", project: "arcterm", path: "/b1", createdts: 1, activets: 1, agenttabid: "old" },
        ] as never);
        const m = modelOf(c, [tab("old"), tab("new1")], [tab("old")]);
        c.BB.setReportedAgents([tab("old")]);
        await c.S.newBubbleAgent(m as never, B1);
        // a bubble at once, but the board's chat stays on the old one
        expect(board(c)).toEqual({ "arcterm/b1": ["new1"] });
        expect(moveBoardToChat).not.toHaveBeenCalled();
        // it reports in: the surface reads the live roster and syncs the readers again
        c.BB.setReportedAgents([tab("old"), tab("new1")]);
        c.BB.syncBoardReaders(c.globalStore.get(m.agentsAtom));
        expect(moveBoardToChat).toHaveBeenCalledWith(B1, "new1");
    });

    it("takes the folder of the board's tied chat when the registry has none for the project", async () => {
        const c = await fresh();
        registry.current = {};
        c.globalStore.set(c.L.boardListAtom("arcterm"), [
            { id: "b1", name: "b1", project: "arcterm", path: "/b1", createdts: 1, activets: 1, agenttabid: "tie" },
        ] as never);
        resolveCwd.mockImplementation(async (_t: unknown, blockId: string) =>
            blockId === "blk-tie" ? "/elsewhere/arcterm" : null
        );
        const m = modelOf(c, [tab("tie"), tab("new1")]);
        await c.S.newBubbleAgent(m as never, B1);
        expect(launchAgent.mock.calls[0][1].projectPath).toBe("/elsewhere/arcterm");
    });

    it("then of a live bubble, the last added first", async () => {
        const c = await fresh();
        registry.current = {};
        c.globalStore.set(c.BB.boardBubblesAtom, { "arcterm/b1": ["a1", "a2"] });
        resolveCwd.mockImplementation(async (_t: unknown, blockId: string) => `/cwd/${blockId}`);
        const m = modelOf(c, [tab("a1"), tab("a2"), tab("new1")]);
        await c.S.newBubbleAgent(m as never, B1);
        expect(launchAgent.mock.calls[0][1].projectPath).toBe("/cwd/blk-a2");
    });

    it("shows a toast and starts nothing when no folder is known for the project", async () => {
        const c = await fresh();
        registry.current = {};
        const m = modelOf(c, [tab("a1")]);
        await c.S.newBubbleAgent(m as never, B1);
        expect(launchAgent).not.toHaveBeenCalled();
        expect(pushToast).toHaveBeenCalledTimes(1);
        expect(pushToast.mock.calls[0][0]).toMatchObject({ level: "error", title: expect.stringContaining("arcterm") });
        expect(stage(c)).toBeNull();
        expect(board(c)).toEqual({});
    });

    it("shows a toast for a launch that fails, and leaves the stage and the bubbles as they were", async () => {
        const c = await fresh();
        launchAgent.mockRejectedValue(new Error("no active workspace"));
        const m = modelOf(c, [tab("a1")]);
        await c.S.newBubbleAgent(m as never, B1);
        expect(pushToast).toHaveBeenCalledWith(
            expect.objectContaining({
                level: "error",
                title: "Couldn't start an agent on this board",
                message: "no active workspace",
            })
        );
        expect(stage(c)).toBeNull();
        expect(board(c)).toEqual({});
    });
});

describe("the open windows", () => {
    it("toggle one at a time, and Fold shuts the one that is open", async () => {
        const c = await fresh();
        c.S.toggleBubble("a");
        expect(c.globalStore.get(c.S.bubbleOpenAtom)).toEqual(new Set(["a"]));
        c.S.toggleBubble("b");
        expect(c.globalStore.get(c.S.bubbleOpenAtom)).toEqual(new Set(["b"]));
        c.S.foldBubble("a");
        expect(c.globalStore.get(c.S.bubbleOpenAtom)).toEqual(new Set(["b"]));
        c.S.foldBubble("b");
        expect(c.globalStore.get(c.S.bubbleOpenAtom)).toEqual(new Set());
    });

    it("tuck on canvas work, come back on a click, and stay open throughout", async () => {
        const c = await fresh();
        c.S.toggleBubble("a");
        c.S.tuckBubble();
        expect(c.globalStore.get(c.S.bubbleTuckedAtom)).toBe("a");
        expect(c.globalStore.get(c.S.bubbleOpenAtom)).toEqual(new Set(["a"]));
        c.S.toggleBubble("a");
        expect(c.globalStore.get(c.S.bubbleTuckedAtom)).toBeNull();
        expect(c.globalStore.get(c.S.bubbleOpenAtom)).toEqual(new Set(["a"]));
    });

    it("never tuck in split mode, and Fold leaves nothing tucked", async () => {
        const c = await fresh();
        c.S.toggleBubble("a");
        c.S.toggleBubbleSplit();
        c.S.tuckBubble();
        expect(c.globalStore.get(c.S.bubbleTuckedAtom)).toBeNull();
        c.S.toggleBubbleSplit();
        c.S.tuckBubble();
        c.S.foldBubble("a");
        expect(c.globalStore.get(c.S.bubbleTuckedAtom)).toBeNull();
        expect(c.globalStore.get(c.S.bubbleOpenAtom)).toEqual(new Set());
    });

    it("come back when the focus moves onto the tucked agent", async () => {
        const c = await fresh();
        c.S.toggleBubble("a");
        c.S.tuckBubble();
        c.S.untuckBubble("b");
        expect(c.globalStore.get(c.S.bubbleTuckedAtom)).toBe("a");
        c.S.untuckBubble("a");
        expect(c.globalStore.get(c.S.bubbleTuckedAtom)).toBeNull();
    });
});
