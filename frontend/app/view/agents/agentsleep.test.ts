import { globalStore } from "@/app/store/jotaiStore";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { EMPTY_GRID } from "./agentgrid";
import {
    asleepLaunchMeta,
    backgroundConfirmText,
    compactingToastText,
    rosterStatus,
    sleepingAge,
    sleepingLine,
    sleepingOf,
    sleepingStatus,
    sleepToastText,
    sleepWithConfirm,
    viewingTabIds,
    wakeAgent,
    wakeErrorToast,
} from "./agentsleep";
import { fallingAsleepAtom, fallingAsleepOf } from "./fallasleepstore";

const sleepCmd = vi.fn();
const wakeCmd = vi.fn();
const pushModal = vi.fn();
const pushToast = vi.fn();

vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        AgentsSleepCommand: (...a: any[]) => sleepCmd(...a),
        AgentsWakeCommand: (...a: any[]) => wakeCmd(...a),
        AgentsSetViewingCommand: vi.fn(),
    },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/store/modalmodel", () => ({ modalsModel: { pushModal: (...a: any[]) => pushModal(...a) } }));
vi.mock("@/app/cockpit/notificationstore", () => ({ pushToast: (...a: any[]) => pushToast(...a) }));
vi.mock("@/app/store/global", () => ({ atoms: { documentHasFocus: {} } }));
vi.mock("@/app/store/jotaiStore", async () => ({ globalStore: (await import("jotai")).createStore() }));

const MB = 2 ** 20;
const SINCE = 1_700_000_000_000;

describe("sleepingOf", () => {
    it("reads the sleep keys of a sleeping block", () => {
        expect(sleepingOf({ "agent:sleeping": SINCE, "agent:sleepfreed": 330 * MB })).toEqual({
            since: SINCE,
            freedBytes: 330 * MB,
        });
    });

    it("carries the reason a wake failed", () => {
        expect(
            sleepingOf({ "agent:sleeping": SINCE, "agent:sleepfreed": 1, "agent:wakefailed": "session file is gone" })
        ).toEqual({ since: SINCE, freedBytes: 1, wakeFailed: "session file is gone" });
    });

    it("counts a missing freed size as zero and an empty failure reason as none", () => {
        expect(sleepingOf({ "agent:sleeping": SINCE, "agent:wakefailed": "" })).toEqual({
            since: SINCE,
            freedBytes: 0,
        });
    });

    it("carries the asking mark: the agent was asleep while it waited on you (agent:sleepasking)", () => {
        expect(sleepingOf({ "agent:sleeping": SINCE, "agent:sleepasking": true })).toEqual({
            since: SINCE,
            freedBytes: 0,
            asking: true,
        });
    });

    it("leaves asking off without the mark: absent, false or not a boolean", () => {
        for (const meta of [
            { "agent:sleeping": SINCE },
            { "agent:sleeping": SINCE, "agent:sleepasking": false },
            { "agent:sleeping": SINCE, "agent:sleepasking": "yes" },
            { "agent:sleeping": SINCE, "agent:sleepasking": 1 },
        ]) {
            const sleeping = sleepingOf(meta);
            expect(sleeping).toEqual({ since: SINCE, freedBytes: 0 });
            expect(sleeping?.asking).toBeUndefined();
        }
    });

    it("carries the exit code of the crash that put it to sleep (agent:crashed), only as a number", () => {
        expect(sleepingOf({ "agent:sleeping": SINCE, "agent:crashed": 3221226505 })).toEqual({
            since: SINCE,
            freedBytes: 0,
            crashed: 3221226505,
        });
        expect(sleepingOf({ "agent:sleeping": SINCE, "agent:crashed": "1" })).toEqual({ since: SINCE, freedBytes: 0 });
        expect(sleepingOf({ "agent:crashed": 1 })).toBeUndefined();
    });

    it("is undefined for an awake block whatever its asking mark: a stale mark is not a sleep", () => {
        expect(sleepingOf({ "agent:sleepasking": true })).toBeUndefined();
        expect(sleepingOf({ "agent:sleeping": 0, "agent:sleepasking": true })).toBeUndefined();
    });

    it("is undefined for an awake block: absent, 0, or not a number", () => {
        expect(sleepingOf({ "agent:sleeping": 0, "agent:sleepfreed": 5 })).toBeUndefined();
        expect(sleepingOf({ "agent:sleeping": "yes" })).toBeUndefined();
        expect(sleepingOf({ cmd: "claude" })).toBeUndefined();
        expect(sleepingOf(undefined)).toBeUndefined();
        expect(sleepingOf(null)).toBeUndefined();
    });
});

