// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Where a file path link goes (docs/superpowers/specs/2026-10-06-agent-rail-tabs-design.md): an agent's terminal or
// transcript opens it in that agent's panel, a plain terminal in the Code surface. A palette pick opens in the panel on
// show: the focused agent's, or the board's while a board owns it (railowner.ts). The model is bound at boot, because
// the terminal's link provider lives outside React.

import { pushToast } from "@/app/cockpit/notificationstore";
import { isUnderRoot } from "@/app/cockpit/openfileroute";
import { getApi } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { boardPanelAtom } from "@/app/view/boards/boardbubblesstore";
import { searchInCode } from "@/app/view/code/codestore";
import { homeFromInfo } from "@/app/view/jarvis/projectpicker";
import { fireAndForget } from "@/util/util";
import { resolveCwd } from "./agentcwdresolve";
import { openFileInPanel, openRefInCode } from "./agentrailstore";
import type { FileRef } from "./agentrailtabs";
import type { AgentsViewModel, SurfaceKey } from "./agents";
import type { AgentEntry, AgentVM } from "./agentsviewmodel";
import { liveEntriesFor } from "./livetranscriptatoms";
import type { ZedWhat } from "./pathlinkmenu";
import { knownPathMatches, knownPathTail, matchListedPath, resolvePath, transcriptCwds } from "./pathlinks";
import { boardOwnerKey, boardRoot } from "./railowner";
import { railStateAtom } from "./railstore";
import { projectorFor } from "./transcriptregistry";
import { projectRootsAtom } from "./worktreegonestore";
import { openInZed } from "./zedstore";

let boundModel: AgentsViewModel | null = null;

export function setPathLinkModel(model: AgentsViewModel | null): void {
    boundModel = model;
}

// the roster entry with a panel that a terminal block belongs to: an agent's TUI, never a plain terminal
export function panelOwnerOf(roster: AgentVM[], blockId: string): AgentVM | undefined {
    const owner = roster.find((a) => a.blockId === blockId);
    return owner != null && owner.kind !== "terminal" ? owner : undefined;
}

// the agent whose panel a palette pick opens in, or null for the Code surface
export function focusedPanelAgent(input: {
    surface: SurfaceKey;
    focusId: string | null | undefined;
    roster: AgentVM[];
    cwd: string | null | undefined;
    abs: string;
}): string | null {
    if (input.surface !== "agent" || input.focusId == null || input.cwd == null) {
        return null;
    }
    const agent = input.roster.find((a) => a.id === input.focusId);
    if (agent == null || agent.kind === "terminal") {
        return null;
    }
    return isUnderRoot(input.cwd, input.abs) ? agent.id : null;
}

// the board panel a palette pick opens in, with the root its file resolves against, or null: while a board owns the panel
// (`board`, boardbubbles.ts panelBoard) on the Agent surface, a file under its project's root
export function boardPanelPick(input: {
    surface: SurfaceKey;
    board: string | null;
    roots: ReadonlyMap<string, string>;
    abs: string;
}): { owner: string; root: string } | null {
    if (input.surface !== "agent" || input.board == null) {
        return null;
    }
    const root = boardRoot(input.board, input.roots);
    return root != null && isUnderRoot(root, input.abs) ? { owner: boardOwnerKey(input.board), root } : null;
}

function roster(model: AgentsViewModel): AgentVM[] {
    return [...globalStore.get(model.agentsAtom), ...globalStore.get(model.terminalsAtom)];
}

export function openPathFromTerminal(blockId: string, ref: FileRef): void {
    const model = boundModel;
    if (model == null) {
        return;
    }
    const owner = panelOwnerOf(roster(model), blockId);
    if (owner != null) {
        openFileInPanel(model, owner.id, ref);
        return;
    }
    fireAndForget(() => openRefInCode(model, ref));
}

// the home folder a ~ path names, asked of the server once; a failed ask is tried again next time
let home: Promise<string> | null = null;
// what that ask found, for a draw that cannot wait on it; "" until it answers
let homeFound = "";

export function homeDir(): Promise<string> {
    home ??= RpcApi.FileInfoCommand(TabRpcClient, { info: { path: "~" } })
        .then(homeFromInfo)
        .catch(() => "");
    return home.then((h) => {
        if (h === "") {
            home = null;
        }
        homeFound = h;
        return h;
    });
}

