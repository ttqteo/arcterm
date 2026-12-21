// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the Agent panel's Files tree renames and deletes (railtreepane.tsx's row menu, F2 and the Delete key), and what
// its delete confirm says. Pure: railfiledropstore.ts writes to disk.

import type { TreeRow } from "@/app/view/code/codetree";
import { dragPaths, type RailTreeState } from "./railtree";

export interface RailTarget {
    rel: string; // repo-relative, no trailing "/"
    isDir: boolean;
}

// What an action on `path` acts on: the visible selected rows when `path` is one of them, as a drag carries
// (dragPaths), otherwise `path` alone. Whatever sits under a folder that is also a target is left out: the folder takes
// it with it, and acting on it again would only fail.
export function railTargets(s: RailTreeState, rows: readonly TreeRow[], path: string): RailTarget[] {
    const all = dragPaths(s, rows, path).map((p) => ({ rel: p.replace(/\/$/, ""), isDir: p.endsWith("/") }));
    const dirs = all.filter((t) => t.isDir).map((t) => t.rel);
    return all.filter((t) => !dirs.some((d) => d !== t.rel && t.rel.startsWith(`${d}/`)));
}

export function deleteLabel(n: number): string {
    return n <= 1 ? "Delete" : `Delete ${n} Items`;
}

const NAMES_SHOWN = 5;

// The tree knows nothing of git's status for a row, so the confirm says only what is always true: what is committed
// stays in git history, and what is not (or a folder that is no repository, `plain`) is gone for good.
export function deleteConfirm(targets: readonly RailTarget[], plain: boolean): { title: string; message: string } {
    const undo = plain
        ? "This folder is not a git repository, so deleting cannot be undone."
        : "What is committed stays in git history; anything not committed cannot be got back.";
    if (targets.length === 1) {
        const t = targets[0];
        return {
            title: t.isDir ? "Delete folder" : "Delete file",
            message: t.isDir ? `Delete "${t.rel}" and everything inside it? ${undo}` : `Delete "${t.rel}"? ${undo}`,
        };
    }
    const names = targets.slice(0, NAMES_SHOWN).map((t) => (t.isDir ? `${t.rel}/` : t.rel));
    const more = targets.length - names.length;
    return {
        title: `Delete ${targets.length} items`,
        message: `Delete ${names.join(", ")}${more > 0 ? ` and ${more} more` : ""}? ${undo}`,
    };
}

// The path `rel` takes when renamed to `name`, in the same folder
export function renamedRel(rel: string, name: string): string {
    const cut = rel.lastIndexOf("/");
    return cut === -1 ? name : `${rel.slice(0, cut)}/${name}`;
}

export function parentDir(rel: string): string {
    const cut = rel.lastIndexOf("/");
    return cut === -1 ? "" : rel.slice(0, cut);
}
