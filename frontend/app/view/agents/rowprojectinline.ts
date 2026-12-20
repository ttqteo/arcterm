// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { RowWhere } from "./agenttreemodel";

// What else an agent row's second line would hold besides its project (agenttree.tsx ParentRow): each part true when
// the row draws it.
export type SecondLineParts = {
    moved: boolean;
    drafted: boolean;
    ask: boolean;
    compacting: boolean;
    waitsFor: boolean;
    origin: boolean;
    brainstorm: boolean;
    model: boolean;
    branch: boolean;
    checks: boolean;
    subagents: boolean;
    tasks: boolean;
    inCouncil: boolean;
    review: boolean;
    plan: boolean; // its "N to review" chip: chunks it proposed wait on you
    queued: boolean;
    done: boolean;
    cols: boolean;
};

/**
 * Pure: whether the row's project moves to the right of its name and the second line goes, as a chat list names a
 * chat's place beside it. Only when the project is all that line would say: a board link, any other part or a figure
 * keeps the two lines, so nothing a row shows today is lost.
 */
export function projectOnFirstLine(where: RowWhere | undefined, parts: SecondLineParts): boolean {
    if (where == null || where.project === "" || where.board != null) {
        return false;
    }
    return !Object.values(parts).some(Boolean);
}
