// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The paths of the files and folders dropped from Explorer, so a drop names the file where it is instead of copying it.
// A webview `File` carries no path; WebView2 hands the dropped `File`s or `FileSystemHandle`s to the host with
// `chrome.webview.postMessageWithAdditionalObjects`, and src-tauri/src/droppaths.rs answers with their paths as the
// DROP_PATHS_EVENT of the request's id. macOS's WKWebView has no such route: readDropPaths is null there, and the drop
// is copied as before (composerattachments.ts, uploadsingest.ts).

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
        post({ arcDropPaths: id });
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

/** The paths of what a drop holds: files as they are, a folder with a trailing separator. Null when this webview has no
 *  route to them (macOS), and the caller copies the files instead. Call it while the drop event runs: the drop's items
 *  can be read only then (the handles are taken at once; the rest waits on the host). A folder needs its
 *  FileSystemHandle, which a runtime too old to post handles refuses: then the drop's Files go, and a folder is left out. */
export function readDropPaths(dt: DataTransfer): Promise<string[]> | null {
    const post = bridge()?.postMessageWithAdditionalObjects;
    if (typeof post !== "function") {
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