/** The home folder if `homeDir` has found it already, else "". */
export function knownHomeDir(): string {
    return homeFound;
}

// Code's Search on an agent's folder (Ctrl+Shift+F on the Agent surface and in its Files tab). A terminal opened in home
// has the cwd "~", which Code cannot list, so a leading ~ is read as the home folder first; with no home known the
// key does nothing. Any other path goes at once, so the surface switch is not held up by the ask.
export function searchFolderInCode(model: AgentsViewModel, cwd: string, query: string | null): void {
    if (cwd !== "~" && !cwd.startsWith("~/") && !cwd.startsWith("~\\")) {
        searchInCode(model, cwd, query);
        return;
    }
    fireAndForget(async () => {
        const h = await homeDir();
        if (h !== "") {
            searchInCode(model, h + cwd.slice(1), query);
        }
    });
}

export async function fileExists(abs: string): Promise<boolean> {
    try {
        const info = await RpcApi.FileInfoCommand(TabRpcClient, { info: { path: abs } });
        return info != null && !info.notfound && !info.isdir;
    } catch {
        return false;
    }
}

// the files an agent's tools named (read, edited, written), absolute and once each
export function touchedPaths(entries: AgentEntry[], cwd: string | null): string[] {
    const out = new Set<string>();
    for (const e of entries) {
        if (e.kind === "action" && e.path != null) {
            const abs = resolvePath(cwd, e.path);
            if (abs != null) {
                out.add(abs);
            }
        }
    }
    return [...out];
}

// the files in an agent's live entries (livetranscript.ts), already in memory; worked out again only when a chunk
// lands, which replaces the array
const liveTouchedMemo = new WeakMap<AgentEntry[], { cwd: string | null; paths: string[] }>();

function liveTouched(agentId: string, cwd: string | null): string[] {
    const entries = liveEntriesFor(agentId);
    if (entries == null) {
        return [];
    }
    const hit = liveTouchedMemo.get(entries);
    if (hit != null && hit.cwd === cwd) {
        return hit.paths;
    }
    const paths = touchedPaths(entries, cwd);
    liveTouchedMemo.set(entries, { cwd, paths });
    return paths;
}

// the live entries hold only the stream's window, so a path they do not explain reads the transcript, a few MB, at
// most this often per agent: the files its tools touched, and the other folders its shell worked in
const SNAPSHOT_MS = 5 * 60_000;
type Snapshot = { paths: string[]; cwds: string[] };
const NO_SNAPSHOT: Snapshot = { paths: [], cwds: [] };
const snapshots = new Map<string, { at: number; snap: Promise<Snapshot> }>();

function transcriptSnapshot(agent: AgentVM, cwd: string | null): Promise<Snapshot> {
    const path = agent.transcriptPath;
    if (!path) {
        return Promise.resolve(NO_SNAPSHOT);
    }
    const key = `${path}|${cwd ?? ""}`;
    const hit = snapshots.get(key);
    if (hit != null && Date.now() - hit.at < SNAPSHOT_MS) {
        return hit.snap;
    }
    const snap = (async (): Promise<Snapshot> => {
        try {
            // Pi's parent-linked active branch needs the complete file; other runtimes tail the recent window
            const maxlines = agent.agent === "pi" ? -1 : 2000;
            const rtn = await RpcApi.GetAgentTranscriptCommand(TabRpcClient, { path, maxlines });
            const lines = rtn.lines ?? [];
            return {
                paths: touchedPaths(projectorFor(agent.agent, path).project(lines), cwd),
                cwds: transcriptCwds(lines, cwd),
            };
        } catch {
            return NO_SNAPSHOT;
        }
    })();
    snapshots.set(key, { at: Date.now(), snap });
    return snap;
}

// a file several touched paths may name, checked on disk past this many
const TOUCHED_TRIED = 8;

// the one of several files that is on this disk: a session moved between machines names a file by the other
// machine's path too, and a file it touched may since have been moved away
async function oneOnDisk(found: string[]): Promise<string | null> {
    if (found.length <= 1) {
        return found[0] ?? null;
    }
    const tried = found.slice(0, TOUCHED_TRIED);
    const present = await Promise.all(tried.map(fileExists));
    const there = tried.filter((_, i) => present[i]);
    return there.length === 1 ? there[0] : null;
}

