import { atom } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { globalStore } from "@/app/store/jotaiStore";

// launchAgent configures the new tab's default block via SetMeta, but the frontend's cached
// (unsubscribed) block object stays stale at the pre-conversion shell meta — so the session
// sidebar never sees cmd:cwd and the agent never enters the roster (empty cockpit panel). The fix
// reloads the block object after SetMeta. These tests lock in that reload.

const createTab = vi.fn();
const setMeta = vi.fn().mockResolvedValue(undefined);
const reloadWaveObject = vi.fn().mockResolvedValue(undefined);
const fileInfo = vi.fn();
const agentSyncApply = vi.fn().mockResolvedValue({ actions: [] });
const wake = vi.fn().mockResolvedValue(undefined);
const controllerInput = vi.fn().mockResolvedValue(undefined);

const controllerStatus = vi.fn().mockResolvedValue(null);
const toast = vi.fn();
const sessions = vi.fn();
vi.mock("@/app/cockpit/notificationstore", () => ({ pushToast: (...a: any[]) => toast(...a) }));
// the store's tabs and blocks by oref, as WOS has them cached
let stored: Record<string, any> = {};

vi.mock("@/app/store/services", () => ({
    WorkspaceService: { CreateTab: (...a: any[]) => createTab(...a) },
    BlockService: { GetControllerStatus: (...a: any[]) => controllerStatus(...a) },
}));
vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        SetMetaCommand: (...a: any[]) => setMeta(...a),
        FileInfoCommand: (...a: any[]) => fileInfo(...a),
        AgentSyncApplyCommand: (...a: any[]) => agentSyncApply(...a),
        AgentsWakeCommand: (...a: any[]) => wake(...a),
        ControllerInputCommand: (...a: any[]) => controllerInput(...a),
        GetSessionsActivityCommand: (...a: any[]) => sessions(...a),
    },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/view/agents/agents", () => ({ AgentsViewModel: class {} }));
vi.mock("@/app/store/global-atoms", async () => {
    const { atom } = await import("jotai");
    return { atoms: { workspace: atom({ oid: "ws1", tabids: [] as string[] }) } };
});
vi.mock("@/app/store/wos", () => ({
    makeORef: (otype: string, oid: string) => `${otype}:${oid}`,
    getWaveObjectAtom: () => atom({ blockids: ["blk-1"] }),
    reloadWaveObject: (...a: any[]) => reloadWaveObject(...a),
    getObjectValue: (oref: string) => stored[oref],
}));

import { atoms } from "@/app/store/global-atoms";
import { hideClosing, noteTabClosed } from "@/app/view/agents/closingstore";
import { sessionsArchiveAtom } from "@/app/view/agents/sessionsarchivestore";
import { launchAgent, reopenSession } from "./cockpit-actions";

function fakeModel(agents: any[] = []) {
    return {
        agentsAtom: atom(agents),
        pendingLaunchesAtom: atom([]),
        focusIdAtom: atom<string | undefined>(undefined),
        surfaceAtom: atom("cockpit"),
        // launchAgent hands the new agent's terminal the keyboard through it, as AgentsViewModel's own does
        typingFollowsAtom: atom<string | null>(null),
    } as any;
}

afterEach(() => {
    createTab.mockReset().mockResolvedValue("tab-1");
    setMeta.mockClear();
    reloadWaveObject.mockClear();
    fileInfo.mockReset().mockResolvedValue({});
    wake.mockClear();
    controllerInput.mockClear();
    controllerStatus.mockReset().mockResolvedValue(null);
    toast.mockClear();
    stored = {};
    globalStore.set(atoms.workspace as any, { oid: "ws1", tabids: [] });
});

