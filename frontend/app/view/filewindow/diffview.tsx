// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The file window's Diff: a file against the commit it is measured from, as a plain list of added and removed lines
// with the unchanged runs between them folded away. It draws what the File tab's Diff reads (filetabdiffload.ts: the
// range end, the newest-commit fallback, the binary and too-large refusals, "Committed in", "No change since the last
// commit") with the line diff (linediff.ts) where the File tab loads Monaco, which this page never does. Every row is
// in the DOM and sits in a [data-md-doc] scroller with its numbers, signs and fold rows `select-none`, so the shared
// find bar finds over the lines alone and a copy leaves the gutter out.

import type { FileRef } from "@/app/view/agents/agentrailtabs";
import { keepPlace, restorePlace } from "@/app/view/agents/filescroll";
import { loadDiffBase, shownDiff, type LoadedBase } from "@/app/view/agents/filetabdiffload";
import { highlightLine, type CodeToken } from "@/app/view/agents/highlight";
import { cn, fireAndForget } from "@/util/util";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { lineDiff, type DiffRow } from "./linediff";

export type DiffViewProps = {
    fileRef: FileRef; // this open of the file: its place is kept for it
    abs: string;
    cwd: string; // the folder `rel` is relative to
    rel: string;
    base: string; // "" is HEAD
    end?: string; // the commit the change ends at; absent, the working copy
    modified: string; // the working copy's text, "" for a file deleted from the working tree
    reread?: number; // changes when the base is to be read again
    wrap: boolean;
};

// Past this many rows the lines stay one colour: colouring is a pass over every row, and a diff this long is two files
// with little in common
const MAX_COLOURED_ROWS = 3000;
const PLAIN: CodeToken[] = [];

// the shared diff look (tailwindsetup.css) tints a changed row and marks its edge; the gutter sticks to the left
// edge over the text, so it carries the tint and the mark itself
const ROW_TINT = { add: "diff-line-added", del: "diff-line-removed", ctx: undefined } as const;
const GUTTER_TINT: Record<"add" | "del", CSSProperties> = {
    add: {
        backgroundImage: "linear-gradient(var(--diff-added-tint), var(--diff-added-tint))",
        boxShadow: "var(--diff-added-edge)",
    },
    del: {
        backgroundImage: "linear-gradient(var(--diff-removed-tint), var(--diff-removed-tint))",
        boxShadow: "var(--diff-removed-edge)",
    },
};
const SIGN = { add: "+", del: "-", ctx: " " } as const;