// the one file an agent touched that a relative path it named is the tail of: from its live entries when they have it,
// else from its transcript
async function touchedMatch(agent: AgentVM, cwd: string | null, path: string): Promise<string | null> {
    if (knownPathTail(path) == null) {
        return null;
    }
    const live = liveTouched(agent.id, cwd);
    const hit = await oneOnDisk(knownPathMatches(path, live));
    if (hit != null) {
        return hit;
    }
    return oneOnDisk(knownPathMatches(path, [...live, ...(await transcriptSnapshot(agent, cwd)).paths]));
}

// for a terminal block's path link: the file the block's agent touched that the path names from another folder than
// its cwd; nothing for a plain terminal
export function touchedPathForBlock(blockId: string, cwd: string | null, path: string): Promise<string | null> {
    const model = boundModel;
    const owner = model == null ? undefined : panelOwnerOf(roster(model), blockId);
    return owner == null ? Promise.resolve(null) : touchedMatch(owner, cwd, path);
}

// the shell folders a path is tried under, past the agent's own: the most recent few (its cwds and the folders its
// commands cd'd into), checked at once, so a click asks about a handful
const SHELL_CWDS_TRIED = 12;

// a path an agent named: under its working directory, else the one file it touched that the path is the tail of, else
// under a folder its shell cd'd into (it named the path from there, after an ls it ran)
async function locateAgentPath(agent: AgentVM, cwd: string | null, path: string): Promise<string | null> {
    const home = await homeDir();
    const abs = resolvePath(cwd, path, home);
    if (abs != null && (await fileExists(abs))) {
        return abs;
    }
    const known = await touchedMatch(agent, cwd, path);
    if (known != null && (await fileExists(known))) {
        return known;
    }
    if (knownPathTail(path) == null) {
        return null;
    }
    const tried = (await transcriptSnapshot(agent, cwd)).cwds
        .slice(0, SHELL_CWDS_TRIED)
        .map((dir) => resolvePath(dir, path, home))
        .filter((p): p is string => p != null);
    const present = await Promise.all(tried.map(fileExists));
    const there = tried.find((_, i) => present[i]);
    if (there != null) {
        return there;
    }
    return cwd == null ? null : listedMatch(cwd, path);
}

// a git walk of a big repo takes well over 10s on a cold disk cache
const LIST_TIMEOUT_MS = 30_000;

// the one file in the repo at cwd that a path is the tail of: the listing wavesrv kept from the last walk (the Files tab
// and Code keep one), else a fresh one. An agent names a file it read through a shell command by its end
// (`sed -n 1,40p apps/portal/content/handbook/parsers/development.md`, then handbook/parsers/development.md), and
// none of its tools touched it
async function listedMatch(cwd: string, path: string): Promise<string | null> {
    const found = async (files: string[] | undefined): Promise<string | null> => {
        const hit = matchListedPath(path, cwd, files ?? []);
        return hit != null && (await fileExists(hit)) ? hit : null;
    };
    try {
        const kept = await RpcApi.GitListFilesCommand(TabRpcClient, { cwd, cached: true });
        const hit = kept.cached ? await found(kept.files) : null;
        if (hit != null) {
            return hit;
        }
        const fresh = await RpcApi.GitListFilesCommand(TabRpcClient, { cwd }, { timeout: LIST_TIMEOUT_MS });
        return await found(fresh.files);
    } catch {
        return null;
    }
}

// a transcript's link: resolved against the agent's working directory, checked, then opened in its panel
export async function openAgentPath(agent: AgentVM, path: string, line?: number): Promise<void> {
    const model = boundModel;
    if (model == null) {
        return;
    }
    const cwd = await resolveCwd(agent.transcriptPath, agent.blockId);
    const abs = await locateAgentPath(agent, cwd, path);
    if (abs == null) {
        pushToast({ title: `File not found: ${path}`, message: "", level: "warn" });
        return;
    }
    openFileInPanel(model, agent.id, { abs, root: cwd, ...(line != null ? { line } : {}) });
}