describe("reopenSession", () => {
    const PATH = "C:\\p\\a.jsonl";
    const ended = (over = {}) =>
        ({
            id: "a",
            runtime: "claude",
            projectpath: "C:/p",
            projectname: "p",
            task: "fix it",
            model: "opus",
            lastactivets: 100,
            resumecommand: "claude --resume a",
            transcriptpath: PATH,
            ...over,
        }) as any;

    it("opens the session the archive already holds without waiting for a scan", async () => {
        globalStore.set(sessionsArchiveAtom, [ended()]);
        sessions.mockReset().mockReturnValue(new Promise(() => {}));
        await reopenSession(fakeModel(), PATH, "agent", 900);
        expect(sessions).not.toHaveBeenCalled();
        expect(createTab).toHaveBeenCalledTimes(1);
        // asleep since its tab closed, not since the archive last read it
        expect(JSON.stringify(setMeta.mock.calls)).toContain("900");
    });

    it("scans for one the archive does not know yet", async () => {
        globalStore.set(sessionsArchiveAtom, []);
        sessions.mockReset().mockResolvedValue({ sessions: [ended()], nextcursor: "" });
        await reopenSession(fakeModel(), PATH);
        expect(sessions).toHaveBeenCalledTimes(1);
        expect(createTab).toHaveBeenCalledTimes(1);
    });

    it("says so when the scan does not find it either", async () => {
        globalStore.set(sessionsArchiveAtom, []);
        sessions.mockReset().mockResolvedValue({ sessions: [], nextcursor: "" });
        await reopenSession(fakeModel(), PATH, "agent");
        expect(createTab).not.toHaveBeenCalled();
        expect(toast.mock.calls[0][0].title).toBe("Couldn't reopen agent");
    });
});

