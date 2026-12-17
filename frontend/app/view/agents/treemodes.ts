// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The names of the Agent list's three layouts, in one place: Settings → Appearance → Agent list and the app bar's Sidebar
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

/** Pure: the tooltip and accessible name of the app bar's Sidebar button, which draws an icon alone: it names the mode. */
export function sidebarButtonTitle(mode: TreeMode): string {
    return mode === "flat" ? "Sidebar: no grouping" : `Sidebar: ${treeModeLabel(mode).toLowerCase()}`;
}
