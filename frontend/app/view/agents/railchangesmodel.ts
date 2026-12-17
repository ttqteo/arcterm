// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure: what the rail's Changes tab draws: every changed file in one scroll, by folder, each a block of its hunks.
// Ported from the kaeltran16 fork's workspace-pane Changes tab (workspacechangesmodel.ts there); the file list is the
// rail's own (railStateAtom, or the branch view's), so the tab, the Overview list and the header chip count the same
// files.

import type { FinishedRange, LandedTask } from "./agentdiffnav";
import { fileTotals } from "./agentrailmodel";
import type { DiffLine, EditFile } from "./agentsviewmodel";
import type { GitChange } from "./gitstatus";

export type ChangesBody = "loading" | "hunks" | "binary" | "whitespace" | "toolarge" | "empty";
// label null: a new file's hunk, which draws no label row
export interface ChangesHunk {
    label: string | null;
    newStart: number;
    rows: DiffLine[];
    // how many of its first rows were opened from the fold above it (railfolds.ts): the change starts after them
    lead?: number;
}
export interface ChangesFile {
    change: GitChange;
    name: string;
    letter: string;
    isNew: boolean;
    body: ChangesBody;
    hunks: ChangesHunk[];
}
// dir is the parent directory path without a trailing slash; "" is the repo root
export interface ChangesGroup {
    dir: string;
    count: string;
    files: ChangesFile[];
}

const HUNK_HEAD = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/;
const NEW_FILE_STATUSES = ["A", "?"];

// a removed row's number is the old side's, so only an added or context row can be the cited line
export function isCitedRow(row: DiffLine, cited: number | null | undefined): boolean {
    return cited != null && row.sign !== "-" && row.newNo === cited;
}

export function splitHunks(lines: DiffLine[], isNew: boolean): ChangesHunk[] {
    const hunks: ChangesHunk[] = [];
    for (const line of lines) {
        if (line.hunk) {
            const m = HUNK_HEAD.exec(line.text);
            const newStart = Number(m?.[2] ?? 0);
            const context = (m?.[3] ?? "").trim();
            const lineNo = newStart === 0 ? Number(m?.[1] ?? 0) : newStart;
            hunks.push({ label: isNew ? null : context || `line ${lineNo}`, newStart, rows: [] });
        } else {
            // a new file's rows are plain numbered code: no sign, so DiffRow adds no tint
            const row = isNew ? { sign: "" as const, text: line.text, newNo: line.newNo } : line;
            hunks[hunks.length - 1]?.rows.push(row);
        }
    }
    return hunks;
}

function bodyOf(
    entry: EditFile | undefined,
    hunks: ChangesHunk[],
    o: { pastCut: boolean; ignoreWs: boolean }
): ChangesBody {
    if (entry?.binary) {
        return "binary";
    }
    if (hunks.length > 0) {
        return "hunks";
    }
    if (entry == null && o.pastCut) {
        return "toolarge";
    }
    return o.ignoreWs ? "whitespace" : "empty";
}

