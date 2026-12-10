// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const launchAgent = vi.hoisted(() => vi.fn());
const ensureNoFolder = vi.hoisted(() => vi.fn());
const pushToast = vi.hoisted(() => vi.fn());

vi.mock("@/app/cockpit/cockpit-actions", () => ({ launchAgent: (...a: unknown[]) => launchAgent(...a) }));
vi.mock("@/app/cockpit/notificationstore", () => ({ pushToast: (...a: unknown[]) => pushToast(...a) }));
vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: { EnsureNoFolderCommand: (...a: unknown[]) => ensureNoFolder(...a) },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));

import { HOME_NAME } from "@/app/view/agents/launcher";
import { isStudyAgentEnv, startStudyAgent, STUDY_AGENT_ENV, STUDY_AGENT_LABEL, tutorPrompt } from "./studyagent";

const NO_FOLDER_PATH = "C:/Users/me/.arc/no-folder";
const model = {} as any;

beforeEach(() => {
    vi.resetAllMocks();
    ensureNoFolder.mockResolvedValue({ path: NO_FOLDER_PATH, channelid: "nf-ch" });
    launchAgent.mockResolvedValue("tab-1");
});

afterEach(() => {
    (globalThis as any).__waveStudyAgentLaunch?.setHook(false);
    (globalThis as any).__waveStudyAgentLaunch?.clear();
});

describe("STUDY_AGENT_ENV", () => {
    it("names the variable pkg/study's StudyAgentEnv names", () => {
        expect(STUDY_AGENT_ENV).toBe("ARC_STUDY_AGENT");
    });
});

describe("isStudyAgentEnv", () => {
    it("is true only for the mark set to 1", () => {
        expect(isStudyAgentEnv({ ARC_STUDY_AGENT: "1" })).toBe(true);
        expect(isStudyAgentEnv({ ARC_STUDY_AGENT: "0" })).toBe(false);
        expect(isStudyAgentEnv({ ARC_STUDY_AGENT: "" })).toBe(false);
        expect(isStudyAgentEnv({ OTHER: "1" })).toBe(false);
        expect(isStudyAgentEnv({})).toBe(false);
        expect(isStudyAgentEnv(undefined)).toBe(false);
        expect(isStudyAgentEnv(null)).toBe(false);
    });
});

describe("tutorPrompt", () => {
    const text = tutorPrompt();

    it("makes the agent the person's English tutor", () => {
        expect(text).toMatch(/English tutor/i);
    });

    it("asks it to greet, then ask one easy question about the person's work or day", () => {
        expect(text).toMatch(/greet/i);
        expect(text).toMatch(/one easy question/i);
        expect(text).toMatch(/work or my day/i);
    });

    it("keeps it to the level the study context line names", () => {
        expect(text).toMatch(/level/i);
        expect(text).toMatch(/study line/i);
    });

    it("corrects gently, without listing mistakes the study notes already draw", () => {
        expect(text).toMatch(/gently/i);
        expect(text).toMatch(/arcterm/i);
    });

    it("runs the /study skill on a pasted text", () => {
        expect(text).toContain("/study");
        expect(text).toMatch(/paste/i);
    });

    it("says there is no code in its folder", () => {
        expect(text).toMatch(/no code/i);
    });

    it("is plain English text with nothing unfilled", () => {
        expect(text).not.toContain("undefined");
        expect(text).not.toContain("null");
        expect(text.length).toBeGreaterThan(200);
        expect(text.length).toBeLessThan(2000);
        expect(tutorPrompt()).toBe(text);
    });
});