describe("asleepLaunchMeta", () => {
    it("marks the block asleep since the session last moved, with the session's transcript", () => {
        expect(asleepLaunchMeta({ since: SINCE, transcriptPath: "/t/s1.jsonl" })).toEqual({
            "agent:sleeping": SINCE,
            "agent:transcriptpath": "/t/s1.jsonl",
        });
    });

    it("counts a missing time as now, never 0 (which reads as awake), and leaves out an empty transcript", () => {
        expect(asleepLaunchMeta({ since: 0, transcriptPath: "" }, 42)).toEqual({ "agent:sleeping": 42 });
    });
});

describe("sleepingStatus", () => {
    const OREF = "block:b1";
    const asleep = {
        cmd: "claude",
        "agent:sleeping": SINCE,
        "agent:transcriptpath": "/t/s1.jsonl",
        "cmd:cwd": "/repo",
    };

    it("gives a sleeping agent with no status (a restart, or opened asleep) one from its block meta", () => {
        expect(sleepingStatus(null, asleep, OREF)).toEqual({
            oref: OREF,
            state: "idle",
            agent: "claude",
            ts: SINCE,
            transcriptpath: "/t/s1.jsonl",
            cwd: "/repo",
        });
    });

    it("fills the transcript and cwd the bare exit idle left out, keeping the rest of the status", () => {
        const bare = { oref: OREF, state: "idle", agent: "claude", ts: 5, title: "fix the build" };
        expect(sleepingStatus(bare, asleep, OREF)).toEqual({ ...bare, transcriptpath: "/t/s1.jsonl", cwd: "/repo" });
    });

    it("keeps a transcript the status already names", () => {
        const full = { oref: OREF, state: "idle", ts: 5, transcriptpath: "/t/live.jsonl" };
        expect(sleepingStatus(full, asleep, OREF)?.transcriptpath).toBe("/t/live.jsonl");
    });

    it("leaves an awake block, or a cmd that cannot sleep, as it is", () => {
        const st = { oref: OREF, state: "working", ts: 5 };
        expect(sleepingStatus(st, { ...asleep, "agent:sleeping": 0 }, OREF)).toBe(st);
        expect(sleepingStatus(null, { ...asleep, cmd: "codex" }, OREF)).toBeNull();
        expect(sleepingStatus(undefined, { ...asleep, cmd: "bash" }, OREF)).toBeUndefined();
    });
});

