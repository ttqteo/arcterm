// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A file header's breadcrumb (fileheader.tsx): the folders above the file as segments, the head folded to "…" when there
// are more than the header has room for, so the file name is never the part cut. Pure, for the test beside it.

export type Crumb = { label: string; path: string };
// `folded`: the folders hidden behind "…", joined with "/", for its tooltip; null when every folder shows
export type Crumbs = { folded: string | null; dirs: Crumb[] };

// `dir`: the folders above the file, as the header names them ("a/b/", or an absolute "C:/x/"), slashes either way.
// Each crumb's `path` is the folder up to and including it, without a trailing slash.
export function fileCrumbs(dir: string, maxDirs: number): Crumbs {
    const norm = dir.replace(/\\/g, "/");
    const lead = norm.startsWith("/") ? "/" : "";
    const parts = norm.split("/").filter((p) => p !== "");
    const all = parts.map((label, i) => ({ label, path: lead + parts.slice(0, i + 1).join("/") }));
    const keep = Math.max(0, maxDirs);
    if (all.length <= keep) {
        return { folded: null, dirs: all };
    }
    const cut = all.length - keep;
    return { folded: lead + parts.slice(0, cut).join("/"), dirs: all.slice(cut) };
}
