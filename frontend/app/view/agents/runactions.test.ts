import { globalStore } from "@/app/store/jotaiStore";
import { beforeEach, describe, expect, it, vi } from "vitest";

const stopRunWorkerCommand = vi.fn();
const cancelRunCommand = vi.fn();
const pauseRunCommand = vi.fn();
const resumeRunCommand = vi.fn();
const createRunCommand = vi.fn();
const getJarvisProfileCommand = vi.fn();
const listHarnessesCommand = vi.fn();
const pushModal = vi.fn();

vi.mock("@/app/store/global-atoms", async () => {
    const actual = await vi.importActual<typeof import("@/app/store/global-atoms")>("@/app/store/global-atoms");
    const { atom } = await import("jotai");
    return { ...actual, atoms: { workspaceId: atom("workspace-1") as any, settingsAtom: atom({}) as any } };
});
vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        StopRunWorkerCommand: (...args: any[]) => stopRunWorkerCommand(...args),
        CancelRunCommand: (...args: any[]) => cancelRunCommand(...args),
        PauseRunCommand: (...args: any[]) => pauseRunCommand(...args),
        ResumeRunCommand: (...args: any[]) => resumeRunCommand(...args),
        CreateRunCommand: (...args: any[]) => createRunCommand(...args),
        GetJarvisProfileCommand: (...args: any[]) => getJarvisProfileCommand(...args),
        ListHarnessesCommand: (...args: any[]) => listHarnessesCommand(...args),
    },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/store/modalmodel", () => ({
    modalsModel: { pushModal: (...args: any[]) => pushModal(...args) },
}));

import {
    buildCreateRunData,
    cancelRun,
    cancellingRunIdsAtom,
    createRunPayload,
    confirmCancelRun,
    pauseRun,
    pausingRunIdsAtom,
    resumePausedRun,
    resumingRunIdsAtom,
    stopRunWorker,
    stoppingWorkerIdsAtom,
    cacheJarvisProfile,
    resolvedProfileAtom,
    channelOverrideAtom,
    createRun,
    resolveChannelLaunchRoute,
} from "./runactions";
import { harnessesAtom, harnessPreferenceAtom } from "./harnessstore";

