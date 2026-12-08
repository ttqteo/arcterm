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
import type { TargetAndTransition, Transition, Variants } from "motion/react";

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
            project != null && (c?.opened ?? []).includes(project)
                ? { ...own("animate"), opacity: 1, transition: { ...enterAt, delay: FOLD_IN_DELAY } }
                : own("animate"),
        exit: (c?: FoldCustom) => (project != null && (c?.collapsed ?? []).includes(project) ? FOLD_OUT : own("exit")),
    };
}

const INSTANT: Transition = { duration: 0 };

/** A By work row's variants: `base`'s, plus "shut", which a row under a folded block animates to (railblocks.ts
 *  foldMarks). The row stays in flow and closes its height on the layout spring, fading on the short exit, then stays at
 *  height 0 and hidden (visibility, not display: from display none the height cannot spring open again, it jumps), so
 *  its block rolls up under the divider and the rows below ride up with it. "animate"
 *  opens it again the same way: the height back to auto on the spring, the fade on the base's own timing. Under reduced
 *  motion both are instant. */
export function shutVariants(base: Variants, reduce: boolean): Variants {
    const opened = (c?: FoldCustom): TargetAndTransition => {
        const own = base.animate;
        const target = ((typeof own === "function" ? own(c, {}, {}) : own) ?? {}) as TargetAndTransition;
        return {
            ...target,
            height: "auto",
            visibility: "visible",
            transition: { ...(target.transition as object), height: reduce ? INSTANT : MOTION.spring },
            transitionEnd: { ...(target.transitionEnd as object), overflow: "visible" },
        };
    };
    return {
        ...base,
        animate: opened,
        shut: {
            height: 0,
            opacity: 0,
            overflow: "hidden",
            transition: reduce
                ? INSTANT
                : { height: MOTION.spring, opacity: { duration: MOTION.durMicro, ease: MOTION.easeFluid } },
            transitionEnd: { visibility: "hidden" },
        },
    };
}
