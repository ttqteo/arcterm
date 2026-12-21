// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The path items a file or folder's right-click menu ends with, in the Code tree, the Agent panel's Files tree and
// the path headers above an open file: its path relative to the folder it is listed under, its absolute path, and the
// file manager showing it. Pure: pathmenu.tsx turns them into menu items.

export type PathAction =
    | { kind: "copy"; label: string; text: string }
    | { kind: "reveal"; label: string; path: string };

// each OS names its file manager; anywhere else the containing folder opens
export function revealLabel(platform: string): string {
    if (platform === "darwin") {
        return "Reveal in Finder";
    }
    if (platform === "win32") {
        return "Show in Explorer";
    }
    return "Open Containing Folder";
}

// `rel` null or "": a file outside the folder it was opened against, which has no relative path to copy
export function pathActions(abs: string, rel: string | null, platform: string): PathAction[] {
    const actions: PathAction[] = [];
    if (rel != null && rel !== "") {
        actions.push({ kind: "copy", label: "Copy Relative Path", text: rel });
    }
    actions.push({ kind: "copy", label: "Copy Absolute Path", text: abs });
    actions.push({ kind: "reveal", label: revealLabel(platform), path: abs });
    return actions;
}

// The same paths as one Copy submenu holds them, the Agent panel's Files tree's (pathmenu.tsx pathMenuItemsGrouped):
// the relative path, the absolute one, then the bare name. Labels are short, as the submenu's own "Copy" says the verb.
export function copyActions(abs: string, rel: string | null): { label: string; text: string }[] {
    const items: { label: string; text: string }[] = [];
    if (rel != null && rel !== "") {
        items.push({ label: "Relative Path", text: rel });
    }
    items.push({ label: "Absolute Path", text: abs });
    items.push({ label: "Name", text: baseOf(abs) });
    return items;
}

function baseOf(path: string): string {
    const trimmed = path.replace(/[\\/]+$/, "");
    const cut = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
    return cut === -1 ? trimmed : trimmed.slice(cut + 1);
}
