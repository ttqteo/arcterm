// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The names of the Agent list's three layouts, in one place: Settings → Appearance → Agent list and the app bar's mode
// button both read them. The stored ids are treeviewstore.ts's and do not change: the mode with no grouping is still
// `"flat"`, only the words it is drawn with are "No grouping".

import type { TreeMode } from "./treeorder";

/** The modes in the order Settings and the button's panel list them, each with the label that names it in words, and
 *  `short`, the word the Sidebar panel's segments draw under their "Group by" head (railmodebutton.tsx). */
export const TREE_MODES: { id: TreeMode; label: string; short: string }[] = [
    { id: "work", label: "By work", short: "Work" },
    { id: "flat", label: "No grouping", short: "None" },
    { id: "project", label: "By project", short: "Project" },
];

/** Pure: the label that names a mode in a menu row, a Settings row and a sentence. */
export function treeModeLabel(mode: TreeMode): string {
    return TREE_MODES.find((m) => m.id === mode)?.label ?? "By work";
}

/** Pure: what the app bar's mode button draws for a mode. `text` is the word beside the icon, none when the mode has no
 *  grouping (the bare icon says it, so the button shrinks to icon and chevron); `title` is its tooltip; `grouped` says
 *  whether the icon carries the two group strokes. */
export function treeModeButtonCopy(mode: TreeMode): { text: string | null; title: string; grouped: boolean } {
    if (mode === "flat") {
        return { text: null, title: "Agent list: no grouping", grouped: false };
    }
    const label = treeModeLabel(mode);
    return { text: label, title: `Agent list: ${label}`, grouped: true };
}
