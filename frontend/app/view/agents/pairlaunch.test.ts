// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { atom, type PrimitiveAtom } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// what openNewJudge and pickJudge call out to: the wavesrv commands, the launch, the toast, the conversation and the
// folders. Each is a spy so a test reads the order and the arguments.
const mocks = vi.hoisted(() => ({
    order: [] as string[],
    brief: vi.fn(),
    start: vi.fn(),
    launchAgent: vi.fn(),
    toast: vi.fn(),
    showPair: vi.fn(),
    resolveCwd: vi.fn(),
    transcript: vi.fn(),
    loadPairs: vi.fn(),
}));

vi.mock("@/app/cockpit/cockpit-actions", () => ({ launchAgent: mocks.launchAgent }));
vi.mock("@/app/cockpit/notificationstore", () => ({ pushToast: mocks.toast }));
vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        PairBriefCommand: mocks.brief,
        PairStartCommand: mocks.start,
        GetAgentTranscriptCommand: mocks.transcript,
    },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/store/wps", () => ({ waveEventSubscribeSingle: vi.fn(() => () => {}) }));
vi.mock("@/app/store/global-atoms", async () => {
    const { atom } = await import("jotai");
    return { atoms: { fullConfigAtom: atom({ projects: { "mit-thesis": { path: "C:/proj/mit-thesis" } } }) } };
});
vi.mock("./agentcenter", () => ({ showPair: mocks.showPair }));
vi.mock("./agentcwdresolve", () => ({ resolveCwd: mocks.resolveCwd }));
vi.mock("./pairstore", async (orig) => ({
    ...(await orig<typeof import("./pairstore")>()),
    loadPairs: mocks.loadPairs,
}));
vi.mock("./railstore", async () => {
    const { atom } = await import("jotai");
    // railVisibleAtom: a judge paired in opens the worker's rail on Decided (agentrailstore.ts openRailDecided)
    return { railCwdsAtom: atom<Record<string, string>>({}), railVisibleAtom: atom(false) };
});

import type { AgentsViewModel } from "./agents";
import type { AgentVM, PendingLaunch } from "./agentsviewmodel";
import {
    JUDGE_BOOT_MS,
    JUDGE_ENV,
    judgeBoot,
    judgeChoices,
    judgeFolder,
    judgeLabel,
    judgeLaunchOpts,
    judgeModel,
    judgeRequestAction,
    judgeResumeOpts,
    latestModelOf,
    openNewJudge,
    pairStartData,
    pickJudge,
    restingJudgeOf,
    wakeJudge,
} from "./pairlaunch";
import { canPair } from "./pairmodel";
import { startingJudgesAtom } from "./pairstore";
import { railCwdsAtom } from "./railstore";

const WORKER = "61483cd6-5c1e-4b2a-9d3f-1a2b3c4d5e6f";
const JUDGE = "4c6ba858-0d7e-4f31-8a90-b1c2d3e4f5a6";
const OTHER = "9e0f1a2b-3c4d-4e5f-8a6b-7c8d9e0f1a2b";
const PAIR_ID = "pair-1";

const agent = (extra: Partial<AgentVM> & Pick<AgentVM, "id" | "name">): AgentVM => ({
    task: "",
    state: "idle",
    agent: "claude",
    project: "mit-thesis",
    blockId: `blk-${extra.id.slice(0, 4)}`,
    ...extra,
});

const WORKER_VM = agent({ id: WORKER, name: "Plan oracle-tightening", transcriptPath: "C:/t/w.jsonl" });
const JUDGE_VM = agent({ id: JUDGE, name: "Judge: Plan oracle-tightening" });

const pending = (tabId: string): PendingLaunch => ({
    tabId,
    blockId: "blk-j",
    name: "Judge: Plan oracle-tightening",
    project: "mit-thesis",
    ts: 1,
    runtime: "claude",
});

const pairInfo = (worker: string, judges: string[]): PairInfo => ({
    id: PAIR_ID,
    project: "mit-thesis",
    worker: { tab: worker, name: "w", harness: "claude" },
    judges: judges.map((tab) => ({ tab, name: "j", harness: "claude" })),
    state: "relaying",
    stopreason: "",
    owed: false,
    messagecount: 0,
    lastts: 0,
    updatedts: 0,
});

describe("judgeModel and latestModelOf", () => {
    it("follows the worker's Opus, and takes the alias for any other model or none", () => {
        expect(judgeModel("claude-opus-4-8")).toBe("claude-opus-4-8");
        expect(judgeModel(" claude-opus-5-5[1m] ")).toBe("claude-opus-5-5[1m]");
        expect(judgeModel("claude-sonnet-5-5")).toBe("opus");
        expect(judgeModel("")).toBe("opus");
        expect(judgeModel(undefined)).toBe("opus");
    });

    it("reads the latest assistant turn's model, past synthetic turns, other records and a line cut short", () => {
        const lines = [
            JSON.stringify({ type: "assistant", message: { model: "claude-opus-4-8" } }),
            JSON.stringify({ type: "assistant", message: { model: "<synthetic>" } }),
            JSON.stringify({ type: "user", message: { content: "assistant" } }),
            '{"type":"assistant","message":{"mo',
        ];
        expect(latestModelOf(lines)).toBe("claude-opus-4-8");
        expect(latestModelOf([])).toBeUndefined();
    });
});

