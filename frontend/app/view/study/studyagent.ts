// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The study agent (spec 2026-12-10-study-five-features-design.md, decision 5): an English tutor that opens in No folder, so
// it cannot touch code, and is always in English mode. It is launched with STUDY_AGENT_ENV set to "1" in its block's
// cmd:env, which wavesrv reads (pkg/study StudyAgentEnv, Config.StudyAgent) where it decides who gets corrected, and the
// composer's chip reads (studytogglechip.tsx), which draws the fixed pill `English · tutor` instead of the toggle.
//
// The Study header's New study agent button (studysurface.tsx) and the palette's row start it. One launch at a time: a press
// made while one is starting gets that launch's tab. Launched the way sessionideaslaunch.ts launches its agents: a sonnet
// Claude agent in No folder, its first message the task.
//
// DEV hook, for the CDP scenarios: a scenario may not open a real agent (AGENTS.md), so `__waveStudyAgentLaunch.setHook(true)`
// makes startStudyAgent record the launch and open nothing, as sessionideaslaunch.ts's hook does. `launches()` reads what was
// recorded, `clear()` forgets it. The hook is compiled out of production builds.

import { launchAgent, type LaunchAgentOpts } from "@/app/cockpit/cockpit-actions";
import { pushToast } from "@/app/cockpit/notificationstore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { runtimeStartupCommand } from "@/app/view/agents/launch";
import { HOME_NAME } from "@/app/view/agents/launcher";
import { STUDY_AGENT_ENV } from "./studytoggle";

// the mark and its reader live in studytoggle.ts, which the chat footer imports without this launcher
export { isStudyAgentEnv, STUDY_AGENT_ENV } from "./studytoggle";

/** The agent's name in the roster. */
export const STUDY_AGENT_LABEL = "English tutor";

const STUDY_AGENT_ARGS = ["--model", "sonnet"];

/** The first message of the study agent: it makes the agent the person's English tutor. Plain English, one text for every
 *  level: the level it keeps to comes from the study line arcterm adds to each message while English mode is on, which is
 *  always, for this agent. The study line also tells an agent not to correct the person's English itself, since arcterm
 *  draws the corrections under each message; so "correct gently" here means saying a sentence the right way inside the
 *  answer, not listing mistakes. */
export function tutorPrompt(): string {
    return [
        "Be my English tutor in this chat. I work in software, and I am learning English for my job.",
        "",
        "Start now: greet me in one short line, then ask me one easy question about my work or my day. Then wait for my answer.",
        "",
        "How to teach me:",
        '- Keep to my level. arcterm adds a study line to each of my messages (it starts with "The person is practicing English") that names my level and how to write for it. Short sentences and common words at the lower levels.',
        "- Answer what I said first, in a sentence or two, like a friendly colleague.",
        "- Correct me gently. arcterm already shows my mistakes under each message, so do not list them. If one matters, say my sentence the right way inside your answer, then go on.",
        "- End with one more question. Make it a little harder when I am doing well.",
        "- If I write in Vietnamese, still answer in English.",
        "- When I paste a text (an article, an email, a doc), run the /study skill on it.",
        "",
        "There is no code in this folder, so do not read or write any files.",
    ].join("\n");
}

/** What the DEV hook records of a launch. */
export type StudyAgentLaunchRecord = {
    projectPath: string;
    projectName: string;
    label: string;
    env: Record<string, string>;
    extraArgs: string[];
    task: string;
};

let hookOn = false;
const recorded: StudyAgentLaunchRecord[] = [];

// the launch still starting: a press made meanwhile waits for it instead of opening a second agent
let starting: Promise<string | null> | null = null;

const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// No folder: the empty folder an agent that belongs to no project starts in (the launcher's last row). Asked of wavesrv at each
// launch, as the launcher does: it is idempotent.
async function noFolder(): Promise<{ name: string; path: string }> {
    const rtn = await RpcApi.EnsureNoFolderCommand(TabRpcClient);
    if (!rtn?.path) {
        throw new Error("Could not set up No folder");
    }
    return { name: HOME_NAME, path: rtn.path };
}

async function launchOnce(model: AgentsViewModel): Promise<string | null> {
    try {
        const folder = await noFolder();
        const task = tutorPrompt();
        if (hookOn) {
            recorded.push({
                projectPath: folder.path,
                projectName: folder.name,
                label: STUDY_AGENT_LABEL,
                env: { [STUDY_AGENT_ENV]: "1" },
                extraArgs: [...STUDY_AGENT_ARGS],
                task,
            });
            return `hook-study-tab-${recorded.length}`;
        }
        const opts: LaunchAgentOpts = {
            runtime: "claude",
            startupCommand: runtimeStartupCommand("claude"),
            extraArgs: [...STUDY_AGENT_ARGS],
            task,
            projectPath: folder.path,
            projectName: folder.name,
            label: STUDY_AGENT_LABEL,
            env: { [STUDY_AGENT_ENV]: "1" },
        };
        return await launchAgent(model, opts);
    } catch (e) {
        pushToast({ level: "error", title: "Couldn't open the study agent", message: errText(e) });
        return null;
    }
}

/** Starts a study agent: a sonnet Claude agent in No folder, labelled English tutor, launched with ARC_STUDY_AGENT=1 and a
 *  first message that makes it the person's English tutor. Resolves to its tab, or null when it did not start (a toast says
 *  why). A press made while a launch is still starting resolves as that launch does. */
export function startStudyAgent(model: AgentsViewModel): Promise<string | null> {
    if (starting != null) {
        return starting;
    }
    const launch = launchOnce(model).finally(() => {
        starting = null;
    });
    starting = launch;
    return launch;
}

if (import.meta.env.DEV) {
    (globalThis as Record<string, unknown>).__waveStudyAgentLaunch = {
        setHook: (on: boolean) => {
            hookOn = !!on;
        },
        launches: (): StudyAgentLaunchRecord[] => recorded.map((r) => ({ ...r })),
        clear: () => {
            recorded.length = 0;
        },
    };
}
