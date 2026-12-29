// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the rail of another machine's agent shows (peerrail.tsx): its changes, its folder's files, and the file opened
// from either. Everything is read from that machine and nothing is written there. A tab reads when it comes on screen and
// when its agent ended a turn or began one since (answerKey), and on Refresh: no timer.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { buildTree, type TreeNode } from "@/app/view/code/codetree";
import { atom, type PrimitiveAtom } from "jotai";
import { atomFamily, atomWithStorage } from "jotai/utils";
import type { EditFile } from "./agentsviewmodel";
import { parseGitChanges, type GitChange } from "./gitstatus";
import { answerKey } from "./peerblock";
import { NONE_OPEN, type ChangesOpen } from "./railchangesmodel";
import { parseUnifiedDiff } from "./unifieddiff";

// the machine rebuilds the agent's edits from its transcript first (pkg/peer filesTimeout is 40 s)
const FILES_TIMEOUT_MS = 45_000;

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
export type PeerTree = { tree: TreeNode[]; count: number; truncated: boolean };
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
export const peerChangesOpenAtom = atomFamily(
    (_id: string) => atom<ChangesOpen>(NONE_OPEN) as PrimitiveAtom<ChangesOpen>
);
export const peerTreeOpenAtom = atomFamily(
    (_id: string) => atom<ReadonlySet<string>>(new Set<string>()) as PrimitiveAtom<ReadonlySet<string>>
);

export const peerRailId = (machine: string, tab: string) => `${machine}:${tab}`;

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
        next = { key, data, err: String(e).replace(/^Error:\s*/, ""), reading: false };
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
    const slot = peerTreeAtom(peerRailId(machine, agent.tabid));
    const folder = agent.cwd ? `${machine}:${agent.cwd}` : "";
    const cur = globalStore.get(slot);
    const shared = folderTrees.get(folder);
    if (cur.data == null && shared != null) {
        // drawn while the agent's own read is on its way
        globalStore.set(slot, { ...cur, data: shared });
    }
    return readInto(slot, answerKey(agent), force, true, async () => {
        const { list } = await ask(machine, agent.tabid, "list");
        const files = list?.files ?? [];
        const tree = { tree: buildTree(files), count: files.length, truncated: list?.truncated === true };
        if (folder !== "") {
            folderTrees.set(folder, tree);
        }
        return tree;
    });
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

/** Opens a file of the agent's folder in the Files tab. */
export function openPeerFile(id: string, path: string): void {
    globalStore.set(peerFilePathAtom(id), path);
    globalStore.set(peerRailTabAtom, "files");
}
