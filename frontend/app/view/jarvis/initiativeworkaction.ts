// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Work on an initiative: go to the agent already open on it, else start one in the initiative's project with
// the "where are we" prompt, named after the initiative and linked to it. The Brief row, its `w` key and the
// palette's ctrl+enter all run this, so they cannot disagree about which of the two happens. An initiative with
// no project asks for one first (initiativeprojectpicker.tsx), keeps it, then goes on with the same launch.

import { launchAgent } from "@/app/cockpit/cockpit-actions";
import { pushToast } from "@/app/cockpit/notificationstore";
import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { harnessesAtom, harnessPreferenceAtom, resolveDefaultRuntime } from "@/app/view/agents/harnessstore";
import { composeStartupCommand, runtimeStartupCommand, type Runtime } from "@/app/view/agents/launch";
import { naFlagsAtom } from "@/app/view/agents/naflagsstore";
import { projectsAtom } from "@/app/view/agents/projectsstore";
import { atom, type PrimitiveAtom } from "jotai";
import { effortDetailAtom, loadEffortDetail } from "./effortstore";
import {
    chunkPrompt,
    dueChunkPrompt,
    openAgentFor,
    planIdeaPrompt,
    projectPathFor,
    workOnPrompt,
} from "./initiativework";
import { openAddress, openTarget } from "./openref";

// the harness a Brief launch falls back to when none is preferred and the catalog has not loaded yet
const FALLBACK_RUNTIME: Runtime = "claude";

export interface WorkOnTarget {
    oref: string; // "effort:<oid>"
    title: string;
    project?: string;
    lastnote?: EffortLastNote;
}

// "plan" is an idea's Plan it: the same launch, asking for chunks instead of where things stand; { due } asks
// for what a chunk that came due says to do; { chunk } is the chunk panel's Work on this chunk
export type WorkAsk = "work" | "plan" | { due: string } | { chunk: string };

// the launch waiting on a project: set when Work on meets an initiative with none, read by the picker the cockpit
// root mounts, since the palette and Needs you start a launch from any surface. A null ask only sets the project:
// the sheet's "+ Project" on an initiative with none, which starts no agent.
type ProjectAsk = { target: WorkOnTarget; ask: WorkAsk | null };
export const projectAskAtom = atom<ProjectAsk | null>(null) as PrimitiveAtom<ProjectAsk | null>;

export function pickInitiativeProject(target: WorkOnTarget): void {
    globalStore.set(projectAskAtom, { target, ask: null });
}

export async function workOnInitiative(model: AgentsViewModel, e: WorkOnTarget, ask: WorkAsk = "work"): Promise<void> {
    const oid = e.oref.replace(/^effort:/, "");
    const open = openAgentFor(oid, globalStore.get(model.agentsAtom));
    if (open != null) {
        await openTarget(model, { kind: "agent", tabId: open.id });
        return;
    }
    const projectPath = projectPathFor(e.project, globalStore.get(projectsAtom));
    if (projectPath === "" && !e.project) {
        globalStore.set(projectAskAtom, { target: e, ask });
        return;
    }
    if (projectPath === "") {
        pushToast({
            title: `No folder for the project “${e.project}”`,
            message: "Register the project so an agent knows where to start.",
            level: "error",
            action: { label: "Register project", run: () => globalStore.set(model.newProjectOpenAtom, true) },
        });
        return;
    }
    const pref = globalStore.get(harnessPreferenceAtom).route?.runtime ?? "";
    const runtime = (resolveDefaultRuntime(pref, globalStore.get(harnessesAtom)) || FALLBACK_RUNTIME) as Runtime;
    try {
        await launchAgent(model, {
            runtime,
            // the flags New Agent remembers (e.g. skip permissions) apply here too
            startupCommand: composeStartupCommand(
                runtimeStartupCommand(runtime),
                runtime,
                globalStore.get(naFlagsAtom)[runtime] ?? {}
            ),
            task:
                ask === "plan"
                    ? planIdeaPrompt(e.title, oid)
                    : ask === "work"
                      ? workOnPrompt(e.title, oid, e.lastnote)
                      : "chunk" in ask
                        ? chunkPrompt(e.title, oid, ask.chunk)
                        : dueChunkPrompt(e.title, oid, ask.due),
            projectPath,
            projectName: e.project!,
            label: e.title,
            effortORef: e.oref,
        });
    } catch (err) {
        pushToast({
            title: `Couldn't start an agent on “${e.title}”`,
            message: err instanceof Error ? err.message : String(err),
            level: "error",
        });
    }
}

