// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the Files view (railfilesview.tsx) decides before it draws: whether its tree strip shows, and the state of the Hide
// file tree button. Pure, so a test reads them (docs/superpowers/specs/2026-12-14-rail-files-split-design.md).

import { filesTreeFits, filesTreeShown } from "./agentrailtabs";

export type FilesTreeMode = "shown" | "hidden" | "none";

// `hasTree`: the owner has a worktree to list (an agent's with a cwd, a board's root). `fileOpen`: a file is open. `on`:
// the shared Hide file tree switch (railFilesTreeAtom). `width`: the panel's width now.
// "none": nothing to list, so files alone; "hidden": the switch is off, or the panel is too narrow beside an open file.
export function filesTreeMode(s: { hasTree: boolean; fileOpen: boolean; on: boolean; width: number }): FilesTreeMode {
    if (!s.hasTree) {
        return "none";
    }
    return filesTreeShown({ tree: true, fileOpen: s.fileOpen, on: s.on, width: s.width }) ? "shown" : "hidden";
}

export type FilesTreeToggle = {
    shown: boolean; // the tree is on screen: the button's aria-pressed
    disabled: boolean; // the panel is too narrow for the tree, so the button cannot change what shows
    label: string;
    title: string;
};

export const TREE_TOO_NARROW_TITLE = "The panel is too narrow to show the file tree";

// The Hide file tree button, or null where there is none: with no tree to hide, or no file open (the tree is then all
// there is to see). Too narrow, the tree is hidden whatever the switch says, and the button stays but is disabled and says
// why, so it never flips the shared switch from a view where the tree cannot show anyway. `chord`: the key's label.
export function filesTreeToggle(
    s: { hasTree: boolean; fileOpen: boolean; on: boolean; width: number },
    chord: string
): FilesTreeToggle | null {
    if (!s.hasTree || !s.fileOpen) {
        return null;
    }
    const fits = filesTreeFits(s.width);
    const shown = s.on && fits;
    const label = shown ? "Hide file tree" : "Show file tree";
    return { shown, disabled: !fits, label, title: fits ? `${label} (${chord})` : TREE_TOO_NARROW_TITLE };
}
