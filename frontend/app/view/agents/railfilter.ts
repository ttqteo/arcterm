// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The rail Files tab's filter box, as rows: the files whose name holds the query, under their folders, all open.
// A query with a "/" in it is a path instead, matched against each file's whole path.
// Pure: no React, no Wave runtime. The one piece of state is a lowercased copy of the path list, memoized on that
// list's identity — the same input gives the same output, it is only computed once per listing instead of per keystroke.

import { buildTree, visibleRows, type TreeRow } from "@/app/view/code/codetree";

function baseOf(path: string): string {
    return path.slice(path.lastIndexOf("/") + 1);
}

// the query as the filter reads it: trimmed, lowercased, backslashes as "/", a leading "./" or "/" dropped
function normalize(query: string): string {
    return query
        .trim()
        .toLowerCase()
        .replace(/\\/g, "/")
        .replace(/^(\.\/|\/)+/, "");
}

// a path query matches anywhere in a path: "results/study/audit" — not only the name
export function isPathQuery(query: string): boolean {
    return normalize(query).includes("/");
}

// [start, end) of the query in a name, case-insensitively; null when it is not there or the query is blank
export function matchSpan(name: string, query: string): [number, number] | null {
    const q = query.trim().toLowerCase();
    if (q === "") {
        return null;
    }
    const at = name.toLowerCase().indexOf(q);
    return at < 0 ? null : [at, at + q.length];
}

// [start, end) of a path query in a path; a query that ends with the whole path (an absolute path pasted, or one
// starting at a folder above the tree) covers all of it
export function pathMatchSpan(path: string, query: string): [number, number] | null {
    const q = normalize(query);
    if (q === "") {
        return null;
    }
    const p = path.toLowerCase();
    const at = p.indexOf(q);
    if (at >= 0) {
        return [at, at + q.length];
    }
    return q.endsWith("/" + p) ? [0, p.length] : null;
}

// the part of a row's name to bold while filtering: the query in a file's name, or, for a path query, the stretch of
// a file's name the matched path covers
export function rowMatchSpan(row: Pick<TreeRow, "kind" | "path" | "name">, query: string): [number, number] | null {
    if (!isPathQuery(query)) {
        return matchSpan(row.name, query);
    }
    if (row.kind !== "file") {
        return null;
    }
    const span = pathMatchSpan(row.path, query);
    if (span == null) {
        return null;
    }
    const nameAt = row.path.length - row.name.length;
    const start = Math.max(span[0], nameAt);
    const end = Math.min(span[1], row.path.length);
    return start < end ? [start - nameAt, end - nameAt] : null;
}

// How many matching files the tree is built from. The first letter of a query matches most of a big repo — 20,000
// files is what the server lists at most — and every match is a row the pane lays out before the next keystroke is
// drawn, which is what made typing in the box crawl. `count` stays the true total, so the box still says how many
// there are; the next letter narrows it.
export const FILTER_ROW_CAP = 300;

// The lowercased path list and basename list, computed once per listing. Keyed by the array the caller holds, which
// is the listing's own `files`: a new listing is a new array and gets its own entry, and the old one is dropped with it.
const loweredFor = new WeakMap<readonly string[], { paths: string[]; bases: string[] }>();

function lowered(paths: readonly string[]): { paths: string[]; bases: string[] } {
    const had = loweredFor.get(paths);
    if (had != null) {
        return had;
    }
    const lower = paths.map((p) => p.toLowerCase());
    const made = { paths: lower, bases: lower.map(baseOf) };
    loweredFor.set(paths, made);
    return made;
}

// a name, not a path: typing "harn" should not list every file under a folder called obsidian_harness; a query with a
// "/" opts into the path.
// `count` is every file that matches; `shown` is how many of them the rows hold (FILTER_ROW_CAP at most).
export function filterRows(paths: readonly string[], query: string): { rows: TreeRow[]; count: number; shown: number } {
    const pathQ = normalize(query);
    // the raw query, as matchSpan reads it: what the rows bold has to be what the rows list
    const nameQ = query.trim().toLowerCase();
    if (pathQ === "" || nameQ === "") {
        return { rows: [], count: 0, shown: 0 };
    }
    const byPath = pathQ.includes("/");
    const low = lowered(paths);
    const matched: string[] = [];
    let count = 0;
    for (let i = 0; i < paths.length; i++) {
        // pathMatchSpan / matchSpan, as the test each needs: a span is built only for the rows that are drawn
        const hit = byPath
            ? low.paths[i].includes(pathQ) || pathQ.endsWith("/" + low.paths[i])
            : low.bases[i].includes(nameQ);
        if (!hit) {
            continue;
        }
        count++;
        if (matched.length < FILTER_ROW_CAP) {
            matched.push(paths[i]);
        }
    }
    const open = new Set<string>();
    for (const p of matched) {
        for (let cut = p.indexOf("/"); cut !== -1; cut = p.indexOf("/", cut + 1)) {
            open.add(p.slice(0, cut));
        }
    }
    return { rows: visibleRows(buildTree(matched), open), count, shown: matched.length };
}