export function DiffView({ fileRef, abs, cwd, rel, base, end, modified, reread, wrap }: DiffViewProps) {
    // the base as read, with what it was read for: another file or base is read from nothing, while a reread (the file
    // changed, a commit was made) keeps what is on screen until the new answer is in
    const key = [cwd, rel, base, end ?? ""].join("\0");
    const [loaded, setLoaded] = useState<{ key: string; base: LoadedBase } | null>(null);
    // the working copy as the read finds it: compared, and no reason to read again (`reread` says when to)
    const modifiedNow = useRef(modified);
    modifiedNow.current = modified;
    useEffect(() => {
        let live = true;
        fireAndForget(async () => {
            const next = await loadDiffBase({ cwd, rel, base, end, modified: modifiedNow.current });
            if (live) {
                setLoaded({ key, base: next });
            }
        });
        return () => {
            live = false;
        };
    }, [cwd, rel, base, end, reread]);

    const orig = loaded != null && loaded.key === key ? loaded.base : null;
    const shown = useMemo(
        () => (orig != null && orig.kind === "text" ? shownDiff(orig, modified, base) : null),
        [orig, modified, base]
    );
    const rows = useMemo(() => (shown?.kind === "diff" ? lineDiff(shown.before, shown.after) : []), [shown]);
    const tokens = useMemo(
        () => rows.map((r) => (r.kind === "gap" || rows.length > MAX_COLOURED_ROWS ? PLAIN : highlightLine(r.text))),
        [rows]
    );
    // each number column is as wide as the last number of either side, plus its padding
    const numWidth = useMemo(() => {
        let last = 0;
        for (const r of rows) {
            if (r.kind !== "gap") {
                last = Math.max(last, r.oldNo ?? 0, r.newNo ?? 0);
            }
        }
        return `${String(last).length + 2}ch`;
    }, [rows]);

    // the rows come a moment after the mount, once the base is read: back to the reader's place in the frame they appear
    const scrollRef = useRef<HTMLDivElement>(null);
    const drawn = shown?.kind === "diff";
    useLayoutEffect(() => {
        if (drawn && scrollRef.current != null) {
            restorePlace(scrollRef.current, fileRef, "diff");
        }
    }, [drawn, fileRef]);

    if (orig == null) {
        return null;
    }
    if (orig.kind === "none") {
        return (
            <div
                data-file-diff-none={abs}
                className="flex h-full min-h-0 flex-1 flex-col items-center justify-center gap-2 px-10 text-center"
            >
                <div className="text-[13px] font-semibold text-ink-hi">Cannot show the diff</div>
                <div className="text-[12px] leading-[1.5] text-ink-mid">{orig.message}</div>
            </div>
        );
    }
    // no commit changed it and nothing differs: a diff with every line folded away reads as broken
    if (shown == null || shown.kind === "same") {
        return (
            <div
                data-file-diff-same={abs}
                className="flex h-full min-h-0 flex-1 flex-col items-center justify-center gap-2 px-10 text-center"
            >
                <div className="text-[13px] font-semibold text-ink-hi">No change since the last commit</div>
                <div className="text-[12px] leading-[1.5] text-ink-mid">
                    The file matches its last commit: Open in Diff shows the commits.
                </div>
            </div>
        );
    }
    const { commit } = shown;
    return (
        <div data-file-diff={abs} className="flex min-h-0 flex-1 flex-col">
            {commit != null ? (
                // the working copy matches HEAD: this is the change the newest commit made to the file
                <div
                    data-file-diff-commit={commit.hash}
                    title={[commit.hash, commit.subject].join(" · ")}
                    className="flex min-w-0 flex-none items-baseline gap-1.5 border-b border-edge-faint px-3 py-1.5 text-[11.5px] text-muted"
                >
                    <span className="flex-none">Committed in</span>
                    <span className="flex-none font-mono text-ink-mid">{commit.hash.slice(0, 9)}</span>
                    <span className="min-w-0 truncate">{commit.subject}</span>
                </div>
            ) : null}
            <div
                ref={scrollRef}
                onScroll={(e) => keepPlace(e.currentTarget, fileRef, "diff")}
                data-md-doc
                data-line-diff={abs}
                data-wrap={wrap ? "on" : "off"}
                tabIndex={-1}
                className="min-h-0 flex-1 overflow-auto bg-surface-code py-2 font-mono text-[12px] leading-[1.5] text-secondary outline-none"
            >
                {/* no wrap: every row as wide as the longest line, so a changed row's tint runs the whole way */}
                <div className={cn(!wrap && "w-max min-w-full")}>
                    {rows.map((r, i) => (
                        <Row key={i} row={r} tokens={tokens[i]} numWidth={numWidth} wrap={wrap} />
                    ))}
                </div>
            </div>
        </div>
    );
}

function Row({ row, tokens, numWidth, wrap }: { row: DiffRow; tokens: CodeToken[]; numWidth: string; wrap: boolean }) {
    if (row.kind === "gap") {
        return (
            <div
                data-diff-row="gap"
                className="my-1 select-none border-y border-edge-faint bg-surface py-0.5 font-sans text-[11.5px] text-muted"
            >
                <span className="sticky left-0 px-3">
                    {row.hidden} unchanged {row.hidden === 1 ? "line" : "lines"}
                </span>
            </div>
        );
    }
    const kind = row.kind;
    return (
        <div data-diff-row={kind} className={cn("flex", ROW_TINT[kind])}>
            <span
                aria-hidden
                style={kind === "ctx" ? undefined : GUTTER_TINT[kind]}
                className="sticky left-0 flex flex-none select-none bg-surface-code pl-[3px] text-ink-faint"
            >
                <span style={{ width: numWidth }} className="pr-3 text-right">
                    {row.oldNo}
                </span>
                <span style={{ width: numWidth }} className="pr-3 text-right">
                    {row.newNo}
                </span>
                <span className="w-[2ch] text-center">{SIGN[kind]}</span>
            </span>
            <span className={cn("min-w-0 flex-1 pr-3.5", wrap ? "whitespace-pre-wrap break-words" : "whitespace-pre")}>
                {tokens.length === 0
                    ? row.text
                    : tokens.map((tk, k) => (
                          <span key={k} className={tk.cls}>
                              {tk.t}
                          </span>
                      ))}
            </span>
        </div>
    );
}