describe("rosterStatus", () => {
    const OREF = "block:b1";
    const working = { oref: OREF, state: "working", agent: "claude", ts: 5, transcriptpath: "/t/report.jsonl" };

    it("gives a service's block no status, though an agent its command started reports into it", () => {
        const service = { controller: "cmd", cmd: "npm run dash", "tool:id": "hong", "tool:service": true };
        expect(rosterStatus(working, service, OREF)).toBeUndefined();
    });

    it("reads any other block as sleepingStatus does", () => {
        expect(rosterStatus(working, { cmd: "claude" }, OREF)).toBe(working);
        expect(rosterStatus(working, { "tool:id": "lazygit" }, OREF)).toBe(working);
        expect(rosterStatus(null, { cmd: "claude", "agent:sleeping": SINCE }, OREF)?.state).toBe("idle");
    });

    // a server that just started has no status for the agents it brings back: until one reports, its restoring mark
    // lists it as idle, so the first load keeps it in the split it was a cell of
    it("reads an agent the boot is restoring as idle until it reports", () => {
        const restoring = {
            cmd: "claude",
            "agent:restoring": SINCE,
            "agent:transcriptpath": "/t/s.jsonl",
            "cmd:cwd": "/w",
        };
        expect(rosterStatus(null, restoring, OREF)).toEqual({
            oref: OREF,
            state: "idle",
            agent: "claude",
            ts: SINCE,
            transcriptpath: "/t/s.jsonl",
            cwd: "/w",
        });
        // its own report wins once it comes
        expect(rosterStatus(working, restoring, OREF)).toBe(working);
        // a plain shell has no command to be an agent of
        expect(rosterStatus(null, { "agent:restoring": SINCE }, OREF)).toBeNull();
        expect(rosterStatus(null, { cmd: "claude", "agent:restoring": 0 }, OREF)).toBeNull();
    });

    // the title lived in the last server's memory: the block keeps the last one it reported (agent:title), so a row
    // being restored or asleep reads its conversation's name, not its project's
    it("names an agent being restored or asleep by the title its block kept", () => {
        const restoring = { cmd: "claude", "agent:restoring": SINCE, "agent:title": "Fix the tree titles" };
        expect(rosterStatus(null, restoring, OREF)?.title).toBe("Fix the tree titles");
        const asleep = { cmd: "claude", "agent:sleeping": SINCE, "agent:title": "Fix the tree titles" };
        expect(rosterStatus(null, asleep, OREF)?.title).toBe("Fix the tree titles");
        // a report's own title wins, and a blank kept title is none
        expect(rosterStatus({ ...working, title: "Newer" }, asleep, OREF)?.title).toBe("Newer");
        expect(rosterStatus(null, { ...restoring, "agent:title": "  " }, OREF)?.title).toBeUndefined();
    });
});

describe("sleepingAge", () => {
    const vm = { sleeping: { since: SINCE, freedBytes: 0 } };

    it("reads how long it has slept", () => {
        expect(sleepingAge(vm, SINCE + 2 * 3_600_000)).toBe("2h");
        expect(sleepingAge(vm, SINCE + 5 * 60_000)).toBe("5m");
        expect(sleepingAge(vm, SINCE + 3 * 86_400_000)).toBe("3d");
    });

    it("reads under a minute as <1m, and a clock behind the stamp as no time", () => {
        expect(sleepingAge(vm, SINCE + 10_000)).toBe("<1m");
        expect(sleepingAge(vm, SINCE - 5000)).toBe("<1m");
    });

    it("is empty for an awake agent", () => {
        expect(sleepingAge({}, SINCE)).toBe("");
    });
});

describe("viewingTabIds", () => {
    const grid = { ...EMPTY_GRID, ids: ["a", "b", "c"] };
    const solo = { ...EMPTY_GRID, ids: [] };

    it("is the focused agent, and every cell of the grid when it is one of them", () => {
        expect(viewingTabIds(true, "terminal", "b", grid)).toEqual(["a", "b", "c"]);
        expect(viewingTabIds(true, "terminal", "z", grid)).toEqual(["z"]);
        expect(viewingTabIds(true, "terminal", "z", solo)).toEqual(["z"]);
    });

    it("is nothing off the Agent surface, showing an Overview, or with nothing focused", () => {
        expect(viewingTabIds(false, "terminal", "b", grid)).toEqual([]);
        expect(viewingTabIds(true, "project", "b", grid)).toEqual([]);
        expect(viewingTabIds(true, "terminal", undefined, grid)).toEqual([]);
    });

    it("lists ids in a fixed order, so an unchanged view compares equal", () => {
        const shuffled = { ...EMPTY_GRID, ids: ["c", "a", "b"] };
        expect(viewingTabIds(true, "terminal", "a", shuffled)).toEqual(["a", "b", "c"]);
    });
});