function deferred() {
    let resolve!: () => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<void>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

beforeEach(() => {
    stopRunWorkerCommand.mockReset();
    cancelRunCommand.mockReset();
    pauseRunCommand.mockReset();
    resumeRunCommand.mockReset();
    createRunCommand.mockReset();
    pushModal.mockReset();
    globalStore.set(stoppingWorkerIdsAtom, new Set());
    globalStore.set(cancellingRunIdsAtom, new Set());
    globalStore.set(pausingRunIdsAtom, new Set());
    globalStore.set(resumingRunIdsAtom, new Set());
    globalStore.set(resolvedProfileAtom, {});
    globalStore.set(channelOverrideAtom, {});
});

describe("profile cache", () => {
    it("stores resolved profile and channel override together", () => {
        const response = {
            global: {} as JarvisProfile,
            override: { route: { runtime: "pi" } },
            resolved: { defaultmode: "pipeline" } as JarvisProfile,
        } as CommandGetJarvisProfileRtnData;
        cacheJarvisProfile("channel-1", response);
        expect(globalStore.get(resolvedProfileAtom)["channel-1"]).toBe(response.resolved);
        expect(globalStore.get(channelOverrideAtom)["channel-1"]).toBe(response.override);
    });
});

describe("createRunPayload spec path", () => {
    const lead: RoutePin = { runtime: "claude", model: "opus" };

    it.each(["quick", "orchestrator"])("carries the spec path on a %s run", (mode) => {
        expect(createRunPayload("ws-1", "ch-1", "goal", lead, { mode, specPath: "C:/p/spec.md" }).specpath).toBe(
            "C:/p/spec.md"
        );
    });

    it("omits it when there is none", () => {
        expect(createRunPayload("ws-1", "ch-1", "goal", lead, { mode: "quick" })).not.toHaveProperty("specpath");
        expect(createRunPayload("ws-1", "ch-1", "goal", lead, { mode: "quick", specPath: "" })).not.toHaveProperty(
            "specpath"
        );
    });
});

describe("createRunPayload brainstorm", () => {
    const lead: RoutePin = { runtime: "claude", model: "opus" };
    const brainstorm = { tab: "tab-1", path: "/p/.superpowers/brainstorm/x/brainstorm.json" };

    // a start from a brainstorm's Approve: wavesrv tells the agent the run's id from it (tellBrainstormItsRun)
    it.each(["quick", "orchestrator"])("carries the brainstorm waiting for a %s run", (mode) => {
        expect(createRunPayload("ws-1", "ch-1", "goal", lead, { mode, brainstorm }).brainstorm).toEqual(brainstorm);
    });

    it("omits it when no brainstorm waits", () => {
        expect(createRunPayload("ws-1", "ch-1", "goal", lead, { mode: "quick" })).not.toHaveProperty("brainstorm");
    });
});

describe("createRunPayload chunks", () => {
    const lead: RoutePin = { runtime: "claude", model: "opus" };
    const chunks: RunEffortRef[] = [
        { effortoid: "eff-1", chunklabel: "Fix the lag" },
        { effortoid: "eff-2", chunklabel: "Hand-check the sheet" },
    ];

    it.each(["quick", "orchestrator"])("carries the ticked chunks on a %s run", (mode) => {
        expect(createRunPayload("ws-1", "ch-1", "goal", lead, { mode, chunks }).chunks).toEqual(chunks);
    });

    it("omits them when there are none", () => {
        expect(createRunPayload("ws-1", "ch-1", "goal", lead, { mode: "quick" })).not.toHaveProperty("chunks");
        expect(createRunPayload("ws-1", "ch-1", "goal", lead, { mode: "quick", chunks: [] })).not.toHaveProperty(
            "chunks"
        );
    });

    it("rides a start with no mode too: a queued start is built by the same function", () => {
        expect(createRunPayload("ws-1", "ch-1", "goal", lead, { chunks }).chunks).toEqual(chunks);
    });
});

describe("buildCreateRunData", () => {
    const route: RoutePin = { runtime: "claude", model: "opus" };
    const opts = { mode: "orchestrator", planPath: "C:/p/plan.md", specPath: "C:/p/spec.md", autonomous: false };

    it("is the data createRun sends, so a queued start carries what a start would", async () => {
        createRunCommand.mockResolvedValueOnce({ run: { id: "run-1" } });
        await createRun("channel-1", "ship it", route, opts);
        expect(createRunCommand.mock.calls[0][1]).toEqual(buildCreateRunData("channel-1", "ship it", route, opts));
        expect(buildCreateRunData("channel-1", "ship it", route, opts)).toMatchObject({
            channelid: "channel-1",
            workspaceid: "workspace-1",
            planpath: "C:/p/plan.md",
            specpath: "C:/p/spec.md",
        });
    });

    it("refuses a route with no runtime, as createRun does", () => {
        expect(() => buildCreateRunData("channel-1", "ship it", { runtime: "" } as RoutePin)).toThrow("Choose a route");
    });
});

describe("createRun", () => {
    it.each([undefined, "quick", "pipeline"])("omits orchestrator options for mode %s", async (mode) => {
        createRunCommand.mockResolvedValueOnce({ run: { id: "run-1" } });
        await createRun("channel-1", "fix", { runtime: "pi" }, {
            mode,
            orchestration: "engine",
            workerRoute: { runtime: "claude", model:"sonnet" },
        });
        const payload = createRunCommand.mock.calls[0][1];
        expect(payload.mode).toBe(mode);
        expect(payload).not.toHaveProperty("orchestration");
        expect(payload).not.toHaveProperty("workerroute");
    });

    it("preserves an explicitly selected engine orchestrator", async () => {
        createRunCommand.mockResolvedValueOnce({ run: { id: "run-1" } });
        await createRun("channel-1", "coordinate", { runtime: "pi" }, {
            mode: "orchestrator",
            orchestration: "engine",
            workerRoute: { runtime: "claude", model:"sonnet" },
        });
        expect(createRunCommand.mock.calls[0][1]).toMatchObject({
            mode: "orchestrator",
            orchestration: "engine",
            workerroute: { runtime: "claude", model: "sonnet" },
        });
    });

    it("sends workerRoute when B1b workers picker is set", async () => {
        createRunCommand.mockResolvedValueOnce({ run: { id: "run-1" } });
        await createRun("channel-1", "ship", { runtime: "claude", model:"opus" }, { mode: "orchestrator", workerRoute: { runtime: "pi", model: "opencode/deepseek-v4-pro" } as RoutePin });
        expect(createRunCommand).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ workerroute: { runtime: "pi", model: "opencode/deepseek-v4-pro" } }), expect.anything());
    });
    it("omits workerRoute when workers inherit (collapsed)", async () => {
        createRunCommand.mockResolvedValueOnce({ run: { id: "run-2" } });
        await createRun("channel-1", "ship", { runtime: "claude", model:"opus" }, { mode: "orchestrator" });
        expect(createRunCommand).toHaveBeenCalledWith(expect.anything(), expect.not.objectContaining({ workerroute: expect.anything() }), expect.anything());
    });
    it("maps deferred orchestrator options to the RPC shape", async () => {
        createRunCommand.mockResolvedValueOnce({ run: { id: "run-1" } });
        await createRun("channel-1", "ship", { runtime: "pi" }, { mode: "orchestrator", deferStart: true });
        expect(createRunCommand).toHaveBeenCalledWith(
            expect.anything(),
            {
                channelid: "channel-1",
                workspaceid: "workspace-1",
                goal: "ship",
                runtime: "pi",
                mode: "orchestrator",
                deferstart: true,
            },
            expect.objectContaining({ timeout: expect.any(Number) }),
        );

        createRunCommand.mockResolvedValueOnce({ run: { id: "run-2" } });
        await createRun("channel-1", "direct", { runtime: "pi" });
        expect(createRunCommand.mock.calls[1][1]).toEqual(
            expect.objectContaining({ runtime: "pi", mode: undefined, deferstart: undefined }),
        );
    });

    it("sends an orchestrator run's prototype, and drops it from any other mode", async () => {
        const prototype = "C:/p/.superpowers/design/t/project/Main.dc.html";
        createRunCommand.mockResolvedValueOnce({ run: { id: "run-1" } });
        await createRun("channel-1", "build", { runtime: "pi" }, { mode: "orchestrator", prototype });
        expect(createRunCommand.mock.calls[0][1]).toMatchObject({ mode: "orchestrator", prototype });

        createRunCommand.mockResolvedValueOnce({ run: { id: "run-2" } });
        await createRun("channel-1", "build", { runtime: "pi" }, { mode: "quick", prototype });
        expect(createRunCommand.mock.calls[1][1]).not.toHaveProperty("prototype");
    });

    // false is said out loud too: unset means the profile's, which a launcher showing Ask me did not choose
    it.each([true, false])("sends an orchestrator run's autonomous %s", async (autonomous) => {
        createRunCommand.mockResolvedValueOnce({ run: { id: "run-1" } });
        await createRun("channel-1", "build", { runtime: "pi" }, { mode: "orchestrator", autonomous });
        expect(createRunCommand.mock.calls[0][1]).toMatchObject({ mode: "orchestrator", autonomous });
    });

    // the server refuses an explicit autonomous on a quick run
    it("never sends autonomous on a quick run", async () => {
        createRunCommand.mockResolvedValueOnce({ run: { id: "run-1" } });
        await createRun("channel-1", "fix", { runtime: "pi" }, { mode: "quick", autonomous: true });
        expect(createRunCommand.mock.calls[0][1]).not.toHaveProperty("autonomous");
    });

    it("sends a budget that covers a whole engine launch", async () => {
        createRunCommand.mockResolvedValueOnce({ run: { id: "run-1" } });
        await createRun("channel-1", "ship", { runtime: "pi" }, { mode: "orchestrator", planPath: "plan.md" });
        const opts = createRunCommand.mock.calls[0][2];
        expect(opts?.timeout).toBeGreaterThanOrEqual(60_000);
    });

    it("throws a clear error when the server returns no run", async () => {
        createRunCommand.mockResolvedValueOnce({ run: null });
        await expect(createRun("ch-1", "goal", { runtime: "claude" })).rejects.toThrow("returned no run");
    });
});