describe("judgeResumeOpts", () => {
    it("resumes the judge's own session on opus in the worker's folder, with no task and the judge's label", () => {
        expect(
            judgeResumeOpts({ workerName: "Plan oracle", project: "arcterm", folder: "/w/arcterm", session: "abc-123" })
        ).toStrictEqual({
            runtime: "claude",
            startupCommand: "claude --resume abc-123 --model opus",
            task: "",
            projectPath: "/w/arcterm",
            projectName: "arcterm",
            label: "Judge: Plan oracle",
            focus: false,
            env: { CLAUDE_CODE_ENTRYPOINT: "bench" },
        });
    });
});

describe("judgeLabel and judgeLaunchOpts", () => {
    it("names the worker in the judge's label", () => {
        expect(judgeLabel("Plan oracle-tightening")).toBe("Judge: Plan oracle-tightening");
    });

    it("launches claude on opus, in the worker's folder and project, with the brief as its task", () => {
        const opts = judgeLaunchOpts({
            workerName: "Plan oracle-tightening",
            project: "mit-thesis",
            folder: "C:/wt/oracle",
            brief: "You judge the work of agent 61483cd6.",
        });
        expect(opts).toStrictEqual({
            runtime: "claude",
            startupCommand: "claude",
            extraArgs: ["--model", "opus"],
            task: "You judge the work of agent 61483cd6.",
            projectPath: "C:/wt/oracle",
            projectName: "mit-thesis",
            label: "Judge: Plan oracle-tightening",
            focus: false,
            env: { CLAUDE_CODE_ENTRYPOINT: "bench" },
        });
    });

    it("runs the judge under the engine's entrypoint, which Claude Desktop's CLI import skips", () => {
        const opts = judgeLaunchOpts({ workerName: "w", project: "p", folder: "C:/p", brief: "b" });
        expect(opts.env).toStrictEqual(JUDGE_ENV);
        // a copy: a launch that adds to its env must not change the next judge's
        expect(opts.env).not.toBe(JUDGE_ENV);
    });

    it("takes no focus: the judge's pane mounts and starts hidden, and the person stays on the worker", () => {
        const opts = judgeLaunchOpts({ workerName: "w", project: "p", folder: "C:/p", brief: "b" });
        expect(opts.focus).toBe(false);
        // a worktree would be a second copy of the code: the judge reads the worker's own folder
        expect(opts.branch).toBeUndefined();
    });
});

describe("judgeFolder", () => {
    it("is the worker's own folder (its worktree when it has one), else the project's root", () => {
        expect(judgeFolder("C:/wt/oracle", "C:/proj/mit-thesis")).toBe("C:/wt/oracle");
        expect(judgeFolder(undefined, "C:/proj/mit-thesis")).toBe("C:/proj/mit-thesis");
        expect(judgeFolder(null, "C:/proj/mit-thesis")).toBe("C:/proj/mit-thesis");
        expect(judgeFolder("  ", "C:/proj/mit-thesis")).toBe("C:/proj/mit-thesis");
    });

    it("is null with neither, so nothing launches in the wrong place", () => {
        expect(judgeFolder(undefined, undefined)).toBeNull();
        expect(judgeFolder("", "")).toBeNull();
    });
});

describe("canPair", () => {
    it("is a claude or pi agent with a tab of its own", () => {
        expect(canPair(agent({ id: "a", name: "a", agent: "claude" }))).toBe(true);
        expect(canPair(agent({ id: "a", name: "a", agent: "pi" }))).toBe(true);
    });

    it("is not a codex agent, a terminal, a background agent or one with no block yet", () => {
        expect(canPair(agent({ id: "a", name: "a", agent: "codex" }))).toBe(false);
        expect(canPair(agent({ id: "a", name: "a", kind: "terminal" }))).toBe(false);
        expect(canPair(agent({ id: "a", name: "a", kind: "background" }))).toBe(false);
        expect(canPair(agent({ id: "a", name: "a", blockId: undefined }))).toBe(false);
    });
});

