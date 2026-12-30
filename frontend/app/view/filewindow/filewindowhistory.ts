// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What a file window has shown, and what it shows now (docs/superpowers/specs/2026-12-14-file-window-design.md "What the
// window shows"): the files a link followed inside it came through, with Back and Forward, each entry keeping the view
// the reader left it at. Pure: the page (filewindowapp.tsx) holds the state, this decides.

import { fileViews, type FileRef } from "@/app/view/agents/agentrailtabs";
import { hasPreview } from "@/app/view/code/codeclassify";
import { isLedgerPath } from "@/app/view/research/ledgerpath";
import { normalizeRepoPath } from "@/util/paths";
import type { FileWindowDiff, FileWindowTarget, FileWindowView } from "./filewindowquery";

/** One file the window showed. `ref` is the object the Preview keeps the reader's place under (a new one per open, as the
 *  File tab's refs are). `diff` is the base the opener carried: only the file the window opened on has one. */
export interface FileEntry {
    ref: FileRef;
    view: FileWindowView;
    diff?: FileWindowDiff;
}

export interface FileHistory {
    back: FileEntry[];
    current: FileEntry;
    forward: FileEntry[];
}

/** The entry a window opens on, from its query. */
export function entryOfTarget(t: FileWindowTarget): FileEntry {
    const ref: FileRef = { abs: t.abs, root: t.root ?? null, ...(t.line != null ? { line: t.line } : {}) };
    return { ref, view: t.view, ...(t.diff != null ? { diff: t.diff } : {}) };
}

/** The view a followed link opens: Preview for a markdown, HTML or ledger file, Source for any other (spec decision 16). An
 *  image, a PDF or a binary file shows its frame or its state block whatever this says. */
export function linkView(abs: string): FileWindowView {
    return hasPreview(abs) ? "preview" : "source";
}

/** The entry a followed link opens, with the window's current `root` and the link's line. A ledger at a line opens in
 *  Source, where the line is. */
export function linkEntry(abs: string, root: string | null, line: number | null): FileEntry {
    const view = line != null && isLedgerPath(abs) ? "source" : linkView(abs);
    return { ref: { abs, root, ...(line != null ? { line } : {}) }, view };
}

/** The entry for a file the ledger asked for: at a line it is in Source, a paper that renders included. */
export function openedEntry(abs: string, root: string | null, line?: number): FileEntry {
    const entry = linkEntry(abs, root, line ?? null);
    return line != null ? { ...entry, view: "source" } : entry;
}

export function startHistory(entry: FileEntry): FileHistory {
    return { back: [], current: entry, forward: [] };
}

function samePath(x: string, y: string): boolean {
    return normalizeRepoPath(x) === normalizeRepoPath(y);
}

/** A followed link: the file on show goes to Back and what was ahead of it is dropped. A link to the file already on show
 *  (to a line in it) is no new place to come back to: it replaces the entry and keeps its base. */
export function follow(h: FileHistory, entry: FileEntry): FileHistory {
    if (samePath(h.current.ref.abs, entry.ref.abs)) {
        return { ...h, current: { ...entry, ...(h.current.diff != null ? { diff: h.current.diff } : {}) } };
    }
    return { back: [...h.back, h.current], current: entry, forward: [] };
}

export function goBack(h: FileHistory): FileHistory {
    if (h.back.length === 0) {
        return h;
    }
    return { back: h.back.slice(0, -1), current: h.back[h.back.length - 1], forward: [h.current, ...h.forward] };
}

export function goForward(h: FileHistory): FileHistory {
    if (h.forward.length === 0) {
        return h;
    }
    return { back: [...h.back, h.current], current: h.forward[0], forward: h.forward.slice(1) };
}

/** The reader's pick of a view, kept with the entry on show. */
export function setView(h: FileHistory, view: FileWindowView): FileHistory {
    return h.current.view === view ? h : { ...h, current: { ...h.current, view } };
}

/** A file's folder and name: "C:\a\b.md" is "C:\a" and "b.md". The folder keeps its separator at a root ("C:\", "/"), so
 *  git is not run from a drive's own working directory. */
export function splitAbs(abs: string): { dir: string; name: string } {
    const i = Math.max(abs.lastIndexOf("/"), abs.lastIndexOf("\\"));
    if (i < 0) {
        return { dir: "", name: abs };
    }
    const dir = abs.slice(0, i);
    return { dir: dir === "" || /^[A-Za-z]:$/.test(dir) ? abs.slice(0, i + 1) : dir, name: abs.slice(i + 1) };
}

/** What the Diff reads: the file as git knows it (`rel` from `cwd`), the commit to measure from ("" is HEAD) and where the
 *  change ends (absent, the working copy). */
export interface DiffSource {
    cwd: string;
    rel: string;
    base: string;
    end?: string;
}

/** The base the entry's Diff reads, or null when there is none to read: the opener's base (its `cwd`, else the window's
 *  `root`); else, once `inTree` says the file's folder is a git work tree, HEAD from that folder (spec decision 4); else
 *  none (`inTree` null is not known yet). */
export function diffSource(entry: FileEntry, inTree: boolean | null): DiffSource | null {
    const d = entry.diff;
    const cwd = d == null ? null : (d.cwd ?? entry.ref.root);
    if (d != null && cwd != null) {
        return { cwd, rel: d.rel, base: d.base, ...(d.end != null ? { end: d.end } : {}) };
    }
    if (inTree === true) {
        const { dir, name } = splitAbs(entry.ref.abs);
        return { cwd: dir, rel: name, base: "" };
    }
    return null;
}

/** Whether the file's folder has to be asked about git before the window knows if it has a Diff: it has no base of its own. */
export function needsGitProbe(entry: FileEntry): boolean {
    return diffSource(entry, null) == null;
}

/** The views the switch offers: a markdown, HTML or ledger file renders (Preview) or not (Source), and a file with a base adds Diff.
 *  Any other file has nothing to choose between. */
export function windowViews(abs: string, diffable: boolean): FileWindowView[] {
    return fileViews(hasPreview(abs), diffable);
}

/** The view that shows for what the entry asked: Diff only for a file that has one (while that is not known yet it is held,
 *  so the body waits rather than flashing Source); Preview only for a file that renders; else what the entry holds. A frame
 *  or a state block replaces the view whatever this answers. */
export function shownView(asked: FileWindowView, abs: string, diff: "yes" | "no" | "pending"): FileWindowView {
    const previewable = hasPreview(abs);
    if (asked === "diff") {
        return diff !== "no" ? "diff" : previewable ? "preview" : "source";
    }
    return asked === "preview" && !previewable ? "source" : asked;
}
