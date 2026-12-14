// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the File tab's Diff and the file window's Diff read from git, kept apart from the views so neither pulls in
// the other's (the File tab's editor diff, the window's line diff). Imports only the RPC client, so the file window's
// page can use it without the agents view.

import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";

// Whether `rel` (relative to `cwd`, or `./name` from the file's own folder) sits in a git work tree, so a view switch
// knows whether to offer a Diff. One read of the file at HEAD capped at a byte: the answer's `isrepo` is what counts,
// whatever the file is (tracked, new, too big for the cap). A failed call is no repository, logged.
export async function inGitTree(cwd: string, rel: string): Promise<boolean> {
    try {
        const r = await RpcApi.GitFileAtRefCommand(TabRpcClient, { cwd, ref: "HEAD", path: rel, maxbytes: 1 });
        return r.isrepo === true;
    } catch (e) {
        console.warn("checking whether", rel, "is in a git work tree failed", e);
        return false;
    }
}
