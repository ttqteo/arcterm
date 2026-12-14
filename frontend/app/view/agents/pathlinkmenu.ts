// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The rows of a file link's right-click menu (PathLink in pathlinkcontext.tsx), as data: open it beside the agent, show
// it in the file manager, Zed's three rows (docs/superpowers/specs/2026-12-14-zed-file-view-design.md), copy the path.
// Pure: no React, no Wave runtime.

import { revealLabel } from "@/app/view/code/pathactions";

export type ZedWhat = "file" | "folder" | "change";

export type PathLinkRow =
    | { kind: "open"; label: string }
    | { kind: "reveal"; label: string }
    | { kind: "zed"; what: ZedWhat; label: string; enabled: boolean; title?: string }
    | { kind: "separator" }
    | { kind: "copy"; label: string };

// what the greyed row's tooltip and a click's toast say
export const NOT_IN_REPO = "Not in a git repository";

// Zed's rows show only when Zed is found. Show change in Zed is greyed only for a file known to be outside any git
// repository (inRepo false); while that is not known (null) it stays on, and a click says so
export function pathLinkMenuRows(platform: string, zedFound: boolean, inRepo: boolean | null): PathLinkRow[] {
    const zed: PathLinkRow[] = zedFound
        ? [
              { kind: "zed", what: "file", label: "Open in Zed", enabled: true },
              { kind: "zed", what: "folder", label: "Open folder in Zed", enabled: true },
              inRepo === false
                  ? { kind: "zed", what: "change", label: "Show change in Zed", enabled: false, title: NOT_IN_REPO }
                  : { kind: "zed", what: "change", label: "Show change in Zed", enabled: true },
          ]
        : [];
    return [
        { kind: "open", label: "Open beside the agent" },
        { kind: "reveal", label: revealLabel(platform) },
        ...zed,
        { kind: "separator" },
        { kind: "copy", label: "Copy path" },
    ];
}