// a transcript link's Show in Explorer: the file it names, found as a click finds it, selected in the file manager
export async function revealAgentPath(agent: AgentVM, path: string): Promise<void> {
    const cwd = await resolveCwd(agent.transcriptPath, agent.blockId);
    const abs = await locateAgentPath(agent, cwd, path);
    if (abs == null) {
        pushToast({ title: `File not found: ${path}`, message: "", level: "warn" });
        return;
    }
    getApi().revealPath(abs);
}

// a transcript link's Zed rows: the file at its line in the window of the agent's folder, that folder alone, or the
// file's change. The file is found as a click finds it
export async function zedAgentPath(agent: AgentVM, what: ZedWhat, path: string, line?: number): Promise<void> {
    const cwd = await resolveCwd(agent.transcriptPath, agent.blockId);
    const folder = cwd == null ? null : resolvePath(null, cwd, await homeDir());
    if (what === "folder") {
        if (folder == null) {
            pushToast({ title: "The agent's folder is not known", message: "", level: "warn" });
            return;
        }
        await openInZed({ kind: "folder", folder });
        return;
    }
    const abs = await locateAgentPath(agent, cwd, path);
    if (abs == null) {
        pushToast({ title: `File not found: ${path}`, message: "", level: "warn" });
        return;
    }
    const r = await openInZed(
        what === "file"
            ? { kind: what, path: abs, ...(folder != null ? { folder } : {}), ...(line != null ? { line } : {}) }
            : { kind: what, path: abs }
    );
    if (r.notRepo) {
        repoKnown.set(repoKey(agent, path), false);
    }
}

// whether the file each link names is in a git repository, as far as a check found, per agent: a link's menu reads it
// when it opens and greys Show change in Zed for a file outside any
const repoKnown = new Map<string, boolean>();

function repoKey(agent: AgentVM, path: string): string {
    return `${agent.id}\n${path}`;
}

export function knownInRepo(agent: AgentVM, path: string): boolean | null {
    return repoKnown.get(repoKey(agent, path)) ?? null;
}

// checks whether the file a link names is in a git repository, found as a click finds it, and keeps the answer; null
// when the link does not resolve or git cannot tell
export async function checkInRepo(agent: AgentVM, path: string): Promise<boolean | null> {
    const cwd = await resolveCwd(agent.transcriptPath, agent.blockId);
    const abs = await locateAgentPath(agent, cwd, path);
    if (abs == null) {
        return null;
    }
    const cut = Math.max(abs.lastIndexOf("/"), abs.lastIndexOf("\\"));
    try {
        // maxbytes 1: git names the file's size at HEAD and reads none of it
        const r = await RpcApi.GitFileAtRefCommand(TabRpcClient, {
            cwd: abs.slice(0, cut + 1),
            ref: "HEAD",
            path: abs.slice(cut + 1),
            maxbytes: 1,
        });
        repoKnown.set(repoKey(agent, path), r.isrepo);
        return r.isrepo;
    } catch (e) {
        console.warn(`checking whether ${abs} is in a git repository:`, e);
        return null;
    }
}

// a palette pick: the panel on show when the Agent surface shows it and the file is under its folder. That is the board's
// while a board owns the panel (the focused agent's is not on show then), else the focused agent's
export function openInFocusedPanel(model: AgentsViewModel, abs: string, line?: number): boolean {
    const at = line != null ? { line } : {};
    const board = globalStore.get(boardPanelAtom(model));
    if (board != null) {
        const pick = boardPanelPick({
            surface: globalStore.get(model.surfaceAtom),
            board,
            roots: globalStore.get(projectRootsAtom),
            abs,
        });
        if (pick != null) {
            openFileInPanel(model, pick.owner, { abs, root: pick.root, ...at });
        }
        return pick != null;
    }
    const cwd = globalStore.get(railStateAtom)?.cwd ?? null;
    const agentId = focusedPanelAgent({
        surface: globalStore.get(model.surfaceAtom),
        focusId: globalStore.get(model.focusIdAtom),
        roster: globalStore.get(model.agentsAtom),
        cwd,
        abs,
    });
    if (agentId == null) {
        return false;
    }
    openFileInPanel(model, agentId, { abs, root: cwd, ...at });
    return true;
}