describe("judgeChoices", () => {
    it("lists the project's live claude and pi agents that are in no pair, as name, short id and state", () => {
        const agents = [
            WORKER_VM,
            JUDGE_VM,
            agent({ id: OTHER, name: "Pull history and sync", state: "working" }),
            agent({ id: "7a7a7a7a-0000-4000-8000-000000000001", name: "A pi agent", agent: "pi" }),
        ];
        expect(judgeChoices(agents, WORKER, "mit-thesis", [])).toStrictEqual([
            { id: JUDGE, name: "Judge: Plan oracle-tightening", short: "4c6ba858", state: "idle" },
            { id: OTHER, name: "Pull history and sync", short: "9e0f1a2b", state: "working" },
            { id: "7a7a7a7a-0000-4000-8000-000000000001", name: "A pi agent", short: "7a7a7a7a", state: "idle" },
        ]);
    });

    it("leaves out another project's agents, codex, terminals, and agents without a tab", () => {
        const agents = [
            WORKER_VM,
            agent({ id: "1", name: "elsewhere", project: "other-project" }),
            agent({ id: "2", name: "codex one", agent: "codex" }),
            agent({ id: "3", name: "a shell", kind: "terminal" }),
            agent({ id: "4", name: "no block", blockId: undefined }),
        ];
        expect(judgeChoices(agents, WORKER, "mit-thesis", [])).toStrictEqual([]);
    });

    it("leaves out agents already in a pair, on either side (an agent is in at most one)", () => {
        const agents = [WORKER_VM, JUDGE_VM, agent({ id: OTHER, name: "Pull history and sync" })];
        // JUDGE judges someone else's worker; OTHER is a worker of its own
        const pairs = [pairInfo("someone-else", [JUDGE]), { ...pairInfo(OTHER, ["a-judge"]), id: "pair-2" }];
        expect(judgeChoices(agents, WORKER, "mit-thesis", pairs)).toStrictEqual([]);
    });

    it("reads an asleep agent as asleep, since its state stays idle", () => {
        const asleep = agent({ id: OTHER, name: "Napping", sleeping: { since: 1, freedBytes: 0 } });
        expect(judgeChoices([WORKER_VM, asleep], WORKER, "mit-thesis", [])[0].state).toBe("asleep");
    });
});

describe("restingJudgeOf", () => {
    const asleep = { since: 1, freedBytes: 0 };
    const RESTING: PairResting = {
        tab: JUDGE,
        name: "Judge: Plan oracle-tightening",
        workertab: WORKER,
        pairid: "old-1",
    };
    const sleepingJudge = agent({ id: JUDGE, name: "Judge: Plan oracle-tightening", sleeping: asleep });

    it("is the worker's resting judge when it is on the roster and asleep", () => {
        expect(restingJudgeOf([RESTING], [WORKER_VM, sleepingJudge], WORKER)).toStrictEqual(RESTING);
    });

    it("is null for a judge that is awake (something woke it: it is a plain agent again)", () => {
        expect(restingJudgeOf([RESTING], [WORKER_VM, JUDGE_VM], WORKER)).toBeNull();
    });

    it("is null for a judge that is off the roster", () => {
        expect(restingJudgeOf([RESTING], [WORKER_VM], WORKER)).toBeNull();
    });

    it("is null for another worker's resting judge", () => {
        const other = { ...RESTING, workertab: OTHER };
        expect(restingJudgeOf([other], [WORKER_VM, sleepingJudge], WORKER)).toBeNull();
    });

    it("is null with no resting judge, and takes the first of the worker's when there are several (the list is newest first)", () => {
        expect(restingJudgeOf([], [WORKER_VM, sleepingJudge], WORKER)).toBeNull();
        const second = agent({ id: OTHER, name: "Judge: an older round", sleeping: asleep });
        const older: PairResting = { tab: OTHER, name: second.name, workertab: WORKER, pairid: "old-0" };
        expect(restingJudgeOf([RESTING, older], [WORKER_VM, sleepingJudge, second], WORKER)).toStrictEqual(RESTING);
        // the newest one awake: the next one that is asleep is offered
        expect(restingJudgeOf([RESTING, older], [WORKER_VM, JUDGE_VM, second], WORKER)).toStrictEqual(older);
    });
});

