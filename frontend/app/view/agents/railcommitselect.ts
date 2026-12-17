// frontend/app/view/agents/railcommitselect.ts
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// One commit's files on the rail's Changes tab: which commit row an agent has selected, and the read of that commit's
// file list (its first parent to it). Module atoms written through globalStore, like railcommitsstore.ts: the rail unmounts
// with its surface. The hunks are RailChangesHunks's own read of the same source (railchangesstore.ts).

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, type PrimitiveAtom } from "jotai";
import { devCommitFault } from "./changesstatus";
import { parseGitChanges, type GitChange } from "./gitstatus";
import { commitParent } from "./railchangesview";
import type { RailCommitRows } from "./railcommits";
import type { RailChangesRange } from "./railstore";

// the commit, its first parent (the empty tree for a root) and the Session / Branch choice it was made under
export interface RailCommitSelection {
    sha: string;
    parent: string;
    range: RailChangesRange;
}

// per agent, not persisted: the rail's selection is for the session, and a restart starts on the whole range
export const railCommitSelectionAtom = atom<Record<string, RailCommitSelection>>({}) as PrimitiveAtom<
    Record<string, RailCommitSelection>
>;

// the shas the Commits section lists, newest first; the uncommitted and root rows are not commits to select
export function commitShas(view: RailCommitRows): string[] {
    return view.rows.filter((r) => !r.workingTree && !r.boundary).map((r) => r.hash);
}

// What of a selection survives. It clears when the Session / Branch choice is no longer the one it was made under (the
// choice is one setting for every agent, so an agent off screen holds a stale entry until it is read) and when its sha is
// not among the listed commits any more (a rebase, an amend, pushed past the cap). `shas` null is "the commits are still
// loading": the selection stays.
export function keepRailCommit(
    selection: RailCommitSelection | undefined,
    range: RailChangesRange,
    shas: readonly string[] | null
): RailCommitSelection | undefined {
    if (selection == null || selection.range !== range) {
        return undefined;
    }
    if (shas != null && !shas.includes(selection.sha)) {
        return undefined;
    }
    return selection;
}

function putSelection(agentId: string, value: RailCommitSelection | undefined): void {
    globalStore.set(railCommitSelectionAtom, (prev) => {
        const next = { ...prev };
        if (value === undefined) {
            delete next[agentId];
        } else {
            next[agentId] = value;
        }
        return next;
    });
}

// A click on a commit row: it selects the commit, or deselects it when it is the selected one
export function toggleRailCommit(
    agentId: string,
    commit: { hash: string; parents?: string[] },
    range: RailChangesRange
): void {
    const cur = globalStore.get(railCommitSelectionAtom)[agentId];
    if (cur?.sha === commit.hash && cur.range === range) {
        putSelection(agentId, undefined);
        return;
    }
    putSelection(agentId, { sha: commit.hash, parent: commitParent(commit), range });
}

export function clearRailCommit(agentId: string): void {
    if (globalStore.get(railCommitSelectionAtom)[agentId] !== undefined) {
        putSelection(agentId, undefined);
    }
}

// the commit's file list, per agent; key is `${cwd}|${sha}`, so a state is only drawn for the commit it was read for
export type RailCommitFilesState =
    | { key: string; status: "loading" }
    | { key: string; status: "ready"; files: GitChange[] }
    | { key: string; status: "failed"; message: string };

export const railCommitFilesAtom = atom<Record<string, RailCommitFilesState>>({}) as PrimitiveAtom<
    Record<string, RailCommitFilesState>
>;

export const commitFilesKey = (cwd: string, sha: string): string => `${cwd}|${sha}`;

// a newer read of an agent's commit supersedes one still in flight
const seq = new Map<string, number>();

function putFiles(agentId: string, state: RailCommitFilesState): void {
    globalStore.set(railCommitFilesAtom, (prev) => ({ ...prev, [agentId]: state }));
}

const commitFilesRequest = (cwd: string, selection: Pick<RailCommitSelection, "sha" | "parent">) => ({
    cwd,
    ref: selection.parent,
    end: selection.sha,
    countsonly: true,
});

const warmed = new Set<string>();

// The pointer rests on a commit row: its files are read now, so the click finds them in the server's range cache (or joins
// the read under way). Asked once per commit; a failure is the click's own read to report.
export function warmRailCommitFiles(cwd: string, commit: { hash: string; parents?: string[] }): void {
    const key = commitFilesKey(cwd, commit.hash);
    if (warmed.has(key)) {
        return;
    }
    warmed.add(key);
    const request = commitFilesRequest(cwd, { sha: commit.hash, parent: commitParent(commit) });
    RpcApi.GitChangesCommand(TabRpcClient, request).catch(() => warmed.delete(key));
}

// The files of one commit, parent..sha, counts only (the server answers it from its range cache: a commit never
// changes). A ready read of the same commit is not made again; a failed one is, which is the Retry.
export async function loadRailCommitFiles(
    agentId: string,
    cwd: string,
    selection: Pick<RailCommitSelection, "sha" | "parent">
): Promise<void> {
    const key = commitFilesKey(cwd, selection.sha);
    const cur = globalStore.get(railCommitFilesAtom)[agentId];
    if (cur?.key === key && cur.status === "ready") {
        return;
    }
    const n = (seq.get(agentId) ?? 0) + 1;
    seq.set(agentId, n);
    putFiles(agentId, { key, status: "loading" });
    try {
        await devCommitFault();
        const ch = await RpcApi.GitChangesCommand(TabRpcClient, commitFilesRequest(cwd, selection));
        if (seq.get(agentId) !== n) {
            return;
        }
        if (!ch.isrepo) {
            putFiles(agentId, { key, status: "failed", message: "Not a git repository" });
            return;
        }
        putFiles(agentId, { key, status: "ready", files: parseGitChanges(ch.statusz, ch.numstat).files });
    } catch (e) {
        if (seq.get(agentId) === n) {
            const message = (e instanceof Error ? e.message : String(e ?? "")) || "The read failed with no message.";
            putFiles(agentId, { key, status: "failed", message });
        }
    }
}