describe("stopRunWorker", () => {
    it("tracks the stripped tab id while preserving the worker oref in the RPC", async () => {
        const pending = deferred();
        stopRunWorkerCommand.mockReturnValueOnce(pending.promise);

        const call = stopRunWorker("channel-1", "run-1", "tab:worker-1");

        expect([...globalStore.get(stoppingWorkerIdsAtom)]).toEqual(["worker-1"]);
        expect(stopRunWorkerCommand).toHaveBeenCalledWith(expect.anything(), {
            channelid: "channel-1",
            runid: "run-1",
            workeroref: "tab:worker-1",
        });

        pending.resolve();
        await call;
        expect(globalStore.get(stoppingWorkerIdsAtom).size).toBe(0);
    });

    it("removes the in-flight id when the RPC rejects", async () => {
        const pending = deferred();
        stopRunWorkerCommand.mockReturnValueOnce(pending.promise);
        const call = stopRunWorker("channel-1", "run-1", "worker-1");
        const rejected = expect(call).rejects.toThrow("stop failed");

        expect([...globalStore.get(stoppingWorkerIdsAtom)]).toEqual(["worker-1"]);
        pending.reject(new Error("stop failed"));

        await rejected;
        expect(globalStore.get(stoppingWorkerIdsAtom).size).toBe(0);
    });
});