describe("judgeChoices with a resting judge", () => {
    const asleep = { since: 1, freedBytes: 0 };
    const RESTING: PairResting = {
        tab: JUDGE,
        name: "Judge: Plan oracle-tightening",
        workertab: WORKER,
        pairid: "old-1",
    };
    const sleepingJudge = agent({ id: JUDGE, name: "Judge: Plan oracle-tightening", sleeping: asleep });

    it("leaves the resting judge out of the live list: the menu offers it first, as Wake", () => {
        const agents = [WORKER_VM, sleepingJudge, agent({ id: OTHER, name: "Pull history and sync" })];
        expect(judgeChoices(agents, WORKER, "mit-thesis", [], [RESTING])).toStrictEqual([
            { id: OTHER, name: "Pull history and sync", short: "9e0f1a2b", state: "idle" },
        ]);
    });

    it("keeps a judge that is not the one offered: an awake resting judge is a plain agent, another worker's is another's", () => {
        const awake = [WORKER_VM, JUDGE_VM];
        expect(judgeChoices(awake, WORKER, "mit-thesis", [], [RESTING]).map((c) => c.id)).toStrictEqual([JUDGE]);
        const other = { ...RESTING, workertab: OTHER };
        expect(
            judgeChoices([WORKER_VM, sleepingJudge], WORKER, "mit-thesis", [], [other]).map((c) => c.id)
        ).toStrictEqual([JUDGE]);
    });

    it("leaves out every resting judge the tree hides: this worker's older rounds, and another worker's on the roster", () => {
        const olderVM = agent({ id: "5a5a5a5a-0000-4000-8000-000000000001", name: "Judge: older", sleeping: asleep });
        const older: PairResting = { tab: olderVM.id, name: olderVM.name, workertab: WORKER, pairid: "old-0" };
        const otherWorker = agent({ id: OTHER, name: "Another worker" });
        const theirsVM = agent({ id: "6b6b6b6b-0000-4000-8000-000000000001", name: "Judge: theirs", sleeping: asleep });
        const theirs: PairResting = { tab: theirsVM.id, name: theirsVM.name, workertab: OTHER, pairid: "old-9" };
        const agents = [WORKER_VM, sleepingJudge, olderVM, otherWorker, theirsVM];
        expect(judgeChoices(agents, WORKER, "mit-thesis", [], [RESTING, older, theirs]).map((c) => c.id)).toStrictEqual(
            [OTHER]
        );
    });

    it("lists every agent as before when no resting list is given", () => {
        expect(judgeChoices([WORKER_VM, sleepingJudge], WORKER, "mit-thesis", []).map((c) => c.id)).toStrictEqual([
            JUDGE,
        ]);
    });
});

describe("pairStartData", () => {
    it("holds heavy commands and takes the default cap (0 is wavesrv's 3,000,000)", () => {
        expect(pairStartData(WORKER, JUDGE, false, false)).toStrictEqual({
            workertab: WORKER,
            judgetab: JUDGE,
            holdheavy: true,
            tokencap: 0,
            note: "",
            briefed: false,
            launched: false,
        });
    });

    it("says briefed for a judge arcterm launched with the brief as its task", () => {
        expect(pairStartData(WORKER, JUDGE, true, true).briefed).toBe(true);
    });

    it("says launched for a judge arcterm launched for the job or woke from rest, and not for a picked agent", () => {
        expect(pairStartData(WORKER, JUDGE, true, true).launched).toBe(true);
        expect(pairStartData(WORKER, JUDGE, false, true)).toStrictEqual({
            workertab: WORKER,
            judgetab: JUDGE,
            holdheavy: true,
            tokencap: 0,
            note: "",
            briefed: false,
            launched: true,
        });
        expect(pairStartData(WORKER, JUDGE, false, false).launched).toBe(false);
    });

    it("carries the reply the pair starts from, and sends no from at all for the latest reply", () => {
        expect(pairStartData(WORKER, JUDGE, false, false, "uuid-older")).toStrictEqual({
            workertab: WORKER,
            judgetab: JUDGE,
            holdheavy: true,
            tokencap: 0,
            note: "",
            briefed: false,
            launched: false,
            from: "uuid-older",
        });
        // "" is the agent's latest reply: the request is what it was before ⚖ existed
        expect("from" in pairStartData(WORKER, JUDGE, false, false, "")).toBe(false);
        expect("from" in pairStartData(WORKER, JUDGE, false, false)).toBe(false);
    });
});

describe("judgeRequestAction", () => {
    it("opens a new judge for the asking agent on the reply the request names, in its project", () => {
        expect(judgeRequestAction({ workertab: WORKER, from: "rec-42" }, [JUDGE_VM, WORKER_VM])).toStrictEqual({
            kind: "open",
            worker: WORKER_VM,
            project: "mit-thesis",
            from: "rec-42",
        });
    });

    it("says why nothing opens: an expired request, or an agent gone from the roster", () => {
        const expired = judgeRequestAction({ workertab: WORKER, from: "rec-42", expired: true }, [WORKER_VM]);
        expect(expired).toMatchObject({ kind: "toast", title: "Couldn't add a judge to Plan oracle-tightening" });
        expect(judgeRequestAction({ workertab: WORKER, from: "rec-42" }, [JUDGE_VM])).toMatchObject({
            kind: "toast",
            title: `Couldn't add a judge to ${WORKER.slice(0, 8)}`,
            message: "It is no longer on the roster.",
        });
    });
});

