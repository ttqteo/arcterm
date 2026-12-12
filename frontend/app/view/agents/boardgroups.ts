// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A folder's (or By work block's) boards gathered under one fold, so a few open boards do not push the agents below
// them off the rail. Pure: it reads the rows the sidebar laid out (sidebarRows, after the hand-set order) and moves each
// segment's board rows together under a "boards" row. Board rows head an item of one row each, so moving one carries
// nothing with it.

import type { ProjectTreeRow } from "./agentsidebarmodel";

// a segment needs this many boards before its boards fold together; one board stays a plain row
export const BOARD_GROUP_MIN = 2;

type BoardRow = Extract<ProjectTreeRow, { kind: "board" }>;

/** The id a board under a Boards fold folds and opens by in the tree's fold motion (foldmotion.ts FoldCustom), apart
 *  from every folder name. */
export function boardFoldId(key: string): string {
    return `boards:${key}`;
}

/** The board's `<project>/<boardId>` key, as stageShownAtom and the unread store name it. */
export function boardRowKey(r: { boardProject: string; boardId: string }): string {
    return `${r.boardProject}/${r.boardId}`;
}

/** Pure: `rows` with each segment's boards gathered under one fold row, where its first board was. A segment is the run
 *  of rows under a folder (a "group" row, key `project:<name>`) or a By work block (a divider with a block, key
 *  `block:<key>`); the rows before either take `leadKey`. A segment with fewer than BOARD_GROUP_MIN boards is left as it
 *  is. A fold whose key is in `open` draws all its boards, one level in; a folded one draws only the board on the stage
 *  (`shown`) and those in `unread`, so neither a board in front nor a fresh drawing goes out of sight. */
export function groupBoards(
    rows: readonly ProjectTreeRow[],
    opts: { leadKey: string; open: ReadonlySet<string>; shown?: string; unread: ReadonlySet<string> }
): ProjectTreeRow[] {
    if (!rows.some((r) => r.kind === "board")) {
        return rows as ProjectTreeRow[];
    }
    const out: ProjectTreeRow[] = [];
    let seg: ProjectTreeRow[] = [];
    let segKey = opts.leadKey;
    const flush = () => {
        out.push(...groupSegment(seg, segKey, opts));
        seg = [];
    };
    for (const r of rows) {
        if (r.kind === "group") {
            flush();
            out.push(r);
            segKey = `project:${r.project}`;
        } else if (r.kind === "divider" && r.block != null) {
            flush();
            out.push(r);
            segKey = `block:${r.block.key}`;
        } else {
            seg.push(r);
        }
    }
    flush();
    return out;
}

function groupSegment(
    seg: readonly ProjectTreeRow[],
    key: string,
    opts: { open: ReadonlySet<string>; shown?: string; unread: ReadonlySet<string> }
): ProjectTreeRow[] {
    const boards = seg.filter((r): r is BoardRow => r.kind === "board");
    if (boards.length < BOARD_GROUP_MIN) {
        return [...seg];
    }
    const open = opts.open.has(key);
    const drawn = boards
        .filter((b) => open || boardRowKey(b) === opts.shown || opts.unread.has(boardRowKey(b)))
        .map((b): BoardRow => ({ ...b, group: key }));
    const fold: ProjectTreeRow = {
        kind: "boards",
        project: boards[0].project,
        key,
        count: boards.length,
        shown: drawn.length,
        open,
    };
    const out: ProjectTreeRow[] = [];
    let placed = false;
    for (const r of seg) {
        if (r.kind !== "board") {
            out.push(r);
        } else if (!placed) {
            placed = true;
            out.push(fold, ...drawn);
        }
    }
    return out;
}