describe("sleepToastText", () => {
    it("names the agent and what its sleep freed", () => {
        expect(sleepToastText("Lumen", 330 * MB)).toBe("Put Lumen to sleep · freed 330 MB");
        expect(sleepToastText("Lumen", 1.5 * 2 ** 30)).toBe("Put Lumen to sleep · freed 1.5 GB");
    });

    it("leaves out a freed size the server did not measure", () => {
        expect(sleepToastText("Lumen", 0)).toBe("Put Lumen to sleep");
        expect(sleepToastText("Lumen", undefined)).toBe("Put Lumen to sleep");
    });
});

describe("backgroundConfirmText", () => {
    it("names each running task", () => {
        const text = backgroundConfirmText("Lumen", ["npm run build", "subagent: review"]);
        expect(text).toContain("Lumen");
        expect(text).toContain("npm run build");
        expect(text).toContain("subagent: review");
        expect(text).toContain("2 tasks");
    });

    it("says one task in the singular", () => {
        const text = backgroundConfirmText("Lumen", ["npm run build"]);
        expect(text).toContain("1 task ");
        expect(text).toContain("npm run build");
    });
});

describe("wakeAgent", () => {
    beforeEach(() => {
        wakeCmd.mockReset();
    });

    it("sends the tab, the message and fresh through AgentsWakeCommand with a 70s timeout", async () => {
        wakeCmd.mockResolvedValue(undefined);
        await wakeAgent("tab-1", { message: "carry on", fresh: true });
        expect(wakeCmd).toHaveBeenCalledWith(
            expect.anything(),
            { tab: "tab-1", message: "carry on", fresh: true },
            { timeout: 70_000 }
        );
    });

    it("rejects with the server's reason", async () => {
        wakeCmd.mockRejectedValue(new Error("session file is gone"));
        await expect(wakeAgent("tab-1")).rejects.toThrow("session file is gone");
    });
});

describe("wakeErrorToast", () => {
    beforeEach(() => {
        pushToast.mockReset();
    });

    it("names the agent and carries the server's reason", () => {
        wakeErrorToast("Lumen", new Error("session file is gone"));
        expect(pushToast).toHaveBeenCalledWith({
            title: "Couldn't wake Lumen",
            message: "session file is gone",
            level: "error",
        });
    });

    it("still reads without a name", () => {
        wakeErrorToast(undefined, "it timed out");
        expect(pushToast).toHaveBeenCalledWith({
            title: "Couldn't wake the agent",
            message: "it timed out",
            level: "error",
        });
    });
});

describe("sleepingLine", () => {
    it("says since when it sleeps and what it freed", () => {
        const since = new Date(2026, 10, 12, 16, 52).getTime();
        const now = new Date(2026, 10, 12, 17, 30).getTime();
        expect(sleepingLine("Asleep", { since, freedBytes: 503 * MB }, now)).toBe("Asleep since 16:52 · freed 503 MB");
        expect(sleepingLine("Sleeping", { since, freedBytes: 0 }, now)).toBe("Sleeping since 16:52");
    });

    it("names the day when it fell asleep on another one", () => {
        const since = new Date(2026, 10, 3, 9, 5).getTime();
        const now = new Date(2026, 10, 12, 9, 0).getTime();
        expect(sleepingLine("Asleep", { since, freedBytes: 0 }, now)).toMatch(/^Asleep since .*3.* 09:05$/);
    });

    it("says a crash put it to sleep, with its exit code, a Windows status code in hex", () => {
        const since = new Date(2026, 11, 1, 14, 19).getTime();
        const now = new Date(2026, 11, 1, 15, 0).getTime();
        expect(sleepingLine("Sleeping", { since, freedBytes: 0, crashed: 3221226505 }, now)).toBe(
            "Crashed at 14:19 (exit 0xC0000409) · Wake resumes it"
        );
        expect(sleepingLine("Asleep", { since, freedBytes: 0, crashed: 1 }, now)).toBe(
            "Crashed at 14:19 (exit 1) · Wake resumes it"
        );
    });
});

