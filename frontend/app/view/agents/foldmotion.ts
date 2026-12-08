// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// How the Agent tree's rows move when their project folder folds or opens: as one. Folding, every row under the folder
// (agents, a split, terminals, the divider) fades out together on the short exit, done before the folders below slide
// up over where it was. Without it, popLayout kept the rows with no exit of their own (the split, terminals, the
// divider) at full opacity until the agent rows' fade ended, then dropped them, under the folders already sliding up.
// Opening, the rows fade in once the folders below have mostly slid down out of their way, instead of standing at
// their places under them from the first frame.

import { MOTION } from "@/app/element/motiontokens";
import type { TargetAndTransition, Variants } from "motion/react";
import { FLAT_ASLEEP } from "./flatlist";

// what the tree hands each row (and AnimatePresence its leaving rows): the folders folded now, and the ones this
// render opened
export interface FoldCustom {
    collapsed: readonly string[];
    opened: readonly string[];
}

// the folders below slide on the layout reflow (~0.4 s); by this point they are past the bulk of the way
export const FOLD_IN_DELAY = 0.2;

const FOLD_OUT: TargetAndTransition = {
    opacity: 0,
    transition: { duration: MOTION.durMicro, ease: MOTION.easeFluid },
};

/** Pure: each row's project folder, the one whose folder row last came before it; none before the first. */
export function rowProjects(rows: readonly { kind: string; project?: string }[]): (string | undefined)[] {
    let project: string | undefined;
    return rows.map((r) => {
        if (r.kind === "group") {
            project = r.project;
        }
        return project;
    });
}

/** Pure: the fold key of a folder's asleep group (projectTree's `asleep` row), apart from every project name. */
export function asleepFoldKey(project: string): string {
    return `asleep:\u0000${project}`;
}

type FoldRow = {
    kind: string;
    project?: string;
    asleep?: true;
    sleepers?: unknown;
};

// Flat's asleep rows (flatlist.ts): `*` is the one "N asleep" row, and under it one `*:<project>` line per project
const FLAT_LINE = `${FLAT_ASLEEP}:`;

/** Pure: whether the fold named `key` is in `list`: it is listed, or it is a Flat line's (`asleep:*:<project>`) or its
 *  sleepers' and the whole `*` group is listed, which holds them as a folder holds its asleep group. */
export function foldHas(list: readonly string[], key: string | undefined): boolean {
    if (key == null) {
        return false;
    }
    if (list.includes(key)) {
        return true;
    }
    return list.includes(asleepFoldKey(FLAT_ASLEEP)) && key.startsWith(asleepFoldKey(FLAT_LINE));
}

/** Pure: the fold each row moves with: a sleeper inside an open asleep group (`asleep`), or any row of a folder of
 *  sleepers only (its folder row carries `sleepers` and folds as the group does), its group's (asleepFoldKey); every
 *  other row its project folder's (rowProjects). In the Flat list there are no folders: each
 *  `*:<project>` line moves with the `*` row's group, and the sleepers under a line with that line's. */
export function rowFolds(rows: readonly FoldRow[]): (string | undefined)[] {
    const projects = rowProjects(rows);
    let sleepersOnly = false;
    let line: string | undefined; // the Flat line whose sleepers are being walked
    return rows.map((r, i) => {
        if (r.kind === "group") {
            sleepersOnly = r.sleepers != null;
            return projects[i];
        }
        if (r.kind === "asleep" && r.project?.startsWith(FLAT_LINE)) {
            line = r.project;
            return asleepFoldKey(FLAT_ASLEEP);
        }
        if (line != null && r.asleep) {
            return asleepFoldKey(line);
        }
        line = undefined;
        return (r.asleep || sleepersOnly) && projects[i] != null ? asleepFoldKey(projects[i]) : projects[i];
    });
}

/** Pure: the folds folded now: the project folders `collapsed`, the asleep group of each folder that is folded
 *  (its group row reads closed) or whose group row reads folded, so a group's sleepers fade with their folder too. */
export function foldedKeys(rows: readonly (FoldRow & { open?: boolean })[], collapsed: readonly string[]): string[] {
    const groups = rows.flatMap((r) =>
        (r.kind === "group" || r.kind === "asleep") && !r.open && r.project != null ? [asleepFoldKey(r.project)] : []
    );
    return [...collapsed, ...new Set(groups)];
}

/** Pure: the folders folded in `prev` that `next` has open. */
export function newlyOpened(prev: readonly string[], next: readonly string[]): string[] {
    return prev.filter((p) => !next.includes(p));
}

/** A row's variants: `base`'s (none for a row with no entrance or exit of its own), with its exit and entrance swapped
 *  for the fold's while its folder `project` is the one folding or opening. Start an opening row on "foldIn". */
export function foldVariants(project: string | undefined, base?: Variants): Variants {
    const own = (name: "animate" | "exit"): TargetAndTransition =>
        (base?.[name] as TargetAndTransition | undefined) ?? (name === "animate" ? { opacity: 1 } : {});
    const enterAt = own("animate").transition ?? { duration: MOTION.durMacro, ease: MOTION.easeFluid };
    return {
        ...base,
        foldIn: { ...(base?.foldIn as object), opacity: 0 },
        animate: (c?: FoldCustom) =>
            foldHas(c?.opened ?? [], project)
                ? { ...own("animate"), opacity: 1, transition: { ...enterAt, delay: FOLD_IN_DELAY } }
                : own("animate"),
        exit: (c?: FoldCustom) => (foldHas(c?.collapsed ?? [], project) ? FOLD_OUT : own("exit")),
    };
}
