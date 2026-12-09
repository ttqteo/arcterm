// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Skim highlights in Chat, the state half (chatskim.ts is the pure half). Module-level atoms, as every surface but
// Agent unmounts on a switch: the marks the skim mod keeps, read from its plugin store file with the file commands the
// other stores here use (no wshrpc command of its own); Chat's own highlight toggle, global and remembered in
// localStorage `chat.skim` (on unless it says false); and Settings → Appearance → Chat's fold switch, `chat.fold` (off
// unless it says true), which with the highlights on folds a long reply as the skim mod does in the terminal
// (useSkimFold; which replies are opened is one more atom). The toggle does not type /skim into the agent: that is the
// terminal's fold and dim, per session, and a command typed from a display toggle would add a row to the conversation.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { base64ToString, makeConnRoute } from "@/util/util";
import { atom, useAtomValue } from "jotai";
import { useContext, useMemo } from "react";
import {
    chatFold,
    hashText,
    marksByHash,
    parseFoldOn,
    parseSkimOn,
    sameMarks,
    skimFilesToRead,
    skimStoreFiles,
    type StoreStamp,
} from "./chatskim";
import { PlainMarksContext } from "./markdownmessage";
import { homeDir } from "./pathlinkroute";

const STORAGE_KEY = "chat.skim";
// the file commands are cheap, but a long reply lands as a burst of transcript appends: at most one read a second
const THROTTLE_MS = 1000;
const NO_MARKS: string[] = [];

function readOn(): boolean {
    try {
        return parseSkimOn(localStorage.getItem(STORAGE_KEY));
    } catch {
        return true;
    }
}

const onAtom = atom<boolean>(readOn());

// whether Chat draws skim highlights; writing it keeps it in localStorage
export const chatSkimOnAtom = atom(
    (get) => get(onAtom),
    (_get, set, next: boolean) => {
        set(onAtom, next);
        try {
            localStorage.setItem(STORAGE_KEY, next ? "true" : "false");
        } catch {
            // storage unavailable: the toggle holds for this session
        }
    }
);

const FOLD_KEY = "chat.fold";

function readFoldOn(): boolean {
    try {
        return parseFoldOn(localStorage.getItem(FOLD_KEY));
    } catch {
        return false;
    }
}

const foldOnAtom = atom<boolean>(readFoldOn());

// whether a long reply in Chat folds to its verdict and marked sentences (with the highlights on); kept in localStorage
export const chatFoldOnAtom = atom(
    (get) => get(foldOnAtom),
    (_get, set, next: boolean) => {
        set(foldOnAtom, next);
        try {
            localStorage.setItem(FOLD_KEY, next ? "true" : "false");
        } catch {
            // storage unavailable: the switch holds for this session
        }
    }
);

// the marks of every reply the skim mod kept, by the hash of the reply's stored text
const marksAtom = atom<Map<string, string[]>>(new Map());

// the sentences to highlight in a prose part of Chat: its stored marks while the toggle is on, else none (and none where
// marks draw plain: a bubble's window, PlainMarksContext)
export function useSkimMarks(text: string): string[] {
    const on = useAtomValue(chatSkimOnAtom) && !useContext(PlainMarksContext);
    const all = useAtomValue(marksAtom);
    return on ? (all.get(hashText(text)) ?? NO_MARKS) : NO_MARKS;
}

// the long replies opened in full, by the hash of their text; session-only, and shared by every agent's Chat so a reply
// stays open when its cell is switched away and back
const openedAtom = atom<ReadonlySet<string>>(new Set<string>());

/** A prose part as Chat draws it: with the marks to highlight, and, with skim and the fold switch both on, folded
 *  (chatFold) until it is opened. */
export function useSkimFold(text: string): {
    marks: string[];
    fold: { short: string; lines: number } | null;
    open: boolean;
    toggle: () => void;
} {
    const skimOn = useAtomValue(chatSkimOnAtom);
    const foldOn = useAtomValue(chatFoldOnAtom);
    const on = skimOn && foldOn && !useContext(PlainMarksContext);
    const marks = useSkimMarks(text);
    const opened = useAtomValue(openedAtom);
    const hash = hashText(text);
    const fold = useMemo(() => chatFold(text, marks, on), [text, marks, on]);
    const toggle = () => {
        const next = new Set(globalStore.get(openedAtom));
        if (!next.delete(hash)) {
            next.add(hash);
        }
        globalStore.set(openedAtom, next);
    };
    return { marks, fold, open: opened.has(hash), toggle };
}

// a read that failed warns once per distinct message, so a machine with no skim mod does not log on every append
const warned = new Set<string>();
function warnOnce(e: unknown): void {
    const message = e instanceof Error ? e.message : String(e);
    if (!warned.has(message)) {
        warned.add(message);
        console.warn("[chat] skim marks not read:", message);
    }
}

