// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the rail of another machine's agent shows (peerrail.tsx): its changes, its folder's files, and the file opened
// from either. Everything is read from that machine and nothing is written there. A tab reads when it comes on screen and
// when its agent ended a turn or began one since (answerKey), and on Refresh: no timer. What git ignores comes as the
// few names at its top, and a folder in it is read one level at a time, when it is opened.

import { isUnderRoot, toRel } from "@/app/cockpit/openfileroute";
import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { dirsToList, lazyDirs } from "@/app/view/code/codetree";
import { atom, type PrimitiveAtom } from "jotai";
import { atomFamily, atomWithStorage } from "jotai/utils";
import type { EditFile } from "./agentsviewmodel";
import { parseGitChanges, type GitChange } from "./gitstatus";
import { resolvePath } from "./pathlinks";
import { answerKey } from "./peerblock";
import { NONE_OPEN, type ChangesOpen } from "./railchangesmodel";
import { parseUnifiedDiff } from "./unifieddiff";

// the machine rebuilds the agent's edits from its transcript first (pkg/peer filesTimeout is 40 s)
const FILES_TIMEOUT_MS = 45_000;
const NO_DIRS: ReadonlyMap<string, PeerDir> = new Map();

export type PeerRailTab = "changes" | "files";

export const peerRailOpenAtom = atomWithStorage<boolean>("agent.peer.rail", true, undefined, {
    getOnInit: true,
}) as PrimitiveAtom<boolean>;
export const peerRailTabAtom = atomWithStorage<PeerRailTab>("agent.peer.railtab", "changes", undefined, {
    getOnInit: true,
}) as PrimitiveAtom<PeerRailTab>;

/** One read: what it brought last (kept while it is read again), and why the newest try failed. */
export type PeerRead<T> = { key: string; data: T | null; err: string; reading: boolean };

export type PeerChanges = {
    isRepo: boolean;
    branch: string;
    files: GitChange[];
    patch: EditFile[];
    truncated: boolean;
};
/** `ignored`: what git ignores, a folder ignored as a whole as one entry ending in "/". */
export type PeerTree = { files: string[]; ignored: string[]; truncated: boolean };
/** An ignored folder opened in the tree: what is directly in it, or why that could not be read. */
export type PeerDir = { entries: string[]; err: string };
/** The last download: of which file, and where its copy is or why there is none. */
export type PeerDownload = { path: string; saved: string; err: string; busy: boolean };
export type PeerFile = { kind: "text"; text: string } | { kind: "missing" | "binary" | "toolarge"; size: number };

function readSlot<T>() {
    return atomFamily(
        (_id: string) =>
            atom<PeerRead<T>>({ key: "", data: null, err: "", reading: false }) as PrimitiveAtom<PeerRead<T>>
    );
}

// all by `<machine>:<tab>`
export const peerChangesAtom = readSlot<PeerChanges>();
export const peerTreeAtom = readSlot<PeerTree>();
export const peerFileAtom = readSlot<PeerFile>();
/** The file open in the Files tab, by its path in the agent's folder; null shows the tree. */
export const peerFilePathAtom = atomFamily((_id: string) => atom<string | null>(null) as PrimitiveAtom<string | null>);
/** The line to show in that file, a new object for each ask so the same line can be asked for again. */
export const peerFileLineAtom = atomFamily(
    (_id: string) => atom<{ line: number } | null>(null) as PrimitiveAtom<{ line: number } | null>
);
export const peerDownloadAtom = atomFamily(
    (_id: string) => atom<PeerDownload | null>(null) as PrimitiveAtom<PeerDownload | null>
);
/** The ignored folders read so far, by path. */
export const peerDirsAtom = atomFamily((_id: string) => atom(NO_DIRS) as PrimitiveAtom<ReadonlyMap<string, PeerDir>>);
export const peerChangesOpenAtom = atomFamily(
    (_id: string) => atom<ChangesOpen>(NONE_OPEN) as PrimitiveAtom<ChangesOpen>
);
export const peerTreeOpenAtom = atomFamily(
    (_id: string) => atom<ReadonlySet<string>>(new Set<string>()) as PrimitiveAtom<ReadonlySet<string>>
);

export const peerRailId = (machine: string, tab: string) => `${machine}:${tab}`;

