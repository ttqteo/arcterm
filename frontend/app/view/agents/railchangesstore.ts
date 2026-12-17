// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The rail's Changes tab state (ported from the kaeltran16 fork's workspacechangesstore.ts): the change set's patch
// (one read, for the focused agent, as the rail's is), the list the tab shows now, and per agent the open files (with
// the one a step opened) and the change counter's position, so both survive the tab unmounting when another tab shows
// and a switch to another agent. A file's unmodified lines opened in the tab (railfolds.ts) are kept per agent as well, with
// the file's text, which is read only when the first of them is opened.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, type PrimitiveAtom } from "jotai";
import type { EditFile } from "./agentsviewmodel";
import { MAX_DIFF_BYTES } from "./diffcontentstore";
import { ignoreWsAtom } from "./diffoptions";
import type { GitChange } from "./gitstatus";
import {
    capChangesGroups,
    CHANGES_DRAW_MAX,
    changesGroups,
    hunkWalk,
    isFileOpen,
    NONE_OPEN,
    openFile,
    stepHunk,
    stepInto,
    toggleAll,
    toggleFile,
    toggleFolder,
    type ChangesGroup,
    type ChangesHunk,
    type ChangesOpen,
} from "./railchangesmodel";
import { openFold, textMatches, type Fold, type Revealed } from "./railfolds";
import { fileLines, parseUnifiedDiff } from "./unifieddiff";

// above the server's 10 s git timeout, so a slow read fails with git's message rather than the 5 s rpc default's
export const PATCH_RPC_TIMEOUT_MS = 15_000;

// what a patch is read against: the folder, the base ("" is HEAD) and, for an agent's edits, the end commit. The
// session list and the branch view read different ones, so a patch is only drawn under the source it was read for.
export interface ChangesSource {
    cwd: string;
    ref: string;
    end: string;
}

export const sourceKey = (s: ChangesSource): string => `${s.cwd}\0${s.ref}\0${s.end}`;

// files null: the first read is pending, or it failed
export interface ChangesPatch {
    agentId: string;
    key: string;
    files: EditFile[] | null;
    truncated: boolean;
    // whether the read hid whitespace, so a file it left without hunks reads as whitespace-only
    ignoreWs: boolean;
    failure?: string;
}

export const changesPatchAtom = atom<ChangesPatch | null>(null) as PrimitiveAtom<ChangesPatch | null>;

// the list the Changes tab is drawing, set while it is mounted: the keys walk it, and decline with none
export interface ChangesShown {
    agentId: string;
    key: string;
    files: GitChange[];
}

export const changesShownAtom = atom<ChangesShown | null>(null) as PrimitiveAtom<ChangesShown | null>;

// a scroll the tab owes: n differs on every request, so a second step to the same hunk scrolls again
export interface ChangesScroll {
    path: string;
    hunk: number;
    n: number;
}

function perAgent<T>(init: T): (agentId: string) => PrimitiveAtom<T> {
    const atoms = new Map<string, PrimitiveAtom<T>>();
    return (agentId) => {
        let a = atoms.get(agentId);
        if (a == null) {
            a = atom(init) as PrimitiveAtom<T>;
            atoms.set(agentId, a);
        }
        return a;
    };
}

export const changesOpenAtom = perAgent<ChangesOpen>(NONE_OPEN);
// 1-based, 0 = no step yet
export const changesAtAtom = perAgent<number>(0);
export const changesScrollAtom = perAgent<ChangesScroll | null>(null);

// guards against an older read overwriting a newer one, as the rail's loadSeq does
let readSeq = 0;
let scrollSeq = 0;

// a re-read of the same agent and source keeps its rows until the new ones land; anything else blanks them
export async function loadChangesPatch(agentId: string, cwd: string, ref: string, end = ""): Promise<void> {
    const seq = ++readSeq;
    const key = sourceKey({ cwd, ref, end });
    const ignoreWs = globalStore.get(ignoreWsAtom);
    const prev = globalStore.get(changesPatchAtom);
    if (prev?.agentId !== agentId || prev.key !== key) {
        globalStore.set(changesPatchAtom, { agentId, key, files: null, truncated: false, ignoreWs });
    }
    try {
        const rtn = await RpcApi.GitPatchCommand(
            TabRpcClient,
            { cwd, ref, end: end || undefined, ignorews: ignoreWs },
            { timeout: PATCH_RPC_TIMEOUT_MS }
        );
        if (seq !== readSeq) {
            return;
        }
        globalStore.set(changesPatchAtom, {
            agentId,
            key,
            files: parseUnifiedDiff(rtn.patch) ?? [],
            truncated: rtn.truncated ?? false,
            ignoreWs,
        });
    } catch (e) {
        if (seq === readSeq) {
            globalStore.set(changesPatchAtom, {
                agentId,
                key,
                files: null,
                truncated: false,
                ignoreWs,
                failure: (e instanceof Error ? e.message : String(e ?? "")) || "The read failed with no message.",
            });
        }
    }
}

// the rail blanked for another agent's read: the next read starts from nothing, and any in flight is dropped
export function clearChangesPatch(): void {
    readSeq++;
    globalStore.set(changesPatchAtom, null);
}

// what the tab draws for the agent: its listed files, with the patch only when the loaded one is this agent's and was
// read for the same source
export function changesGroupsFor(
    agentId: string,
    key: string,
    files: GitChange[],
    patch: ChangesPatch | null
): ChangesGroup[] {
    const own = patch?.agentId === agentId && patch.key === key ? patch : null;
    return changesGroups(files, own?.files ?? null, {
        truncated: own?.truncated ?? false,
        ignoreWs: own?.ignoreWs ?? false,
    });
}