// The conductor's tab is made by wavesrv: the roster learns of it from the tab's own update, which can land after the
// start returns (as a workflow scan's agent does, palette-scan.ts). Past this wait the open goes on without it.
const CONDUCTOR_TAB_WAIT_MS = 15_000;

// Resolves once the agents or terminals roster holds the tab (the router counts either, openref.ts loadAgent), at once
// when it already does, or after timeoutMs without it. Never rejects; the subscriptions and the timer are gone on every
// path.
function waitForRosterTab(model: AgentsViewModel, tabId: string, timeoutMs: number): Promise<void> {
    const up = () =>
        globalStore.get(model.agentsAtom).some((a) => a.id === tabId) ||
        globalStore.get(model.terminalsAtom).some((a) => a.id === tabId);
    if (up()) {
        return Promise.resolve();
    }
    return new Promise((resolve) => {
        const unsubs: Array<() => void> = [];
        const timer = setTimeout(finish, timeoutMs);
        function finish() {
            clearTimeout(timer);
            unsubs.forEach((unsub) => unsub());
            resolve();
        }
        const check = () => {
            if (up()) {
                finish();
            }
        };
        unsubs.push(globalStore.sub(model.agentsAtom, check), globalStore.sub(model.terminalsAtom, check));
    });
}

// Run autonomously: Arc claims the initiative's conductor record and opens the conductor's tab (EffortAutoCommand),
// and the person lands on that tab, where its kickoff begins. The head's button and the palette's row both run this.
// A refusal is an EC-CONDUCTOR-… string that says why and what to do, so it is the toast's message as it stands.
export async function runAutonomously(model: AgentsViewModel, e: { oref: string; title: string }): Promise<void> {
    let tabId: string;
    try {
        const rtn = await RpcApi.EffortAutoCommand(TabRpcClient, { effortoid: e.oref.replace(/^effort:/, "") });
        tabId = rtn.tabid;
    } catch (err) {
        pushToast({
            title: `Couldn't run “${e.title}” autonomously`,
            message: err instanceof Error ? err.message : String(err),
            level: "error",
        });
        return;
    }
    // the head reads the cached initiative to hide its button while a conductor is up; a freshness no cached entry
    // can meet makes the read go to the server. A failed read leaves the next load to catch up: the conductor is up.
    void loadEffortDetail(e.oref, Number.MAX_SAFE_INTEGER).catch(() => {});
    await waitForRosterTab(model, tabId, CONDUCTOR_TAB_WAIT_MS);
    await openAddress(model, `agent:${tabId}`);
}

// Work on from a due chunk's row in Needs you. The row carries only the initiative's oref and the chunk, so the
// initiative is read for its title and project first; the rest is workOnInitiative's, an open agent included.
export async function workOnDueChunk(model: AgentsViewModel, effortORef: string, chunk: string): Promise<void> {
    try {
        await loadEffortDetail(effortORef);
    } catch (err) {
        pushToast({
            title: "Couldn't read the initiative",
            message: err instanceof Error ? err.message : String(err),
            level: "error",
        });
        return;
    }
    const e = globalStore.get(effortDetailAtom).get(effortORef);
    if (e == null) {
        return;
    }
    await workOnInitiative(model, { oref: effortORef, title: e.title, project: e.project }, { due: chunk });
}