const errText = (e: unknown) => String(e).replace(/^Error:\s*/, "");

// the newest read of each slot: an older one that lands late is dropped
const latest = new Map<PrimitiveAtom<PeerRead<any>>, number>();
let seq = 0;

/** Reads into a slot unless a read under the same key stands there (`force` reads all the same, and a failed one
 *  does not stand). `keep` leaves
 *  what stood there drawn meanwhile. */
async function readInto<T>(
    slot: PrimitiveAtom<PeerRead<T>>,
    key: string,
    force: boolean,
    keep: boolean,
    read: () => Promise<T>
): Promise<void> {
    const cur = globalStore.get(slot);
    if (cur.key === key && (cur.reading || (!force && cur.err === ""))) {
        return;
    }
    const mine = ++seq;
    latest.set(slot, mine);
    const data = keep ? cur.data : null;
    globalStore.set(slot, { key, data, err: "", reading: true });
    let next: PeerRead<T>;
    try {
        next = { key, data: await read(), err: "", reading: false };
    } catch (e) {
        next = { key, data, err: errText(e), reading: false };
    }
    if (latest.get(slot) === mine) {
        latest.delete(slot);
        globalStore.set(slot, next);
    }
}

function ask(machine: string, tab: string, what: string, path?: string): Promise<CommandPeerAgentsFilesRtnData> {
    return RpcApi.PeerAgentsFilesCommand(TabRpcClient, { machine, tab, what, path }, { timeout: FILES_TIMEOUT_MS });
}

export function readPeerChanges(machine: string, agent: AgentInfo, force = false): Promise<void> {
    const slot = peerChangesAtom(peerRailId(machine, agent.tabid));
    return readInto(slot, answerKey(agent), force, true, async () => {
        const { changes, patch } = await ask(machine, agent.tabid, "changes");
        return {
            isRepo: changes?.isrepo === true,
            branch: changes?.branch ?? "",
            files: parseGitChanges(changes?.statusz ?? "", changes?.numstat ?? "").files,
            patch: parseUnifiedDiff(patch?.patch ?? "") ?? [],
            truncated: patch?.truncated === true,
        };
    });
}

// the last tree of each folder, by `<machine>:<folder>`: agents of one project share it
const folderTrees = new Map<string, PeerTree>();

export function readPeerTree(machine: string, agent: AgentInfo, force = false): Promise<void> {
    const id = peerRailId(machine, agent.tabid);
    const slot = peerTreeAtom(id);
    const folder = agent.cwd ? `${machine}:${agent.cwd}` : "";
    const cur = globalStore.get(slot);
    const shared = folderTrees.get(folder);
    if (cur.data == null && shared != null) {
        // drawn while the agent's own read is on its way
        globalStore.set(slot, { ...cur, data: shared });
    }
    return readInto(slot, answerKey(agent), force, true, async () => {
        const { list } = await ask(machine, agent.tabid, "list");
        const tree = {
            files: list?.files ?? [],
            ignored: list?.ignored ?? [],
            truncated: list?.truncated === true,
        };
        // the open folders are read before the new list is drawn, which would fold them until they came
        const dirs = new Map<string, PeerDir>();
        await readDirs(machine, agent.tabid, tree.ignored, globalStore.get(peerTreeOpenAtom(id)), dirs);
        globalStore.set(peerDirsAtom(id), dirs);
        if (folder !== "") {
            folderTrees.set(folder, tree);
        }
        return tree;
    });
}

/** Pure: everything the tree draws dimmed: what git ignores, and what the folders opened in it hold. */
export function peerIgnored(ignored: readonly string[], dirs: ReadonlyMap<string, PeerDir>): string[] {
    return [...ignored, ...[...dirs.values()].flatMap((d) => d.entries)];
}

// the folder reads on their way, by `<id>\0<folder>`: a second ask for one joins it
const dirReads = new Map<string, Promise<PeerDir>>();

function readDir(machine: string, tab: string, dir: string): Promise<PeerDir> {
    const key = `${peerRailId(machine, tab)}\0${dir}`;
    let read = dirReads.get(key);
    if (read == null) {
        read = ask(machine, tab, "dir", dir)
            .then((r) => ({ entries: r.dir ?? [], err: "" }))
            .catch((e) => ({ entries: [], err: errText(e) }))
            .finally(() => dirReads.delete(key));
        dirReads.set(key, read);
    }
    return read;
}

