// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The change set the per-agent views count (the card pill, the details rail, the Hub peek). A Claude agent counts only
// its own edits, rebuilt from its transcript, so other writers in a shared checkout stay out; any other agent counts
// its checkout since the session started. The Diff surface reads the same range through filesstore.ts.

import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { editsApply, shellEditsOf, type ShellEdits } from "./agentedits";
import { parseGitChanges } from "./gitstatus";
import { HISTORY_RPC_TIMEOUT_MS } from "./historyquery";

export interface AgentChanges {
    ch: CommandGitChangesRtnData;
    // the list is the agent's own edits, ch.ref..end ("" end: none yet)
    edits: boolean;
    end: string;
    // what the agent's shell calls may have changed beside that list
    shell?: ShellEdits;
}

type AgentRef = { transcriptPath?: string; runtime?: string };

// One read per agent at a time. The card, the rail and the Cockpit's own mount ask together when the page loads, and the
// backend rebuilds B and H for every ask that finds no cached answer, so concurrent asks write the same git objects: a
// Windows write of a loose object another git is renaming fails with "Permission denied". Everyone who asks while a read
// is in flight shares it; the next ask finds the backend's cache. A pill's counts read is its own read beside the full
// one; the backend holds one build per agent at a time (lockAgentEdits), so the two wait on one build, never race.
const inflight = new Map<string, Promise<unknown>>();

// A failed edits read throws: each reader already decides what an unreadable range shows.
export function readAgentChanges(cwd: string, agent: AgentRef, startTs: number | null): Promise<AgentChanges> {
    if (!editsApply(agent.runtime)) {
        return readCheckout(cwd, startTs);
    }
    return shared(`${cwd}\0${agent.transcriptPath ?? ""}`, () => readEdits(cwd, agent, startTs));
}

// What an agent card's pill counts: the same files as readAgentChanges, read for their counts alone. A Claude agent's
// B..H is asked counts-only (no branch, HEAD or upstream reads), and one with no edit of its own yet has nothing to count,
// so the checkout's read that readAgentChanges makes for its branch is skipped: null. Throws as readAgentChanges does.
export async function readAgentCounts(
    cwd: string,
    agent: AgentRef,
    startTs: number | null
): Promise<CommandGitChangesRtnData | null> {
    if (!editsApply(agent.runtime)) {
        return (await readCheckout(cwd, startTs)).ch;
    }
    return shared(`${cwd}\0${agent.transcriptPath ?? ""}\0counts`, async () => {
        const r = await readEditsRange(cwd, agent);
        if (!r.base) {
            return null;
        }
        return RpcApi.GitChangesCommand(TabRpcClient, { cwd, ref: r.base, end: r.end, countsonly: true });
    });
}

function shared<T>(key: string, read: () => Promise<T>): Promise<T> {
    const pending = inflight.get(key) as Promise<T> | undefined;
    if (pending) {
        return pending;
    }
    const p = read().finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
}

async function readCheckout(cwd: string, startTs: number | null): Promise<AgentChanges> {
    const ch = await RpcApi.GitChangesCommand(TabRpcClient, { cwd, sessionstartts: startTs ?? undefined });
    return { ch, edits: false, end: "" };
}

function readEditsRange(cwd: string, agent: AgentRef): Promise<CommandGitAgentEditsRtnData> {
    return RpcApi.GitAgentEditsCommand(
        TabRpcClient,
        { cwd, transcriptpath: agent.transcriptPath ?? "" },
        { timeout: HISTORY_RPC_TIMEOUT_MS }
    );
}

async function readEdits(cwd: string, agent: AgentRef, startTs: number | null): Promise<AgentChanges> {
    const r = await readEditsRange(cwd, agent);
    if (!r.base) {
        // no edits of its own yet: the checkout's read supplies the branch, whether this is a repository and the
        // session-start commit (`ref`, which the rail's Commits section lists from); its files are not the agent's, so
        // they are dropped. Their count stays when a shell call may have made some of them
        const { ch } = await readCheckout(cwd, startTs);
        const calls = r.bashcalls ?? 0;
        const shell =
            calls > 0 && ch.isrepo
                ? shellEditsOf(calls, parseGitChanges(ch.statusz, ch.numstat).files.length)
                : undefined;
        return { ch: { ...ch, statusz: "", numstat: "", numstaterror: undefined }, edits: true, end: "", shell };
    }
    const ch = await RpcApi.GitChangesCommand(TabRpcClient, { cwd, ref: r.base, end: r.end });
    return { ch, edits: true, end: r.end, shell: shellEditsOf(r.bashcalls ?? 0) };
}