describe("launchAgent", () => {
    it("reloads the configured block's WOS object so the sidebar sees the agent meta (not stale shell)", async () => {
        createTab.mockResolvedValue("tab-1");
        await launchAgent(fakeModel(), {
            runtime: "claude",
            startupCommand: "claude",
            task: "",
            projectPath: "C:/proj",
            projectName: "proj",
        });
        // the block was configured with the agent meta...
        const blockSetMeta = setMeta.mock.calls.find((c) => c[1]?.oref === "block:blk-1");
        expect(blockSetMeta, "SetMeta called on the tab's default block").toBeTruthy();
        expect(blockSetMeta[1].meta.controller).toBe("cmd");
        // ...and its stale FE cache must be refreshed so the roster recognizes it
        expect(reloadWaveObject).toHaveBeenCalledWith("block:blk-1");
    });

    it("writes session:brainstorm on the new tab when it carries a brainstorm on, and only then", async () => {
        const file = "C:/proj/.superpowers/brainstorm/lag/brainstorm.json";
        await launchAgent(fakeModel(), {
            runtime: "claude",
            startupCommand: "claude",
            task: `Resume the brainstorm in ${file} with arc:brainstorm.`,
            projectPath: "C:/proj",
            projectName: "proj",
            brainstormFile: file,
        });
        const tabMeta = setMeta.mock.calls.find((c) => c[1]?.oref === "tab:tab-1");
        expect(tabMeta, "SetMeta called on the new tab").toBeTruthy();
        expect(tabMeta[1].meta).toMatchObject({
            "session:agent": "claude",
            "session:project": "proj",
            "session:brainstorm": file,
        });

        setMeta.mockClear();
        await launchAgent(fakeModel(), {
            runtime: "claude",
            startupCommand: "claude",
            task: "",
            projectPath: "C:/proj",
            projectName: "proj",
        });
        const plain = setMeta.mock.calls.find((c) => c[1]?.oref === "tab:tab-1");
        expect(plain[1].meta).not.toHaveProperty("session:brainstorm");
    });

    it("opens the agent on the Agent surface with its terminal taking the keyboard", async () => {
        const model = fakeModel();
        await launchAgent(model, {
            runtime: "claude",
            startupCommand: "claude",
            task: "",
            projectPath: "C:/proj",
            projectName: "proj",
        });
        expect(globalStore.get(model.focusIdAtom)).toBe("tab-1");
        expect(globalStore.get(model.surfaceAtom)).toBe("agent");
        expect(globalStore.get(model.typingFollowsAtom)).toBe("tab-1");
    });

    it("adds a pending launch that carries its runtime, so the booting row names it", async () => {
        const model = fakeModel();
        const earlier = { tabId: "tab-0", blockId: "blk-0", name: "Earlier", project: "proj", ts: 1 };
        globalStore.set(model.pendingLaunchesAtom, [earlier]);
        const now = vi.spyOn(Date, "now").mockReturnValue(1234);
        try {
            await launchAgent(model, {
                runtime: "claude",
                startupCommand: "claude",
                task: "",
                projectPath: "C:/proj",
                projectName: "proj",
                label: "Fix login",
            });
        } finally {
            // only this spy: restoreAllMocks would also reset the file's other mocks' implementations
            now.mockRestore();
        }
        expect(globalStore.get(model.pendingLaunchesAtom)).toStrictEqual([
            earlier,
            { tabId: "tab-1", blockId: "blk-1", name: "Fix login", project: "proj", ts: 1234, runtime: "claude" },
        ]);
    });

    it("opens a plain terminal on the Agent surface with the keyboard, as an agent", async () => {
        const model = fakeModel();
        await launchAgent(model, {
            runtime: "terminal",
            startupCommand: "",
            task: "",
            projectPath: "C:/proj",
            projectName: "proj",
        });
        expect(globalStore.get(model.focusIdAtom)).toBe("tab-1");
        expect(globalStore.get(model.surfaceAtom)).toBe("agent");
        expect(globalStore.get(model.typingFollowsAtom)).toBe("tab-1");
    });

    it("leaves a terminal asked not to focus (a tool opened into the panel) in the background", async () => {
        const model = fakeModel();
        await launchAgent(model, {
            runtime: "terminal",
            startupCommand: "lazygit",
            task: "",
            projectPath: "C:/proj",
            projectName: "proj",
            toolId: "lazygit",
            focus: false,
        });
        expect(globalStore.get(model.focusIdAtom)).toBeUndefined();
        expect(globalStore.get(model.surfaceAtom)).toBe("cockpit");
        expect(globalStore.get(model.typingFollowsAtom)).toBeNull();
    });

    it("records the tool on a terminal's block, with its command line to type at the first prompt", async () => {
        await launchAgent(fakeModel(), {
            runtime: "terminal",
            startupCommand: "lazygit",
            task: "",
            projectPath: "C:/proj",
            projectName: "proj",
            toolId: "lazygit",
        });
        const blockSetMeta = setMeta.mock.calls.find((c) => c[1]?.oref === "block:blk-1");
        expect(blockSetMeta[1].meta).toMatchObject({
            controller: "shell",
            "cmd:cwd": "C:/proj",
            "cmd:firstcommand": "lazygit",
            "tool:id": "lazygit",
        });
    });

    it("warns with a toast when the launch-time sync fails, and launches anyway", async () => {
        agentSyncApply.mockRejectedValueOnce(new Error("boom"));
        const opts = { runtime: "claude", startupCommand: "claude", task: "", projectPath: "C:/proj", projectName: "proj" };
        await expect(launchAgent(fakeModel(), opts as any)).resolves.toBe("tab-1");
        await vi.waitFor(() =>
            expect(toast).toHaveBeenCalledWith(
                expect.objectContaining({
                    level: "warn",
                    message: "Harness sync failed: boom. Setup → Instructions has Sync now.",
                })
            )
        );
    });

    it("preflights a missing Pi resumePath and refuses to create a tab", async () => {
        const missing = "C:\\Users\\Jane Doe\\.pi\\agent\\sessions\\gone.jsonl";
        fileInfo.mockRejectedValue(new Error("no such file"));
        const err = (await launchAgent(fakeModel(), {
            runtime: "pi",
            startupCommand: "pi",
            task: "",
            projectPath: "C:/proj",
            projectName: "proj",
            resumePath: missing,
        }).catch((e: unknown) => e)) as Error;
        expect(fileInfo).toHaveBeenCalledWith({}, { info: { path: missing } });
        expect(createTab).not.toHaveBeenCalled();
        expect(err.message).toContain("Pi session no longer exists");
        expect(err.message).toContain(missing);
    });

    it("forwards startupArgs into the block meta (pi resume is one argv element per arg)", async () => {
        await launchAgent(fakeModel(), {
            runtime: "pi",
            startupCommand: "pi",
            startupArgs: ["--session", "C:\\Users\\Jane Doe\\.pi\\agent\\sessions\\s.jsonl"],
            task: "",
            projectPath: "C:/proj",
            projectName: "proj",
        });
        const blockSetMeta = setMeta.mock.calls.find((c) => c[1]?.oref === "block:blk-1");
        expect(blockSetMeta[1].meta["cmd:args"]).toEqual([
            "--session",
            "C:\\Users\\Jane Doe\\.pi\\agent\\sessions\\s.jsonl",
        ]);
    });

    describe("a resume of a session a tab already holds", () => {
        const held = "/Users/me/.claude/projects/-p/s1.jsonl";
        const holder = (over: Record<string, unknown> = {}) => ({
            id: "tab-held",
            name: "Lumen",
            state: "idle",
            blockId: "blk-held",
            transcriptPath: held,
            ...over,
        });
        const resume = (model: any, task = "") =>
            launchAgent(model, {
                runtime: "claude",
                startupCommand: "claude --resume s1",
                task,
                projectPath: "/p",
                projectName: "p",
                resumeOf: held.toUpperCase(),
            });

        it("goes to that tab and opens no second one", async () => {
            const model = fakeModel([holder()]);
            expect(await resume(model)).toBe("tab-held");
            expect(createTab).not.toHaveBeenCalled();
            expect(globalStore.get(model.focusIdAtom)).toBe("tab-held");
            expect(globalStore.get(model.surfaceAtom)).toBe("agent");
            expect(wake).not.toHaveBeenCalled();
            expect(controllerInput).not.toHaveBeenCalled();
            expect(toast.mock.calls[0][0].title).toBe("Lumen is already open");
        });

        it("wakes a sleeping holder with the message given", async () => {
            const model = fakeModel([holder({ sleeping: { since: 1, freedBytes: 0 } })]);
            await resume(model, " next step ");
            expect(createTab).not.toHaveBeenCalled();
            expect(wake.mock.calls[0][1]).toEqual({ tab: "tab-held", message: "next step", fresh: undefined });
            // nothing to type into while it sleeps
            expect(globalStore.get(model.typingFollowsAtom)).toBeNull();
        });

        it("types the message given into an awake holder", async () => {
            const model = fakeModel([holder()]);
            await resume(model, "next step");
            // the text, then Enter as a write of its own: "text\r" in one write leaves the "\r" a line break in the box
            expect(controllerInput.mock.calls.map((c) => c[1])).toEqual([
                { blockid: "blk-held", inputdata64: btoa("next step") },
                { blockid: "blk-held", inputdata64: btoa("\r") },
            ]);
            expect(globalStore.get(model.typingFollowsAtom)).toBe("tab-held");
        });

        // an agent the server brought back after a restart runs its session before it reports in, so the roster does
        // not list it yet: the store's meta names the session it resumes
        const storeHolds = (meta: Record<string, unknown>) => {
            globalStore.set(atoms.workspace as any, { oid: "ws1", tabids: ["tab-held"] });
            stored = {
                "tab:tab-held": { oid: "tab-held", name: "arcterm", blockids: ["blk-held"] },
                "block:blk-held": { oid: "blk-held", meta: { controller: "cmd", cmd: "claude", ...meta } },
            };
        };

        it("goes to a tab the store says runs the session, before the roster lists it", async () => {
            storeHolds({ "cmd:args": ["--resume", "s1"] });
            controllerStatus.mockResolvedValue({ shellprocstatus: "running" });
            const model = fakeModel();
            expect(await resume(model)).toBe("tab-held");
            expect(createTab).not.toHaveBeenCalled();
            expect(controllerStatus).toHaveBeenCalledWith("blk-held");
            expect(globalStore.get(model.focusIdAtom)).toBe("tab-held");
            // its terminal is still empty while the resume loads, so the toast says it is starting, not just "open"
            expect(toast.mock.calls[0][0].title).toBe("arcterm is still starting");
        });

        it("waits for the holder's close to finish, then opens a tab of its own", async () => {
            storeHolds({ "cmd:args": ["--resume", "s1"] });
            controllerStatus.mockResolvedValue({ shellprocstatus: "running" });
            hideClosing(["tab-held"]);
            const model = fakeModel();
            const resumed = resume(model);
            await new Promise((r) => setTimeout(r, 0));
            expect(createTab).not.toHaveBeenCalled();
            delete stored["tab:tab-held"];
            noteTabClosed("tab-held");
            await resumed;
            expect(createTab).toHaveBeenCalledTimes(1);
            expect(toast).not.toHaveBeenCalled();
        });

        it("goes to a tab the store says holds the session asleep", async () => {
            storeHolds({ "cmd:args": ["--resume", "s1"], "agent:sleeping": 5 });
            const model = fakeModel();
            expect(await resume(model)).toBe("tab-held");
            expect(createTab).not.toHaveBeenCalled();
            expect(toast.mock.calls[0][0].title).toBe("arcterm is already open");
        });

        it("opens a new tab when the tab that resumed the session has no process left", async () => {
            storeHolds({ "cmd:args": ["--resume", "s1"] });
            controllerStatus.mockResolvedValue({ shellprocstatus: "done" });
            expect(await resume(fakeModel())).toBe("tab-1");
            expect(createTab).toHaveBeenCalled();
        });

        it("still opens a new tab for a session no tab holds", async () => {
            const model = fakeModel([holder({ transcriptPath: "/Users/me/.claude/projects/-p/other.jsonl" })]);
            expect(await resume(model)).toBe("tab-1");
            expect(createTab).toHaveBeenCalled();
        });
    });
});
