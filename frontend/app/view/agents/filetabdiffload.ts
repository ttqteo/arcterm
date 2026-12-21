// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What the File tab's Diff and the file window's Diff read from git, and what they choose to show of it, kept apart
// from the views so neither pulls in the other's (the File tab's editor diff, the window's line diff). Imports only the
// RPC client and the diff size cap, so the file window's page can use it without the agents view.

import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { MAX_DIFF_BYTES } from "./diffcontentstore";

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

// Two copies of a file are the same text whatever their line endings: git (core.autocrlf) keeps the blob in LF and calls
// a CRLF working copy clean, and Monaco draws a diff of line endings alone as no change at all
function sameText(a: string, b: string): boolean {
    return a === b || a.replace(/\r\n/g, "\n") === b.replace(/\r\n/g, "\n");
}

// The committed side of a file's diff, as read. `commit`: the committed copy matched the working copy, so `text` is the
// side before the newest commit that changed the file, and the diff shows that commit's change (a Chat turn's file
// whose edit is already committed); `head` is the HEAD copy it matched. `end`: the end commit's copy, which stands in
// for the working copy (an agent's own edits, B..H).
export type LoadedText = {
    kind: "text";
    text: string;
    commit?: { hash: string; subject: string; head: string };
    end?: string;
};
export type LoadedBase = LoadedText | { kind: "none"; message: string };

// Reads the side a file's diff is measured from. `base` "" is HEAD; `end` names the commit the change ends at, which
// is read in place of the working copy; `modified` is the working copy as the view has it. A file missing at the base
// is an added one (empty text: everything in it is new), missing at the end a deleted one (everything in it is gone).
// A file that matches HEAD, with no `end`, shows the change of the newest commit that touched it instead. A binary or
// over-2 MB copy, or a failed read, answers `none` with the reason to show.
export async function loadDiffBase(a: {
    cwd: string;
    rel: string;
    base: string;
    end?: string;
    modified: string;
}): Promise<LoadedBase> {
    const { cwd, rel, base, end, modified } = a;
    try {
        const read = (ref: string) =>
            RpcApi.GitFileAtRefCommand(TabRpcClient, { cwd, ref, path: rel, maxbytes: MAX_DIFF_BYTES });
        const [r, e] = await Promise.all([read(base || "HEAD"), end ? read(end) : undefined]);
        let next: LoadedBase = r.binary
            ? { kind: "none", message: "The committed copy is a binary file." }
            : r.toolarge
              ? { kind: "none", message: "The committed copy is larger than 2 MB." }
              : { kind: "text", text: r.content ?? "" };
        if (next.kind === "text" && e != null) {
            next =
                e.binary || e.toolarge
                    ? {
                          kind: "none",
                          message: `The agent's copy is ${e.binary ? "a binary file" : "larger than 2 MB"}.`,
                      }
                    : { ...next, end: e.content ?? "" };
        }
        // nothing changed since HEAD: the change is committed, so show the newest commit's change to the file
        if (next.kind === "text" && !end && sameText(next.text, modified) && (base === "" || base === "HEAD")) {
            const last = await RpcApi.GitFileAtRefCommand(TabRpcClient, {
                cwd,
                ref: "HEAD",
                path: rel,
                maxbytes: MAX_DIFF_BYTES,
                lastchange: true,
            });
            if (last.commit && !last.binary && !last.toolarge) {
                next = {
                    kind: "text",
                    text: last.content ?? "",
                    commit: { hash: last.commit, subject: last.subject ?? "", head: next.text },
                };
            }
        }
        return next;
    } catch (e) {
        return { kind: "none", message: e instanceof Error ? e.message : String(e) };
    }
}

// What a view draws of a loaded base against the working copy as it is now: the two texts to compare, the commit to
// name above them when the diff is that commit's change, or that there is nothing to show.
export type ShownDiff =
    | { kind: "same" }
    | { kind: "diff"; before: string; after: string; commit?: { hash: string; subject: string } };

export function shownDiff(orig: LoadedText, modified: string, base: string): ShownDiff {
    // the side the change ends at: the end commit's copy, else the working copy
    const after = orig.end ?? modified;
    // the newest commit's change while the working copy still matches HEAD; edited since, the diff against HEAD again
    const c = orig.commit;
    const stale = c != null && !sameText(c.head, modified);
    const before = c != null && stale ? c.head : orig.text;
    const commit = c != null && !stale ? { hash: c.hash, subject: c.subject } : undefined;
    // no commit changed it and nothing differs (an undone edit, a new empty file): a diff with every line folded away
    // reads as broken
    if (commit == null && sameText(before, after) && (base === "" || base === "HEAD")) {
        return { kind: "same" };
    }
    return { kind: "diff", before, after, commit };
}
