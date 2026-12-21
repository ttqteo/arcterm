// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// pathactions.ts's items as context menu items: Copy Relative Path, Copy Absolute Path, Reveal in Finder; or, for the
// Agent panel's Files tree, those copies in one Copy submenu with the name beside them.

import { getApi } from "@/app/store/global";
import { Copy, FolderOpen } from "lucide-react";
import { copyActions, pathActions, revealLabel } from "./pathactions";

export function pathMenuItems(abs: string, rel: string | null): ContextMenuItem[] {
    return pathActions(abs, rel, getApi().getPlatform()).map((a) =>
        a.kind === "copy"
            ? {
                  label: a.label,
                  icon: <Copy size={13} strokeWidth={1.8} />,
                  click: () => void navigator.clipboard?.writeText(a.text),
              }
            : {
                  label: a.label,
                  icon: <FolderOpen size={13} strokeWidth={1.8} />,
                  click: () => getApi().revealPath(a.path),
              }
    );
}

export function pathMenuItemsGrouped(abs: string, rel: string | null): ContextMenuItem[] {
    return [
        {
            label: "Copy",
            icon: <Copy size={13} strokeWidth={1.8} />,
            submenu: copyActions(abs, rel).map((c) => ({
                label: c.label,
                click: () => void navigator.clipboard?.writeText(c.text),
            })),
        },
        {
            label: revealLabel(getApi().getPlatform()),
            icon: <FolderOpen size={13} strokeWidth={1.8} />,
            click: () => getApi().revealPath(abs),
        },
    ];
}