describe("judgeBoot", () => {
    it("is booting while the launch is pending, even though the overlay already lists the tab", () => {
        expect(judgeBoot(JUDGE, [pending(JUDGE)], [WORKER_VM, JUDGE_VM])).toBe("booting");
    });

    it("is up once its row has reported in: no pending launch and the tab on the roster", () => {
        expect(judgeBoot(JUDGE, [], [WORKER_VM, JUDGE_VM])).toBe("up");
        // another tab's launch pending is not this one's
        expect(judgeBoot(JUDGE, [pending(OTHER)], [WORKER_VM, JUDGE_VM])).toBe("up");
    });

    it("is gone when the pending launch cleared because its tab closed: it never reached the roster", () => {
        expect(judgeBoot(JUDGE, [], [WORKER_VM])).toBe("gone");
    });
});

describe("openNewJudge", () => {
    const fakeModel = () =>
        ({
            agentsAtom: atom<AgentVM[]>([WORKER_VM]),
            pendingLaunchesAtom: atom<PendingLaunch[]>([]),
            focusIdAtom: atom<string | undefined>(WORKER),
            surfaceAtom: atom("agent"),
        }) as unknown as AgentsViewModel;

    // in the order the app has it: the roster gains the row, and that is what clears the pending launch (cockpitshell.tsx's
    // usePrunePendingLaunches); a launch cleared with no row on the roster is a closed tab
    const reportIn = (m: AgentsViewModel) => {
        // the real roster atom is derived; the fake model's is a plain one
        globalStore.set(m.agentsAtom as PrimitiveAtom<AgentVM[]>, [WORKER_VM, JUDGE_VM]);
        globalStore.set(m.pendingLaunchesAtom, []);
    };
    const settle = () => new Promise<void>((r) => setTimeout(r, 0));
    const focused = (m: AgentsViewModel) => globalStore.get(m.focusIdAtom);

    beforeEach(() => {
        mocks.order.length = 0;
        globalStore.set(railCwdsAtom, { [WORKER]: "C:/wt/oracle" });
        mocks.resolveCwd.mockReset().mockResolvedValue(null);
        mocks.transcript.mockReset().mockResolvedValue({ lines: [] });
        mocks.brief.mockReset().mockImplementation(async () => {
            mocks.order.push("brief");
            return { text: "You judge the work of agent 61483cd6." };
        });
        // as the real launchAgent leaves things with focus: false: a pending launch, and the focus where it was
        mocks.launchAgent.mockReset().mockImplementation(async (m: AgentsViewModel) => {
            mocks.order.push("launch");
            globalStore.set(m.pendingLaunchesAtom, [pending(JUDGE)]);
            return JUDGE;
        });
        mocks.start.mockReset().mockImplementation(async () => {
            mocks.order.push("start");
            return { id: PAIR_ID };
        });
        mocks.loadPairs.mockReset().mockImplementation(async () => {
            mocks.order.push("list");
        });
        mocks.toast.mockReset();
        mocks.showPair.mockReset();
        globalStore.set(startingJudgesAtom, []);
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("briefs, launches the judge, and pairs only once its row has reported in", async () => {
        const model = fakeModel();
        const done = openNewJudge(model, WORKER_VM, "mit-thesis");
        await vi.waitFor(() => expect(mocks.launchAgent).toHaveBeenCalled());
        await settle();
        // still booting: nothing paired, the person still on the worker, and the judge a starting entry under it
        expect(mocks.start).not.toHaveBeenCalled();
        expect(focused(model)).toBe(WORKER);
        expect(globalStore.get(startingJudgesAtom)).toMatchObject([{ worker: WORKER, judge: JUDGE }]);

        reportIn(model);
        await done;

        // the pair is read into the list before the starting entry goes, so the line turns into the pair's in place
        expect(mocks.order).toStrictEqual(["brief", "launch", "start", "list"]);
        expect(globalStore.get(startingJudgesAtom)).toStrictEqual([]);
        expect(mocks.brief).toHaveBeenCalledWith({}, { workertab: WORKER });
        expect(mocks.launchAgent).toHaveBeenCalledWith(model, {
            runtime: "claude",
            startupCommand: "claude",
            extraArgs: ["--model", "opus"],
            task: "You judge the work of agent 61483cd6.",
            projectPath: "C:/wt/oracle",
            projectName: "mit-thesis",
            label: "Judge: Plan oracle-tightening",
            focus: false,
            env: { CLAUDE_CODE_ENTRYPOINT: "bench" },
        });
        // a judge arcterm launched for the job: briefed, and launched, so it rests when the round ends
        expect(mocks.start).toHaveBeenCalledWith({}, pairStartData(WORKER, JUDGE, true, true));
        expect(mocks.start.mock.calls[0][1]).toMatchObject({ briefed: true, launched: true });
        // nothing on screen moved: the verdict comes back folded in the worker's Chat, the line opens the conversation
        expect(focused(model)).toBe(WORKER);
        expect(mocks.showPair).not.toHaveBeenCalled();
        expect(mocks.toast).not.toHaveBeenCalled();
    });

    it("runs the judge on the Opus the worker fell back to, read off the worker's transcript", async () => {
        mocks.transcript.mockResolvedValue({
            lines: [
                JSON.stringify({ type: "assistant", message: { model: "claude-opus-5-5" } }),
                JSON.stringify({ type: "system", subtype: "model_refusal_fallback" }),
                JSON.stringify({ type: "assistant", message: { model: "claude-opus-4-8" } }),
            ],
        });
        const model = fakeModel();
        const done = openNewJudge(model, WORKER_VM, "mit-thesis");
        await vi.waitFor(() => expect(mocks.launchAgent).toHaveBeenCalled());
        reportIn(model);
        await done;
        expect(mocks.transcript).toHaveBeenCalledWith({}, { path: "C:/t/w.jsonl", maxlines: 200 });
        expect(mocks.launchAgent.mock.calls[0][1].extraArgs).toStrictEqual(["--model", "claude-opus-4-8"]);
    });

    it("starts from the chosen reply: its uuid goes on the brief and on the pair, and the latest sends none", async () => {
        const model = fakeModel();
        const done = openNewJudge(model, WORKER_VM, "mit-thesis", "uuid-older");
        await vi.waitFor(() => expect(mocks.launchAgent).toHaveBeenCalled());
        reportIn(model);
        await done;

        expect(mocks.brief).toHaveBeenCalledTimes(1);
        expect(mocks.brief).toHaveBeenCalledWith({}, { workertab: WORKER, from: "uuid-older" });
        expect(mocks.start).toHaveBeenCalledTimes(1);
        expect(mocks.start).toHaveBeenCalledWith({}, pairStartData(WORKER, JUDGE, true, true, "uuid-older"));
        expect(mocks.start.mock.calls[0][1]).toMatchObject({ from: "uuid-older", briefed: true, launched: true });
        expect(mocks.toast).not.toHaveBeenCalled();

        mocks.brief.mockClear();
        mocks.start.mockClear();
        mocks.launchAgent.mockClear();
        const second = fakeModel();
        const again = openNewJudge(second, WORKER_VM, "mit-thesis");
        await vi.waitFor(() => expect(mocks.launchAgent).toHaveBeenCalled());
        reportIn(second);
        await again;
        expect(mocks.brief.mock.calls[0][1]).toStrictEqual({ workertab: WORKER });
        expect("from" in mocks.start.mock.calls[0][1]).toBe(false);
    });

    it("shows the unknown-reply error as the add-a-judge toast and pairs nothing when the brief of a chosen reply fails", async () => {
        mocks.brief.mockReset().mockRejectedValue(new Error("no reply uuid-gone in the transcript"));
        await openNewJudge(fakeModel(), WORKER_VM, "mit-thesis", "uuid-gone");
        expect(mocks.launchAgent).not.toHaveBeenCalled();
        expect(mocks.start).not.toHaveBeenCalled();
        expect(mocks.toast).toHaveBeenCalledWith(
            expect.objectContaining({
                level: "error",
                title: "Couldn't add a judge to Plan oracle-tightening",
                message: "no reply uuid-gone in the transcript",
            })
        );
    });

    it("falls back to the folder the worker's block or transcript names, then the project's root", async () => {
        globalStore.set(railCwdsAtom, {});
        mocks.resolveCwd.mockResolvedValue("C:/from/the/block");
        const model = fakeModel();
        const done = openNewJudge(model, WORKER_VM, "mit-thesis");
        await vi.waitFor(() => expect(mocks.launchAgent).toHaveBeenCalled());
        expect(mocks.resolveCwd).toHaveBeenCalledWith("C:/t/w.jsonl", WORKER_VM.blockId);
        expect(mocks.launchAgent.mock.calls[0][1].projectPath).toBe("C:/from/the/block");
        reportIn(model);
        await done;

        mocks.launchAgent.mockClear();
        mocks.resolveCwd.mockResolvedValue(null);
        const second = fakeModel();
        const again = openNewJudge(second, WORKER_VM, "mit-thesis");
        await vi.waitFor(() => expect(mocks.launchAgent).toHaveBeenCalled());
        expect(mocks.launchAgent.mock.calls[0][1].projectPath).toBe("C:/proj/mit-thesis");
        reportIn(second);
        await again;
    });

    it("pairs nothing when the judge's tab closes before it reports in, and says so", async () => {
        const model = fakeModel();
        const done = openNewJudge(model, WORKER_VM, "mit-thesis");
        await vi.waitFor(() => expect(mocks.launchAgent).toHaveBeenCalled());
        await settle();
        // the pending launch clears because its tab is gone: the roster never listed it
        globalStore.set(model.pendingLaunchesAtom, []);
        await done;

        expect(mocks.start).not.toHaveBeenCalled();
        expect(mocks.showPair).not.toHaveBeenCalled();
        expect(mocks.toast).toHaveBeenCalledTimes(1);
        expect(mocks.toast).toHaveBeenCalledWith(
            expect.objectContaining({ level: "error", title: "The judge did not start" })
        );
    });

    it("pairs nothing when the judge never reports in, after JUDGE_BOOT_MS, and gives its tab its row back", async () => {
        vi.useFakeTimers();
        const model = fakeModel();
        const done = openNewJudge(model, WORKER_VM, "mit-thesis");
        await vi.advanceTimersByTimeAsync(1);
        expect(mocks.launchAgent).toHaveBeenCalled();
        expect(globalStore.get(startingJudgesAtom)).toHaveLength(1);

        await vi.advanceTimersByTimeAsync(JUDGE_BOOT_MS - 2);
        expect(mocks.toast).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(2);
        await done;

        expect(globalStore.get(startingJudgesAtom)).toStrictEqual([]);
        expect(mocks.start).not.toHaveBeenCalled();
        expect(mocks.toast).toHaveBeenCalledWith(
            expect.objectContaining({ level: "error", title: "The judge did not start" })
        );
    });

    it("stops listening once it has an answer: a report-in after the timeout starts nothing", async () => {
        vi.useFakeTimers();
        const model = fakeModel();
        const done = openNewJudge(model, WORKER_VM, "mit-thesis");
        await vi.advanceTimersByTimeAsync(JUDGE_BOOT_MS + 1);
        await done;
        reportIn(model);
        await vi.advanceTimersByTimeAsync(10);
        expect(mocks.start).not.toHaveBeenCalled();
    });

    it("shows the error and launches nothing when the brief cannot be read", async () => {
        mocks.brief.mockReset().mockRejectedValue(new Error("no such agent"));
        const model = fakeModel();
        await openNewJudge(model, WORKER_VM, "mit-thesis");
        expect(globalStore.get(startingJudgesAtom)).toStrictEqual([]);
        expect(mocks.launchAgent).not.toHaveBeenCalled();
        expect(mocks.start).not.toHaveBeenCalled();
        expect(mocks.toast).toHaveBeenCalledWith(
            expect.objectContaining({
                level: "error",
                title: "Couldn't add a judge to Plan oracle-tightening",
                message: "no such agent",
            })
        );
    });

    it("shows the error and pairs nothing when the launch fails", async () => {
        mocks.launchAgent.mockReset().mockRejectedValue(new Error("no active workspace"));
        await openNewJudge(fakeModel(), WORKER_VM, "mit-thesis");
        expect(mocks.start).not.toHaveBeenCalled();
        expect(mocks.toast).toHaveBeenCalledWith(
            expect.objectContaining({ level: "error", message: "no active workspace" })
        );
    });

    it("launches nothing when the worker's folder cannot be found", async () => {
        globalStore.set(railCwdsAtom, {});
        const model = fakeModel();
        await openNewJudge(model, WORKER_VM, "no-such-project");
        expect(mocks.launchAgent).not.toHaveBeenCalled();
        expect(mocks.toast).toHaveBeenCalledWith(
            expect.objectContaining({ level: "error", title: "Couldn't add a judge to Plan oracle-tightening" })
        );
    });

    it("shows the error and leaves the focus where it is when PairStart refuses", async () => {
        mocks.start.mockReset().mockRejectedValue(new Error("the judge is already in a pair"));
        const model = fakeModel();
        const done = openNewJudge(model, WORKER_VM, "mit-thesis");
        await vi.waitFor(() => expect(mocks.launchAgent).toHaveBeenCalled());
        await settle();
        reportIn(model);
        await done;

        expect(mocks.showPair).not.toHaveBeenCalled();
        expect(focused(model)).toBe(WORKER);
        expect(globalStore.get(startingJudgesAtom)).toStrictEqual([]);
        expect(mocks.toast).toHaveBeenCalledWith(
            expect.objectContaining({ level: "error", message: "the judge is already in a pair" })
        );
    });

    it("leaves the person where they went while the judge booted, and keeps two launches for one worker apart", async () => {
        const model = fakeModel();
        const done = openNewJudge(model, WORKER_VM, "mit-thesis");
        await vi.waitFor(() => expect(mocks.launchAgent).toHaveBeenCalled());
        await settle();
        globalStore.set(model.focusIdAtom, OTHER);
        // a second launch for the same worker, still before its launch
        mocks.brief.mockImplementationOnce(() => new Promise(() => {}));
        void openNewJudge(fakeModel(), WORKER_VM, "mit-thesis");
        await settle();
        expect(globalStore.get(startingJudgesAtom)).toHaveLength(2);
        reportIn(model);
        await done;

        expect(mocks.start).toHaveBeenCalledTimes(1);
        expect(focused(model)).toBe(OTHER);
        expect(mocks.showPair).not.toHaveBeenCalled();
        // the first one's entry went; the second, still briefing, keeps its own
        expect(globalStore.get(startingJudgesAtom)).toMatchObject([{ worker: WORKER }]);
        expect(globalStore.get(startingJudgesAtom)[0].judge).toBeUndefined();
    });
});

describe("pickJudge", () => {
    beforeEach(() => {
        mocks.start.mockReset().mockResolvedValue({ id: PAIR_ID });
        mocks.toast.mockReset();
        mocks.showPair.mockReset();
    });

    it("pairs with the live agent (hold on, default cap, not briefed, not launched) and opens the conversation", async () => {
        await pickJudge(WORKER_VM, JUDGE);
        expect(mocks.start).toHaveBeenCalledWith({}, pairStartData(WORKER, JUDGE, false, false));
        expect(mocks.start.mock.calls[0][1]).toMatchObject({ briefed: false, launched: false });
        expect(mocks.showPair).toHaveBeenCalledWith(PAIR_ID);
    });

    it("starts from the chosen reply: PairStart carries its uuid, and the latest sends none", async () => {
        await pickJudge(WORKER_VM, JUDGE, "uuid-older");
        expect(mocks.start).toHaveBeenCalledTimes(1);
        expect(mocks.start).toHaveBeenCalledWith({}, pairStartData(WORKER, JUDGE, false, false, "uuid-older"));
        expect(mocks.start.mock.calls[0][1]).toMatchObject({ from: "uuid-older", briefed: false, launched: false });
        expect(mocks.showPair).toHaveBeenCalledWith(PAIR_ID);

        mocks.start.mockClear();
        await pickJudge(WORKER_VM, JUDGE);
        expect("from" in mocks.start.mock.calls[0][1]).toBe(false);
    });

    it("shows the error as the add-a-judge toast and opens nothing when the chosen reply is not in the transcript", async () => {
        mocks.start.mockReset().mockRejectedValue(new Error("no reply uuid-gone in the transcript"));
        await pickJudge(WORKER_VM, JUDGE, "uuid-gone");
        expect(mocks.showPair).not.toHaveBeenCalled();
        expect(mocks.toast).toHaveBeenCalledTimes(1);
        expect(mocks.toast).toHaveBeenCalledWith(
            expect.objectContaining({
                level: "error",
                title: "Couldn't add a judge to Plan oracle-tightening",
                message: "no reply uuid-gone in the transcript",
            })
        );
    });

    it("shows the error and opens nothing when PairStart refuses", async () => {
        mocks.start.mockReset().mockRejectedValue(new Error("an agent is in at most one pair"));
        await pickJudge(WORKER_VM, JUDGE);
        expect(mocks.showPair).not.toHaveBeenCalled();
        expect(mocks.toast).toHaveBeenCalledWith(
            expect.objectContaining({
                level: "error",
                title: "Couldn't add a judge to Plan oracle-tightening",
                message: "an agent is in at most one pair",
            })
        );
    });
});

describe("wakeJudge", () => {
    beforeEach(() => {
        mocks.start.mockReset().mockResolvedValue({ id: PAIR_ID });
        mocks.toast.mockReset();
        mocks.showPair.mockReset();
    });

    it("pairs with the resting judge, unbriefed (the send of the brief wakes it) and launched (it rests again after this round), and opens the conversation", async () => {
        await wakeJudge(WORKER_VM, JUDGE);
        expect(mocks.start).toHaveBeenCalledTimes(1);
        expect(mocks.start).toHaveBeenCalledWith({}, pairStartData(WORKER, JUDGE, false, true));
        expect(mocks.start.mock.calls[0][1]).toMatchObject({
            workertab: WORKER,
            judgetab: JUDGE,
            briefed: false,
            launched: true,
        });
        expect(mocks.showPair).toHaveBeenCalledWith(PAIR_ID);
        expect(mocks.toast).not.toHaveBeenCalled();
    });

    it("starts from the chosen reply: PairStart carries its uuid, still unbriefed and launched", async () => {
        await wakeJudge(WORKER_VM, JUDGE, "uuid-older");
        expect(mocks.start).toHaveBeenCalledTimes(1);
        expect(mocks.start).toHaveBeenCalledWith({}, pairStartData(WORKER, JUDGE, false, true, "uuid-older"));
        expect(mocks.start.mock.calls[0][1]).toMatchObject({ from: "uuid-older", briefed: false, launched: true });
        expect(mocks.showPair).toHaveBeenCalledWith(PAIR_ID);
    });

    it("shows the error and opens nothing when PairStart refuses", async () => {
        mocks.start.mockReset().mockRejectedValue(new Error("that agent is gone"));
        await wakeJudge(WORKER_VM, JUDGE);
        expect(mocks.showPair).not.toHaveBeenCalled();
        expect(mocks.toast).toHaveBeenCalledWith(
            expect.objectContaining({
                level: "error",
                title: "Couldn't add a judge to Plan oracle-tightening",
                message: "that agent is gone",
            })
        );
    });
});