describe("cancelRun", () => {
    it("tracks the run id until cancellation resolves", async () => {
        const pending = deferred();
        cancelRunCommand.mockReturnValueOnce(pending.promise);

        const call = cancelRun("channel-1", "run-1");

        expect([...globalStore.get(cancellingRunIdsAtom)]).toEqual(["run-1"]);
        expect(cancelRunCommand).toHaveBeenCalledWith(expect.anything(), {
            channelid: "channel-1",
            runid: "run-1",
        });

        pending.resolve();
        await call;
        expect(globalStore.get(cancellingRunIdsAtom).size).toBe(0);
    });

    it("removes the in-flight id when cancellation rejects", async () => {
        const pending = deferred();
        cancelRunCommand.mockReturnValueOnce(pending.promise);
        const call = cancelRun("channel-1", "run-1");
        const rejected = expect(call).rejects.toThrow("cancel failed");

        expect([...globalStore.get(cancellingRunIdsAtom)]).toEqual(["run-1"]);
        pending.reject(new Error("cancel failed"));

        await rejected;
        expect(globalStore.get(cancellingRunIdsAtom).size).toBe(0);
    });
});

describe.each([
    ["pauseRun", pauseRun, pauseRunCommand, pausingRunIdsAtom],
    ["resumePausedRun", resumePausedRun, resumeRunCommand, resumingRunIdsAtom],
])("%s", (_name, action, rpc, inFlight) => {
    it("tracks the run id until the RPC resolves", async () => {
        const pending = deferred();
        rpc.mockReturnValueOnce(pending.promise);

        const call = action("channel-1", "run-1");

        expect([...globalStore.get(inFlight)]).toEqual(["run-1"]);
        expect(rpc).toHaveBeenCalledWith(expect.anything(), { channelid: "channel-1", runid: "run-1" });

        pending.resolve();
        await call;
        expect(globalStore.get(inFlight).size).toBe(0);
    });

    it("keeps each run's flag apart", async () => {
        const first = deferred();
        const second = deferred();
        rpc.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

        const a = action("channel-1", "run-1");
        const b = action("channel-1", "run-2");
        expect([...globalStore.get(inFlight)]).toEqual(["run-1", "run-2"]);

        first.resolve();
        await a;
        expect([...globalStore.get(inFlight)]).toEqual(["run-2"]);
        second.resolve();
        await b;
    });

    // the server's refusal reason (a run that is not top-level, already paused, ...) reaches the caller, and the
    // button comes back
    it("throws the server's reason and clears the flag when the RPC rejects", async () => {
        const pending = deferred();
        rpc.mockReturnValueOnce(pending.promise);
        const call = action("channel-1", "run-1");
        const rejected = expect(call).rejects.toThrow("refused: not top-level");

        expect([...globalStore.get(inFlight)]).toEqual(["run-1"]);
        pending.reject(new Error("refused: not top-level"));

        await rejected;
        expect(globalStore.get(inFlight).size).toBe(0);
    });
});

