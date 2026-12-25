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
import { draftWindowId } from "./chatbubbledraft";

// The node environment has no localStorage, so a Map-backed one stands in as window.localStorage (jotai reads it per call).
const stored = new Map<string, string>();

// Every test gets modules of its own: the bubbles store remembers what the reader sync already tried.
async function fresh() {
    vi.resetModules();
    const { globalStore } = await import("@/app/store/jotaiStore");
    const { atom } = await import("jotai");
    const S = await import("./chatbubblestore");
    const BB = await import("../boards/boardbubblesstore");
    const E = await import("../boards/boardentries");
    const L = await import("../boards/boardstore");
    const N = await import("./naflagsstore");
    const Launch = await import("./launch");
    return { globalStore, atom, S, BB, E, L, N, Launch };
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
// a draft's first message with Model/Effort left at Default
const FIRST = { task: "", model: "default", effort: "default" } as const;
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
    it("starts Claude in the board's project folder with the launcher's flags, and no branch", async () => {
        const c = await fresh();
        c.globalStore.set(c.N.naFlagsAtom, { claude: { "skip-permissions": true } });
        const m = modelOf(c, [tab("new1")], []);
        void c.S.newBubbleAgent(m as never, B1, FIRST);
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

    it("sends the first message as the task and adds the Model/Effort pick to this launch's command", async () => {
        const c = await fresh();
        c.globalStore.set(c.N.naFlagsAtom, { claude: { "skip-permissions": true } });
        const m = modelOf(c, [tab("new1")], []);
        const id = await c.S.newBubbleAgent(m as never, B1, {
            task: "fix the tests",
            model: "claude-opus-5-5",
            effort: "high",
        });
        expect(id).toBe("new1");
        const [, opts] = launchAgent.mock.calls[0];
        expect(opts.task).toBe("fix the tests");
        expect(opts.startupCommand).toContain("--dangerously-skip-permissions");
        expect(opts.startupCommand).toContain("--model claude-opus-5-5");
        expect(opts.startupCommand).toContain("--effort high");
        // the pick is this launch's only: New agent's remembered flags are as they were
        expect(c.globalStore.get(c.N.naFlagsAtom)).toEqual({ claude: { "skip-permissions": true } });
    });

    it("adds no flag for a pick of the model settings.json names, or the effort that model already has", async () => {
        const c = await fresh();
        const L = await import("./launcherstore");
        c.globalStore.set(L.claudeSettingsAtom, {
            model: "claude-opus-5-5",
            effortLevel: "",
            modelEfforts: { "claude-opus-5-5": "high" },
        });
        const m = modelOf(c, [tab("new1")], []);
        await c.S.newBubbleAgent(m as never, B1, { task: "go", model: "claude-opus-5-5", effort: "high" });
        const base = c.Launch.runtimeStartupCommand("claude");
        expect(launchAgent.mock.calls[0][1].startupCommand).toBe(
            c.Launch.composeStartupCommand(base, "claude", {}).trim()
        );
        expect(launchAgent.mock.calls[0][1].startupCommand).not.toContain("--model");
        expect(launchAgent.mock.calls[0][1].startupCommand).not.toContain("--effort");
        // another model is a flag, and so is a level the model does not already have
        launchAgent.mockClear();
        await c.S.newBubbleAgent(m as never, B1, { task: "go", model: "claude-sonnet-5-5", effort: "default" });
        expect(launchAgent.mock.calls[0][1].startupCommand).toContain("--model claude-sonnet-5-5");
        expect(launchAgent.mock.calls[0][1].startupCommand).not.toContain("--effort");
        launchAgent.mockClear();
        await c.S.newBubbleAgent(m as never, B1, { task: "go", model: "default", effort: "low" });
        expect(launchAgent.mock.calls[0][1].startupCommand).not.toContain("--model");
        expect(launchAgent.mock.calls[0][1].startupCommand).toContain("--effort low");
    });

    it("holds the board in front for the new tab and attaches it at once, while it still boots", async () => {
        const c = await fresh();
        // the pending row is on the app's roster; the reporter has not registered it yet
        const m = modelOf(c, [tab("new1")], []);
        await c.S.newBubbleAgent(m as never, B1, FIRST);
        expect(stage(c)).toEqual({ board: "arcterm/b1", holder: "new1" });
        expect(board(c)).toEqual({ "arcterm/b1": ["new1"] });
    });

    it("waits for a tab that is not on the app's roster yet, and attaches it when it shows", async () => {
        const c = await fresh();
        const m = modelOf(c, [], []);
        const done = c.S.newBubbleAgent(m as never, B1, FIRST);
        await settle();
        expect(board(c)).toEqual({});
        c.globalStore.set(m.agentsAtom, [tab("new1")]);
        await done;
        expect(board(c)).toEqual({ "arcterm/b1": ["new1"] });
    });

    it("attaches nothing for a tab that never shows on the app's roster", async () => {
        const c = await fresh();
        const m = modelOf(c, [], []);
        const done = c.S.newBubbleAgent(m as never, B1, FIRST);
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
        await c.S.newBubbleAgent(m as never, B1, FIRST);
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
        await c.S.newBubbleAgent(m as never, B1, FIRST);
        expect(launchAgent.mock.calls[0][1].projectPath).toBe("/elsewhere/arcterm");
    });

    it("then of a live bubble, the last added first", async () => {
        const c = await fresh();
        registry.current = {};
        c.globalStore.set(c.BB.boardBubblesAtom, { "arcterm/b1": ["a1", "a2"] });
        resolveCwd.mockImplementation(async (_t: unknown, blockId: string) => `/cwd/${blockId}`);
        const m = modelOf(c, [tab("a1"), tab("a2"), tab("new1")]);
        await c.S.newBubbleAgent(m as never, B1, FIRST);
        expect(launchAgent.mock.calls[0][1].projectPath).toBe("/cwd/blk-a2");
    });

    it("shows a toast and starts nothing when no folder is known for the project", async () => {
        const c = await fresh();
        registry.current = {};
        const m = modelOf(c, [tab("a1")]);
        expect(await c.S.newBubbleAgent(m as never, B1, FIRST)).toBeNull();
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
        expect(await c.S.newBubbleAgent(m as never, B1, FIRST)).toBeNull();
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

describe("a board's draft", () => {
    const DRAFT = "draft:arcterm/b1";
    const drafts = (c: Fresh) => c.globalStore.get(c.S.boardDraftsAtom);
    const open = (c: Fresh) => c.globalStore.get(c.S.bubbleOpenAtom);
    const type = (c: Fresh, text: string) =>
        c.globalStore.set(
            c.S.boardDraftsAtom,
            new Map([["arcterm/b1", { text, model: "default", effort: "default" }]])
        );

    it("opens without starting anything, and folds an agent's open window (one window at a time)", async () => {
        const c = await fresh();
        c.S.toggleBubble("a1");
        c.S.toggleBubble(DRAFT);
        expect(open(c)).toEqual(new Set([DRAFT]));
        expect(launchAgent).not.toHaveBeenCalled();
        // and an agent's window opening folds the draft's
        c.S.toggleBubble("a1");
        expect(open(c)).toEqual(new Set(["a1"]));
    });

    it("keeps its text when folded, and leaves no draft once its text was cleared", async () => {
        const c = await fresh();
        c.S.toggleBubble(DRAFT);
        type(c, "half a thought");
        c.S.foldBubble(DRAFT);
        expect(drafts(c).get("arcterm/b1")?.text).toBe("half a thought");
        c.S.toggleBubble(DRAFT);
        type(c, "   ");
        c.S.foldBubble(DRAFT);
        expect(drafts(c).has("arcterm/b1")).toBe(false);
    });

    it("sends: the agent starts with the message and the pick, the draft goes, its window hands its place over", async () => {
        const c = await fresh();
        const m = modelOf(c, [tab("new1")], []);
        c.S.toggleBubble(DRAFT);
        c.globalStore.set(
            c.S.boardDraftsAtom,
            new Map([["arcterm/b1", { text: " hello ", model: "claude-sonnet-5-5", effort: "low" }]])
        );
        const sent = c.S.sendDraft(m as never, B1);
        // pending while it starts
        expect(c.globalStore.get(c.S.draftSentAtom)).toEqual({ board: "arcterm/b1", text: "hello", images: 0 });
        await sent;
        const [, opts] = launchAgent.mock.calls[0];
        expect(opts.task).toBe("hello");
        expect(opts.startupCommand).toContain("--model claude-sonnet-5-5");
        expect(opts.startupCommand).toContain("--effort low");
        expect(drafts(c).has("arcterm/b1")).toBe(false);
        expect(c.globalStore.get(c.S.draftSentAtom)).toBeNull();
        // the agent's window stands where the draft's stood, with no entrance
        expect(open(c)).toEqual(new Set(["new1"]));
        expect(c.globalStore.get(c.S.bubbleHandoffAtom)).toBe("new1");
        // folding it forgets the handoff, so the next opening has its entrance
        c.S.foldBubble("new1");
        expect(c.globalStore.get(c.S.bubbleHandoffAtom)).toBeNull();
    });

    it("keeps the draft and its window when the launch fails", async () => {
        const c = await fresh();
        launchAgent.mockRejectedValue(new Error("no active workspace"));
        const m = modelOf(c, [tab("a1")]);
        c.S.toggleBubble(DRAFT);
        type(c, "hello");
        await c.S.sendDraft(m as never, B1);
        expect(pushToast).toHaveBeenCalledTimes(1);
        expect(drafts(c).get("arcterm/b1")?.text).toBe("hello");
        expect(open(c)).toEqual(new Set([DRAFT]));
        expect(c.globalStore.get(c.S.draftSentAtom)).toBeNull();
    });

    it("keeps the draft on a board with no folder for its project", async () => {
        const c = await fresh();
        registry.current = {};
        const m = modelOf(c, []);
        c.S.toggleBubble(DRAFT);
        type(c, "hello");
        await c.S.sendDraft(m as never, B1);
        expect(launchAgent).not.toHaveBeenCalled();
        expect(pushToast.mock.calls[0][0]).toMatchObject({ title: expect.stringContaining("No folder") });
        expect(drafts(c).get("arcterm/b1")?.text).toBe("hello");
    });

    it("sends nothing with nothing typed", async () => {
        const c = await fresh();
        const m = modelOf(c, [tab("new1")]);
        c.S.toggleBubble(DRAFT);
        type(c, "  ");
        await c.S.sendDraft(m as never, B1);
        expect(launchAgent).not.toHaveBeenCalled();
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

    it("remember the person's fold until they open the window again; a fold they did not press is no such fold", async () => {
        const c = await fresh();
        const folded = () => c.globalStore.get(c.S.bubbleFoldedAtom);
        c.S.toggleBubble("a");
        c.S.foldBubble("a");
        expect(folded()).toEqual(new Set());
        c.S.toggleBubble("a");
        c.S.toggleBubble("a");
        expect(folded()).toEqual(new Set(["a"]));
        c.S.toggleBubble("a");
        expect(folded()).toEqual(new Set());
    });
});

describe("reopenBubble", () => {
    it("opens the window with no entrance, as it stood there before, until it folds", async () => {
        const c = await fresh();
        c.S.reopenBubble("a1");
        expect([...c.globalStore.get(c.S.bubbleOpenAtom)]).toEqual(["a1"]);
        expect(c.globalStore.get(c.S.bubbleHandoffAtom)).toBe("a1");
        c.S.foldBubble("a1");
        expect(c.globalStore.get(c.S.bubbleHandoffAtom)).toBeNull();
    });

    it("does the same for a board's draft", async () => {
        const c = await fresh();
        const id = draftWindowId("arcterm/b1");
        c.S.reopenBubble(id);
        expect([...c.globalStore.get(c.S.bubbleOpenAtom)]).toEqual([id]);
        expect(c.globalStore.get(c.S.bubbleHandoffAtom)).toBe(id);
        c.S.foldBubble(id);
        expect(c.globalStore.get(c.S.bubbleHandoffAtom)).toBeNull();
    });
});

describe("showBoardBesideChat", () => {
    it("takes the chat off showing alone, so its board comes up, and puts the window in a column", async () => {
        const c = await fresh();
        c.globalStore.set(c.BB.bubbleAloneAtom, "a");
        c.globalStore.set(c.S.bubbleSplitAtom, false);
        c.S.showBoardBesideChat("a");
        expect(c.globalStore.get(c.BB.bubbleAloneAtom)).toBeNull();
        expect(c.globalStore.get(c.S.bubbleSplitAtom)).toBe(true);
    });

    it("has the board come back with this chat's window open, whatever window it was left with", async () => {
        const c = await fresh();
        c.globalStore.set(c.E.boardEntriesAtom, [B1]);
        c.globalStore.set(c.BB.boardBubblesAtom, { "arcterm/b1": ["b", "a"] });
        c.BB.keepBoardLeft("arcterm/b1", { window: "b" });
        c.S.showBoardBesideChat("a");
        expect(c.BB.boardLeft("arcterm/b1")?.window).toBe("a");
    });

    it("leaves another chat's alone bubble where it is", async () => {
        const c = await fresh();
        c.globalStore.set(c.BB.bubbleAloneAtom, "b");
        c.S.showBoardBesideChat("a");
        expect(c.globalStore.get(c.BB.bubbleAloneAtom)).toBe("b");
        expect(c.globalStore.get(c.S.bubbleSplitAtom)).toBe(true);
    });
});