async function storeDir(): Promise<string> {
    // DEV only: the scenarios read a folder of their own, as the person's real home is not theirs to touch
    const dev = import.meta.env.DEV && typeof window !== "undefined" ? window.__chatSkimStoreDir : undefined;
    if (typeof dev === "string" && dev !== "") {
        return dev.replace(/[\\/]+$/, "");
    }
    const home = await homeDir();
    if (home === "") {
        throw new Error("the home folder is unknown");
    }
    return `${home.replace(/[\\/]+$/, "")}/.claude/plugins/store`;
}

// each store file's text as last read, with the size and modtime its listing gave then, by path: a file whose listing is
// unchanged is not read again (skimFilesToRead). The store is one file of some 185 KB, or a few.
const held = new Map<string, StoreStamp & { text: string }>();

// The store's file texts, in listed order, and the listing's signature. The listing is one small answer; a file is read
// only when its size or modtime moved since it was read, else its held text stands. The signature names the listing the
// texts are of: equal to the one the marks were last made under, no file moved, and nothing needs parsing. It is null when
// a file's listing carries no modtime, which cannot say that.
async function readStoreTexts(): Promise<{ texts: string[]; signature: string | null }> {
    const dir = await storeDir();
    const listed: { name: string; size: number; modtime?: number; isdir?: boolean }[] = [];
    const gen = RpcApi.RemoteListEntriesCommand(TabRpcClient, { path: dir }, { route: makeConnRoute(null) });
    for await (const chunk of gen) {
        for (const f of chunk.fileinfo ?? []) {
            listed.push({ name: f.name ?? "", size: f.size ?? 0, modtime: f.modtime, isdir: f.isdir });
        }
    }
    const names = new Set(skimStoreFiles(listed));
    const files = listed.filter((f) => names.has(f.name)).map((f) => ({ ...f, path: `${dir}/${f.name}` }));
    // a read that overlaps this one may drop or replace entries: the texts this one reuses are taken now
    const before = new Map(held);
    const toRead = new Set(
        skimFilesToRead(
            files.map((f) => ({ name: f.path, size: f.size, modtime: f.modtime })),
            before
        )
    );
    const texts = await Promise.all(
        files.map(async (f) => {
            if (!toRead.has(f.path)) {
                return before.get(f.path)!.text;
            }
            const data = await RpcApi.FileReadCommand(TabRpcClient, { info: { path: f.path } });
            const text = data?.data64 != null ? base64ToString(data.data64) : "";
            // the stamp is the listing's, taken before the read: a file written meanwhile differs from it next time and is
            // read again, never skipped on a newer text under an older stamp
            held.set(f.path, { size: f.size, modtime: f.modtime, text });
            return text;
        })
    );
    // a file the store no longer holds is dropped with its text
    const paths = new Set(files.map((f) => f.path));
    for (const path of [...held.keys()]) {
        if (!paths.has(path)) {
            held.delete(path);
        }
    }
    const signature = files.every((f) => f.modtime)
        ? files.map((f) => `${f.path}\n${f.size}\n${f.modtime}`).join("\n\n")
        : null;
    return { texts, signature };
}

// the newest read wins: a slow one that started earlier never overwrites it
let readSeq = 0;
// the listing the marks held were last made under: set only once they were, so a read that lost the race above leaves it
// for the newer one to apply
let appliedSignature: string | null = null;

async function readMarks(): Promise<void> {
    const seq = ++readSeq;
    try {
        const { texts, signature } = await readStoreTexts();
        // no file moved since the marks were made: nothing is parsed or compared
        if (signature != null && signature === appliedSignature) {
            return;
        }
        const next = marksByHash(texts);
        if (seq !== readSeq) {
            return;
        }
        appliedSignature = signature;
        // an unchanged store sets nothing, so no prose part re-renders for it
        if (!sameMarks(globalStore.get(marksAtom), next)) {
            globalStore.set(marksAtom, next);
        }
    } catch (e) {
        warnOnce(e);
    }
}

let lastRun = 0;
let trailing: ReturnType<typeof setTimeout> | null = null;

// Reads the skim store again, at most once a second, leading and trailing: a call inside the window is not dropped, it
// runs once as the window ends (several calls in one window are that one run). Called when Chat mounts and each time its
// transcript grows: the mod writes the store before the transcript line, so the newest reply's marks are there by then.
export function refreshSkimMarks(): void {
    if (trailing != null) {
        return;
    }
    const wait = lastRun + THROTTLE_MS - Date.now();
    if (wait <= 0) {
        lastRun = Date.now();
        void readMarks();
        return;
    }
    trailing = setTimeout(() => {
        trailing = null;
        lastRun = Date.now();
        void readMarks();
    }, wait);
}

declare global {
    interface Window {
        // DEV only, for the agent-chat scenario: the folder read in place of ~/.claude/plugins/store (forward slashes)
        __chatSkimStoreDir?: string;
    }
}