describe("confirmCancelRun", () => {
    it("cancels directly when no workers are live", async () => {
        cancelRunCommand.mockResolvedValueOnce(undefined);

        confirmCancelRun("channel-1", "run-1", 0);

        expect(pushModal).not.toHaveBeenCalled();
        await vi.waitFor(() =>
            expect(cancelRunCommand).toHaveBeenCalledWith(expect.anything(), {
                channelid: "channel-1",
                runid: "run-1",
            })
        );
    });

    it.each([
        [1, "Stop 1 running worker and cancel this run? Completed phases, transcripts, and artifacts are kept."],
        [2, "Stop 2 running workers and cancel this run? Completed phases, transcripts, and artifacts are kept."],
    ])("confirms before stopping %i live worker(s)", async (liveCount, message) => {
        cancelRunCommand.mockResolvedValueOnce(undefined);

        confirmCancelRun("channel-1", "run-1", liveCount);

        expect(cancelRunCommand).not.toHaveBeenCalled();
        expect(pushModal).toHaveBeenCalledTimes(1);
        const [displayName, props] = pushModal.mock.calls[0];
        expect(displayName).toBe("ConfirmModal");
        expect(props).toEqual(
            expect.objectContaining({
                title: "Cancel run",
                message,
                confirmLabel: "Cancel run",
                cancelLabel: "Keep running",
                destructive: true,
            })
        );

        props.onConfirm();
        await vi.waitFor(() => expect(cancelRunCommand).toHaveBeenCalledTimes(1));
    });
});

describe("resolveChannelLaunchRoute", () => {
    const h = (runtime: string, leadcapable: boolean) =>
        ({ runtime, label: runtime, installed: true, leadcapable, routecapabilities: [{ runtime, resolvedmodel: "default" }] }) as HarnessInfo;

    beforeEach(() => {
        getJarvisProfileCommand.mockReset();
        getJarvisProfileCommand.mockResolvedValue({ override: {} });
        globalStore.set(harnessesAtom, [h("agy", false), h("claude", true), h("pi", true)]);
    });

    it("never launches a run with an agy lead when the shared preference is agy", async () => {
        globalStore.set(harnessPreferenceAtom, { route: { runtime: "agy" }, persistedRoute: { runtime: "agy" }, saving: false });
        const pin = await resolveChannelLaunchRoute("channel-1");
        expect(["claude", "pi"]).toContain(pin.runtime);
    });

    it("keeps a lead-capable channel override over an agy preference", async () => {
        globalStore.set(harnessPreferenceAtom, { route: { runtime: "agy" }, persistedRoute: { runtime: "agy" }, saving: false });
        getJarvisProfileCommand.mockResolvedValue({ override: { route: { runtime: "pi" } } });
        expect(await resolveChannelLaunchRoute("channel-1")).toEqual({ runtime: "pi" });
    });

    it("reloads an empty catalog before resolving, so a failed boot load does not block every launch", async () => {
        globalStore.set(harnessesAtom, []);
        globalStore.set(harnessPreferenceAtom, { route: null, persistedRoute: null, saving: false });
        getJarvisProfileCommand.mockResolvedValue({ override: { route: { runtime: "claude", model: "opus" } } });
        listHarnessesCommand.mockReset().mockResolvedValue({ harnesses: [h("claude", true)] });
        expect(await resolveChannelLaunchRoute("channel-1")).toEqual({ runtime: "claude", model: "opus" });
        expect(listHarnessesCommand).toHaveBeenCalled();
    });

    it("hands the server a route the catalog has no row for instead of refusing it", async () => {
        globalStore.set(harnessesAtom, []);
        globalStore.set(harnessPreferenceAtom, { route: null, persistedRoute: null, saving: false });
        getJarvisProfileCommand.mockResolvedValue({ override: { route: { runtime: "claude", model: "opus" } } });
        listHarnessesCommand.mockReset().mockRejectedValue(new Error("timeout"));
        expect(await resolveChannelLaunchRoute("channel-1")).toEqual({ runtime: "claude", model: "opus" });
    });
});