describe("startStudyAgent", () => {
    it("opens a sonnet claude agent in No folder, labelled English tutor, marked by its environment, on the tutor prompt", async () => {
        expect(await startStudyAgent(model)).toBe("tab-1");
        expect(launchAgent).toHaveBeenCalledTimes(1);
        const [m, opts] = launchAgent.mock.calls[0];
        expect(m).toBe(model);
        expect(opts).toMatchObject({
            runtime: "claude",
            startupCommand: "claude",
            extraArgs: ["--model", "sonnet"],
            projectPath: NO_FOLDER_PATH,
            projectName: HOME_NAME,
            label: "English tutor",
            env: { ARC_STUDY_AGENT: "1" },
            task: tutorPrompt(),
        });
        expect(STUDY_AGENT_LABEL).toBe("English tutor");
        expect(opts.branch).toBeUndefined();
    });

    it("asks wavesrv for No folder at each launch", async () => {
        await startStudyAgent(model);
        await startStudyAgent(model);
        expect(ensureNoFolder).toHaveBeenCalledTimes(2);
    });

    it("opens one agent for two presses made while the first is starting, and gives both its tab", async () => {
        let release!: (tab: string) => void;
        launchAgent.mockReturnValue(new Promise<string>((r) => (release = r)));
        const first = startStudyAgent(model);
        const second = startStudyAgent(model);
        release("tab-9");
        expect(await first).toBe("tab-9");
        expect(await second).toBe("tab-9");
        expect(launchAgent).toHaveBeenCalledTimes(1);
    });

    it("lets the next press start another agent once the first has started", async () => {
        expect(await startStudyAgent(model)).toBe("tab-1");
        launchAgent.mockResolvedValue("tab-2");
        expect(await startStudyAgent(model)).toBe("tab-2");
        expect(launchAgent).toHaveBeenCalledTimes(2);
    });

    it("says why on a toast, answers null, and lets the next press try again", async () => {
        launchAgent.mockRejectedValueOnce(new Error("no active workspace"));
        expect(await startStudyAgent(model)).toBeNull();
        expect(pushToast).toHaveBeenCalledTimes(1);
        expect(pushToast).toHaveBeenCalledWith(
            expect.objectContaining({ level: "error", message: expect.stringContaining("no active workspace") })
        );
        expect(await startStudyAgent(model)).toBe("tab-1");
    });

    it("gives a press made while a launch that then fails was starting the same null, with one toast", async () => {
        let fail!: (e: Error) => void;
        launchAgent.mockReturnValueOnce(new Promise<string>((_, r) => (fail = r)));
        const first = startStudyAgent(model);
        const second = startStudyAgent(model);
        fail(new Error("no active workspace"));
        expect(await first).toBeNull();
        expect(await second).toBeNull();
        expect(pushToast).toHaveBeenCalledTimes(1);
    });

    it("says on a toast when No folder cannot be set up, and opens nothing", async () => {
        ensureNoFolder.mockResolvedValue({ path: "", channelid: "" });
        expect(await startStudyAgent(model)).toBeNull();
        expect(launchAgent).not.toHaveBeenCalled();
        expect(pushToast).toHaveBeenCalledWith(expect.objectContaining({ level: "error" }));
    });

    it("says why when asking for No folder fails", async () => {
        ensureNoFolder.mockRejectedValue(new Error("wavesrv is gone"));
        expect(await startStudyAgent(model)).toBeNull();
        expect(launchAgent).not.toHaveBeenCalled();
        expect(pushToast).toHaveBeenCalledWith(
            expect.objectContaining({ message: expect.stringContaining("wavesrv is gone") })
        );
    });
});

describe("the DEV launch hook", () => {
    const hook = () => (globalThis as any).__waveStudyAgentLaunch;

    it("is there in a dev build", () => {
        expect(typeof hook()?.setHook).toBe("function");
        expect(typeof hook()?.launches).toBe("function");
        expect(typeof hook()?.clear).toBe("function");
    });

    it("records the launch and opens nothing while it is on", async () => {
        hook().setHook(true);
        const tab = await startStudyAgent(model);
        expect(tab).toEqual(expect.any(String));
        expect(launchAgent).not.toHaveBeenCalled();
        expect(hook().launches()).toEqual([
            {
                projectPath: NO_FOLDER_PATH,
                projectName: HOME_NAME,
                label: "English tutor",
                env: { ARC_STUDY_AGENT: "1" },
                extraArgs: ["--model", "sonnet"],
                task: tutorPrompt(),
            },
        ]);
    });

    it("records each press, and clear forgets them", async () => {
        hook().setHook(true);
        const a = await startStudyAgent(model);
        const b = await startStudyAgent(model);
        expect(hook().launches()).toHaveLength(2);
        expect(a).not.toBe(b);
        hook().clear();
        expect(hook().launches()).toEqual([]);
    });

    it("opens a real agent again once it is off", async () => {
        hook().setHook(true);
        hook().setHook(false);
        expect(await startStudyAgent(model)).toBe("tab-1");
        expect(launchAgent).toHaveBeenCalledTimes(1);
        expect(hook().launches()).toEqual([]);
    });
});