// reads the expanded ignored folders `into` does not hold, and those found open inside them; whether it read any
async function readDirs(
    machine: string,
    tab: string,
    ignored: readonly string[],
    expanded: ReadonlySet<string>,
    into: Map<string, PeerDir>
): Promise<boolean> {
    let any = false;
    for (;;) {
        const todo = dirsToList(expanded, lazyDirs(peerIgnored(ignored, into)), new Set(into.keys()));
        if (todo.length === 0) {
            return any;
        }
        any = true;
        const got = await Promise.all(todo.map((dir) => readDir(machine, tab, dir)));
        todo.forEach((dir, i) => into.set(dir, got[i]));
    }
}

/** Reads the ignored folders open in the tree that were not read yet, or whose read failed. */
export async function readPeerDirs(machine: string, agent: AgentInfo): Promise<void> {
    const id = peerRailId(machine, agent.tabid);
    const tree = globalStore.get(peerTreeAtom(id)).data;
    if (tree == null) {
        return;
    }
    const dirs = new Map([...globalStore.get(peerDirsAtom(id))].filter(([, d]) => d.err === ""));
    if (await readDirs(machine, agent.tabid, tree.ignored, globalStore.get(peerTreeOpenAtom(id)), dirs)) {
        globalStore.set(peerDirsAtom(id), (now) => new Map([...now, ...dirs]));
    }
}

export function readPeerFile(machine: string, agent: AgentInfo, path: string, force = false): Promise<void> {
    const slot = peerFileAtom(peerRailId(machine, agent.tabid));
    const key = `${path}\0${answerKey(agent)}`;
    // another file's text never stands under this one's name
    const same = globalStore.get(slot).key.startsWith(`${path}\0`);
    return readInto(slot, key, force, same, async () =>
        peerFileOf((await ask(machine, agent.tabid, "file", path)).file)
    );
}

/** Pure: what the page draws for a file as the machine answered. */
export function peerFileOf(f: CommandGitFileAtRefRtnData | undefined): PeerFile {
    const size = f?.size ?? 0;
    if (f == null || f.missing) {
        return { kind: "missing", size };
    }
    if (f.binary) {
        return { kind: "binary", size };
    }
    return f.toolarge ? { kind: "toolarge", size } : { kind: "text", text: f.content ?? "" };
}

/** Opens a file of the agent's folder in the Files tab, at a line when one is named. */
export function openPeerFile(id: string, path: string, line?: number): void {
    globalStore.set(peerFilePathAtom(id), path);
    globalStore.set(peerFileLineAtom(id), line == null ? null : { line });
    globalStore.set(peerRailTabAtom, "files");
    globalStore.set(peerRailOpenAtom, true);
}

/** Pure: a path the agent wrote, relative to its folder `cwd`; null for one outside it, which its machine does not read. */
export function peerRelPath(cwd: string | undefined, path: string): string | null {
    const abs = cwd ? resolvePath(cwd, path) : null;
    return abs != null && isUnderRoot(cwd, abs) ? toRel(cwd, abs) : null;
}

/** Copies a file of the agent's folder into this machine's Downloads. */
export async function downloadPeerFile(machine: string, agent: AgentInfo, path: string): Promise<void> {
    const slot = peerDownloadAtom(peerRailId(machine, agent.tabid));
    const cur = globalStore.get(slot);
    if (cur?.busy && cur.path === path) {
        return;
    }
    const mine: PeerDownload = { path, saved: "", err: "", busy: true };
    globalStore.set(slot, mine);
    let next: PeerDownload;
    try {
        const data = { machine, tab: agent.tabid, path };
        const { path: saved } = await RpcApi.PeerAgentsDownloadCommand(TabRpcClient, data, {
            timeout: FILES_TIMEOUT_MS,
        });
        next = { path, saved, err: "", busy: false };
    } catch (e) {
        next = { path, saved: "", err: errText(e), busy: false };
    }
    // another file's download began meanwhile: its state stands
    if (globalStore.get(slot) === mine) {
        globalStore.set(slot, next);
    }
}
