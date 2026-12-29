// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Starting an agent on one of the person's other machines (peerstart.tsx): what that machine offers, the form's draft,
// and the start, which opens the new agent's page once the machine lists it.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, type PrimitiveAtom } from "jotai";
import { atomFamily } from "jotai/utils";
import { centerModeAtom } from "./agentcenter";
import type { AgentsViewModel } from "./agents";
import { peerListAtom, peerProjectAtom, peerSelAtom, readPeerList, showPeerAgent } from "./peerblockstore";

const OPTIONS_TIMEOUT_MS = 15_000;
// the machine syncs its harness config before the start (pkg/peer sendTimeout is 75 s)
const START_TIMEOUT_MS = 90_000;
// claude reports itself a few seconds after its tab opens
const LISTED_WAIT_MS = 60_000;

export type PeerStartForm = {
    options: PeerStartOptions | null;
    path: string;
    // "" is the project's own default
    model: string;
    goal: string;
    // sending: the machine has not answered; opening: it started the agent, which is not listed yet
    step: "edit" | "sending" | "opening";
    err: string;
};

/** The New agent form of each machine, null while it is shut. */
export const peerStartAtom = atomFamily(
    (_machine: string) => atom<PeerStartForm | null>(null) as PrimitiveAtom<PeerStartForm | null>
);

const said = (e: unknown) => String(e).replace(/^Error:\s*/, "");

export function editPeerStart(machine: string, change: Partial<PeerStartForm>): void {
    const cur = globalStore.get(peerStartAtom(machine));
    if (cur != null) {
        globalStore.set(peerStartAtom(machine), { ...cur, ...change });
    }
}

export function closePeerStart(machine: string): void {
    globalStore.set(peerStartAtom(machine), null);
}

/** Opens the form and reads what the machine offers; the project it starts on is the one its block is narrowed to, else
 *  the machine's first; `project` names another. */
export async function openPeerStart(machine: string, project = ""): Promise<void> {
    const draft = globalStore.get(peerStartAtom(machine));
    globalStore.set(peerStartAtom(machine), {
        options: null,
        path: "",
        model: "",
        goal: draft?.goal ?? "",
        step: "edit",
        err: "",
    });
    try {
        const options = await RpcApi.PeerStartOptionsCommand(TabRpcClient, machine, { timeout: OPTIONS_TIMEOUT_MS });
        const projects = options?.projects ?? [];
        const narrowed = project || (globalStore.get(peerProjectAtom)[machine] ?? "");
        const first = projects.find((p) => p.name === narrowed) ?? projects[0];
        editPeerStart(machine, {
            options: { ...options, projects, models: options?.models ?? [] },
            path: first?.path ?? "",
            err: first == null ? `${machine} has no projects yet.` : "",
        });
    } catch (e) {
        editPeerStart(machine, { err: said(e) });
    }
}

/** Starts the agent the form describes. A start that failed leaves the form as it was, with why. */
export async function startPeerAgent(model: Pick<AgentsViewModel, "surfaceAtom">, machine: string): Promise<void> {
    const form = globalStore.get(peerStartAtom(machine));
    const goal = form?.goal.trim() ?? "";
    if (form == null || form.step !== "edit" || form.path === "" || goal === "") {
        return;
    }
    const looking = () => [
        globalStore.get(centerModeAtom),
        globalStore.get(peerSelAtom),
        globalStore.get(model.surfaceAtom),
    ];
    const from = looking();
    editPeerStart(machine, { step: "sending", err: "" });
    let tab: string;
    try {
        const data = { machine, path: form.path, goal, model: form.model };
        tab = (await RpcApi.PeerAgentsStartCommand(TabRpcClient, data, { timeout: START_TIMEOUT_MS })).tab;
    } catch (e) {
        editPeerStart(machine, { step: "edit", err: said(e) });
        return;
    }
    editPeerStart(machine, { step: "opening" });
    const agent = await listedAgent(machine, tab);
    // the person may have closed it, and opened it for another one
    if (globalStore.get(peerStartAtom(machine))?.step === "opening") {
        closePeerStart(machine);
    }
    // a person who moved on meanwhile stays where they are: the agent is in the list
    if (agent != null && looking().every((v, i) => v === from[i])) {
        showPeerAgent(model, machine, agent);
    }
}

/** The agent of `tab` once its machine lists it; null when that takes longer than LISTED_WAIT_MS. */
function listedAgent(machine: string, tab: string): Promise<AgentInfo | null> {
    const slot = peerListAtom(machine);
    const find = () => globalStore.get(slot).agents.find((a) => a.tabid === tab) ?? null;
    return new Promise((resolve) => {
        let off = () => {};
        const end = (agent: AgentInfo | null) => {
            clearTimeout(timer);
            off();
            resolve(agent);
        };
        const timer = setTimeout(() => end(null), LISTED_WAIT_MS);
        off = globalStore.sub(slot, () => {
            const agent = find();
            if (agent != null) {
                end(agent);
            }
        });
        const now = find();
        if (now != null) {
            end(now);
        } else if (!globalStore.get(slot).live) {
            void readPeerList(machine);
        }
    });
}
