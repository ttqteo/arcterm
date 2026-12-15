// frontend/app/view/agents/railchangesview.ts
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pure: what the rail's Changes tab is showing, as one value. The tab reads a diff three ways (the agent's session, the
// branch from its merge base to the tree, one commit), and each way answers the same three questions: what to read
// (ChangesSource), which review subject its Reviewed ticks belong to, and which diff pair a line comment made there is
// anchored on. Keeping the answers here is what lets the tab, its ticks and its comments agree, and lets the Diff
// surface's own store hold them (diffcomments.ts, reviewmarks.ts).

import { pairRefsFor, type DiffPairRefs } from "./diffcontent";
import { defaultRangeFor, rangeKey, type DiffRange } from "./diffscope";
import type { ChangesSource } from "./railchangesstore";
import type { ReviewSubject } from "./reviewmarks";

// git's empty tree: what a root commit is read against, as it has no parent
export const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

export type RailChangesView =
    // ref..end is the agent's session (a Claude agent's edits end at their synthetic commit, "" is the tree); range is the
    // Diff-surface range that list is, which names its review subject
    | { kind: "session"; cwd: string; ref: string; end: string; range: DiffRange }
    // the merge base to the working tree; base is the default branch's name and branch the agent's own
    | { kind: "branch"; cwd: string; mergeBase: string; base: string; branch: string }
    // one commit, read against its first parent
    | { kind: "commit"; cwd: string; sha: string; parent: string };

// A commit is read against its first parent, as the Diff surface's `sha^`; a root commit against the empty tree.
// SHA-256 repositories are not handled (their empty tree has another id).
export function commitParent(c: { parents?: string[] }): string {
    return c.parents?.[0] || EMPTY_TREE;
}

// The range the rail's Session view reads. The rail always reads a Claude agent's edits and any other agent's session,
// so this is defaultRangeFor with no choice: the Diff surface's per-agent range choice (diffrangechoice.ts) would put
// an edits list's fingerprints under `session:<id>`.
export function sessionRangeFor(agentId: string, runtime: string | undefined): DiffRange {
    return defaultRangeFor({ kind: "agent", id: agentId, runtime });
}

export function viewSource(v: RailChangesView): ChangesSource {
    switch (v.kind) {
        case "session":
            return { cwd: v.cwd, ref: v.ref, end: v.end };
        case "branch":
            return { cwd: v.cwd, ref: v.mergeBase, end: "" };
        case "commit":
            return { cwd: v.cwd, ref: v.parent, end: v.sha };
    }
}

// `${cwd}|${key}`, the shape reviewSubjectFor writes. Session and commit are the Diff surface's own subjects, so a tick
// in one place shows in the other; the branch's is the rail's alone (`branchtree:`, no rangeKey has that prefix),
// because the rail's Branch view reads the tree (uncommitted edits in) where the Diff surface's branch compare is
// committed only.
export function viewReviewSubject(v: RailChangesView): ReviewSubject {
    switch (v.kind) {
        case "session":
            return `${v.cwd}|${rangeKey(v.range)}`;
        case "branch":
            return `${v.cwd}|branchtree:${v.base}..${v.branch}`;
        case "commit":
            return `${v.cwd}|commit:${v.sha}`;
    }
}

// The pair a comment on `change`'s lines is anchored on. `from` is a rename's source path, which names the original side.
export function viewPairRefs(v: RailChangesView, change: { from?: string }): DiffPairRefs {
    switch (v.kind) {
        case "session":
            return pairRefsFor({ kind: "worktree", anchorRef: v.ref, end: v.end }, change.from);
        // the Diff surface's commit pair (sha^..sha), so a rail note shows on its view of that commit
        case "commit":
            return pairRefsFor({ kind: "commit", hash: v.sha }, change.from);
        // key order is parseSide's rebuild order (kind, ref, path, branchBase), so pairKey survives a stored round trip
        case "branch":
            return {
                original: {
                    kind: "ref",
                    ref: v.mergeBase,
                    ...(change.from ? { path: change.from } : {}),
                    branchBase: true,
                },
                modified: { kind: "worktree" },
            };
    }
}