function changesFile(
    change: GitChange,
    entry: EditFile | undefined,
    patch: EditFile[] | null,
    o: { pastCut: boolean; ignoreWs: boolean }
): ChangesFile {
    const isNew = NEW_FILE_STATUSES.includes(change.status);
    const hunks = entry ? splitHunks(entry.lines, isNew) : [];
    return {
        change,
        name: change.path.slice(change.path.lastIndexOf("/") + 1),
        letter: isNew ? "A" : change.status,
        isNew,
        body: patch == null ? "loading" : bodyOf(entry, hunks, o),
        hunks,
    };
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

// where a file sits in the patch: git writes the tracked diff by path, then the untracked files by path
const patchOrder = (path: string, status: string | undefined) => `${status === "?" ? 1 : 0}:${path}`;

// root files first, then one group per parent directory by path, files by name; patch is null while the first read
// is pending
export function changesGroups(
    files: GitChange[],
    patch: EditFile[] | null,
    o: { truncated: boolean; ignoreWs: boolean }
): ChangesGroup[] {
    const entries = new Map((patch ?? []).map((e) => [e.path, e]));
    // the cap cuts at a whole file, so a file with no entry is past the cut only when it would follow the last entry;
    // one before it was left out by git itself (-w drops a whitespace-only file)
    const statuses = new Map(files.map((f) => [f.path, f.status]));
    const last = (patch ?? [])
        .map((e) => patchOrder(e.path, statuses.get(e.path)))
        .reduce((a, b) => (b > a ? b : a), "");
    const pastCut = (c: GitChange) => o.truncated && patchOrder(c.path, c.status) > last;
    const dirs = new Map<string, ChangesFile[]>();
    for (const change of files) {
        const dir = change.path.includes("/") ? change.path.slice(0, change.path.lastIndexOf("/")) : "";
        const list = dirs.get(dir) ?? [];
        list.push(
            changesFile(change, entries.get(change.path), patch, { pastCut: pastCut(change), ignoreWs: o.ignoreWs })
        );
        dirs.set(dir, list);
    }
    return [...dirs.entries()]
        .sort(([a], [b]) => byText(a, b))
        .map(([dir, list]) => ({
            dir,
            count: fileTotals(list.map((f) => f.change)).count,
            files: list.sort((a, b) => byText(a.name, b.name)),
        }));
}

// a file absent from open is closed. stepOpened is the file a step opened, which the next step into another file
// closes; a file the user opens or closes by any means is theirs, so it is never the remembered one
export interface ChangesOpen {
    open: Record<string, boolean>;
    stepOpened: string | null;
}

export const NONE_OPEN: ChangesOpen = { open: {}, stepOpened: null };

export function isFileOpen(s: ChangesOpen, path: string): boolean {
    return s.open[path] ?? false;
}

export function anyFileOpen(s: ChangesOpen, paths: string[]): boolean {
    return paths.some((p) => isFileOpen(s, p));
}

function setOpen(s: ChangesOpen, paths: string[], value: boolean, forget: boolean): ChangesOpen {
    const open = { ...s.open };
    for (const p of paths) {
        open[p] = value;
    }
    return { open, stepOpened: forget ? null : s.stepOpened };
}

export function toggleFile(s: ChangesOpen, path: string): ChangesOpen {
    return setOpen(s, [path], !isFileOpen(s, path), s.stepOpened === path);
}

export function openFile(s: ChangesOpen, path: string): ChangesOpen {
    return setOpen(s, [path], true, s.stepOpened === path);
}

export function toggleFolder(s: ChangesOpen, paths: string[]): ChangesOpen {
    return setOpen(s, paths, !anyFileOpen(s, paths), s.stepOpened != null && paths.includes(s.stepOpened));
}

export function toggleAll(s: ChangesOpen, paths: string[]): ChangesOpen {
    return setOpen(s, paths, !anyFileOpen(s, paths), true);
}

export function stepInto(s: ChangesOpen, path: string): ChangesOpen {
    let next = s;
    if (s.stepOpened != null && s.stepOpened !== path) {
        next = setOpen(s, [s.stepOpened], false, true);
    }
    return isFileOpen(next, path) ? next : { open: { ...next.open, [path]: true }, stepOpened: path };
}

// a group's closed files run together as one list box; an open file breaks the run as its own card
export type ChangesSegment = { kind: "list"; files: ChangesFile[] } | { kind: "card"; file: ChangesFile };

export function changesSegments(files: ChangesFile[], s: ChangesOpen): ChangesSegment[] {
    const segs: ChangesSegment[] = [];
    for (const file of files) {
        const last = segs.at(-1);
        if (isFileOpen(s, file.change.path)) {
            segs.push({ kind: "card", file });
        } else if (last?.kind === "list") {
            last.files.push(file);
        } else {
            segs.push({ kind: "list", files: [file] });
        }
    }
    return segs;
}

// the most files the Changes tab draws. Each row is layout the window pays for on every render: a branch measured
// from an old base listed 15,434 files and froze the window for over a minute (2026-12-16). The bar still counts
// every file, and a line under the last row names the rest and opens them on the Diff surface.
export const CHANGES_DRAW_MAX = 200;

// the groups cut to their first max files in display order; hidden is how many were left out. A cut folder keeps its
// own count, which is the folder's, not the rows drawn
export function capChangesGroups(groups: ChangesGroup[], max: number): { groups: ChangesGroup[]; hidden: number } {
    const out: ChangesGroup[] = [];
    let left = max;
    let hidden = 0;
    for (const g of groups) {
        if (left <= 0) {
            hidden += g.files.length;
        } else if (g.files.length <= left) {
            out.push(g);
            left -= g.files.length;
        } else {
            out.push({ ...g, files: g.files.slice(0, left) });
            hidden += g.files.length - left;
            left = 0;
        }
    }
    return { groups: out, hidden };
}

// every hunk of every file in display order, closed files included, so the counter's total holds as files toggle
export function hunkWalk(groups: ChangesGroup[]): { path: string; hunk: number }[] {
    return groups.flatMap((g) => g.files.flatMap((f) => f.hunks.map((_, hunk) => ({ path: f.change.path, hunk }))));
}

// 1-based, 0 = none yet; wraps at both ends
export function stepHunk(at: number, total: number, dir: "next" | "previous"): number {
    if (total === 0) {
        return 0;
    }
    if (dir === "next") {
        return at >= total ? 1 : at + 1;
    }
    return at <= 1 ? total : at - 1;
}

const SHORT_SHA = 7;

// the line over a finished row's list: the commit it was read from, set apart as `commit`, and, when the list is only
// the files the task's run sealed, why it has no diffs. Undefined for a row with no commit to read
export function finishedNote(range: FinishedRange): { before: string; commit?: string; after: string } | undefined {
    if (range.kind === "verified") {
        return {
            before: "The run's changes at ",
            commit: range.commit.slice(0, SHORT_SHA),
            after: `, the commit round ${range.round} verified.`,
        };
    }
    if (range.kind === "commit") {
        const ids = range.landed.map((t) => t.id);
        return {
            before: "From commit ",
            commit: range.commit.slice(0, SHORT_SHA),
            after:
                ids.length > 1 ? `, which landed ${ids.join(" → ")} together. ${range.taskId}'s own files first.` : ".",
        };
    }
    if (range.kind !== "sealed") {
        return undefined;
    }
    const without = "so these are the files its run recorded, without their diffs.";
    if (range.why === "unmerged") {
        return { before: `${range.taskId}'s lane has not landed yet, ${without}`, after: "" };
    }
    if (range.why === "unrecorded") {
        return { before: `No commit was recorded for ${range.taskId}'s lane, ${without}`, after: "" };
    }
    return {
        before: "Commit ",
        commit: (range.commit ?? "").slice(0, SHORT_SHA),
        after: ` can't be read in this repository, so these are the files ${range.taskId}'s run recorded, without their diffs.`,
    };
}

export type EndedChangesBody = "skeleton" | "sealed" | "commit";

// what an ended row's Changes body draws. `filesLoading` is the row's run object still on its first load, so the files
// its run sealed are not known yet: that is the skeleton, never "No changes" for a task that changed files. A commit or
// verified range draws the commit's own list (read from git, so it needs no run; once the run loads it splits the
// task's own files from the rest). `unread` is nothing read for the rail yet, `range` the finished row's, if read for
// this row. A row that is not a finished row has no range: its sealed files.
export function endedChangesBody(o: {
    filesLoading: boolean;
    finished: boolean;
    unread: boolean;
    range: FinishedRange["kind"] | undefined;
}): EndedChangesBody {
    const sealed = o.filesLoading ? "skeleton" : "sealed";
    if (!o.finished) {
        return sealed;
    }
    if (o.range == null) {
        // read, but not for this row (a render between a switch and its read, or a read that found no run): the sealed
        // files, as a row has always drawn them; nothing read at all yet is the skeleton
        return o.unread ? "skeleton" : sealed;
    }
    return o.range === "commit" || o.range === "verified" ? "commit" : sealed;
}

// the other tasks of the lane a done task's commit landed, which "Also in this commit" names
export function otherLanded(range: FinishedRange): LandedTask[] {
    return range.kind === "commit" ? range.landed.filter((t) => t.id !== range.taskId) : [];
}

// a done task's commit lists its own files first (the ones its run sealed), then the rest as "Also in this commit"; a
// commit holding none of its sealed files lists them all as its own, with nothing to set apart
export function splitFinished(files: GitChange[], own: string[]): { own: GitChange[]; also: GitChange[] } {
    const mine = new Set(own);
    const first = files.filter((f) => mine.has(f.path));
    return first.length === 0 ? { own: files, also: [] } : { own: first, also: files.filter((f) => !mine.has(f.path)) };
}
