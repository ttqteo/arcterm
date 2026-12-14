// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Opening a file in a window of its own (docs/superpowers/specs/2026-12-14-file-window-design.md), from the main window:
// the host command, the `⋯` menu row, and the two targets the rows are built from, Code's and the File tab's. The
// window's page never imports this file (it imports the cockpit's toasts); it reads filewindowquery.ts.

import { pushToast } from "@/app/cockpit/notificationstore";
import type { FileRef, FileView } from "@/app/view/agents/agentrailtabs";
import type { ViewMode } from "@/app/view/code/codeclassify";
import type { DiffBase, DiffTarget } from "@/app/view/code/codedifftarget";
import { joinRepoPath } from "@/util/paths";
import { invoke } from "@tauri-apps/api/core";
import { fileWindowQuery, type FileWindowTarget, type FileWindowView } from "./filewindowquery";

/** Opens a new file window on the target (file_window.rs open_file_window), one per call. A refusal from the host (the
 *  browser app has no second window) is logged and shown as a toast, never swallowed; the promise resolves either way. */
export async function openFileWindow(t: FileWindowTarget): Promise<void> {
    try {
        await invoke<string>("open_file_window", { query: fileWindowQuery(t) });
    } catch (err) {
        console.error("open_file_window failed", err);
        pushToast({ title: "The file window did not open", message: String(err), level: "error" });
    }
}

/** The first rows of a `⋯` menu: Open in new window, and a separator under it. None without a target, which is what a
 *  background task's Live log has. */
export function fileWindowMenuItems(t: FileWindowTarget | null): ContextMenuItem[] {
    if (t == null) return [];
    return [
        { label: "Open in new window", attrs: { "data-file-new-window": "" }, click: () => void openFileWindow(t) },
        { type: "separator" },
    ];
}

/** The File tab's file as a window target, at the view the tab shows: its file, root, line and Files changed base (with
 *  the range `end`). A Live log (a temp file, nothing to read beside your work) has none. */
export function fileWindowTargetOfRef(ref: FileRef, view: FileView): FileWindowTarget | null {
    if (ref.live) return null;
    const t: FileWindowTarget = { abs: ref.abs, root: ref.root, view };
    if (ref.line != null) t.line = ref.line;
    if (ref.diff) t.diff = { ...ref.diff };
    return t;
}

/** What Code's `⋯` menu opens: the file at the view Code shows, its caret line in Source, and for a tracked file the
 *  folder and path git reads it by (a plain folder has no Diff). The PDF mode opens Source, since the built PDF is another
 *  file. The base follows Code's Diff target: against the branch base it is that base's commit, against HEAD or against
 *  disk (the stale bar's compare of an unsaved draft, which means nothing in the window) it is HEAD, "". */
export function codeFileWindowTarget(a: {
    projectPath: string;
    rel: string;
    mode: ViewMode;
    plain: boolean;
    caretLine: number | null;
    diffTarget: DiffTarget;
    diffBase: DiffBase | null;
}): FileWindowTarget {
    const view: FileWindowView = a.mode === "pdf" ? "source" : a.mode;
    const t: FileWindowTarget = { abs: joinRepoPath(a.projectPath, a.rel), root: a.projectPath, view };
    if (a.mode === "source" && a.caretLine != null) t.line = a.caretLine;
    if (!a.plain) {
        const b = a.diffBase;
        const base = a.mode === "diff" && a.diffTarget === "base" && b?.kind === "usable" ? b.sha : "";
        t.diff = { cwd: a.projectPath, rel: a.rel, base };
    }
    return t;
}
