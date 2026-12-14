// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What a file window shows, as the query of its page (filewindow.html?abs=...): the one contract the openers in the main
// window (openfilewindow.ts), the window's page and the host share (docs/superpowers/specs/2026-12-14-file-window-design.md).
// The page imports this file, so it holds types and pure helpers only: nothing of the cockpit.

export type FileWindowView = "preview" | "source" | "diff";

/** The base a file window's Diff reads, as the File tab's `FileRef.diff` carries it: `rel` the path git knows the file by
 *  (relative to `cwd`, else to the target's `root`), `base` the commit to measure from ("" is HEAD), `end` the commit a
 *  range ends at (an agent's own edits), absent for the working copy. */
export interface FileWindowDiff {
    rel: string;
    base: string;
    cwd?: string;
    end?: string;
}

export interface FileWindowTarget {
    abs: string;
    root?: string | null;
    line?: number;
    view: FileWindowView;
    diff?: FileWindowDiff;
}

/** What the page tells the main window when you press Open in Code: the window's file, raised there at its line. */
export interface FileWindowOpenCode {
    abs: string;
    root: string | null;
    line?: number;
}

/** The Tauri event a file window emits for Open in Code, and the main window's bridge listens for. */
export const FILE_WINDOW_OPEN_CODE_EVENT = "filewindow:open-code";

const VIEWS: readonly FileWindowView[] = ["preview", "source", "diff"];

function isLine(n: unknown): n is number {
    return typeof n === "number" && Number.isSafeInteger(n) && n > 0;
}

/** The target as a query string, without the `?`. A field is written only when it is set: a null or empty root, a base
 *  that is HEAD ("") and a line that is not a positive integer say nothing. */
export function fileWindowQuery(t: FileWindowTarget): string {
    const q = new URLSearchParams();
    q.set("abs", t.abs);
    if (t.root) q.set("root", t.root);
    if (isLine(t.line)) q.set("line", String(t.line));
    q.set("view", t.view);
    if (t.diff) {
        q.set("rel", t.diff.rel);
        if (t.diff.base) q.set("base", t.diff.base);
        if (t.diff.cwd) q.set("cwd", t.diff.cwd);
        if (t.diff.end) q.set("end", t.diff.end);
    }
    return q.toString();
}

/** The target a page's `location.search` names, or null when it names no file. The host's own parameters (`pinned`,
 *  `frame`) are not part of it. An unknown view reads as Source; a line that is not a positive integer is dropped; there
 *  is a `diff` only with a `rel` to diff. */
export function parseFileWindowQuery(search: string): FileWindowTarget | null {
    const q = new URLSearchParams(search);
    const abs = q.get("abs");
    if (!abs) return null;
    const view = q.get("view");
    const t: FileWindowTarget = {
        abs,
        view: VIEWS.find((v) => v === view) ?? "source",
    };
    const root = q.get("root");
    if (root) t.root = root;
    const rawLine = q.get("line");
    if (rawLine != null && /^[1-9]\d*$/.test(rawLine)) {
        const line = Number(rawLine);
        if (isLine(line)) t.line = line;
    }
    const rel = q.get("rel");
    if (rel) {
        const diff: FileWindowDiff = { rel, base: q.get("base") ?? "" };
        const cwd = q.get("cwd");
        if (cwd) diff.cwd = cwd;
        const end = q.get("end");
        if (end) diff.end = end;
        t.diff = diff;
    }
    return t;
}
