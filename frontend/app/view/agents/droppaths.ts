// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The paths of the files and folders dropped from Explorer, so a drop names the file where it is instead of copying it.
// A webview `File` carries no path; WebView2 hands the dropped `File`s or `FileSystemHandle`s to the host with
// `chrome.webview.postMessageWithAdditionalObjects`, and src-tauri/src/droppaths.rs answers with their paths as the
// DROP_PATHS_EVENT of the request's id. macOS's WKWebView has no such route, but AppKit leaves the drag's items on the
// drag pasteboard, which the host reads for the page (`drag_pasteboard_paths`); they are taken only when they name the
// files the page got (dragPathsFor), and otherwise the drop is copied as before (composerattachments.ts,
// uploadsingest.ts). A page with neither (the dev browser) gets null and copies.

import { isMacOS } from "@/util/platformutil";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export const DROP_PATHS_EVENT = "drop-paths";
// the host answers within a frame or two; past this the request is lost (a host without the handler)
const REPLY_WAIT_MS = 3000;

interface DropPathsReply {
    id: string;
    paths: string[];
    error?: string | null;
}

interface WebViewBridge {
    postMessageWithAdditionalObjects?: (message: unknown, objects: ArrayLike<unknown>) => void;
}

type HandleItem = DataTransferItem & { getAsFileSystemHandle?: () => Promise<FileSystemHandle | null> };

function bridge(): WebViewBridge | null {
    return (window as unknown as { chrome?: { webview?: WebViewBridge } }).chrome?.webview ?? null;
}

const waiting = new Map<string, (reply: DropPathsReply) => void>();
let listening: Promise<unknown> | null = null;

function listenOnce(): Promise<unknown> {
    listening ??= listen<DropPathsReply>(DROP_PATHS_EVENT, (e) => {
        const settle = waiting.get(e.payload.id);
        if (settle != null) {
            waiting.delete(e.payload.id);
            settle(e.payload);
        }
    });
    return listening;
}

async function ask(post: (message: unknown) => void): Promise<string[]> {
    await listenOnce();
    const id = crypto.randomUUID();
    const reply = new Promise<DropPathsReply>((resolve, reject) => {
        const timer = setTimeout(() => {
            waiting.delete(id);
            reject(new Error("the app did not answer with the dropped files' paths"));
        }, REPLY_WAIT_MS);
        waiting.set(id, (r) => {
            clearTimeout(timer);
            resolve(r);
        });
    });
    try {
        // a string, not an object: wry's own message handler, which WebView2 calls first, fails on a message that is
        // not a string, and WebView2 then calls no handler after it, so an object never reached the host's
        post(JSON.stringify({ arcDropPaths: id }));
    } catch (err) {
        waiting.delete(id);
        throw err;
    }
    const r = await reply;
    if (r.error) {
        throw new Error(r.error);
    }
    return r.paths;
}

function trimSep(p: string): string {
    return p.replace(/[\\/]+$/, "");
}

function nameOf(p: string): string {
    return (trimSep(p).split(/[\\/]/).pop() ?? "").normalize("NFC");
}

/** The drag pasteboard's paths when they are this drop's: every dropped file's name is one of theirs, and what is left
 *  over is a folder (a trailing separator), which WebKit may hand the page no File for. Null when they belong to another
 *  drag, or the drop's files are promised ones that are on no path yet: the caller copies the files then. Names are
 *  compared NFC, as Finder's paths may come decomposed. */
export function dragPathsFor(paths: string[], names: string[]): string[] | null {
    if (paths.length === 0 || names.length === 0) {
        return null;
    }
    const left = new Map<string, number>();
    for (const n of names) {
        const k = n.normalize("NFC");
        left.set(k, (left.get(k) ?? 0) + 1);
    }
    for (const p of paths) {
        const k = nameOf(p);
        const n = left.get(k) ?? 0;
        if (n > 0) {
            left.set(k, n - 1);
        } else if (!/[\\/]$/.test(p)) {
            return null;
        }
    }
    return [...left.values()].every((n) => n === 0) ? paths : null;
}

// macOS: the drag pasteboard's paths, when they are this drop's; null (copy) when not, or when the host cannot say
async function pasteboardPaths(names: string[]): Promise<string[] | null> {
    try {
        return dragPathsFor(await invoke<string[]>("drag_pasteboard_paths"), names);
    } catch (err) {
        console.warn("drop paths: reading the drag pasteboard failed, copying the files", err);
        return null;
    }
}

/** The paths of what a drop holds: files as they are, a folder with a trailing separator. Null when this webview has no
 *  route to them (the dev browser), and the caller copies the files instead; on macOS the promise can also come back
 *  null, when the drag pasteboard does not hold this drop's files, so the caller takes what it would copy before it
 *  waits. Call it while the drop event runs: the drop's items can be read only then (the handles are taken at once; the
 *  rest waits on the host). A folder needs its FileSystemHandle, which a runtime too old to post handles refuses: then
 *  the drop's Files go, and a folder is left out. */
export function readDropPaths(dt: DataTransfer): Promise<string[] | null> | null {
    const post = bridge()?.postMessageWithAdditionalObjects;
    if (typeof post !== "function") {
        if (isMacOS() && "__TAURI_INTERNALS__" in window) {
            return pasteboardPaths(Array.from(dt.files ?? []).map((f) => f.name));
        }
        return null;
    }
    const send = (objects: unknown[]) => (message: unknown) => post.call(bridge(), message, objects);
    const items = Array.from(dt.items ?? []).filter((i) => i.kind === "file") as HandleItem[];
    const handles = items.map((i) => i.getAsFileSystemHandle?.());
    const files = Array.from(dt.files ?? []);
    return (async () => {
        if (handles.length > 0 && handles.every((h) => h != null)) {
            try {
                const got = await Promise.all(handles);
                if (got.every((h) => h != null)) {
                    const paths = await ask(send(got));
                    // a runtime that takes handles but hands none over as paths: the Files still name the files
                    if (paths.length > 0 || files.length === 0) {
                        return paths;
                    }
                }
            } catch (err) {
                console.warn("drop paths: posting the drop's handles failed, posting its files", err);
            }
        }
        return files.length === 0 ? [] : ask(send(files));
    })();
}