describe("sleepWithConfirm", () => {
    const agent = { id: "tab-1", name: "Lumen" };
    beforeEach(() => {
        sleepCmd.mockReset();
        pushModal.mockReset();
        pushToast.mockReset();
        globalStore.set(fallingAsleepAtom, new Map());
    });

    it("sleeps the agent and toasts what it freed", async () => {
        sleepCmd.mockResolvedValue({ freedbytes: 330 * MB });
        const call = sleepWithConfirm(agent);
        // marked from the press, so the box and the menus shut at once
        expect(fallingAsleepOf("tab-1", false)).toBe("sleeping");
        await expect(call).resolves.toBe("slept");
        // kept until the roster reads the agent asleep (useFallAsleepSync drops it then)
        expect(fallingAsleepOf("tab-1", false)).toBe("sleeping");
        expect(sleepCmd).toHaveBeenCalledTimes(1);
        expect(sleepCmd.mock.calls[0][1]).toEqual({ tab: "tab-1" });
        expect(sleepCmd.mock.calls[0][2]).toEqual({ timeout: 15_000 }); // the server may take 5 s to see its tree die
        expect(pushModal).not.toHaveBeenCalled();
        expect(pushToast).toHaveBeenCalledWith(
            expect.objectContaining({ title: "Put Lumen to sleep · freed 330 MB", level: "info" })
        );
    });

    it("asks first when background tasks run, and sleeps anyway with force once confirmed", async () => {
        sleepCmd.mockResolvedValueOnce({ background: ["npm run build"] });
        await expect(sleepWithConfirm(agent)).resolves.toBe("asked");
        expect(pushToast).not.toHaveBeenCalled();
        // nothing slept: the mark goes while the confirm asks
        expect(fallingAsleepOf("tab-1", false)).toBeUndefined();
        expect(pushModal).toHaveBeenCalledTimes(1);
        const [name, props] = pushModal.mock.calls[0];
        expect(name).toBe("ConfirmModal");
        expect(props.confirmLabel).toBe("Sleep anyway");
        expect(props.message).toContain("npm run build");

        sleepCmd.mockResolvedValueOnce({ freedbytes: 100 * MB });
        props.onConfirm();
        await vi.waitFor(() => expect(sleepCmd).toHaveBeenCalledTimes(2));
        expect(sleepCmd.mock.calls[1][1]).toEqual({ tab: "tab-1", force: true });
        await vi.waitFor(() => expect(pushToast).toHaveBeenCalledTimes(1));
    });

    it("says the agent compacts first when the server compacts before the sleep", async () => {
        sleepCmd.mockResolvedValue({ compacting: true });
        await expect(sleepWithConfirm(agent)).resolves.toBe("compacting");
        expect(pushModal).not.toHaveBeenCalled();
        expect(pushToast).toHaveBeenCalledWith(
            expect.objectContaining({ title: compactingToastText("Lumen"), level: "info" })
        );
        expect(compactingToastText("Lumen")).toBe("Compacting Lumen first · it sleeps once the summary lands");
        expect(fallingAsleepOf("tab-1", false)).toBe("compacting");
    });

    it("does not send a second Sleep while one is under way", async () => {
        sleepCmd.mockResolvedValue({ compacting: true });
        await sleepWithConfirm(agent);
        // the second press changes nothing, and says so: the band's row reads "Already going to sleep"
        await expect(sleepWithConfirm(agent)).resolves.toBe("busy");
        expect(sleepCmd).toHaveBeenCalledTimes(1);
    });

    it("toasts the server's error and never throws", async () => {
        sleepCmd.mockRejectedValue(new Error("Lumen did not stop"));
        await expect(sleepWithConfirm(agent)).resolves.toBe("failed");
        expect(fallingAsleepOf("tab-1", false)).toBeUndefined();
        expect(pushToast).toHaveBeenCalledWith(
            expect.objectContaining({ title: "Couldn't put Lumen to sleep", level: "error" })
        );
        expect(pushToast.mock.calls[0][0].message).toContain("Lumen did not stop");
    });
});