// the groups the tab draws, cut at CHANGES_DRAW_MAX files, and how many files that left out. The tab and the change
// counter's keys both walk these, so a step never lands on a file the tab did not draw
export function drawnChangesGroups(
    agentId: string,
    key: string,
    files: GitChange[],
    patch: ChangesPatch | null
): { groups: ChangesGroup[]; hidden: number } {
    return capChangesGroups(changesGroupsFor(agentId, key, files, patch), CHANGES_DRAW_MAX);
}

// A file's opened folds: the text they come from and how much of each is open, for the source the text was read for.
export interface ChangesFolds {
    key: string;
    lines: string[] | null;
    revealed: Revealed;
    busy: number | null;
    failed: { fold: number; message: string } | null;
}

const NO_FOLDS: Readonly<Record<string, ChangesFolds>> = {};
export const changesFoldsAtom = perAgent<Readonly<Record<string, ChangesFolds>>>(NO_FOLDS);

// what is open in a file now: nothing once the list reads another source, or the file no longer is the text it came from
export function liveFolds(folds: ChangesFolds | undefined, key: string, hunks: ChangesHunk[]): ChangesFolds | null {
    if (folds == null || folds.key !== key) {
        return null;
    }
    return folds.lines == null || textMatches(hunks, folds.lines) ? folds : null;
}

const STALE_TEXT = "The file no longer matches this diff. Try again.";

// the new side of a file's diff: the file on disk, or its copy at the source's end commit
async function readNewSide(source: ChangesSource, path: string): Promise<string[] | string> {
    const r = await RpcApi.GitFileAtRefCommand(
        TabRpcClient,
        { cwd: source.cwd, ref: source.end, path, worktree: source.end === "" || undefined, maxbytes: MAX_DIFF_BYTES },
        { timeout: PATCH_RPC_TIMEOUT_MS }
    );
    if (r.binary) {
        return "The file is binary.";
    }
    if (r.toolarge) {
        return "The file is larger than 2 MB.";
    }
    if (r.missing || !r.isrepo) {
        return "The file is gone.";
    }
    return fileLines(r.content ?? "");
}

// Opens more of a fold. The first one in a file reads its text. Text that is not what the patch was made of (the agent
// edited the file since) opens nothing: it says so, and the patch is read again.
export async function openChangesFold(
    agentId: string,
    source: ChangesSource,
    path: string,
    hunks: ChangesHunk[],
    fold: Fold
): Promise<void> {
    const a = changesFoldsAtom(agentId);
    const key = sourceKey(source);
    const put = (f: ChangesFolds) => globalStore.set(a, { ...globalStore.get(a), [path]: f });
    const now = liveFolds(globalStore.get(a)[path], key, hunks);
    if (now?.busy != null) {
        return;
    }
    const revealed = now?.revealed ?? {};
    let lines = now?.lines ?? null;
    if (lines == null) {
        put({ key, lines, revealed, busy: fold.id, failed: null });
        let failure: string | null = null;
        try {
            const got = await readNewSide(source, path);
            if (typeof got === "string") {
                failure = got;
            } else if (textMatches(hunks, got)) {
                lines = got;
            } else {
                failure = STALE_TEXT;
            }
        } catch (e) {
            failure = e instanceof Error ? e.message : String(e);
        }
        // the list went to another source while this read ran
        if (globalStore.get(a)[path]?.key !== key) {
            return;
        }
        if (lines == null) {
            put({ key, lines, revealed, busy: null, failed: { fold: fold.id, message: failure ?? STALE_TEXT } });
            const shown = globalStore.get(changesPatchAtom);
            if (failure === STALE_TEXT && shown?.agentId === agentId && shown.key === key) {
                await loadChangesPatch(agentId, source.cwd, source.ref, source.end);
            }
            return;
        }
    }
    const next = openFold(fold, hunks.length, lines.length, revealed[fold.id]);
    put({ key, lines, revealed: { ...revealed, [fold.id]: next }, busy: null, failed: null });
}

function updateOpen(agentId: string, f: (s: ChangesOpen) => ChangesOpen): void {
    const a = changesOpenAtom(agentId);
    globalStore.set(a, f(globalStore.get(a)));
}

export function isChangesFileOpen(agentId: string, path: string): boolean {
    return isFileOpen(globalStore.get(changesOpenAtom(agentId)), path);
}

export function toggleChangesFile(agentId: string, path: string): void {
    updateOpen(agentId, (s) => toggleFile(s, path));
}

export function openChangesFile(agentId: string, path: string): void {
    updateOpen(agentId, (s) => openFile(s, path));
}

// paths: the folder's listed files
export function toggleChangesFolder(agentId: string, paths: string[]): void {
    updateOpen(agentId, (s) => toggleFolder(s, paths));
}

// paths: every listed file
export function toggleAllChangesFiles(agentId: string, paths: string[]): void {
    updateOpen(agentId, (s) => toggleAll(s, paths));
}

// one step of the change counter over every hunk the tab shows, in display order; false, and no change, with the tab
// not showing this agent or nothing to walk
export function stepChangesHunk(agentId: string, dir: "next" | "previous"): boolean {
    const shown = globalStore.get(changesShownAtom);
    if (shown == null || shown.agentId !== agentId) {
        return false;
    }
    const walk = hunkWalk(
        drawnChangesGroups(agentId, shown.key, shown.files, globalStore.get(changesPatchAtom)).groups
    );
    if (walk.length === 0) {
        return false;
    }
    const at = stepHunk(Math.min(globalStore.get(changesAtAtom(agentId)), walk.length), walk.length, dir);
    const target = walk[at - 1];
    updateOpen(agentId, (s) => stepInto(s, target.path));
    globalStore.set(changesAtAtom(agentId), at);
    globalStore.set(changesScrollAtom(agentId), { ...target, n: ++scrollSeq });
    return true;
}
